CREATE TABLE host_accounts (
  id TEXT PRIMARY KEY,
  identity TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);
CREATE TABLE login_transactions (
  id TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX login_transactions_expiry ON login_transactions(expires);
CREATE TABLE host_sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES host_accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX host_sessions_expiry ON host_sessions(expires);
CREATE TABLE quiz_shares (
  owner TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  recipient TEXT NOT NULL REFERENCES host_accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (owner, quiz_id, recipient),
  FOREIGN KEY (owner, quiz_id) REFERENCES quizzes(owner, id) ON DELETE CASCADE
);
CREATE INDEX quiz_shares_recipient ON quiz_shares(recipient, quiz_id);
