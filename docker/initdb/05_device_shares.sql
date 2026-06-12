CREATE TABLE IF NOT EXISTS device_shares (
    id          BIGSERIAL   PRIMARY KEY,
    device_id   BIGINT      NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    shared_with BIGINT      NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (device_id, shared_with)
);

CREATE INDEX IF NOT EXISTS idx_device_shares_shared_with ON device_shares (shared_with);
