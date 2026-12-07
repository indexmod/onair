CREATE TABLE IF NOT EXISTS listeners (
  session TEXT PRIMARY KEY NOT NULL,
  browser TEXT NOT NULL,
  country TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS listeners_expiry ON listeners (expires);
