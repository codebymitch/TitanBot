export const commissionTables = [
  `CREATE TABLE IF NOT EXISTS gm_commission_settings (
    guild TEXT PRIMARY KEY, channel TEXT NOT NULL, staff_role TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gm_commissions (
    id BIGSERIAL PRIMARY KEY, guild TEXT NOT NULL REFERENCES gm_commission_settings,
    reference TEXT NOT NULL, staff TEXT NOT NULL, service TEXT NOT NULL CHECK(service IN ('uber','lyft')),
    original INTEGER NOT NULL CHECK(original >= CASE WHEN service='uber' THEN 3000 ELSE 1500 END),
    customer INTEGER NOT NULL CHECK(customer BETWEEN 0 AND original),
    fee INTEGER NOT NULL CHECK(fee > 0), due INTEGER NOT NULL CHECK(due >= 0),
    recorded_by TEXT NOT NULL, recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_by TEXT, paid_at TIMESTAMPTZ, channel TEXT NOT NULL, message TEXT,
    dirty BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE(guild,reference), CHECK ((paid_at IS NULL) = (paid_by IS NULL)),
    CHECK (paid_at IS NULL OR due > 0)
  )`,
  `CREATE TABLE IF NOT EXISTS gm_commission_adjustments (
    request TEXT PRIMARY KEY, entry BIGINT NOT NULL REFERENCES gm_commissions,
    delta INTEGER NOT NULL CHECK(delta <> 0), reason TEXT NOT NULL,
    actor TEXT NOT NULL, created TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
];
