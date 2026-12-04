import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../sqlite-store.mjs';
import { handleAPI } from '../game.mjs';

const host = 'a'.repeat(48);
const quiz = { id: '12345678-1234-1234-1234-123456789012', title: 'SQLite test', language: 'en', updated: 1,
  questions: [{ text: '2+2?', options: ['4', '5'], type: 'choice', correct: 0, seconds: 5 }] };
async function api(store, path, token, body, method) {
  const response = await handleAPI(new Request('https://quiz.test/api' + path, {
    method: method || (body ? 'POST' : 'GET'), headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), store, { userId: token === host ? 'host-a' : null });
  return { status: response.status, data: await response.json() };
}

test('real persistent store: 150 concurrent joins/answers, owner library, duplicate protection and process restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'quiz-production-'));
  const file = join(dir, 'quiz.sqlite');
  let store = openStore(file);
  try {
    const saved = await api(store, '/quizzes', host, { ...quiz, request_id: quiz.id });
    assert.equal(saved.status, 201);
    assert.equal((await api(store, '/quizzes', host)).data.quizzes[0].title, quiz.title);
    const created = await api(store, '/rooms', host, { id: quiz.id });
    assert.equal(created.status, 201);
    const path = '/rooms/' + created.data.pin;
    const tokens = Array.from({ length: 150 }, (_, i) => i.toString(16).padStart(48, '0'));
    for (const result of await Promise.all(tokens.map((token, i) => api(store, path + '/join', token, { name: 'Player ' + i })))) assert.equal(result.status, 200);
    assert.equal((await api(store, path + '/join', 'f'.repeat(48), { name: 'Player 151' })).status, 409);
    assert.equal((await api(store, path + '/host', tokens[0])).status, 401);
    assert.equal((await api(store, path + '/action', host, { phase: 'lobby', index: -1 })).data.phase, 'question');
    for (const result of await Promise.all(tokens.map((token, i) => api(store, path + '/answer', token, { index: 0, option: i % 2 })))) assert.equal(result.status, 200);
    const ranked = await api(store, path + '/host', host);
    assert.equal(ranked.data.phase, 'scoreboard');
    assert.deepEqual(ranked.data.counts, [75, 75]);
    assert.equal(ranked.data.ranking.length, 150);
    const expected = ranked.data.ranking;
    for (const result of await Promise.all(tokens.slice(0, 10).map(token => api(store, path + '/answer', token, { index: 0, option: 1 })))) assert.equal(result.status, 200);
    assert.deepEqual((await api(store, path + '/host', host)).data.ranking, expected);
    assert.equal(store.integrity(), 'ok');
    const snapshot = join(dir, 'snapshot.sqlite');
    await store.backup(snapshot);
    const restored = openStore(snapshot);
    try { assert.deepEqual((await api(restored, path + '/host', host)).data.ranking, expected); }
    finally { restored.close(); }
    store.close(); store = openStore(file);
    assert.equal((await store.quiz('account:host-a', quiz.id)).title, quiz.title);
    assert.deepEqual((await api(store, path + '/host', host)).data.ranking, expected);
    assert.deepEqual((await api(store, path + '/host', host)).data.counts, [75, 75]);
    const rejoin = await api(store, path + '/join', tokens[0], { name: 'Ignored' });
    assert.equal(rejoin.data.me.name, 'Player 0');
    assert.equal(rejoin.data.me.score, expected.find(p => p.name === 'Player 0').score);
    assert.equal((await api(store, path + '/action', host, { phase: 'scoreboard', index: 0 })).data.phase, 'finished');
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('failed room mutations are rolled back and genuine late answers remain rejected', async () => {
  const store = openStore(':memory:');
  try {
    const created = await api(store, '/rooms', host, { title: quiz.title, language: quiz.language, questions: quiz.questions });
    assert.equal(created.status, 201);
    const path = '/rooms/' + created.data.pin;
    const token = 'b'.repeat(48);
    await api(store, path + '/join', token, { name: 'Player' });
    await assert.rejects(store.mutateRoom(created.data.pin, room => { room.players[0].score = 999; throw new Error('Injected failure'); }), /Injected failure/);
    assert.equal(store.room(created.data.pin).players[0].score, 0);
    await api(store, path + '/action', host, { phase: 'lobby', index: -1 });
    await store.mutateRoom(created.data.pin, room => { room.deadline = Date.now() - 10; return { changed: true, now: Date.now() }; });
    assert.equal((await api(store, path + '/answer', token, { index: 0, option: 0 })).status, 409);
    const state = await api(store, path + '/host', host);
    assert.equal(state.data.phase, 'scoreboard');
    assert.equal(state.data.ranking[0].score, 0);
  } finally { store.close(); }
});


