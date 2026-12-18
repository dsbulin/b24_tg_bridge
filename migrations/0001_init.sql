-- Порталы. Секретов здесь нет: вебхук портала — секрет Cloudflare B24_<KEY>_WEBHOOK.
CREATE TABLE portals (
  key            TEXT PRIMARY KEY,          -- ключ портала, вы придумываете его сами: acme, acme-kz
  domain         TEXT NOT NULL,             -- acme.bitrix24.ru
  owner_user_id  INTEGER NOT NULL,          -- id владельца вебхука в портале
  owner_name     TEXT NOT NULL,             -- «Фамилия Имя» владельца
  enabled        INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Привязка «чат портала ↔ топик». Название топика задаёт владелец, из чата не берём.
CREATE TABLE links (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  portal_key          TEXT NOT NULL REFERENCES portals(key),
  b24_chat_id         INTEGER NOT NULL,
  b24_disk_folder_id  INTEGER,
  tg_thread_id        INTEGER NOT NULL UNIQUE,
  title               TEXT NOT NULL,
  enabled             INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (portal_key, b24_chat_id)
);

-- Архив переписки, хранится навсегда.
CREATE TABLE messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id         INTEGER NOT NULL REFERENCES links(id),
  origin          TEXT NOT NULL CHECK (origin IN ('b24', 'tg')),
  b24_message_id  INTEGER,
  author_id       INTEGER,
  author_name     TEXT,
  sent_at         TEXT NOT NULL,
  text_plain      TEXT NOT NULL DEFAULT '',
  text_source     TEXT NOT NULL DEFAULT '',  -- BB-код как в портале
  reply_to_b24    INTEGER,
  quote_text      TEXT,
  files           TEXT,                      -- JSON: имя, размер, тип, id в портале, file_id в Telegram
  reactions       TEXT,                      -- JSON: текущие реакции портала
  edited_at       TEXT,
  deleted_at      TEXT,
  history         TEXT,                      -- JSON: прежние тексты при правке
  UNIQUE (link_id, b24_message_id)
);
CREATE INDEX messages_link_time ON messages (link_id, sent_at);

-- Сообщение архива ↔ сообщения в Telegram (у альбома их несколько, part — номер).
CREATE TABLE message_pairs (
  tg_message_id  INTEGER PRIMARY KEY,
  message_id     INTEGER NOT NULL REFERENCES messages(id),
  part           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX message_pairs_message ON message_pairs (message_id);

-- Входящие обновления Telegram: отсечка дублей.
CREATE TABLE tg_updates (
  update_id    INTEGER PRIMARY KEY,
  received_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Поиск по архиву.
CREATE VIRTUAL TABLE messages_fts USING fts5 (text_plain, author_name, content = 'messages', content_rowid = 'id', tokenize = 'unicode61');
CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts (rowid, text_plain, author_name) VALUES (new.id, new.text_plain, new.author_name);
END;
CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, text_plain, author_name) VALUES ('delete', old.id, old.text_plain, old.author_name);
END;
CREATE TRIGGER messages_au AFTER UPDATE OF text_plain, author_name ON messages BEGIN
  INSERT INTO messages_fts (messages_fts, rowid, text_plain, author_name) VALUES ('delete', old.id, old.text_plain, old.author_name);
  INSERT INTO messages_fts (rowid, text_plain, author_name) VALUES (new.id, new.text_plain, new.author_name);
END;
