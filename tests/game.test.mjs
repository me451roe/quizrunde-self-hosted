import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { handleAPI } from '../game.mjs';

globalThis.crypto ??= webcrypto;
const host = '1'.repeat(48);
const other = '2'.repeat(48);
const sample = { title: 'Test quiz', language: 'en', questions: [
  { text: '2 + 2?', type: 'choice', options: ['4', '5'], correct: 0, seconds: 60 },
  { text: 'The Earth is flat.', type: 'boolean', options: ['True', 'False'], correct: 1, seconds: 5 },
] };
function memoryStore() {
  const rooms = new Map(), quizzes = new Map(), limits = new Map();
  return {
    rooms,
    room: async pin => structuredClone(rooms.get(pin)),
    async createRoom(room) { if (rooms.has(room.pin)) return false; rooms.set(room.pin, structuredClone(room)); return true; },
    async saveRoom(room, rev) { await new Promise(resolve => setTimeout(resolve, 0)); if (rooms.get(room.pin)?.rev !== rev) return false; rooms.set(room.pin, structuredClone(room)); return true; },
    cleanRooms: async () => {},
    quiz: async (owner, id) => structuredClone(quizzes.get(owner + '/' + id)),
    listQuizzes: async owner => [...quizzes].filter(([key]) => key.startsWith(owner + '/')).map(([, value]) => structuredClone(value)),
    async createQuiz(owner, quiz) { const key = owner + '/' + quiz.id; if (quizzes.has(key)) return false; quizzes.set(key, structuredClone(quiz)); return true; },
    async updateQuiz(owner, quiz, expected) { const key = owner + '/' + quiz.id; if (quizzes.get(key)?.updated !== expected) return false; quizzes.set(key, structuredClone(quiz)); return true; },
    async deleteQuiz(owner, id) { return quizzes.delete(owner + '/' + id); },
    async rate(key, limit) { const n = (limits.get(key) || 0) + 1; limits.set(key, n); return n <= limit; },
  };
}
async function api(store, path, token = host, body, context = {}, method) {
  context = { userId: token === host ? 'account-a' : token === other ? 'account-b' : null, role: 'host', ...context };
  const response = await handleAPI(new Request('https://quiz.test/api' + path, {
    method: method || (body === undefined ? 'GET' : 'POST'), headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json', 'accept-language': 'en' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), store, context);
  return { status: response.status, data: await response.json() };
}
async function lobby(store, count = 2) {
  const created = await api(store, '/rooms', host, { ...sample, theme: 'christmas' });
  assert.equal(created.status, 201);
  const path = '/rooms/' + created.data.pin + '/';
  const players = Array.from({ length: count }, (_, i) => (i + 10).toString(16).padStart(48, '0'));
  const results = await Promise.all(players.map((token, i) => api(store, path + 'join', token, { name: 'Player ' + i, avatar: i % 2 ? 'penguin' : 'reindeer' })));
  results.forEach(result => assert.equal(result.status, 200));
  return { path, players, pin: created.data.pin };
}

test('all answers advance directly to scores, including concurrent final submissions and retries', async () => {
  const store = memoryStore();
  const { path, players, pin } = await lobby(store, 150);
  await api(store, path + 'action', host, { phase: 'lobby', index: -1 });
  const before = await api(store, path + 'player', players[0]);
  assert.equal(before.data.correct, undefined);
  assert.equal(before.data.question.correct, undefined);
  const answers = await Promise.all(players.map((token, i) => api(store, path + 'answer', token, { index: 0, option: i % 2 })));
  answers.forEach(answer => assert.equal(answer.status, 200));
  const result = (await api(store, path + 'host')).data;
  assert.equal(result.phase, 'scoreboard'); assert.equal(result.theme, 'christmas');
  assert.equal(result.ranking.length, 150);
  assert.deepEqual(result.counts, [75, 75]);
  assert.ok(Date.now() < store.rooms.get(pin).deadline);
  assert.equal(result.ranking.filter(player => player.score > 0).length, 75);
  assert.ok(result.ranking.every(player => player.score <= 1000));
  const duplicate = (await api(store, path + 'answer', players[0], { index: 0, option: 1 })).data;
  assert.equal(duplicate.me.selected, 0);
  const unchanged = (await api(store, path + 'host')).data;
  assert.deepEqual(unchanged.ranking, result.ranking);
  await api(store, path + 'action', host, { phase: 'question', index: 0 });
  assert.equal((await api(store, path + 'host')).data.phase, 'scoreboard');
});

test('timer, stale answers, avatar persistence, old players and podium state', async () => {
  const store = memoryStore(); const { path, players, pin } = await lobby(store);
  delete store.rooms.get(pin).players[0].avatar;
  await api(store, path + 'action', host, { phase: 'lobby', index: -1 });
  await api(store, path + 'answer', players[0], { index: 0, option: 0 });
  store.rooms.get(pin).deadline = Date.now() - 1;
  const scored = (await api(store, path + 'player', players[1])).data;
  assert.equal(scored.phase, 'scoreboard'); assert.equal(scored.me.points, 0); assert.equal(scored.me.avatar, 'penguin');
  assert.equal((await api(store, path + 'player', players[0])).data.me.avatar, 'star');
  await api(store, path + 'action', host, { phase: 'scoreboard', index: 0 });
  assert.equal((await api(store, path + 'answer', players[0], { index: 0, option: 0 })).status, 409);
  assert.equal((await api(store, path + 'host')).data.index, 1);
  await api(store, path + 'action', host, { phase: 'question', index: 1 });
  await api(store, path + 'action', host, { phase: 'scoreboard', index: 1 });
  assert.equal((await api(store, path + 'host')).data.phase, 'finished');
});

test('owner authorization, name conflicts, invalid avatars and cross-origin writes', async () => {
  const store = memoryStore(); const { path, players } = await lobby(store);
  assert.equal((await api(store, path + 'host', other)).status, 403);
  assert.equal((await api(store, path + 'action', other, { phase: 'lobby', index: -1 })).status, 403);
  assert.equal((await api(store, path + 'join', other, { name: 'player 0', avatar: 'fox' })).status, 409);
  assert.equal((await api(store, path + 'join', other, { name: 'Guest', avatar: '<img>' })).status, 400);
  assert.equal((await api(store, path + 'player', other)).status, 403);
  assert.equal((await api(store, path + 'join', players[0], { name: 'New name' })).data.me.name, 'Player 0');
  const response = await handleAPI(new Request('https://quiz.test/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://other.example' }, body: JSON.stringify(sample) }), store, { userId: 'account-a', provider: 'browser' });
  assert.equal(response.status, 403);
});

test('idempotent quiz creation and optimistic editing within the owner library', async () => {
  const store = memoryStore(); const request_id = crypto.randomUUID();
  const [first, repeated] = await Promise.all([api(store, '/quizzes', host, { ...sample, request_id }), api(store, '/quizzes', host, { ...sample, request_id })]);
  assert.equal(first.data.quiz.id, repeated.data.quiz.id);
  assert.equal((await api(store, '/quizzes')).data.quizzes.length, 1);
  assert.equal((await api(store, '/quizzes', other)).data.quizzes.length, 0);
  const revision = first.data.quiz.updated;
  const edit = await api(store, '/quizzes/' + request_id, host, { ...sample, title: 'Edited', expected_updated: revision }, {}, 'PUT');
  assert.equal(edit.status, 200);
  assert.equal((await api(store, '/quizzes/' + request_id, host, { ...sample, expected_updated: revision }, {}, 'PUT')).status, 409);
  assert.equal((await api(store, '/quizzes', host, { ...sample, title: 'Other content', request_id })).status, 409);
  const deleted = await handleAPI(new Request('https://quiz.test/api/quizzes/' + request_id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + host } }), store, { userId: 'account-a', role: 'host' });
  assert.equal(deleted.status, 200);
});

test('server enforces creation limits and English validation messages', async () => {
  const store = memoryStore();
  for (let i = 0; i < 30; i++) assert.equal((await api(store, '/rooms', host, sample)).status, 201);
  const throttled = await api(store, '/rooms', host, sample);
  assert.equal(throttled.status, 429); assert.match(throttled.data.error, /Too many requests/);
  assert.equal((await api(store, '/quizzes', host, { title: 'Missing questions' })).status, 400);
});

test('a live room retains its chosen design', async () => {
  const store = memoryStore();
  for (const theme of ['standard', 'christmas', 'summer']) {
    const created = await api(store, '/rooms', host, { ...sample, theme, logo: 'quizrunde' });
    assert.equal(created.data.theme, theme);
    assert.equal(created.data.logo, 'quizrunde');
    const resumed = await api(store, '/rooms/' + created.data.pin + '/host');
    assert.equal(resumed.data.theme, theme);
    assert.equal(resumed.data.logo, 'quizrunde');
  }
  assert.equal((await api(store, '/rooms', host, { ...sample, theme: 'unknown' })).status, 400);
});
