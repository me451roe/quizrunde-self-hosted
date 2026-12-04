export function d1Store(binding) {
  const db = typeof binding.withSession === 'function' ? binding.withSession('first-primary') : binding;
  const query = (sql, ...params) => db.prepare(sql).bind(...params);
  const change = async (sql, ...params) => (await query(sql, ...params).run()).meta.changes > 0;
  const read = async (sql, ...params) => {
    const row = await query(sql, ...params).first();
    return row ? JSON.parse(row.data) : null;
  };
  return {
    authGet(kind, key) { return read('SELECT data FROM auth_records WHERE kind = ? AND key = ?', kind, key); },
    authCreate(kind, key, value) { return change('INSERT OR IGNORE INTO auth_records VALUES (?, ?, ?)', kind, key, JSON.stringify(value)); },
    authPut(kind, key, value) { return change('INSERT INTO auth_records VALUES (?, ?, ?) ON CONFLICT(kind, key) DO UPDATE SET data = excluded.data', kind, key, JSON.stringify(value)); },
    authDelete(kind, key) { return change('DELETE FROM auth_records WHERE kind = ? AND key = ?', kind, key); },
    async authList(kind) {
      const { results } = await query('SELECT key, data FROM auth_records WHERE kind = ?', kind).all();
      return results.map(row => ({ ...JSON.parse(row.data), key: row.key }));
    },
    async listQuizzes(owner) {
      const { results } = await query('SELECT data FROM quizzes WHERE owner = ? ORDER BY updated DESC', owner).all();
      return results.map(row => JSON.parse(row.data));
    },
    quiz(owner, id) {
      return read('SELECT data FROM quizzes WHERE owner = ? AND id = ?', owner, id);
    },
    createQuiz(owner, quiz) {
      return change('INSERT OR IGNORE INTO quizzes SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM quizzes WHERE owner = ?) < 200', owner, quiz.id, JSON.stringify(quiz), quiz.updated, owner);
    },
    updateQuiz(owner, quiz, expected) {
      return change('UPDATE quizzes SET data = ?, updated = ? WHERE owner = ? AND id = ? AND updated = ?',
        JSON.stringify(quiz), quiz.updated, owner, quiz.id, expected);
    },
    deleteQuiz(owner, id) {
      return change('DELETE FROM quizzes WHERE owner = ? AND id = ?', owner, id);
    },
    async rate(key, limit, period) {
      const start = Math.floor(Date.now() / period) * period;
      const entry = await query('INSERT INTO rate_limits (key, window, hits, expires) VALUES (?, ?, 1, ?) ON CONFLICT(key, window) DO UPDATE SET hits = hits + 1 RETURNING hits', key, start, start + period).first();
      return entry.hits <= limit;
    },
    room(pin) {
      return read('SELECT data FROM rooms WHERE pin = ?', pin);
    },
    createRoom(room) {
      return change('INSERT OR IGNORE INTO rooms VALUES (?, ?, ?, ?)', room.pin, room.rev, room.expires, JSON.stringify(room));
    },
    saveRoom(room, revision) {
      return change('UPDATE rooms SET rev = ?, data = ? WHERE pin = ? AND rev = ? AND expires = ?',
        room.rev, JSON.stringify(room), room.pin, revision, room.expires);
    },
    async cleanRooms(now) {
      await db.batch([query('DELETE FROM rooms WHERE expires <= ?', now), query('DELETE FROM rate_limits WHERE expires <= ?', now), query("DELETE FROM auth_records WHERE kind = 'token' AND json_extract(data, '$.expires') <= ?", now)]);
      return true;
    },
  };
}
