CREATE TABLE IF NOT EXISTS meter_readings (
    id                   BIGSERIAL    PRIMARY KEY,
    device               VARCHAR(64)  NOT NULL,
    pulses_per_sec       INTEGER      NOT NULL,
    flow_rate            REAL         NOT NULL,
    total_consumption_l  REAL         NOT NULL,
    total_consumption_ml REAL         NOT NULL,
    received_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meter_readings_device
    ON meter_readings (device);

CREATE INDEX IF NOT EXISTS idx_meter_readings_received_at
    ON meter_readings (received_at DESC);
