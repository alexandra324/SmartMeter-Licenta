import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Optional

import asyncpg
import bcrypt
import jwt
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
import os
from dotenv import load_dotenv

load_dotenv()

log = logging.getLogger("smartmeter")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

DATABASE_URL: str = os.environ["DATABASE_URL"]
JWT_SECRET: str = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
JWT_EXPIRY_HOURS = 24

QUEUE_MAX: int = int(os.getenv("QUEUE_MAX", "10000"))
BATCH_MAX: int = int(os.getenv("BATCH_MAX", "100"))


pool: asyncpg.Pool
queue: asyncio.Queue


async def _db_worker(q: asyncio.Queue, p: asyncpg.Pool) -> None:
    """Drain the ingest queue and batch-insert into Postgres."""
    while True:
        batch: list[MeterReading] = []

        # Block until at least one reading is available.
        batch.append(await q.get())

        # Coalesce any readings that arrived while we were waiting.
        try:
            while len(batch) < BATCH_MAX:
                batch.append(q.get_nowait())
        except asyncio.QueueEmpty:
            pass

        for attempt in range(3):
            try:
                async with p.acquire() as conn:
                    await conn.executemany(
                        """
                        INSERT INTO meter_readings
                            (device, pulses_per_sec, flow_rate,
                             total_consumption_l, total_consumption_ml)
                        VALUES ($1, $2, $3, $4, $5)
                        """,
                        [
                            (
                                r.device,
                                r.pulses_per_sec,
                                r.flow_rate,
                                r.total_consumption_l,
                                r.total_consumption_ml,
                            )
                            for r in batch
                        ],
                    )
                log.info("persisted %d reading(s)", len(batch))
                break
            except Exception as exc:
                log.error("db write failed (attempt %d/3): %s", attempt + 1, exc)
                if attempt < 2:
                    await asyncio.sleep(2**attempt)  # 1s, 2s backoff
        else:
            log.error("dropping batch of %d after 3 failed attempts", len(batch))

        for _ in batch:
            q.task_done()


@asynccontextmanager
async def lifespan(app: FastAPI):
    global pool, queue
    pool = await asyncpg.create_pool(DATABASE_URL, min_size=2, max_size=10)
    queue = asyncio.Queue(maxsize=QUEUE_MAX)
    worker = asyncio.create_task(_db_worker(queue, pool))
    yield
    worker.cancel()
    # Flush any remaining items before shutting down.
    await queue.join()
    await pool.close()


app = FastAPI(title="Smartmeter Ingest", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Auth helpers ──────────────────────────────────────────────────────────────

_bearer = HTTPBearer()

async def current_user(credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> dict:
    try:
        return jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="invalid token")


# ── Auth ──────────────────────────────────────────────────────────────────────

class SignupRequest(BaseModel):
    name: str
    email: str
    password: str

class LoginRequest(BaseModel):
    email: str
    password: str

class AuthResponse(BaseModel):
    token: str
    name: str
    email: str


def _make_token(user_id: int, email: str) -> str:
    payload = {
        "sub": str(user_id),
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRY_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


@app.post("/auth/signup", response_model=AuthResponse, status_code=201)
async def signup(body: SignupRequest):
    password_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    async with pool.acquire() as conn:
        try:
            row = await conn.fetchrow(
                """
                INSERT INTO users (name, email, password_hash)
                VALUES ($1, $2, $3)
                RETURNING id, name, email
                """,
                body.name, body.email, password_hash,
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status_code=409, detail="email already registered")
    return AuthResponse(token=_make_token(row["id"], row["email"]), name=row["name"], email=row["email"])


@app.post("/auth/login", response_model=AuthResponse)
async def login(body: LoginRequest):
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT id, name, email, password_hash FROM users WHERE email = $1",
            body.email,
        )
    if not row or not bcrypt.checkpw(body.password.encode(), row["password_hash"].encode()):
        raise HTTPException(status_code=401, detail="invalid credentials")
    return AuthResponse(token=_make_token(row["id"], row["email"]), name=row["name"], email=row["email"])


class MeterReading(BaseModel):
    device: str
    pulses_per_sec: int
    flow_rate: float
    total_consumption_l: float
    total_consumption_ml: float


# ── Devices ───────────────────────────────────────────────────────────────────

class DeviceCreate(BaseModel):
    name: str
    description: str = ""


@app.post("/devices", status_code=201)
async def create_device(body: DeviceCreate, user: dict = Depends(current_user)):
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO devices (user_id, name, description)
            VALUES ($1, $2, $3)
            RETURNING id, name, description, secret::text, created_at
            """,
            int(user["sub"]), body.name, body.description,
        )
    return dict(row)


@app.get("/devices")
async def list_devices(user: dict = Depends(current_user)):
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id, name, description, secret::text, created_at
            FROM devices
            WHERE user_id = $1
            ORDER BY created_at DESC
            """,
            int(user["sub"]),
        )
    return [dict(r) for r in rows]


@app.get("/devices/shared")
async def list_shared_devices(user: dict = Depends(current_user)):
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT d.id, d.name, d.description, d.secret::text, u.name AS owner_name
            FROM devices d
            JOIN device_shares ds ON ds.device_id = d.id
            JOIN users u ON u.id = d.user_id
            WHERE ds.shared_with = $1
            ORDER BY ds.created_at DESC
            """,
            int(user["sub"]),
        )
    return [dict(r) for r in rows]


class ShareRequest(BaseModel):
    email: str


@app.post("/devices/{device_id}/share", status_code=201)
async def share_device(device_id: int, body: ShareRequest, user: dict = Depends(current_user)):
    async with pool.acquire() as conn:
        device = await conn.fetchrow(
            "SELECT id FROM devices WHERE id = $1 AND user_id = $2",
            device_id, int(user["sub"]),
        )
        if not device:
            raise HTTPException(status_code=404, detail="device not found")

        target = await conn.fetchrow(
            "SELECT id FROM users WHERE email = $1", body.email,
        )
        if not target:
            raise HTTPException(status_code=404, detail="user not found")

        if target["id"] == int(user["sub"]):
            raise HTTPException(status_code=400, detail="cannot share with yourself")

        try:
            await conn.execute(
                "INSERT INTO device_shares (device_id, shared_with) VALUES ($1, $2)",
                device_id, target["id"],
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status_code=409, detail="already shared with this user")

    return {"status": "ok"}


# ── Readings ──────────────────────────────────────────────────────────────────

@app.get("/readings/daily")
async def daily_consumption(
    user: dict = Depends(current_user),
    device: Optional[str] = Query(None),
    start: Optional[str] = Query(None),  # YYYY-MM-DD, defaults to 7 days ago
    end: Optional[str] = Query(None),    # YYYY-MM-DD, defaults to today
):
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT
                d.name                      AS device_name,
                mr.received_at::date        AS day,
                MAX(mr.total_consumption_l) AS total_l
            FROM meter_readings mr
            JOIN devices d ON d.secret::text = mr.device
            WHERE (
                d.user_id = $1
                OR EXISTS (
                    SELECT 1 FROM device_shares ds
                    WHERE ds.device_id = d.id AND ds.shared_with = $1
                )
            )
              AND ($2::text IS NULL OR d.secret::text = $2)
              AND mr.received_at::date >= COALESCE($3, CURRENT_DATE - 6)
              AND mr.received_at::date <= COALESCE($4, CURRENT_DATE)
            GROUP BY d.name, mr.received_at::date
            ORDER BY day ASC, device_name ASC
            """,
            int(user["sub"]),
            device,
            date.fromisoformat(start) if start else None,
            date.fromisoformat(end) if end else None,
        )
    return [{"day": str(r["day"]), "device_name": r["device_name"], "total_l": round(r["total_l"], 3)} for r in rows]

@app.post("/readings", status_code=200)
async def post_reading(reading: MeterReading):
    try:
        queue.put_nowait(reading)
    except asyncio.QueueFull:
        raise HTTPException(status_code=503, detail="ingest queue full")
    return {"status": "ok"}


@app.get("/readings")
async def get_readings(
    device: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=1000),
):
    async with pool.acquire() as conn:
        if device:
            rows = await conn.fetch(
                """
                SELECT * FROM meter_readings
                WHERE device = $1
                ORDER BY received_at DESC
                LIMIT $2
                """,
                device,
                limit,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT * FROM meter_readings
                ORDER BY received_at DESC
                LIMIT $1
                """,
                limit,
            )
    return [dict(r) for r in rows]


@app.get("/health")
async def health():
    return {"status": "ok", "queue_depth": queue.qsize()}
