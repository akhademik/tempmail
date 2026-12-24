CREATE TABLE IF NOT EXISTS mails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rcpt TEXT NOT NULL, sender TEXT, subject TEXT,
  body TEXT, html TEXT, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rcpt ON mails(rcpt, created);
CREATE INDEX IF NOT EXISTS idx_created ON mails(created);
