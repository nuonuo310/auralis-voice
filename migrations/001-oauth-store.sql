-- Explicit operator migration. Runtime never creates or alters a database.
CREATE TABLE IF NOT EXISTS auralis_oauth_credentials_v1 (
  namespace CHAR(64) NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('code','access','refresh')),
  digest CHAR(64) NOT NULL,
  expires_at BIGINT NOT NULL,
  challenge TEXT,
  PRIMARY KEY (namespace,kind,digest),
  CHECK ((kind = 'code' AND challenge IS NOT NULL) OR (kind <> 'code' AND challenge IS NULL))
);
CREATE INDEX IF NOT EXISTS auralis_oauth_expiry_v1
  ON auralis_oauth_credentials_v1 (namespace,expires_at);
