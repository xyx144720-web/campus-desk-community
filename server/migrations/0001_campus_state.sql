-- Apply only to the new, dedicated D1 binding. No seed, overwrite or KV import.
CREATE TABLE campus_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  owner_hash TEXT NOT NULL CHECK (length(owner_hash) = 64),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND length(CAST(payload AS BLOB)) <= 1900000),
  saved_at INTEGER NOT NULL
) STRICT;
