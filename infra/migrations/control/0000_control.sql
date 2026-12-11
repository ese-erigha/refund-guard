CREATE TABLE tenant (
  id          TEXT PRIMARY KEY,
  is_eval     INTEGER NOT NULL CHECK (is_eval IN (0, 1)),
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX tenant_expiry ON tenant (expires_at);

CREATE TABLE policy_document (
  tenant_id     TEXT PRIMARY KEY,
  pdf           BLOB NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('confirmed', 'needs_review')),
  policy_json   TEXT,
  review_reason TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE dispute_index (
  tenant_id        TEXT NOT NULL,
  dispute_id       TEXT NOT NULL,
  status           TEXT NOT NULL,
  outcome          TEXT,
  failure_reason   TEXT,
  policy_decision  TEXT,
  policy_reasons   TEXT,
  amount_minor     INTEGER,
  currency         TEXT,
  risk_tier        TEXT,
  step_count       INTEGER NOT NULL,
  version          INTEGER NOT NULL,
  awaiting_since   INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, dispute_id)
);
CREATE INDEX dispute_index_queue ON dispute_index (tenant_id, status, updated_at);
CREATE INDEX dispute_index_stuck ON dispute_index (status, updated_at);
