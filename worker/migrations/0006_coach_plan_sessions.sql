CREATE TABLE IF NOT EXISTS coach_plan_sessions (
  owner_uid TEXT NOT NULL,
  date TEXT NOT NULL,
  notes TEXT NOT NULL,
  PRIMARY KEY (owner_uid, date)
) WITHOUT ROWID;
