import { requireHost, sameOriginWrite, AccessError } from './auth.mjs';
import { isTemplate } from './public/edition.js';
import { avatarIds as AVATARS } from './public/avatars.js';
const DAY = 24 * 60 * 60 * 1000;
const PIN = /^\d{6}$/;
const KEY = /^[a-f0-9]{48}$/;
export const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const DURATIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const MAX_PLAYERS = 150;
const CODE_SPACE = 1_000_000;

class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireRule(condition, status, message) {
  if (!condition) throw new GameError(status, message);
}

function checkedText(value, limit, message) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  requireRule(cleaned.length > 0 && cleaned.length <= limit, 400, message);
  return cleaned;
}

function checkedImage(value) {
  if (value === undefined || value === null || value === '') return null;
  requireRule(typeof value === 'string' && /^\/media\/[a-f0-9]{64}$/.test(value), 400, 'Choose an uploaded image.');
  return value;
}
export function quizData(input, defaults = {}) {
  const title = checkedText(input?.title, 80, 'Gib einen Quiztitel mit maximal 80 Zeichen ein.');
  requireRule(Array.isArray(input.questions) && input.questions.length >= 1 && input.questions.length <= 40,
    400, 'Ein Quiz braucht 1 bis 40 Fragen.');
  const questions = input.questions.map((question, index) => {
    const prefix = 'Frage ' + (index + 1) + ' · ';
    const text = checkedText(question?.text, 200, prefix + 'Gib eine Frage mit maximal 200 Zeichen ein.');
    const type = question.type === 'boolean' ? 'boolean' : 'choice';
    const options = type === 'boolean' ? (input.language === 'en' ? ['True', 'False'] : ['Wahr', 'Falsch']) : question.options;
    requireRule(Array.isArray(options) && options.length >= 2 && options.length <= 4,
      400, prefix + 'Du brauchst 2 bis 4 Antworten.');
    const labels = options.map(value => checkedText(value, 110, prefix + 'Fülle alle Antwortfelder aus.'));
    requireRule(new Set(labels.map(normalizeName)).size === labels.length,
      400, prefix + 'Die Antworten müssen sich unterscheiden.');
    requireRule(Number.isInteger(question.correct) && question.correct >= 0 && question.correct < labels.length,
      400, prefix + 'Markiere die richtige Antwort.');
    requireRule(DURATIONS.includes(question.seconds), 400, prefix + 'Wähle eine gültige Antwortzeit.');
    return { text, type, options: labels, correct: question.correct, seconds: question.seconds, image: checkedImage(question.image) };
  });
  const theme = input.theme ?? defaults.theme ?? 'standard';
  const logo = input.logo === undefined ? defaults.logo ?? null : input.logo;
  requireRule(isTemplate(theme), 400, 'Unknown design template.');
  return { title, questions, image: checkedImage(input.image), language: input.language === 'en' ? 'en' : 'de',
    theme, logo: ['quizrunde', 'none'].includes(logo) ? logo : checkedImage(logo) };
}

function normalizeName(value) {
  return value.normalize('NFKC').toLocaleLowerCase('de').trim().replace(/\s+/gu, ' ');
}

function openQuestion(room, index, now) {
  room.index = index;
  room.phase = 'question';
  room.started = now;
  room.deadline = now + room.quiz.questions[index].seconds * 1000;
  for (const player of room.players) player.answer = null;
}

function reveal(room) {
  const before = standings(room.players);
  for (const player of room.players) {
    player.previousScore = player.score;
    player.previousRank = before.find(item => item.name === player.name).rank;
  }
  const question = room.quiz.questions[room.index];
  for (const player of room.players) {
    const answer = player.answer;
    if (!answer || answer.option !== question.correct) continue;
    const fraction = Math.max(0, answer.at - room.started) / (question.seconds * 1000);
    answer.points = Math.round(1000 - 500 * Math.min(fraction, 1));
    player.score += answer.points;
    player.correct += 1;
  }
  room.phase = 'scoreboard';
}

function standings(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.order - b.order);
  return sorted.map((player, index) => ({
    id: player.id || 'player-' + player.order, name: player.name, avatar: player.avatar || 'star',
    score: player.score, correct: player.correct, rank: index + 1,
    previousRank: player.previousRank || index + 1, previousScore: player.previousScore ?? player.score
  }));
}

function view(room, role, token, now) {
  const host = role === 'host';
  const player = host ? null : room.players.find(item => item.token === token);
  const rankings = standings(room.players);
  const question = room.quiz.questions[room.index];
  const inQuestion = room.phase === 'question';
  const inReveal = room.phase === 'reveal';
  const scored = ['reveal', 'scoreboard', 'finished'].includes(room.phase);
  const showingRanks = room.phase === 'scoreboard' || room.phase === 'finished';
  const mine = player && rankings.find(item => item.name === player.name);
  return {
    pin: room.pin, rev: room.rev, title: room.quiz.title, image: room.quiz.image || null, phase: room.phase,
    theme: room.quiz.theme || (room.theme === 'christmas' ? 'christmas' : 'standard'), logo: room.quiz.logo || null, language: room.quiz.language || 'de',
    index: room.index, total: room.quiz.questions.length, players: room.players.length, now,
    ...(host && room.phase === 'lobby' ? { names: room.players.map(item => item.name), roster: room.players.map(item => ({ name: item.name, avatar: item.avatar || 'star' })) } : {}),
    ...(host && inQuestion ? { received: room.players.filter(item => item.answer).length } : {}),
    ...(inQuestion ? { started: room.started, deadline: room.deadline } : {}),
    ...(inQuestion || inReveal || room.phase === 'scoreboard' ? {
      question: { text: question.text, image: question.image || null, type: question.type, options: question.options, seconds: question.seconds },
    } : {}),
    ...(scored && question ? { correct: question.correct } : {}),
    ...((inReveal || room.phase === 'scoreboard') && host ? {
      counts: question.options.map((_, option) => room.players.filter(item => item.answer?.option === option).length),
    } : {}),
    ...(showingRanks ? { ranking: rankings.slice(0, host ? MAX_PLAYERS : 5) } : {}),
    ...(player ? {
      me: { ...mine, selected: player.answer?.option ?? null, ...(scored ? { points: player.answer?.points ?? 0 } : {}) },
    } : {}),
  };
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

export async function readJSON(request) {
  const limit = 262_144;
  requireRule(!request.headers.get('content-length') || Number(request.headers.get('content-length')) <= limit,
    413, 'Die Anfrage ist zu groß.');
  requireRule(request.body, 400, 'Die Anfrage ist leer.');
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new GameError(413, 'Die Anfrage ist zu groß.');
    }
    chunks.push(value);
  }
  const decoder = new TextDecoder();
  const text = chunks.map(chunk => decoder.decode(chunk, { stream: true })).join('') + decoder.decode();
  try {
    return JSON.parse(text);
  } catch {
    throw new GameError(400, 'Ungültige Anfrage.');
  }
}

function verifyRole(room, role, token, owner) {
  if (role === 'host') requireRule(room.owner === owner, 403, 'Diese Runde gehört einem anderen Host.');
  else requireRule(room.players.some(player => player.token === token), 403, 'Dein Platz in dieser Runde wurde nicht gefunden.');
}

async function updateRoom(store, pin, operation, readOnly = false) {
  if (store.mutateRoom) return store.mutateRoom(pin, (room, now) => {
    requireRule(room && room.expires > now, 404, 'Zu dieser PIN gibt es keine aktive Runde.');
    const expired = room.phase === 'question' && (now >= room.deadline || (room.players.length > 0 && room.players.every(player => player.answer)));
    if (expired) reveal(room);
    const changed = operation(room, now);
    if (room.phase === 'question' && room.players.length > 0 && room.players.every(player => player.answer)) reveal(room);
    return { changed: changed || expired, now };
  }, readOnly);
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const room = await store.room(pin);
    const now = Date.now();
    requireRule(room && room.expires > now, 404, 'Zu dieser PIN gibt es keine aktive Runde.');
    const revision = room.rev;
    const expired = room.phase === 'question' && (now >= room.deadline || (room.players.length > 0 && room.players.every(player => player.answer)));
    if (expired) reveal(room);
    const changed = operation(room, now);
    if (room.phase === 'question' && room.players.length > 0 && room.players.every(player => player.answer)) reveal(room);
    if (!changed && !expired) return { room, now };
    // Compare-and-swap makes timer, answer and host actions safe across worker isolates.
    room.rev = revision + 1;
    if (await store.saveRoom(room, revision)) return { room, now };
    await new Promise(resolve => setTimeout(resolve, 10 + Math.random() * Math.min(200, 20 + attempt * 5)));
  }
  throw new GameError(503, 'Die Runde ist gerade ausgelastet. Versuch es erneut.');
}

function randomPin() {
  const max = Math.floor(2 ** 32 / CODE_SPACE) * CODE_SPACE;
  const random = new Uint32Array(1);
  do { crypto.getRandomValues(random); } while (random[0] >= max);
  return String(random[0] % CODE_SPACE).padStart(6, '0');
}

async function route(request, store, context = {}) {
  const path = new URL(request.url).pathname;
  const method = request.method;
  const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{48})$/i)?.[1];
  const owner = context.userId ? 'account:' + context.userId : null;
  if (!['GET', 'HEAD'].includes(method)) {
    if (context.provider === 'browser') sameOriginWrite(request);
    if (['POST', 'PUT', 'PATCH'].includes(method)) requireRule(request.headers.get('content-type')?.split(';')[0] === 'application/json', 415, 'JSON erforderlich.');
  }
  if (path.startsWith('/api/quizzes') || path === '/api/rooms' || /\/(host|action)$/.test(path)) {
    requireHost(context, method === 'GET' ? 'quiz:read' : 'quiz:write');
  }
  const quota = async (bucket, limit, period, who = owner) => {
    requireRule(await store.rate(bucket + ':' + who, limit, period), 429, 'Zu viele Anfragen. Bitte versuche es später erneut.');
  };
  async function checkLogo(quiz, previous) {
    if (!quiz.logo?.startsWith('/media/') || quiz.logo === previous?.logo) return;
    const record = await store.authGet('media', quiz.logo.slice(7));
    requireRule(record?.subject === context.userId, 403, 'Choose a logo uploaded by this account.');
  }
  if (path === '/api/quizzes') {
    if (method === 'GET') {
      const quizzes = await store.listQuizzes(owner);
      if (context.provider === 'browser') {
        const shared = store.sharedQuizzes(context.userId).map(({ id, source, title, language, updated, theme, logo, questions }) =>
          ({ id, source, title, language, updated, theme, logo, questionCount: questions.length }));
        return json({ quizzes, shared });
      }
      return json({ quizzes });
    }
    if (method === 'POST') {
      const input = await readJSON(request);
      await quota('quiz-write', 120, 3_600_000);
      if (context.clientIP) await quota('quiz-ip', 200, 3_600_000, context.clientIP);
      const id = input?.request_id || crypto.randomUUID();
      requireRule(ID.test(id), 400, 'Ungültige Anfrage-ID.');
      const data = quizData(input, { theme: context.defaultTheme });
      await checkLogo(data);
      const existing = await store.quiz(owner, id);
      if (existing) {
        requireRule(JSON.stringify(quizData(existing)) === JSON.stringify(data), 409, 'Diese Anfrage-ID wurde bereits für andere Inhalte verwendet.');
        return json({ quiz: existing });
      }
      requireRule((await store.listQuizzes(owner)).length < 200, 409, 'Die Bibliothek enthält bereits 200 Quizze.');
      const quiz = { ...data, id, updated: Date.now() };
      if (!await store.createQuiz(owner, quiz)) {
        const concurrent = await store.quiz(owner, id);
        requireRule(concurrent, 409, 'Die Bibliothek enthält bereits 200 Quizze.');
        requireRule(JSON.stringify(quizData(concurrent)) === JSON.stringify(data), 409, 'Diese Anfrage-ID wurde bereits für andere Inhalte verwendet.');
        return json({ quiz: concurrent });
      }
      return json({ quiz }, 201);
    }
  }
  const quizPath = path.match(/^\/api\/quizzes\/([^/]+)$/);
  if (quizPath && ID.test(quizPath[1])) {
    const id = quizPath[1];
    const existingQuiz = await store.quiz(owner, id);
    if (method === 'GET') {
      const quiz = existingQuiz;
      requireRule(quiz, 404, 'Dieses Quiz wurde nicht gefunden.');
      return json({ quiz });
    }
    if (method === 'PUT') {
      const input = await readJSON(request);
      const current = existingQuiz;
      requireRule(input && typeof input === 'object', 400, 'Ungültige Anfrage.');
      requireRule(current, 404, 'Dieses Quiz wurde nicht gefunden.');
      requireRule(input.expected_updated === current.updated, 409, 'Dieses Quiz wurde inzwischen geändert. Lade es erneut.');
      await quota('quiz-write', 120, 3_600_000);
      if (context.clientIP) await quota('quiz-ip', 200, 3_600_000, context.clientIP);
      const quiz = { ...quizData(input, current), id, updated: Math.max(Date.now(), current.updated + 1) };
      await checkLogo(quiz, current);
      const saved = await store.updateQuiz(owner, quiz, current.updated);
      requireRule(saved, 409, 'Dieses Quiz wurde inzwischen geändert. Lade es erneut.');
      return json({ quiz });
    }
    if (method === 'DELETE') {
      requireRule(existingQuiz && await store.deleteQuiz(owner, id), 404, 'Dieses Quiz wurde nicht gefunden.');
      return json({ ok: true });
    }
  }

  if (path === '/api/rooms' && method === 'POST') {
    const input = await readJSON(request);
    let quiz;
    if (typeof input?.id === 'string' && ID.test(input.id)) {
      requireRule(input.source === undefined || ID.test(input.source), 400, 'Invalid source account.');
      quiz = input.source && context.provider === 'browser'
        ? store.sharedQuiz(context.userId, input.id, input.source)
        : await store.quiz(owner, input.id);
    } else {
      quiz = quizData(input, { theme: context.defaultTheme });
      await checkLogo(quiz);
    }
    requireRule(quiz, 404, 'Dieses Quiz wurde nicht gefunden.');
    await quota('rooms', 30, 3_600_000);
    if (context.clientIP) await quota('rooms-ip', 80, 3_600_000, context.clientIP);
    const now = Date.now();
    await store.cleanRooms(now);
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const room = {
        pin: randomPin(), owner, rev: 0, expires: now + DAY, quiz,
        phase: 'lobby', index: -1, players: [],
      };
      if (await store.createRoom(room)) return json(view(room, 'host', token, now), 201);
    }
    throw new GameError(503, 'Es konnte keine PIN vergeben werden. Versuch es erneut.');
  }

  const match = path.match(/^\/api\/rooms\/([^/]+)\/(host|player|join|answer|action)$/);
  requireRule(match && PIN.test(match[1]), 404, 'Diese Runde oder Aktion gibt es nicht.');
  const [, pin, action] = match;
  if (method === 'GET' && (action === 'host' || action === 'player')) {
    const { room, now } = await updateRoom(store, pin, current => {
      verifyRole(current, action, token, owner);
      return false;
    }, true);
    return json(view(room, action, token, now));
  }
  requireRule(method === 'POST' && ['join', 'answer', 'action'].includes(action),
    405, 'Diese Aktion ist hier nicht verfügbar.');
  if (action !== 'action') requireRule(KEY.test(token || ''), 401, 'Dein Browser-Zugang fehlt. Lade die Seite neu.');
  if (action === 'join' && context.clientIP) await quota('join-ip', 400, 60_000, context.clientIP);
  const input = await readJSON(request);
  requireRule(input && typeof input === 'object', 400, 'Ungültige Anfrage.');
  const { room, now } = await updateRoom(store, pin, (current, time) => {
    if (action === 'join') {
      if (current.players.some(player => player.token === token)) return false;
      requireRule(current.phase === 'lobby', 409, 'Das Spiel hat schon begonnen.');
      requireRule(current.players.length < MAX_PLAYERS, 409, 'Diese Runde ist voll.');
      const name = checkedText(input.name, 24, 'Wähle einen Namen mit 1 bis 24 Zeichen.')
        .normalize('NFC').replace(/\s+/gu, ' ');
      requireRule(!/[\p{Cc}\p{Bidi_Control}]/u.test(name) && normalizeName(name).length > 0,
        400, 'Der Name enthält ungültige Zeichen.');
      requireRule(!current.players.some(player => normalizeName(player.name) === normalizeName(name)),
        409, 'Dieser Name ist schon vergeben.');
      const avatar = input.avatar || 'star';
      requireRule(AVATARS.includes(avatar), 400, 'Wähle einen gültigen Avatar.');
      current.players.push({ id: crypto.randomUUID(), token, name, avatar, order: current.players.length, score: 0, correct: 0, answer: null });
      return true;
    }

    if (action === 'answer') {
      verifyRole(current, 'player', token);
      requireRule(current.index === input.index, 409, 'Diese Frage ist vorbei.');
      const player = current.players.find(item => item.token === token);
      if (player.answer) return false;
      requireRule(current.phase === 'question' && time < current.deadline, 409, 'Die Antwortzeit ist vorbei.');
      const options = current.quiz.questions[current.index].options;
      requireRule(Number.isInteger(input.option) && input.option >= 0 && input.option < options.length,
        400, 'Diese Antwort gibt es nicht.');
      player.answer = { option: input.option, at: time, points: 0 };
      return true;
    }

    verifyRole(current, 'host', token, owner);
    // A repeated click or stale host tab must never advance the following screen.
    if (input.phase !== current.phase || input.index !== current.index) return false;
    switch (current.phase) {
      case 'lobby':
        requireRule(current.players.length > 0, 409, 'Warte auf mindestens einen Teilnehmer.');
        openQuestion(current, 0, time);
        return true;
      case 'question':
        reveal(current);
        return true;
      case 'reveal':
        current.phase = 'scoreboard';
        return true;
      case 'scoreboard':
        if (current.index + 1 === current.quiz.questions.length) current.phase = 'finished';
        else openQuestion(current, current.index + 1, time);
        return true;
      default:
        return false;
    }
  });
  return json(view(room, action === 'action' ? 'host' : 'player', token, now));
}

export async function handleAPI(request, store, context = {}) {
  try {
    return await route(request, store, context);
  } catch (error) {
    if ((error instanceof GameError || error instanceof AccessError)) return json({ error: errorMessage(request, error.message) }, error.status);
    console.error('Quizrunde API', error);
    return json({ error: errorMessage(request, 'Der Server konnte die Anfrage nicht abschließen. Versuch es erneut.') }, 500);
  }
}

const englishErrors = {
  "Gib einen Quiztitel mit maximal 80 Zeichen ein.": "Enter a quiz title with 1 to 80 characters.",
  "Ein Quiz braucht 1 bis 40 Fragen.": "A quiz needs 1 to 40 questions.",
  "Gib eine Frage mit maximal 200 Zeichen ein.": "Enter a question with 1 to 200 characters.",
  "Du brauchst 2 bis 4 Antworten.": "You need 2 to 4 answers.",
  "Fülle alle Antwortfelder aus.": "Fill in all answer fields.",
  "Die Antworten müssen sich unterscheiden.": "The answers must be different.",
  "Markiere die richtige Antwort.": "Mark the correct answer.",
  "Wähle eine gültige Antwortzeit.": "Choose a valid answer time.",
  "Die Anfrage ist zu groß.": "The request is too large.",
  "Die Anfrage ist leer.": "The request is empty.",
  "Ungültige Anfrage.": "Invalid request.",
  "Diese Runde gehört einem anderen Host.": "This game belongs to another host.",
  "Dein Platz in dieser Runde wurde nicht gefunden.": "Your place in this game could not be found.",
  "Zu dieser PIN gibt es keine aktive Runde.": "There is no active game for this PIN.",
  "Die Runde ist gerade ausgelastet. Versuch es erneut.": "The game is busy. Please try again.",
  "Dein Browser-Zugang fehlt. Lade die Seite neu.": "Your browser session is missing. Reload the page.",
  "Diese Anfrage stammt von einer anderen Website.": "This request comes from another website.",
  "JSON erforderlich.": "JSON is required.",
  "Melde dich mit ChatGPT an.": "Sign in with ChatGPT.",
  "Zu viele Anfragen. Bitte versuche es später erneut.": "Too many requests. Please try again later.",
  "Ungültige Anfrage-ID.": "Invalid request ID.",
  "Diese Anfrage-ID wurde bereits für andere Inhalte verwendet.": "This request ID was already used for different content.",
  "Die Bibliothek enthält bereits 200 Quizze.": "This library already contains 200 quizzes.",
  "Dieses Quiz wurde nicht gefunden.": "This quiz was not found.",
  "Dieses Quiz wurde inzwischen geändert. Lade es erneut.": "This quiz has changed. Reload it before editing.",
  "Es konnte keine PIN vergeben werden. Versuch es erneut.": "A PIN could not be allocated. Please try again.",
  "Diese Runde oder Aktion gibt es nicht.": "This game or action does not exist.",
  "Diese Aktion ist hier nicht verfügbar.": "This action is not available here.",
  "Das Spiel hat schon begonnen.": "This game has already started.",
  "Diese Runde ist voll.": "This game is full.",
  "Wähle einen Namen mit 1 bis 24 Zeichen.": "Choose a name with 1 to 24 characters.",
  "Der Name enthält ungültige Zeichen.": "The name contains invalid characters.",
  "Dieser Name ist schon vergeben.": "This name is already taken.",
  "Wähle einen gültigen Avatar.": "Choose a valid avatar.",
  "Diese Frage ist vorbei.": "This question has finished.",
  "Die Antwortzeit ist vorbei.": "The answer time is over.",
  "Diese Antwort gibt es nicht.": "This answer does not exist.",
  "Warte auf mindestens einen Teilnehmer.": "Wait for at least one player.",
  "Der Server konnte die Anfrage nicht abschließen. Versuch es erneut.": "The server could not complete the request. Please try again."
};
function errorMessage(request, message) {
  if (!request.headers.get("accept-language")?.startsWith("en")) return message;
  const match = message.match(/^Frage (\d+) · (.*)$/);
  return match ? "Question " + match[1] + " · " + (englishErrors[match[2]] || match[2]) : englishErrors[message] || message;
}
