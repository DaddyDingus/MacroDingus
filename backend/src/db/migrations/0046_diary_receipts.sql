CREATE TABLE diary_receipts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receipt TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  PRIMARY KEY (user_id, receipt)
);
