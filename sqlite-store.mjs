import { randomUUID } from 'node:crypto';
import { DatabaseSync, backup } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { d1Store } from './d1.mjs';

// One Node process owns the database. Room mutations contain no async work:
// check, update and commit are one transaction, without network CAS retries.
export function openStore(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY)');
  for (const name of readdirSync(new URL('./drizzle/', import.meta.url)).filter(n => n.endsWith('.sql')).sort()) {
    if (db.prepare('SELECT 1 FROM schema_migrations WHERE name=?').get(name)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(readFileSync(new URL('./drizzle/' + name, import.meta.url), 'utf8'));
      db.prepare('INSERT INTO schema_migrations VALUES(?)').run(name);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_rooms(pin TEXT PRIMARY KEY,rev INTEGER NOT NULL,expires INTEGER NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS live_rooms_expiry ON live_rooms(expires);
    CREATE TABLE IF NOT EXISTS live_players(pin TEXT NOT NULL REFERENCES live_rooms(pin) ON DELETE CASCADE,token TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(pin,token));
    CREATE TABLE IF NOT EXISTS live_answers(pin TEXT NOT NULL,token TEXT NOT NULL,question INTEGER NOT NULL,option INTEGER NOT NULL,at INTEGER NOT NULL,points INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(pin,token,question),FOREIGN KEY(pin,token) REFERENCES live_players(pin,token) ON DELETE CASCADE);
  `);
  const statements = new Map();
  const sql = query => {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  };
  const binding = {
    prepare(query) { return { bind(...params) { return {
      async first() { return sql(query).get(...params) || null; },
      async all() { return { results: sql(query).all(...params) }; },
      async run() { return { meta: { changes: sql(query).run(...params).changes } }; },
      runSync() { return { meta: { changes: sql(query).run(...params).changes } }; },
    }; } }; },
    async batch(queries) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = queries.map(q => q.runSync()); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  const base = d1Store(binding);
  const cache = new Map();
  function loadRoom(pin) {
    if (cache.has(pin)) return cache.get(pin);
    const row = sql('SELECT * FROM live_rooms WHERE pin=?').get(pin);
    if (!row) return null;
    const room = { ...JSON.parse(row.data), pin, rev: row.rev, expires: row.expires };
    room.players = sql('SELECT token,data FROM live_players WHERE pin=?').all(pin).map(p => ({ ...JSON.parse(p.data), token: p.token, answer: null }));
    room.players.sort((a,b) => a.order - b.order);
    const answers = new Map(sql('SELECT * FROM live_answers WHERE pin=? AND question=?').all(pin, room.index).map(a => [a.token, a]));
    for (const player of room.players) {
      const answer = answers.get(player.token);
      if (answer) player.answer = { option: answer.option, at: answer.at, points: answer.points };
    }
    cache.set(pin, room);
    return room;
  }
  function metadata(room) {
    const { pin, rev, expires, players, ...data } = room;
    return JSON.stringify(data);
  }
  function playerData(player) {
    const { token, answer, ...data } = player;
    return JSON.stringify(data);
  }
  function persist(room, previous, outerTransaction = false) {
    if (!outerTransaction) db.exec('BEGIN IMMEDIATE');
    try {
      const data = metadata(room);
      if (!previous) sql('INSERT INTO live_rooms VALUES(?,?,?,?)').run(room.pin, room.rev, room.expires, data);
      else if (metadata(previous) !== data) sql('UPDATE live_rooms SET rev=?,expires=?,data=? WHERE pin=?').run(room.rev, room.expires, data, room.pin);
      else sql('UPDATE live_rooms SET rev=? WHERE pin=?').run(room.rev, room.pin);
      const before = new Map((previous?.players || []).map(p => [p.token, p]));
      for (const player of room.players) {
        const old = before.get(player.token);
        const data = playerData(player);
        if (!old || playerData(old) !== data) sql('INSERT INTO live_players VALUES(?,?,?) ON CONFLICT(pin,token) DO UPDATE SET data=excluded.data').run(room.pin, player.token, data);
        if (player.answer && (previous?.index !== room.index || !old?.answer || JSON.stringify(old.answer) !== JSON.stringify(player.answer))) {
          const a = player.answer;
          sql('INSERT INTO live_answers VALUES(?,?,?,?,?,?) ON CONFLICT(pin,token,question) DO UPDATE SET points=excluded.points').run(room.pin, player.token, room.index, a.option, a.at, a.points || 0);
        }
      }
      if (!outerTransaction) db.exec('COMMIT');
      cache.set(room.pin, room);
    } catch (error) { if (!outerTransaction) db.exec('ROLLBACK'); throw error; }
  }
  let pending = [], flushTimer;
  function flush() {
    clearTimeout(flushTimer); flushTimer = null;
    const batch = pending; pending = [];
    if (!batch.length) return;
    const original = new Map(), outcomes = [];
    try {
      db.exec('BEGIN IMMEDIATE');
      for (const entry of batch) {
        let previous;
        try {
          previous = loadRoom(entry.pin);
          if (!original.has(entry.pin)) original.set(entry.pin, previous);
          const canRead = entry.readOnly && previous && !(previous.phase === 'question' &&
            (entry.receivedAt >= previous.deadline || previous.players.every(p => p.answer)));
          const room = canRead ? previous : previous && structuredClone(previous);
          const result = entry.operation(room, entry.receivedAt);
          if (result.changed) {
            if (canRead) throw new Error('Read-only room operation attempted a mutation');
            room.rev = previous.rev + 1;
            db.exec('SAVEPOINT room_operation');
            try { persist(room, previous, true); db.exec('RELEASE room_operation'); }
            catch (error) {
              db.exec('ROLLBACK TO room_operation'); db.exec('RELEASE room_operation');
              cache.set(entry.pin, previous); throw error;
            }
          }
          outcomes.push({ entry, value: { room, now: result.now } });
        } catch (error) { outcomes.push({ entry, error }); }
      }
      // Acknowledge only after FULL-synchronous durable commit. A short batch
      // shares one disk sync across a simultaneous burst, preserving FIFO order.
      db.exec('COMMIT');
      for (const { entry, value, error } of outcomes) error ? entry.reject(error) : entry.resolve(value);
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      for (const [pin, room] of original) room ? cache.set(pin, room) : cache.delete(pin);
      for (const entry of batch) entry.reject(error);
    }
  }
  const store = {
    ...base,
    room(pin) { const room = loadRoom(pin); return room && structuredClone(room); },
    createRoom(room) {
      if (loadRoom(room.pin)) return false;
      persist(structuredClone(room), null);
      return true;
    },
    saveRoom(room, revision) {
      const previous = loadRoom(room.pin);
      if (!previous || previous.rev !== revision || previous.expires !== room.expires) return false;
      persist(structuredClone(room), previous);
      return true;
    },
    mutateRoom(pin, operation, readOnly = false) {
      return new Promise((resolve, reject) => {
        pending.push({ pin, operation, readOnly, receivedAt: Date.now(), resolve, reject });
        if (!flushTimer) flushTimer = setTimeout(flush, 4);
      });
    },
    async cleanRooms(now) {
      for (const row of sql('SELECT pin FROM live_rooms WHERE expires<=?').all(now)) cache.delete(row.pin);
      sql('DELETE FROM live_rooms WHERE expires<=?').run(now);
      await base.cleanRooms(now);
    },
    account(id) {
      return sql('SELECT id,name FROM host_accounts WHERE id=?').get(id);
    },
    provisionAccount(identity, name) {
      return sql(`INSERT INTO host_accounts VALUES(?,?,?) ON CONFLICT(identity)
        DO UPDATE SET name=excluded.name RETURNING id,name`).get(randomUUID(), identity, name);
    },
    startLogin(id, nonce, verifier, expires) {
      sql('DELETE FROM login_transactions WHERE expires<=?').run(Date.now());
      sql('INSERT INTO login_transactions VALUES(?,?,?,?)').run(id, nonce, verifier, expires);
    },
    consumeLogin(id, now) {
      return sql('DELETE FROM login_transactions WHERE id=? AND expires>? RETURNING nonce,verifier').get(id, now);
    },
    session(id, now) {
      return sql(`SELECT a.id,a.name FROM host_sessions s JOIN host_accounts a ON a.id=s.account_id
        WHERE s.id=? AND s.expires>?`).get(id, now);
    },
    startSession(id, accountId, expires, previousId) {
      sql('DELETE FROM host_sessions WHERE expires<=? OR id=?').run(Date.now(), previousId);
      sql('INSERT INTO host_sessions VALUES(?,?,?)').run(id, accountId, expires);
    },
    endSession(id) {
      sql('DELETE FROM host_sessions WHERE id=?').run(id);
    },
    listShares(owner, id) {
      return sql(`SELECT a.id,a.name FROM quiz_shares s JOIN host_accounts a ON a.id=s.recipient
        WHERE s.owner=? AND s.quiz_id=? ORDER BY a.name, a.id`).all(owner, id);
    },
    shareQuiz(owner, id, recipient) {
      return sql(`INSERT INTO quiz_shares SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM quizzes WHERE owner=? AND id=?)
        ON CONFLICT DO NOTHING`).run(owner, id, recipient, owner, id).changes;
    },
    unshareQuiz(owner, id, recipient) {
      sql('DELETE FROM quiz_shares WHERE owner=? AND quiz_id=? AND recipient=?').run(owner, id, recipient);
    },
    sharedQuizzes(recipient) {
      return sql(`SELECT q.data,a.id AS source FROM quiz_shares s JOIN quizzes q ON q.owner=s.owner AND q.id=s.quiz_id
        JOIN host_accounts a ON s.owner='account:' || a.id
        WHERE s.recipient=? ORDER BY q.updated DESC`).all(recipient).map(row => ({ ...JSON.parse(row.data), source: row.source }));
    },
    sharedQuiz(recipient, id, source) {
      const row = sql(`SELECT q.data FROM quiz_shares s JOIN quizzes q ON q.owner=s.owner AND q.id=s.quiz_id
        JOIN host_accounts a ON s.owner='account:' || a.id
        WHERE s.recipient=? AND s.quiz_id=? AND a.id=?`).get(recipient, id, source);
      return row && JSON.parse(row.data);
    },
    async backup(path) { return backup(db, path); },
    close() { flush(); db.close(); },
    checkpoint() { db.exec('PRAGMA wal_checkpoint(PASSIVE)'); },
    integrity() { return db.prepare('PRAGMA quick_check').get().quick_check; },
  };
  return store;
}
