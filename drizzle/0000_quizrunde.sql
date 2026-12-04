CREATE TABLE quizzes (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (owner, id)
);
--> statement-breakpoint
CREATE TABLE rooms (
  pin TEXT PRIMARY KEY,
  rev INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX rooms_expires ON rooms (expires);
