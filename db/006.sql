-- Only unsettled picks can be scored or voided by the next delivery.
CREATE INDEX IF NOT EXISTS predictions_pending_over
  ON predictions (match_id, innings, "over")
  WHERE points IS NULL AND NOT voided;
