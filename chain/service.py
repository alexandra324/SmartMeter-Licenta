import asyncio
import json
import logging
import os
from pathlib import Path

import asyncpg
from dotenv import load_dotenv
from web3 import AsyncWeb3
from web3.middleware import ExtraDataToPOAMiddleware

load_dotenv()

log = logging.getLogger("chain")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

DATABASE_URL: str = os.environ["DATABASE_URL"]
RPC_URL: str = os.environ["RPC_URL"]
PRIVATE_KEY: str = os.environ["PRIVATE_KEY"]
CONTRACT_ADDRESS: str = os.environ["CONTRACT_ADDRESS"]

SUBMIT_INTERVAL: float = float(os.getenv("SUBMIT_INTERVAL", "10"))
CONFIRM_INTERVAL: float = float(os.getenv("CONFIRM_INTERVAL", "20"))
SUBMIT_BATCH: int = int(os.getenv("SUBMIT_BATCH", "5"))

ABI = json.loads((Path(__file__).parent / "abi.json").read_text())


async def _claim_batch(conn: asyncpg.Connection, limit: int) -> list:
    """Atomically mark up to `limit` unsubmitted rows as pending and return them."""
    return await conn.fetch(
        """
        WITH claimed AS (
            SELECT id FROM meter_readings
            WHERE tx_status IS NULL
            ORDER BY received_at ASC
            LIMIT $1
            FOR UPDATE SKIP LOCKED
        )
        UPDATE meter_readings
        SET tx_status = 'pending', chain_submitted_at = now()
        FROM claimed
        WHERE meter_readings.id = claimed.id
        RETURNING
            meter_readings.id,
            meter_readings.device,
            meter_readings.pulses_per_sec,
            meter_readings.flow_rate,
            meter_readings.total_consumption_l,
            meter_readings.total_consumption_ml
        """,
        limit,
    )


async def submit_loop(pool: asyncpg.Pool, contract, account, w3: AsyncWeb3) -> None:
    while True:
        try:
            async with pool.acquire() as conn:
                async with conn.transaction():
                    rows = await _claim_batch(conn, SUBMIT_BATCH)

            if rows:
                # Fetch nonce once; increment per tx so all batch txs are valid in-flight.
                nonce = await w3.eth.get_transaction_count(account.address, "pending")

                for i, row in enumerate(rows):
                    try:
                        tx = await contract.functions.record(
                            row["id"],
                            row["device"],
                            row["pulses_per_sec"],
                            int(row["flow_rate"] * 1000),
                            int(row["total_consumption_l"] * 1000),
                            int(row["total_consumption_ml"]),
                        ).build_transaction({
                            "from": account.address,
                            "nonce": nonce + i,
                            "chainId": 80002,  # Polygon Amoy
                        })
                        signed = account.sign_transaction(tx)
                        tx_hash = await w3.eth.send_raw_transaction(signed.raw_transaction)

                        async with pool.acquire() as conn:
                            await conn.execute(
                                "UPDATE meter_readings SET tx_hash = $1 WHERE id = $2",
                                tx_hash.hex(),
                                row["id"],
                            )
                        log.info("submitted id=%d tx=%s", row["id"], tx_hash.hex())

                    except Exception as exc:
                        log.error("submit failed for id=%d: %s", row["id"], exc)
                        # Release the row so it gets retried on the next pass.
                        async with pool.acquire() as conn:
                            await conn.execute(
                                """
                                UPDATE meter_readings
                                SET tx_status = NULL, chain_submitted_at = NULL
                                WHERE id = $1
                                """,
                                row["id"],
                            )

        except Exception as exc:
            log.error("submit loop error: %s", exc)

        await asyncio.sleep(SUBMIT_INTERVAL)


async def confirm_loop(pool: asyncpg.Pool, w3: AsyncWeb3) -> None:
    while True:
        try:
            async with pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT id, tx_hash FROM meter_readings
                    WHERE tx_status = 'pending'
                      AND tx_hash IS NOT NULL
                    ORDER BY chain_submitted_at ASC
                    """
                )

            for row in rows:
                try:
                    receipt = await w3.eth.get_transaction_receipt(row["tx_hash"])
                    if receipt is None:
                        continue  # not yet mined

                    status = "confirmed" if receipt["status"] == 1 else "failed"
                    async with pool.acquire() as conn:
                        await conn.execute(
                            """
                            UPDATE meter_readings
                            SET tx_status = $1,
                                chain_confirmed_at = now(),
                                chain_block_number = $2
                            WHERE id = $3
                            """,
                            status,
                            receipt["blockNumber"],
                            row["id"],
                        )
                    log.info(
                        "id=%d tx=%s %s (block %d)",
                        row["id"], row["tx_hash"], status, receipt["blockNumber"],
                    )

                except Exception as exc:
                    log.error("confirm check failed for id=%d: %s", row["id"], exc)

        except Exception as exc:
            log.error("confirm loop error: %s", exc)

        await asyncio.sleep(CONFIRM_INTERVAL)


async def main() -> None:
    pool = await asyncpg.create_pool(DATABASE_URL, min_size=2, max_size=5)

    w3 = AsyncWeb3(AsyncWeb3.AsyncHTTPProvider(RPC_URL))
    w3.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)  # required for Polygon

    account = w3.eth.account.from_key(PRIVATE_KEY)
    log.info("chain service ready, account=%s", account.address)

    contract = w3.eth.contract(
        address=AsyncWeb3.to_checksum_address(CONTRACT_ADDRESS),
        abi=ABI,
    )

    await asyncio.gather(
        submit_loop(pool, contract, account, w3),
        confirm_loop(pool, w3),
    )


if __name__ == "__main__":
    asyncio.run(main())
