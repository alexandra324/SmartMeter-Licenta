ALTER TABLE meter_readings
    ADD COLUMN IF NOT EXISTS tx_hash             VARCHAR(66),
    ADD COLUMN IF NOT EXISTS tx_status           VARCHAR(16),
    ADD COLUMN IF NOT EXISTS chain_submitted_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS chain_confirmed_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS chain_block_number  BIGINT;

-- tx_status values: NULL (unsubmitted) | 'pending' | 'confirmed' | 'failed'
CREATE INDEX IF NOT EXISTS idx_meter_readings_tx_status
    ON meter_readings (tx_status)
    WHERE tx_status IS NOT NULL;
