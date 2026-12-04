import { toggleMusic, musicEnabled, musicNeedsGesture, setMusicPhase } from './music.js';
import { isTemplate, templates } from './edition.js';
import { qrSvg } from './qr.js';
import { t, getLanguage, setLanguage } from './i18n.js';
import { avatarChoices, avatarMarkup } from './avatars.js';
import { revealTime, celebrationTime } from './finale.js';

const root = document.querySelector('#app');
const notice = document.querySelector('#notice');
const glyphs = {
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  play: 'M8 5.5v13l11-6.5L8 5.5Z',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M17 3.1a4 4 0 0 1 0 7.8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  edit: 'm15 5 4 4M4 20l4-.8L20 7l-4-4L4 15z',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  check: 'm5 12 4 4L19 6',
  x: 'm6 6 12 12M18 6 6 18',
  trash: 'M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  trophy: 'M7 4h10v7a5 5 0 0 1-10 0V4ZM7 6H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 4v4m-4 0h8',
  link: 'M10 13a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.6l-1.7 1.7M14 11a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.6l1.7-1.7',
  expand: 'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6',
  up: 'm6 15 6-6 6 6',
  down: 'm6 9 6 6 6-6',
  save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  zap: 'm13 2-9 12h7l-1 8 10-12h-8z',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + glyphs[name] + '"/></svg>';
const shapes = ['▲', '◆', '●', '■'];
const letters = ['A', 'B', 'C', 'D'];
const durations = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const enc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ux = (en, de) => getLanguage() === 'de' ? de : en;
const number = value => new Intl.NumberFormat(getLanguage()).format(value);
const avatar = id => '<span class="avatar-face" aria-label="' + enc(t(id || 'star')) + '">' + avatarMarkup(id) + '</span>';
function randomKey() { return [...crypto.getRandomValues(new Uint8Array(24))].map(n => n.toString(16).padStart(2, '0')).join(''); }
function uuid() { const s = randomKey(); return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20, 32)].join('-'); }
const playerKey = pin => 'qr.player.' + pin;
const pinFormat = pin => pin.slice(0, 3) + ' ' + pin.slice(3);
const homePath = () => '/';
const joinURL = pin => new URL('/join/' + pin, location.origin).href;
const signinURL = '/auth/login';
let page = '', currentPin = '', active = null, draft = null, dirty = false, selected = 0;
let library = [], session = { signedIn: false, theme: 'standard', brandName: 'Quizrunde' }, busy = false, joining = false, pollTimer, timeoutNotice;
let routeId = 0, game = null, screenKey = '', clockOffset = 0, networkFailed = false, qrImage = '';
const ceremonies = new Map();
let ceremonyElapsed = 0;
let selectedAvatar = localStorage.getItem('qr.avatar') || 'star';

function sampleQuiz() {
  const english = getLanguage() === 'en';
  const theme = session.theme;
  const questions = theme === 'christmas' ? (english ? [
    ['How many days are there in December?', ['30', '31', '28', '29'], 1],
    ['What is frozen water called?', ['Steam', 'Ice', 'Fog', 'Rain'], 1],
    ['Which ocean lies between Europe and North America?', ['Pacific', 'Atlantic', 'Indian', 'Southern'], 1],
    ['How many points does a typical snowflake have?', ['Four', 'Five', 'Six', 'Eight'], 2],
    ['Which city lies on two continents?', ['Athens', 'Istanbul', 'Lisbon', 'Rome'], 1],
  ] : [
    ['Wie viele Tage hat der Dezember?', ['30', '31', '28', '29'], 1],
    ['Wie nennt man gefrorenes Wasser?', ['Dampf', 'Eis', 'Nebel', 'Regen'], 1],
    ['Welcher Ozean liegt zwischen Europa und Nordamerika?', ['Pazifik', 'Atlantik', 'Indischer Ozean', 'Südlicher Ozean'], 1],
    ['Wie viele Spitzen hat eine typische Schneeflocke?', ['Vier', 'Fünf', 'Sechs', 'Acht'], 2],
    ['Welche Stadt liegt auf zwei Kontinenten?', ['Athen', 'Istanbul', 'Lissabon', 'Rom'], 1],
  ]) : (english ? [
    ['Which city lies on two continents?', ['Athens', 'Istanbul', 'Cairo', 'Lisbon'], 1],
    ['The Pacific is the largest ocean on Earth.', ['True', 'False'], 0, 'boolean'],
    ['In which country is Machu Picchu?', ['Mexico', 'Chile', 'Peru', 'Colombia'], 2],
    ['Which planet is closest to the Sun?', ['Mars', 'Mercury', 'Venus', 'Jupiter'], 1],
    ['How many official languages does Switzerland have?', ['Two', 'Three', 'Four', 'Five'], 2],
  ] : [
    ['Welche Stadt liegt auf zwei Kontinenten?', ['Athen', 'Istanbul', 'Kairo', 'Lissabon'], 1],
    ['Der Pazifik ist der größte Ozean der Erde.', ['Wahr', 'Falsch'], 0, 'boolean'],
    ['In welchem Land liegt Machu Picchu?', ['Mexiko', 'Chile', 'Peru', 'Kolumbien'], 2],
    ['Welcher Planet ist der Sonne am nächsten?', ['Mars', 'Merkur', 'Venus', 'Jupiter'], 1],
    ['Wie viele Amtssprachen hat die Schweiz?', ['Zwei', 'Drei', 'Vier', 'Fünf'], 2],
  ]);
  return { theme, title: theme === 'christmas' ? (english ? 'Festive warm-up' : 'Weihnachtliches Warm-up') : (english ? 'Around the world' : 'Einmal um die Welt'), language: getLanguage(), questions: questions.map(([text, options, correct, type]) => ({ text, options, correct, type: type || 'choice', seconds: 20 })) };
}
function popup(message, error = false) {
  clearTimeout(timeoutNotice); notice.classList.toggle('error', error); notice.textContent = message; notice.hidden = false;
  timeoutNotice = setTimeout(() => { notice.hidden = true; }, 4500);
}
async function api(path, options = {}) {
  const retryable = options.method === 'POST' && /\/(join|answer|action)$/.test(path);
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    try { return await requestApi(path, options); }
    catch (error) {
      if (!retryable || attempt >= 2 || Date.now() - started > 1500 || (error.status && error.status < 500)) throw error;
      await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
}
async function requestApi(path, { method = 'GET', body, token } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('/api' + path, { method, signal: controller.signal, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Accept-Language': getLanguage(), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const payload = await response.json();
    if (!response.ok) throw Object.assign(new Error(payload.error || t('requestFailed')), { status: response.status });
    return payload;
  } catch (error) { if (!error.status) throw new Error(t('network')); throw error; }
  finally { clearTimeout(timeout); }
}
function button(label, action, { kind = 'primary', symbol, tail, extra = '' } = {}) {
  return `<button type="button" class="btn ${kind}" data-do="${action}" ${extra}>${symbol ? icon(symbol) : ''}${enc(label)}${tail ? icon(tail) : ''}</button>`;
}
function iconButton(label, action, symbol, extra = '') {
  return `<button type="button" class="icon-btn" data-do="${action}" title="${enc(label)}" aria-label="${enc(label)}" ${extra}>${icon(symbol)}</button>`;
}
function brandLogo(logo) {
  if (logo === 'none') return '';
  if (logo === 'quizrunde') return '/mark.svg';
  if (/^\/media\/[a-f0-9]{64}$/.test(logo || '')) return logo;
  return session.brandLogo || '/mark.svg';
}
function brand(logo) {
  const name = logo === 'quizrunde' ? 'Quizrunde' : session.brandName;
  const image = brandLogo(logo);
  return `<button class="brand" data-do="home"${image ? '' : ' aria-label="' + enc(name) + '"'}>${image ? `<img class="brand-logo" src="${enc(image)}" alt="">` : ''}<span>${enc(name)}</span></button>`;
}
function shell(content, side = '', className = '', theme = session.theme, logo = null) {
  document.documentElement.dataset.theme = isTemplate(theme) ? theme : 'standard';
  document.title = session.brandName + ' · Quizrunde';
  root.innerHTML = `<header class="site-header"><div class="header-inner">${brand(logo)}<div class="header-actions">${side}<label class="language-picker"><span class="sr-only">${t('language')}</span><select id="language" aria-label="${t('language')}"><option value="en" ${getLanguage() === 'en' ? 'selected' : ''}>EN</option><option value="de" ${getLanguage() === 'de' ? 'selected' : ''}>DE</option></select></label></div></div></header><main class="${className}">${content}</main>`;
}
function resetGame() { setMusicPhase(''); document.querySelector('.qr-dialog')?.remove(); game = null; screenKey = ''; qrImage = ''; networkFailed = false; clearTimeout(pollTimer); }
function showPath(path, replace = false) {
  if (page === 'editor' && dirty && !confirm(t('unsaved'))) return;
  history[replace ? 'replaceState' : 'pushState']({}, '', path); loadRoute();
}
function emptyQuestion() { return { text: '', type: 'choice', options: ['', ''], correct: -1, seconds: 20 }; }
function renderHome() {
  page = 'home';
  if (!session.canHost) return renderAccessHome();
  const current = localStorage.getItem('qr.active');
  const cards = [...library, sampleQuiz()].map((quiz, index) => {
    const example = index === library.length;
    const libraryIndex = example ? -1 : index;
    const design = isTemplate(quiz.theme) ? quiz.theme : 'standard';
    const logo = brandLogo(quiz.logo);
    const controls = 'data-index="' + libraryIndex + '"';
    return `<article class="quiz-card"><div class="quiz-card-art" data-quiz-design="${design}"><span class="card-label">${enc(quiz.source ? ux('Shared with you', 'Mit dir geteilt') : example ? t('sample') : templates[design].name)}</span><div class="card-decoration" aria-hidden="true">${logo && logo !== '/mark.svg' ? `<img src="${enc(logo)}" alt="">` : templates[design].symbol}</div></div><div class="card-body"><p class="meta">${icon('grid')}${t('questions', { n: quiz.questionCount ?? quiz.questions.length })}<span class="quiz-language">${enc((quiz.language || 'de').toUpperCase())}</span></p><h3>${enc(quiz.title)}</h3><div class="card-actions">${button(t('host'), 'host-quiz', { symbol: 'play', extra: controls })}${quiz.source ? '' : iconButton(t(example ? 'editTemplate' : 'edit'), 'edit-quiz', 'edit', controls)}${example || quiz.source ? '' : iconButton(ux('Share', 'Teilen'), 'share', 'link', controls) + iconButton(t('remove'), 'delete-quiz', 'trash', controls)}</div></div></article>`;
  }).join('');
  const art = '<div class="hero-art" aria-hidden="true"><div class="art-orbit one"></div><div class="art-orbit two"></div><span class="star star-one">✦</span><span class="star star-two">✦</span><span class="art-tile tile-one">▲</span><span class="art-tile tile-two">◆</span><span class="art-tile tile-three">●</span><span class="art-tile tile-four">■</span></div>';
  shell(`<section class="hero"><div class="hero-copy"><h1>${t('heroTitle')}</h1><p>${t('heroText')}</p><div class="hero-actions">${button(t('create'), 'new', { kind: 'white', symbol: 'plus' })}${current ? button(t('active'), 'resume-host', { kind: 'glass', tail: 'arrow' }) : ''}</div></div>${art}</section><section class="library"><div class="section-head"><h2>${t('library')}</h2><div class="library-actions">${iconButton(t('refresh'), 'refresh', 'copy')}</div></div><div class="cards">${cards}</div></section>`, button(ux('Account', 'Konto'), 'account', { kind: 'outline', symbol: 'users' }) + button(t('join'), 'join', { kind: 'outline' }), 'dashboard');
}
async function refreshLibrary(id) {
  try {
    const currentSession = await api('/session');
    if (id !== routeId || page !== 'home') return;
    if (currentSession.shareId !== session.shareId) library = [];
    session = currentSession;
    if (!session.canHost) { renderHome(); return; }
    const data = await api('/quizzes');
    if (id !== routeId || page !== 'home') return;
    library = [...data.quizzes, ...data.shared]; renderHome();
  } catch (error) { if (id === routeId) popup(error.message, true); }
}
function openEditor(quiz, copy = false) {
  if (!session.canHost) return renderAccessHome();
  clearTimeout(pollTimer); routeId += 1; active = null;
  draft = quiz ? structuredClone(quiz) : { title: '', language: getLanguage(), theme: session.theme, logo: null, questions: [emptyQuestion()] };
  if (copy) { delete draft.id; delete draft.updated; }
  draft.theme ||= 'standard';
  draft.request_id = uuid(); selected = 0; dirty = false; renderEditor();
}
function designEditor() {
  const logo = brandLogo(draft.logo);
  const design = isTemplate(draft.theme) ? draft.theme : 'standard';
  const choices = [[null, ux('Installation default', 'Logo der Installation')], ['quizrunde', 'Quizrunde'], ['none', ux('Hide logo', 'Logo ausblenden')]];
  if (draft.logo?.startsWith('/media/')) choices.push([draft.logo, ux('Uploaded logo', 'Eigenes Logo')]);
  return `<section class="design-editor panel"><div class="design-preview" data-quiz-design="${design}"><span>${templates[design].symbol}</span>${logo ? `<img src="${enc(logo)}" alt="">` : ''}</div><div class="design-controls"><h2>${ux('Design & logo', 'Design & Logo')}</h2><label>${ux('Design template', 'Designvorlage')}<select class="field" data-field="theme">${Object.entries(templates).map(([id, template]) => `<option value="${id}" ${id === design ? 'selected' : ''}>${template.name}</option>`).join('')}</select></label><label>Logo<select class="field" data-field="logo">${choices.map(([value, name]) => `<option value="${enc(value || '')}" ${(draft.logo || null) === value ? 'selected' : ''}>${enc(name)}</option>`).join('')}</select></label><label>${ux('Upload a logo', 'Eigenes Logo hochladen')}<input type="file" data-image-upload="logo" accept="image/png,image/jpeg,image/webp"></label></div></section>`;
}
function renderEditor() {
  page = 'editor';
  const question = draft.questions[selected];
  const choices = question.options.map((value, index) => `<div class="editor-answer answer-${index}"><span class="answer-symbol" aria-hidden="true">${shapes[index]}</span><input class="answer-input" data-field="option" data-index="${index}" aria-label="${t('answerLabel', { letter: letters[index] })}" maxlength="110" placeholder="${t('answerLabel', { letter: letters[index] })}" value="${enc(question.type === 'boolean' ? t(index === 0 ? 'true' : 'false') : value)}" ${question.type === 'boolean' ? 'readonly' : ''}><button type="button" data-do="correct" data-index="${index}" class="mark-answer ${question.correct === index ? 'marked' : ''}" aria-pressed="${question.correct === index}" aria-label="${t('markCorrect', { letter: letters[index] })}">${icon('check')}</button>${question.type === 'choice' && question.options.length > 2 ? iconButton(t('removeAnswer', { letter: letters[index] }), 'remove-option', 'x', `data-index="${index}"`) : ''}</div>`).join('');
  const list = draft.questions.map((item, index) => `<button class="question-nav ${index === selected ? 'selected' : ''}" data-do="select-question" data-index="${index}" ${index === selected ? 'aria-current="true"' : ''}><span>${index + 1}</span><strong>${enc(item.text || t('newQuestion'))}</strong></button>`).join('');
  shell(`<div class="editor-top">${button(t('home'), 'home', { kind: 'plain', symbol: 'back' })}<div class="kicker">${t('editor')}</div><h1>${t(draft.id ? 'edit' : 'create')}</h1><label for="quiz-title">${t('title')}</label><input id="quiz-title" data-field="title" class="field title-input" maxlength="80" placeholder="${t('titlePlaceholder')}" value="${enc(draft.title)}"></div>${designEditor()}${imageEditor(draft.image, "cover")}<div class="editor-layout"><aside class="editor-sidebar"><div class="sidebar-head"><strong>${t('questionList')}</strong><span>${draft.questions.length}</span></div><div class="question-list">${list}</div>${button(t('addQuestion'), 'add-question', { kind: 'outline', symbol: 'plus', extra: draft.questions.length >= 40 ? 'disabled' : '' })}<label class="content-language">${t('contentLanguage')}<select class="field" data-field="quiz-language"><option value="en" ${draft.language === 'en' ? 'selected' : ''}>English</option><option value="de" ${draft.language !== 'en' ? 'selected' : ''}>Deutsch</option></select></label></aside><section class="panel editor-panel"><div class="panel-head"><div><div class="kicker">${t('questionNumber', { n: selected + 1, total: draft.questions.length })}</div><h2>${t('editQuestion')}</h2></div><div class="inline-tools">${iconButton(t('up'), 'move-up', 'up', selected === 0 ? 'disabled' : '')}${iconButton(t('down'), 'move-down', 'down', selected === draft.questions.length - 1 ? 'disabled' : '')}${iconButton(t('removeQuestion'), 'remove-question', 'trash', draft.questions.length === 1 ? 'disabled' : '')}</div></div><label for="question-text">${t('question')}</label><textarea id="question-text" data-field="question" class="field" rows="2" maxlength="200" placeholder="${t('questionPlaceholder')}">${enc(question.text)}</textarea>${imageEditor(question.image, "question")}<div class="editor-settings"><label>${t('type')}<select class="field" data-field="type"><option value="choice" ${question.type === 'choice' ? 'selected' : ''}>${t('choice')}</option><option value="boolean" ${question.type === 'boolean' ? 'selected' : ''}>${t('boolean')}</option></select></label><label>${t('answerTime')}<select class="field" data-field="seconds">${durations.map(n => `<option value="${n}" ${question.seconds === n ? 'selected' : ''}>${t('seconds', { n })}</option>`).join('')}</select></label></div><div class="answer-heading"><strong>${t('answers')}</strong><small>${t('correctHint')}</small></div><div class="editor-answers">${choices}</div>${question.type === 'choice' && question.options.length < 4 ? button(t('addAnswer'), 'add-option', { kind: 'plain', symbol: 'plus' }) : ''}<p id="editor-error" class="form-error" role="alert" hidden></p></section></div>`, button(t('save'), 'save', { symbol: 'save' }), 'editor', draft.theme, draft.logo);
}
function editorError(message, index, field) {
  if (index !== undefined) selected = index;
  renderEditor(); const error = root.querySelector('#editor-error'); error.textContent = message; error.hidden = false; root.querySelector(field)?.focus();
}
async function saveQuiz() {
  if (!draft.title.trim()) return editorError(t('titleMissing'), undefined, '#quiz-title');
  for (const [index, q] of draft.questions.entries()) {
    if (!q.text.trim()) return editorError(t('questionMissing'), index, '#question-text');
    const empty = q.options.findIndex(value => !value.trim());
    if (empty >= 0) return editorError(t('answersMissing'), index, `.answer-input[data-index="${empty}"]`);
    if (q.correct < 0) return editorError(t('correctMissing'), index, '.mark-answer');
  }
  const id = routeId;
  const data = await api('/quizzes' + (draft.id ? '/' + draft.id : ''), { method: draft.id ? 'PUT' : 'POST', body: { ...draft, expected_updated: draft.updated } });
  if (id !== routeId) return;
  library = [data.quiz, ...library.filter(q => q.id !== data.quiz.id || q.source)]; dirty = false; popup(t('saved')); showPath(homePath());
}
function joinForm(pin = '', name = '', error = '', typedPin = '') {
  page = 'join';
  const choices = avatarChoices.map(([id]) => `<button type="button" class="avatar-option ${id === selectedAvatar ? 'selected' : ''}" data-do="avatar" data-avatar="${id}" aria-label="${t(id)}" aria-pressed="${id === selectedAvatar}">${avatarMarkup(id)}</button>`).join('');
  shell(`<section class="join-box panel"><div class="join-mark">${icon('users')}</div><div class="kicker">${t('joinLabel')}</div><h1>${t('join')}</h1><p>${t(pin ? 'joinNamed' : 'joinText')}</p><form id="join-form">${pin ? `<div class="pin-preview"><span>${t('pin')}</span><strong>${pinFormat(pin)}</strong><button type="button" class="text-button" data-do="change-pin">${t('change')}</button></div>` : `<label for="pin-input">${t('pin')}</label><input id="pin-input" name="pin" class="field" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="${t('pinPlaceholder')}" value="${enc(typedPin)}" required>`}<label for="name-input">${t('name')}</label><input id="name-input" name="name" class="field" autocomplete="off" maxlength="24" placeholder="${t('namePlaceholder')}" value="${enc(name)}" required><fieldset class="avatar-field"><legend>${t('avatar')}</legend><div class="avatar-picker">${choices}</div></fieldset><p class="form-error" role="alert" ${error ? '' : 'hidden'}>${enc(error)}</p><button class="btn primary join-submit" type="submit">${t('enter')}${icon('arrow')}</button></form></section>`, '', 'join-page');
}
async function submitJoin(event) {
  event.preventDefault(); if (joining) return;
  const id = routeId, form = event.target, values = new FormData(form);
  const pin = currentPin || String(values.get('pin')).replace(/\s/g, '');
  const name = String(values.get('name')).trim();
  const errorBox = form.querySelector('.form-error');
  if (!/^\d{6}$/.test(pin) || !name) { errorBox.textContent = t('pinMissing'); errorBox.hidden = false; return; }
  const key = playerKey(pin), previous = localStorage.getItem(key), token = previous || randomKey();
  localStorage.setItem(key, token);
  const submit = form.querySelector('[type="submit"]'); joining = true; submit.disabled = true; errorBox.hidden = true;
  try {
    const state = await api('/rooms/' + pin + '/join', { method: 'POST', token, body: { name, avatar: selectedAvatar } });
    if (id !== routeId) return;
    history.replaceState({}, '', '/join/' + pin); currentPin = pin; enterGame('player', state);
  } catch (error) {
    if (error.status && error.status < 500 && !previous) localStorage.removeItem(key);
    if (id === routeId) { errorBox.textContent = error.message; errorBox.hidden = false; }
  } finally { submit.disabled = false; joining = false; }
}
function enterGame(role, initial) {
  resetGame(); active = role; page = 'live';
  if (initial) applyState(initial); else shell(`<div class="loading" role="status">${t('loading')}</div>`, '', 'game-page');
  poll(routeId);
}
function applyState(state) {
  if (game && (state.rev < game.rev || (state.rev === game.rev && state.now < game.now))) return;
  clockOffset = state.now - Date.now(); game = state;
  if (active === 'host' && state.phase === 'finished' && localStorage.getItem('qr.active') === state.pin) localStorage.removeItem('qr.active');
  const key = JSON.stringify([active, state.phase, state.index, state.phase === 'lobby' ? state.players : null, state.me?.selected, getLanguage(), state.theme, state.logo]);
  if (key !== screenKey) {
    if (state.phase !== 'lobby') document.querySelector('.qr-dialog')?.remove();
    screenKey = key; renderGame();
  }
  const count = root.querySelector('#answer-count'); if (count) count.textContent = state.received + ' / ' + state.players;
  drawClock();
}
async function poll(id) {
  clearTimeout(pollTimer); if (id !== routeId || !active) return;
  const role = active, pin = currentPin;
  const token = role === 'host' ? undefined : localStorage.getItem(playerKey(pin));
  try {
    const state = await api('/rooms/' + pin + '/' + role, { token });
    if (id !== routeId || role !== active) return;
    networkFailed = false; applyState(state); showConnection();
  } catch (error) {
    if (id !== routeId || role !== active) return;
    if ([401, 403, 404].includes(error.status)) {
      active = null;
      if (role === 'player' && localStorage.getItem(playerKey(pin)) === token) localStorage.removeItem(playerKey(pin));
      if (role === 'host' && localStorage.getItem('qr.active') === pin) localStorage.removeItem('qr.active');
      if (role === 'player') joinForm(pin, '', error.message);
      else shell(`<section class="panel message-box"><h1>${t('unavailable')}</h1><p>${enc(error.message)}</p>${button(t('leave'), 'home', { symbol: 'back' })}<a class="btn outline" target="_top" href="${signinURL}">${ux('Sign in', 'Anmelden')}</a></section>`, '', 'join-page');
      return;
    }
    networkFailed = true; showConnection();
    if (!game) shell(`<section class="panel message-box"><h1>${t('reconnectTitle')}</h1><p>${t('reconnect')}</p></section>`, '', 'join-page');
  }
  if (id === routeId && active && game?.phase !== 'finished') pollTimer = setTimeout(() => poll(id), document.hidden ? 2000 : networkFailed ? 1500 : 650);
}
function showConnection() { const banner = root.querySelector('.connection'); if (banner) banner.hidden = !networkFailed; }
function lobbyHost(state) {
  qrImage ||= qrSvg(joinURL(state.pin));
  return `<div class="lobby-title"><div class="kicker"><span class="live-dot"></span>${t('lobby')}</div><h1>${enc(state.title)}</h1><p>${t('lobbyText')}</p></div><div class="lobby-grid"><section class="panel invite-panel"><div><div class="kicker">${t('invite')}</div><h2>${t('joinNow')}</h2></div><button data-do="qr" class="qr-button" aria-label="${t('enlargeQR')}">${qrImage}</button><div class="invite-pin"><span>${t('pin')}</span><strong>${pinFormat(state.pin)}</strong></div><div class="invite-actions">${button(t('copy'), 'copy', { kind: 'outline', symbol: 'link' })}<a class="btn plain" href="${enc(joinURL(state.pin))}" target="_blank" rel="noopener">${t('open')}${icon('arrow')}</a></div></section><section class="panel players-panel"><div class="panel-head"><div><div class="kicker">${t('lobby')}</div><h2>${t('players')}</h2></div><span class="count-pill">${icon('users')}${state.players}</span></div>${state.players ? `<ul class="player-chips">${(state.roster || state.names.map(name => ({ name, avatar: 'star' }))).map(player => `<li>${avatar(player.avatar)}<strong>${enc(player.name)}</strong></li>`).join('')}</ul>` : `<div class="empty-players"><span>${icon('users')}</span><h3>${t('waitingPlayers')}</h3><p>${t('appears')}</p></div>`}<div class="lobby-footer">${button(t('start'), 'advance', { symbol: 'play', tail: 'arrow', extra: state.players ? '' : 'disabled' })}</div></section></div>`;
}
function playerLobby(state) {
  return `<section class="panel wait-card"><div class="waiting-avatar">${avatar(state.me.avatar)}</div><div class="kicker">${t('ready')}</div><h1>${enc(t('hello', { name: state.me.name }))}</h1><p>${t('waitingHost')}</p><div class="waiting-title"><span class="live-dot"></span>${enc(state.title)}</div></section>`;
}
function optionLabel(state, index) {
  return state.question.type === 'boolean' ? t(index === 0 ? 'true' : 'false') : state.question.options[index];
}
function questionTiles(state, host, revealed) {
  const canAnswer = !host && !revealed && state.me.selected === null;
  return '<div class="answer-grid">' + state.question.options.map((_, index) => {
    const correct = revealed && state.correct === index;
    const classes = 'answer-tile answer-' + index + (correct ? ' is-correct' : '') + (revealed && !correct ? ' is-dim' : '') + (!host && state.me.selected === index ? ' chosen' : '');
    const content = `<span class="answer-symbol" aria-hidden="true">${shapes[index]}</span><span>${enc(optionLabel(state, index))}</span>${revealed ? `<span class="tile-indicator">${correct ? icon('check') : ''}${host ? '<small>' + state.counts[index] + '</small>' : ''}</span>` : ''}`;
    return canAnswer ? `<button class="${classes}" data-do="answer" data-index="${index}">${content}</button>` : `<div class="${classes}">${content}</div>`;
  }).join('') + '</div>';
}
function personalFeedback(state) {
  const correct = state.me.selected === state.correct;
  return `<div class="feedback ${correct ? 'feedback-good' : 'feedback-plain'}">${icon(correct ? 'check' : 'x')}<strong>${t(correct ? 'right' : state.me.selected === null ? 'noAnswer' : 'wrong', { points: number(state.me.points || 0) })}</strong></div>`;
}
function questionScreen(state, host) {
  const revealed = state.phase === 'reveal';
  const feedback = !host ? (revealed ? personalFeedback(state) : state.me.selected !== null ? `<div class="feedback feedback-good">${icon('check')}<strong>${t('submitted')}</strong><span>${t('waitResults')}</span></div>` : '') : '';
  return `<section class="panel question-panel"><div class="question-status"><div class="kicker">${t('questionNumber', { n: state.index + 1, total: state.total })}</div>${revealed ? `<span class="pill">${t('results')}</span>` : `<div class="clock" aria-label="${t('remaining')}">${icon('clock')}<strong id="clock"></strong></div>`}</div>${revealed ? '' : '<div class="time-track"><div id="time-bar"></div></div>'}<h1>${enc(state.question.text)}</h1>${quizImage(state.question.image)}${feedback}${questionTiles(state, host, revealed)}${host ? `<div class="question-footer"><span class="response-count">${revealed ? t('results') : `<strong id="answer-count">${state.received} / ${state.players}</strong> ${t('received')}`}</span>${button(t(revealed ? 'ranking' : 'endQuestion'), 'advance', { kind: revealed ? 'primary' : 'outline', tail: 'arrow' })}</div>` : ''}</section>`;
}
function rankingRows(rankings, animate = false) {
  return `<ol class="ranking-list ${animate ? 'rank-animate' : ''}">${rankings.map(player => {
    const movement = Math.max(-5, Math.min(5, (player.previousRank || player.rank) - player.rank));
    return `<li class="rank-row ${player.rank <= 3 ? 'medal-row medal-' + player.rank : ''}" style="--from-y:${movement * 65}px" data-player="${enc(player.id)}"><span class="rank-no">${player.rank}</span>${avatar(player.avatar)}<strong>${enc(player.name)}</strong>${movement > 0 ? `<span class="rank-gain" aria-label="${t('movedUp', { n: movement })}">↑ ${movement}</span>` : '<span></span>'}<span class="rank-score"><strong data-score="${player.score}" data-from="${animate ? player.previousScore : player.score}">${number(animate ? player.previousScore : player.score)}</strong><small>${t('pointsShort')}</small></span></li>`;
  }).join('')}</ol>`;
}
function podium(rankings) {
  const winners = rankings.slice(0, 3), count = winners.length;
  return `<div class="winner-stage" style="--ceremony-elapsed:${ceremonyElapsed}s;--celebrate-at:${celebrationTime(count)}s"><div class="stage-stars" aria-hidden="true">✦ · ✧ · ✦</div><div class="stage-spotlight" aria-hidden="true"></div><div class="podium" aria-label="${t('podium')}">${winners.map(player => `<div class="podium-place place-${player.rank}" style="--reveal-at:${revealTime(player.rank, count)}s"><div class="podium-person"><span class="winner-medal" aria-hidden="true"><img src="/avatars/medal-${player.rank}.svg" alt="" width="30" height="30"></span>${avatar(player.avatar)}<strong>${enc(player.name)}</strong><small>${number(player.score)} ${t('pointsShort')}</small></div><div class="podium-step">${player.rank === 1 ? icon('trophy') : ''}<span>${player.rank}</span></div></div>`).join('')}</div><div class="stage-confetti confetti" aria-hidden="true">${Array.from({ length: 36 }, (_, index) => `<i style="--i:${index};--x:${(index * 29) % 100}%"></i>`).join('')}</div></div>`;
}
function rankScreen(state, host) {
  const finished = state.phase === 'finished';
  const result = !finished && state.question ? `<div class="round-result"><span>${t('correctAnswer')}</span><strong>${enc(optionLabel(state, state.correct))}</strong></div>` : '';
  const mine = state.me ? `<div class="my-rank"><strong>${t('place', { n: state.me.rank })}</strong><span>${number(state.me.score)} ${t('points')} · ${t('correctCount', { n: state.me.correct })}</span></div>` : '';
  const list = finished ? (host ? state.ranking.slice(3) : []) : state.ranking.slice(0, host ? 150 : 5);
  return `<section class="panel rank-panel ${finished ? 'finished-panel' : ''}"><div class="rank-icon">${icon('trophy')}</div><div class="kicker">${t(finished ? 'ended' : 'afterQuestion', { n: state.index + 1, total: state.total })}</div><h1>${t(finished ? 'podium' : 'ranking')}</h1><p class="muted">${enc(state.title)}</p>${!host && !finished ? personalFeedback(state) : ''}${result}${finished ? podium(state.ranking) : ''}${rankingRows(list, !finished)}${mine}${host && !finished ? button(t(state.index + 1 === state.total ? 'finale' : 'next'), 'advance', { tail: 'arrow' }) : ''}${finished ? button(t(host ? 'leave' : 'another'), host ? 'home' : 'join', { kind: 'outline', tail: 'arrow' }) : ''}${!host && !finished ? `<p class="muted wait-next">${t('nextWait')}</p>` : ''}</section>`;
}
function animateScores() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.querySelectorAll('[data-score]').forEach(el => { el.textContent = number(Number(el.dataset.score)); });
    return;
  }
  const nodes = [...root.querySelectorAll('[data-score]')];
  const started = performance.now();
  function frame(now) {
    const progress = Math.min(1, (now - started) / 900);
    for (const node of nodes) {
      if (!node.isConnected) continue;
      const from = Number(node.dataset.from), to = Number(node.dataset.score);
      node.textContent = number(Math.round(from + (to - from) * (1 - (1 - progress) ** 3)));
    }
    if (progress < 1 && nodes.some(node => node.isConnected)) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
function musicLabel() {
  return musicNeedsGesture() ? ux('Resume sound', 'Ton fortsetzen') : musicEnabled() ? ux('Music: On', 'Musik: An') : ux('Start music', 'Musik starten');
}
function updateMusicControls() {
  root.querySelectorAll('[data-do="music"]').forEach(button => {
    button.setAttribute('aria-pressed', String(musicEnabled()));
    button.textContent = musicLabel();
  });
}
document.addEventListener('quiz-audio-change', updateMusicControls);
function renderGame() {
  const host = active === 'host';
  const ceremonyKey = game.pin + ':' + game.index;
  if (game.phase === 'finished' && !ceremonies.has(ceremonyKey)) ceremonies.set(ceremonyKey, performance.now());
  ceremonyElapsed = game.phase === 'finished' ? (performance.now() - ceremonies.get(ceremonyKey)) / 1000 : 0;
  let content;
  if (game.phase === 'lobby') content = host ? lobbyHost(game) : playerLobby(game);
  else if (['question', 'reveal'].includes(game.phase)) content = questionScreen(game, host);
  else content = rankScreen(game, host);
  setMusicPhase(host ? game.phase : '', {
    key: ceremonyKey, elapsed: game.phase === 'question' ? Math.max(0, (Date.now() + clockOffset - game.started) / 1000) : ceremonyElapsed,
    remainingSeconds: game.phase === 'question' ? Math.max(0, (game.deadline - (Date.now() + clockOffset)) / 1000) : Infinity,
    places: (game.ranking || []).slice(0, 3).map(player => player.rank),
  });
  const side = host ? `<div class="sound-controls"><button class="btn outline" data-do="music" aria-pressed="${musicEnabled()}">${musicLabel()}</button></div><span class="host-badge"><span class="live-dot"></span>${t('hostView')}</span>` : `<span class="player-badge">${avatar(game.me.avatar)}${enc(game.me.name)}</span>`;
  shell(`<div class="connection" role="status" hidden>${t('reconnect')}</div>${game.phase === 'lobby' ? quizImage(game.image) : ''}${content}`, side, 'game-page ' + (host ? 'host-page' : 'player-page'), game.theme, game.logo);
  showConnection(); if (['scoreboard', 'finished'].includes(game.phase)) animateScores();
}
function drawClock() {
  const label = root.querySelector('#clock'); if (!label || game?.phase !== 'question') return;
  const remaining = Math.max(0, game.deadline - (Date.now() + clockOffset));
  const seconds = Math.ceil(remaining / 1000); if (label.textContent !== String(seconds)) label.textContent = seconds;
  root.querySelector('#time-bar').style.transform = 'scaleX(' + Math.min(1, remaining / (game.deadline - game.started)) + ')';
  root.querySelector('.clock').classList.toggle('clock-low', remaining <= 5000);
}
async function startHost(index) {
  const quiz = index < 0 ? sampleQuiz() : library[index], id = routeId;
  const state = await api('/rooms', { method: 'POST', body: quiz.id ? { id: quiz.id, source: quiz.source } : quiz });
  if (id !== routeId) return;
  localStorage.setItem('qr.active', state.pin); history.pushState({}, '', '/host/' + state.pin); routeId += 1; currentPin = state.pin; enterGame('host', state);
}
async function gameAction(action, index) {
  const id = routeId, pin = currentPin;
  const body = action === 'answer' ? { index: game.index, option: index } : { index: game.index, phase: game.phase };
  const token = action === 'answer' ? localStorage.getItem(playerKey(pin)) : undefined;
  const state = await api('/rooms/' + pin + '/' + action, { method: 'POST', body, token });
  if (id === routeId) applyState(state);
}
function copyLink() {
  const link = joinURL(currentPin);
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(link).then(() => popup(t('copied')), () => window.prompt(t('copy'), link));
  window.prompt(t('copy'), link);
}
function openDialog(content, className = '') {
  const dialog = document.createElement('dialog'); dialog.className = 'qr-dialog ' + className;
  dialog.innerHTML = `<form method="dialog"><button type="submit" class="icon-btn" aria-label="${t('close')}">${icon('x')}</button></form>${content}`;
  dialog.addEventListener('close', () => dialog.remove(), { once: true }); document.body.append(dialog); dialog.showModal();
  return dialog;
}
function qrDialog() { openDialog(`<div class="kicker">${t('scan')}</div><div class="qr-large">${qrImage}</div><strong>${pinFormat(currentPin)}</strong>`); }
function loadRoute() {
  const id = ++routeId; active = null; resetGame();
  const match = location.pathname.match(/^\/(join|host)(?:\/(\d{6}))?\/?$/); currentPin = match?.[2] || '';
  if (match?.[1] === 'join') {
    if (currentPin && localStorage.getItem(playerKey(currentPin))) enterGame('player'); else joinForm(currentPin);
  } else if (match?.[1] === 'host' && currentPin) enterGame('host');
  else { renderHome(); refreshLibrary(id); }
}
function editorAction(action, index) {
  const current = draft.questions[selected];
  switch (action) {
    case 'select-question': selected = index; renderEditor(); return;
    case 'correct': current.correct = index; break;
    case 'add-question': draft.questions.push(emptyQuestion()); selected = draft.questions.length - 1; break;
    case 'remove-question': draft.questions.splice(selected, 1); selected = Math.min(selected, draft.questions.length - 1); break;
    case 'add-option': current.options.push(''); break;
    case 'remove-option': current.options.splice(index, 1); if (current.correct === index) current.correct = -1; else if (current.correct > index) current.correct -= 1; break;
    case 'move-up':
    case 'move-down': {
      const target = selected + (action === 'move-up' ? -1 : 1);
      [draft.questions[selected], draft.questions[target]] = [draft.questions[target], current]; selected = target; break;
    }
  }
  dirty = true; renderEditor();
  if (action === 'add-question') root.querySelector('#question-text').focus();
  if (action === 'add-option') root.querySelectorAll('.answer-input')[current.options.length - 1].focus();
  if (action === 'correct') root.querySelector(`.mark-answer[data-index="${index}"]`)?.focus();
}
const editorActions = new Set(['select-question', 'correct', 'add-question', 'remove-question', 'add-option', 'remove-option', 'move-up', 'move-down']);
root.addEventListener('input', event => {
  if (page !== 'editor') return;
  const { field, index } = event.target.dataset, value = event.target.value;
  if (field === 'title') draft.title = value;
  else if (field === 'question') { draft.questions[selected].text = value; root.querySelector('.question-nav.selected strong').textContent = value || t('newQuestion'); }
  else if (field === 'option') draft.questions[selected].options[Number(index)] = value;
  else return;
  dirty = true;
});
root.addEventListener('change', event => {
  if (event.target.matches('[data-image-upload]')) { uploadImage(event.target).catch(error => popup(error.message, true)); return; }
  if (event.target.id === 'language') {
    const name = root.querySelector('#name-input')?.value || '', pin = root.querySelector('#pin-input')?.value || '';
    setLanguage(event.target.value);
    if (page === 'editor') renderEditor();
    else if (page === 'live' && game) { screenKey = ''; applyState(game); }
    else if (page === 'join') joinForm(currentPin, name, '', pin);
    else renderHome();
    return;
  }
  if (page !== 'editor') return;
  const current = draft.questions[selected], { field } = event.target.dataset;
  if (field === 'seconds') current.seconds = Number(event.target.value);
  else if (field === 'quiz-language') draft.language = event.target.value;
  else if (field === 'theme' || field === 'logo') {
    draft[field] = event.target.value || null;
    dirty = true; renderEditor(); root.querySelector(`[data-field="${field}"]`)?.focus(); return;
  }
  else if (field === 'type') { current.type = event.target.value; current.options = current.type === 'boolean' ? ['True', 'False'] : ['', '']; current.correct = -1; renderEditor(); }
  else return;
  dirty = true;
});
root.addEventListener('submit', event => { if (event.target.id === 'join-form') submitJoin(event); });
root.addEventListener('click', async event => {
  const element = event.target.closest('[data-do]'); if (!element || element.disabled) return;
  const action = element.dataset.do, index = Number(element.dataset.index);
  if (editorActions.has(action)) return editorAction(action, index);
  if (action === 'home') return showPath(homePath());
  if (action === 'join' || action === 'change-pin') return showPath('/join');
  if (action === 'new') return openEditor();
  if (action === 'edit-quiz') return openEditor(index < 0 ? sampleQuiz() : library[index], index < 0);
  if (action === 'share') return shareDialog(library[index]).catch(error => popup(error.message, true));
  if (action === 'account') return accountDialog().catch(error => popup(error.message, true));
  if (action === 'resume-host') return showPath('/host/' + localStorage.getItem('qr.active'));
  if (action === 'qr') return qrDialog();
  if (action === 'copy') return copyLink();
  if (action === 'music') {
    if (element.dataset.pending) return;
    element.dataset.pending = 'true';
    try {
      await toggleMusic();
    } catch {
      popup(ux('Tap Music to start the sound. Check your media volume if you cannot hear it.', 'Tippe auf Musik, um den Ton zu starten. Prüfe auch die Medienlautstärke am Handy.'), true);
    } finally { delete element.dataset.pending; updateMusicControls(); }
    return;
  }
  if (action === 'remove-image') { if (element.dataset.target === 'cover') draft.image = null; else draft.questions[selected].image = null; dirty = true; renderEditor(); return; }
  if (action === 'refresh') return refreshLibrary(routeId);
  if (action === 'avatar') {
    selectedAvatar = element.dataset.avatar; localStorage.setItem('qr.avatar', selectedAvatar);
    root.querySelectorAll('.avatar-option').forEach(button => { const chosen = button.dataset.avatar === selectedAvatar; button.classList.toggle('selected', chosen); button.setAttribute('aria-pressed', String(chosen)); });
    return;
  }
  if (busy) return; busy = true;
  const id = routeId;
  const controls = action === 'answer' ? [...root.querySelectorAll('[data-do="answer"]')] : [element];
  controls.forEach(control => { control.disabled = true; });
  try {
    if (action === 'save') await saveQuiz();
    else if (action === 'host-quiz') await startHost(index);
    else if (action === 'advance' || action === 'answer') await gameAction(action === 'answer' ? 'answer' : 'action', index);
    else if (action === 'delete-quiz') {
      const quiz = library[index]; if (!confirm(t('deleteConfirm', { title: quiz.title }))) return;
      await api('/quizzes/' + quiz.id, { method: 'DELETE' });
      if (id === routeId) { library = library.filter(item => item.id !== quiz.id || item.source); renderHome(); popup(t('deleted')); }
    }
  } catch (error) {
    if (id === routeId) { if (action === 'save') editorError(error.message); else popup(error.message, true); }
  } finally { busy = false; controls.forEach(control => { control.disabled = false; }); }
});
window.addEventListener('popstate', () => {
  if (page === 'editor' && dirty && !confirm(t('unsaved'))) { history.pushState({}, '', homePath()); return; }
  loadRoute();
});
window.addEventListener('beforeunload', event => { if (page === 'editor' && dirty) { event.preventDefault(); event.returnValue = ''; } });
setInterval(drawClock, 100);
initialize().catch(error => { loadRoute(); popup(error.message, true); });

function renderAccessHome() {
  const label = session.signInLabel || 'OpenID Connect';
  shell(`<section class="panel account-home"><h1>${t('heroTitle')}</h1><p>${ux('Enter the PIN from your host or use the QR code to join.', 'Gib die PIN deines Hosts ein oder nutze den QR-Code zum Mitspielen.')}</p>${button(t('join'), 'join', { symbol: 'users' })}<hr><h2>${ux('Create or host a quiz', 'Quiz erstellen oder moderieren')}</h2><p>${ux('Your Quizrunde account is created the first time you sign in.', 'Dein Quizrunde-Konto wird bei der ersten Anmeldung angelegt.')}</p><a class="btn outline" href="${signinURL}">${enc(ux('Sign in with ' + label, 'Mit ' + label + ' anmelden'))}</a></section>`, '', 'join-page');
}
function quizImage(url) {
  return /^\/media\/[a-f0-9]{64}$/.test(url || '') ? `<img class="quiz-image" src="${enc(url)}" alt="${ux('Quiz illustration', 'Quizbild')}">` : '';
}
function imageEditor(url, target) {
  return `<div class="image-editor"><label>${target === 'cover' ? ux('Quiz cover image','Quiz-Titelbild') : ux('Question image','Fragebild')}<input type="file" data-image-upload="${target}" accept="image/png,image/jpeg,image/webp"></label><small>${ux('PNG, JPEG or WebP. Images are resized and metadata is removed before upload.', 'PNG, JPEG oder WebP. Bilder werden vor dem Upload verkleinert und Metadaten entfernt.')}</small>${quizImage(url)}${url ? `<button type="button" class="btn outline" data-do="remove-image" data-target="${target}">${ux('Remove image','Bild entfernen')}</button>` : ''}</div>`;
}
async function uploadImage(input) {
  const file = input.files[0]; if (!file) return;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error(ux('Choose a PNG, JPEG or WebP under 10 MB.', 'Wähle PNG, JPEG oder WebP unter 10 MB.'));
  const currentDraft = draft, questionIndex = selected, target = input.dataset.imageUpload;
  input.disabled = true;
  try {
    const bitmap = await createImageBitmap(file);
    const factor = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1,Math.round(bitmap.width * factor)); canvas.height = Math.max(1,Math.round(bitmap.height * factor));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',.85));
    if (!blob || blob.size > 2 * 1024 * 1024) throw new Error(ux('Image is too large. Choose a smaller image.', 'Bild ist zu groß. Wähle ein kleineres Bild.'));
    const response = await fetch('/api/media', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
    const result = await response.json(); if (!response.ok) throw new Error(result.error);
    if (draft !== currentDraft || page !== 'editor') return;
    if (target === 'cover') draft.image = result.image;
    else if (target === 'logo') draft.logo = result.image;
    else draft.questions[questionIndex].image = result.image;
    dirty = true; renderEditor();
  } finally { input.disabled = false; }
}
async function initialize() {
  session = await api('/session');
  if (new URLSearchParams(location.search).get('signin') === 'failed') {
    history.replaceState({}, '', homePath());
    popup(ux('Sign-in failed. Try again or contact your administrator.', 'Anmeldung fehlgeschlagen. Versuche es erneut oder wende dich an eure IT.'), true);
  }
  loadRoute();
}

async function shareDialog(quiz) {
  const path = '/quizzes/' + quiz.id + '/shares';
  const { shares } = await api(path);
  const dialog = openDialog(`<h2>${ux('Share quiz', 'Quiz teilen')}</h2><p>${enc(quiz.title)}</p><p>${ux('Ask the other host to copy their share ID from their account. They can host this quiz from their library.', 'Bitte den anderen Host um die Freigabe-ID aus seinem Konto. Er kann das Quiz dann aus seiner Bibliothek hosten.')}</p><form id="share-form"><label>${ux('Share ID', 'Freigabe-ID')}<input class="field" name="recipient" required maxlength="36" autocomplete="off"></label><button class="btn primary">${ux('Grant host access', 'Zum Hosten freigeben')}</button></form><ul class="dialog-list"></ul><p class="dialog-result" role="status"></p>`, 'mcp-dialog');
  const list = dialog.querySelector('.dialog-list');
  const status = dialog.querySelector('.dialog-result');
  const render = items => {
    list.innerHTML = items.map(({ id, name }) => `<li>${enc(name)} <button type="button" class="text-button" data-remove-share="${enc(id)}">${ux('Revoke', 'Widerrufen')}</button></li>`).join('');
  };
  render(shares);
  async function change(method, recipient) {
    status.textContent = '';
    try {
      render((await api(path, { method, body: { recipient } })).shares);
      status.textContent = ux('Access updated.', 'Freigabe aktualisiert.');
    } catch (error) { status.textContent = error.message; }
  }
  dialog.querySelector('#share-form').addEventListener('submit', event => {
    event.preventDefault();
    change('POST', event.target.elements.recipient.value.trim());
  });
  list.addEventListener('click', event => {
    if (event.target.dataset.removeShare) change('DELETE', event.target.dataset.removeShare);
  });
}

async function accountDialog() {
  if (!session.canHost) return renderAccessHome();
  const tokens = session.mcp ? (await api('/account/tokens')).tokens : [];
  const dialog = openDialog(`<h2>${enc(session.name)}</h2><label>${ux('Your share ID', 'Deine Freigabe-ID')}<input id="my-share-id" class="field" value="${enc(session.shareId)}" readonly></label><button type="button" class="btn outline" id="copy-share">${ux('Copy ID', 'ID kopieren')}</button><button type="button" class="btn outline" id="account-logout">${ux('Sign out','Abmelden')}</button>${session.mcp ? `<hr><h3>GitHub Copilot / MCP</h3><label>MCP URL<input class="field" value="${enc(location.origin + '/mcp')}" readonly></label><p>${ux('Access tokens expire after seven days.', 'Zugriffstokens laufen nach sieben Tagen ab.')}</p><label>${ux('Permission','Berechtigung')}<select id="token-scope" class="field"><option value="read">${ux('Read own quizzes','Eigene Quizze lesen')}</option><option value="write">${ux('Create and edit own quizzes','Eigene Quizze erstellen und bearbeiten')}</option></select></label><button type="button" class="btn primary" id="create-token">${ux('Create token','Token erstellen')}</button><ul class="dialog-list"></ul><div id="account-result" role="status"></div>` : ''}`, 'mcp-dialog');
  dialog.querySelector('#copy-share').onclick = async () => {
    try { await navigator.clipboard.writeText(session.shareId); popup(ux('Share ID copied.', 'Freigabe-ID kopiert.')); }
    catch { dialog.querySelector('#my-share-id').select(); }
  };
  dialog.querySelector('#account-logout').onclick = async () => {
    try {
      const response = await fetch('/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error(t('requestFailed'));
      library = [];
      localStorage.removeItem('qr.active');
      location.assign('/');
    } catch (error) { popup(error.message, true); }
  };
  if (!session.mcp) return;
  const list = dialog.querySelector('.dialog-list');
  const result = dialog.querySelector('#account-result');
  const render = items => {
    list.innerHTML = items.map(token => `<li>${enc(token.label)} · ${enc(new Date(token.expires).toLocaleDateString(getLanguage()))} <button type="button" class="text-button" data-revoke-token="${enc(token.id)}">${ux('Revoke','Widerrufen')}</button></li>`).join('');
  };
  render(tokens);
  dialog.addEventListener('click', async event => {
    const target = event.target;
    if (target.id !== 'create-token' && !target.dataset.revokeToken) return;
    target.disabled = true;
    try {
      if (target.id === 'create-token') {
        const { token } = await api('/account/tokens', { method: 'POST', body: { write: dialog.querySelector('#token-scope').value === 'write' } });
        result.innerHTML = `<label>${ux('Copy this token now. It is shown once.', 'Kopiere den Token jetzt. Er wird einmal angezeigt.')}<input class="field" value="${enc(token)}" readonly spellcheck="false"></label>`;
        result.querySelector('input').select();
      } else {
        await api('/account/tokens/' + target.dataset.revokeToken, { method: 'DELETE' });
        result.textContent = ux('Token revoked.', 'Token widerrufen.');
      }
      render((await api('/account/tokens')).tokens);
    } catch (error) { result.textContent = error.message; }
    finally { target.disabled = false; }
  });
}
