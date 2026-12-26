-- Внешние кабинеты, за балансом которых следит мост. Ключ кабинета — секрет Cloudflare, здесь только его имя.
CREATE TABLE balances (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id      INTEGER NOT NULL REFERENCES links(id),  -- в какой чат писать
  provider     TEXT NOT NULL,                          -- smsru
  secret_name  TEXT NOT NULL,                          -- SMSRU_<ПОРТАЛ>_KEY
  enabled      INTEGER NOT NULL DEFAULT 1,
  level        INTEGER NOT NULL DEFAULT 0,             -- последнее предупреждение: 0–3
  balance      REAL,
  checked_at   TEXT,
  fails        INTEGER NOT NULL DEFAULT 0,             -- неудачных проверок подряд
  UNIQUE (link_id, provider)
);
