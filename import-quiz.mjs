import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ID, quizData } from './game.mjs';
import { openStore } from './sqlite-store.mjs';

const [recipient, file] = process.argv.slice(2);
try {
  if (!ID.test(recipient || '') || !file) throw new Error('Usage: node import-quiz.mjs <host share ID> <quiz.json>');
  const data = resolve(process.env.QUIZ_DATA_DIRECTORY || './data');
  const db = resolve(data, 'quiz.sqlite');
  if (!existsSync(db)) throw new Error('Start Quizrunde and sign in with the destination account before importing.');
  const input = JSON.parse(readFileSync(file, 'utf8'));
  const quiz = { ...quizData(input, { theme: process.env.QUIZ_DEFAULT_THEME }), id: ID.test(input.id) ? input.id : randomUUID(), updated: Date.now() };
  const assets = [quiz.logo, quiz.image, ...quiz.questions.map(question => question.image)];
  for (const asset of assets) {
    if (!asset?.startsWith('/media/')) continue;
    const path = resolve(data, 'media', asset.slice(7));
    if (!existsSync(path) || !existsSync(path + '.json')) throw new Error('Missing media file: ' + asset);
  }
  const store = openStore(db);
  try {
    if (!store.account(recipient)) throw new Error('Host account not found.');
    if (!await store.createQuiz('account:' + recipient, quiz)) throw new Error('Quiz ID already exists or the host library is full.');
    console.log('Imported quiz ' + quiz.id);
  } finally { store.close(); }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
