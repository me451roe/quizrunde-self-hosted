CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  PRIMARY KEY (key, window)
);
--> statement-breakpoint
CREATE INDEX rate_limits_expiry ON rate_limits (expires);
