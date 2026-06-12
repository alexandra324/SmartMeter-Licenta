# Smartmeter

HTTP ingest server for water meter controllers. Readings are queued in-memory and batch-written to Postgres asynchronously, so controllers get an instant 200 response.

## Requirements

- Python 3.11+
- Docker + Docker Compose

## Setup

**1. Clone and install dependencies**

```bash
pip install -r requirements.txt
```

**2. Configure environment**

```bash
cp server/.env.example server/.env
```

Generate a JWT secret and append it to the env file:

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)" >> server/.env
```

The `DATABASE_URL` default in `.env.example` already matches the Docker Compose database, so no further edits are needed for local dev.

## Running locally

**Start Postgres**

```bash
cd docker
docker compose up -d
```

The database is created and the schema is applied automatically on first boot.

Connect with psql:

```bash
docker exec -it docker-postgres-1 psql -U smartmeter -d smartmeter
```

To stop and wipe all data (reruns initdb on next `up`):

```bash
docker compose down -v
```

**Start the server**

```bash
uvicorn server.server:app --host 0.0.0.0 --port 8080 --reload
```

**Start the UI**

```bash
python3 -m http.server 3000
```

Open `http://localhost:3000` in your browser.

## Example requests

**Post a meter reading**

```bash
curl -s -X POST http://localhost:8080/readings \
  -H "Content-Type: application/json" \
  -d '{
    "device": "water_meter_01",
    "pulses_per_sec": 12,
    "flow_rate": 0.75,
    "total_consumption_l": 3.142,
    "total_consumption_ml": 3142.0
  }'
```

```json
{"status": "ok"}
```

**Query stored readings**

```bash
# Latest 100 readings across all devices
curl -s http://localhost:8080/readings

# Filter by device
curl -s "http://localhost:8080/readings?device=water_meter_01&limit=10"
```

**Health check** (also returns current queue depth)

```bash
curl -s http://localhost:8080/health
```

```json
{"status": "ok", "queue_depth": 0}
```

## Seeding test data

To populate the chart with mock readings for the past 7 days, connect to Postgres and run the following — replacing the `device` value with your device's secret UUID from the UI:

```bash
docker exec -it docker-postgres-1 psql -U smartmeter -d smartmeter
```

```sql
INSERT INTO meter_readings (device, pulses_per_sec, flow_rate, total_consumption_l, total_consumption_ml, received_at) VALUES
  ('<your-device-secret>', 10, 0.63, 12.5,  12500, now() - interval '6 days'),
  ('<your-device-secret>', 14, 0.88, 25.3,  25300, now() - interval '5 days'),
  ('<your-device-secret>', 9,  0.56, 38.1,  38100, now() - interval '4 days'),
  ('<your-device-secret>', 12, 0.75, 54.7,  54700, now() - interval '3 days'),
  ('<your-device-secret>', 11, 0.69, 67.2,  67200, now() - interval '2 days'),
  ('<your-device-secret>', 15, 0.94, 81.9,  81900, now() - interval '1 day');
```

The `total_consumption_l` values are monotonically increasing to mimic a real meter counter. Refresh the dashboard to see 7 bars in the chart.

## Chain service (Polygon Amoy)

Each row saved to Postgres is also anchored on-chain via the `MeterRegistry` smart contract. A separate service handles this so it never affects HTTP response times.

### Install Foundry

```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

This installs `forge` (compiler + deployer) and `cast` (wallet + chain utilities).

### Create a wallet

```bash
cast wallet new
```

Output:
```
Successfully created new keypair.
Address:     0xABCD...
Private key: 0x1234...
```

Save the private key into `chain/.env` as `PRIVATE_KEY`. **Never commit this file.**

Fund the address with testnet MATIC from the [Polygon Amoy faucet](https://faucet.polygon.technology/) — you need a small amount to pay gas for deployment and each `record()` call.

### Deploy the contract

Without `--broadcast`, forge does a dry run and prints the transaction without sending it. To actually deploy:

```bash
cd chain
forge create MeterRegistry.sol:MeterRegistry \
  --rpc-url https://rpc-amoy.polygon.technology \
  --private-key $PRIVATE_KEY \
  --broadcast
```

Copy the `Deployed to: 0x...` address from the output into `chain/.env` as `CONTRACT_ADDRESS`.

### Run the chain service

```bash
cd chain
pip install -r requirements.txt
cp .env.example .env   # fill in PRIVATE_KEY and CONTRACT_ADDRESS
python service.py
```

The service runs two concurrent loops:

- **submit loop** — every 10 s, claims unsubmitted rows (via `FOR UPDATE SKIP LOCKED`), sends a batched `record()` call per row, writes the `tx_hash` back to Postgres
- **confirm loop** — every 20 s, polls receipts for all `pending` rows and marks them `confirmed` or `failed`

Row lifecycle in `tx_status`:

```
NULL → pending → confirmed
                → failed
```

### Existing Postgres data

If you already have rows without the chain columns, run the migration manually:

```bash
psql $DATABASE_URL -f docker/initdb/02_chain_columns.sql
```

New Docker Compose deployments apply it automatically on first boot.

## Configuration

### HTTP server (`.env`)

| Variable       | Default  | Description                                      |
|----------------|----------|--------------------------------------------------|
| `DATABASE_URL` | —        | Postgres connection string (required)            |
| `QUEUE_MAX`    | `10000`  | Max readings buffered in memory before 503       |
| `BATCH_MAX`    | `100`    | Max rows per `INSERT` batch                      |

### Chain service (`chain/.env`)

| Variable           | Default                                    | Description                              |
|--------------------|--------------------------------------------|------------------------------------------|
| `DATABASE_URL`     | —                                          | Same Postgres instance (required)        |
| `RPC_URL`          | `https://rpc-amoy.polygon.technology`      | Polygon Amoy RPC endpoint                |
| `PRIVATE_KEY`      | —                                          | Wallet private key for signing txs       |
| `CONTRACT_ADDRESS` | —                                          | Deployed `MeterRegistry` address         |
| `SUBMIT_INTERVAL`  | `10`                                       | Seconds between submit passes            |
| `CONFIRM_INTERVAL` | `20`                                       | Seconds between confirmation checks      |
| `SUBMIT_BATCH`     | `5`                                        | Max rows submitted per pass              |
