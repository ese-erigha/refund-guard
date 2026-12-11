CREATE TABLE customer_order (
  tenant_id    TEXT NOT NULL,
  id           TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  currency     TEXT NOT NULL,
  total_minor  INTEGER NOT NULL CHECK (total_minor >= 0),
  placed_at    INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE order_line (
  tenant_id         TEXT NOT NULL,
  order_id          TEXT NOT NULL,
  id                TEXT NOT NULL,
  sku               TEXT NOT NULL,
  description       TEXT NOT NULL,
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor  INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  tracking_id       TEXT NOT NULL,
  PRIMARY KEY (tenant_id, order_id, id)
);

CREATE TABLE shipment (
  tenant_id        TEXT NOT NULL,
  tracking_id      TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  carrier          TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('in_transit', 'delivered', 'lost', 'returned')),
  delivered_at     INTEGER,
  damage_reported  INTEGER NOT NULL CHECK (damage_reported IN (0, 1)),
  PRIMARY KEY (tenant_id, tracking_id)
);

CREATE TABLE shipment_event (
  tenant_id    TEXT NOT NULL,
  tracking_id  TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('scan', 'delay', 'exception', 'damage', 'delivered')),
  occurred_at  INTEGER NOT NULL,
  detail       TEXT,
  PRIMARY KEY (tenant_id, tracking_id, seq)
);

CREATE TABLE user_risk_profile (
  tenant_id            TEXT NOT NULL,
  user_id              TEXT NOT NULL,
  account_created_at   INTEGER NOT NULL,
  returns_last_30_days INTEGER NOT NULL,
  risk_tier            TEXT NOT NULL CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH')),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE refund_ledger (
  tenant_id        TEXT NOT NULL,
  id               TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  amount_minor     INTEGER NOT NULL CHECK (amount_minor > 0),
  currency         TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, dispute_id)
);

CREATE TABLE replacement (
  tenant_id        TEXT NOT NULL,
  id               TEXT NOT NULL,
  order_id         TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  line_ids         TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, dispute_id)
);

CREATE TABLE idempotency_key (
  tenant_id      TEXT NOT NULL,
  key            TEXT NOT NULL,
  action_type    TEXT NOT NULL CHECK (action_type IN ('refund', 'replacement')),
  request_hash   TEXT NOT NULL,
  response_json  TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE chaos_rule (
  tenant_id  TEXT NOT NULL,
  tool       TEXT NOT NULL,
  mode       TEXT NOT NULL CHECK (mode IN ('timeout', 'error_500', 'error_429', 'schema_drift')),
  remaining  INTEGER NOT NULL CHECK (remaining >= 0),
  PRIMARY KEY (tenant_id, tool)
);
