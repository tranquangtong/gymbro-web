CREATE TABLE trainer_clients_new (
  client_uid TEXT NOT NULL,
  trainer_uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (client_uid, trainer_uid)
);

INSERT INTO trainer_clients_new (client_uid, trainer_uid, created_at)
SELECT client_uid, trainer_uid, created_at FROM trainer_clients;

DROP TABLE trainer_clients;
ALTER TABLE trainer_clients_new RENAME TO trainer_clients;
CREATE INDEX trainer_clients_by_trainer ON trainer_clients (trainer_uid);
