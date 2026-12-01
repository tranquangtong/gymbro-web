ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'trainer'));

CREATE TABLE trainer_clients (
  client_uid TEXT PRIMARY KEY,
  trainer_uid TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX trainer_clients_by_trainer ON trainer_clients (trainer_uid);

-- Abort a note batch if its assignment or authorship check fails.
CREATE TABLE coach_note_guard (
  ok INTEGER NOT NULL CONSTRAINT coach_note_access CHECK (ok = 1)
);
