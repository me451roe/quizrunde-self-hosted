// Synthesized soundtrack and game cues.
import { revealTime, celebrationTime } from './finale.js';
let context, master, bus, timer, enabled = false, phase = '', phaseKey = '';
let wanted = localStorage.getItem('qr.music') === 'on', activation;
let origin = 0, questionEnd = Infinity, ranks = [], next = 0, beat = 0;
const sources = new Set();
let lastAnswerKey = '';
function answerCue(at) {
  if (lastAnswerKey === phaseKey || elapsed() > .9) return;
  lastAnswerKey = phaseKey;
  voice(92, at, .23, .24, 'sine', 46);
  [7, 14, 19].forEach((note, i) => voice(pitch(note), at + .07 + i * .075, .5, .19, 'triangle'));
  chord([0, 4, 7, 12], at + .23, .9, .08);
}
const pitch = (semitones, base = 146.832) => base * 2 ** (semitones / 12);
function voice(frequency, at, duration, volume, type = 'sine', glide) {
  const oscillator = context.createOscillator(), gain = context.createGain();
  oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, at);
  if (glide) oscillator.frequency.exponentialRampToValueAtTime(glide, at + duration);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + Math.min(.025, duration / 5));
  gain.gain.exponentialRampToValueAtTime(.0001, at + duration);
  oscillator.connect(gain); gain.connect(bus); sources.add(oscillator);
  oscillator.onended = () => { sources.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
  oscillator.start(at); oscillator.stop(at + duration + .02);
}
function chord(notes, at, duration, volume = .07) {
  notes.forEach(note => voice(pitch(note), at, duration, volume, 'triangle'));
}
function medal(rank, at) {
  voice(90, at, .22, .25, 'sine', 38);
  const notes = rank === 1 ? [12, 16, 19, 24] : rank === 2 ? [7, 12, 16] : [0, 7, 12];
  notes.forEach((note, i) => voice(pitch(note), at + i * .085, .65, .14, 'triangle'));
  chord(rank === 1 ? [0, 4, 7, 12] : [0, 7], at + .16, 1, .07);
}
function fanfare(at) {
  [12, 16, 19, 24, 19, 24].forEach((note, i) => voice(pitch(note), at + i * .15, .55, .16, 'triangle'));
  chord([0, 4, 7, 12], at + .75, 1.7, .09);
  [24, 28, 31, 36].forEach((note, i) => voice(pitch(note), at + .85 + i * .13, 1.2, .07));
}
function elapsed() { return Math.max(0, (performance.now() - origin) / 1000); }
function schedule() {
  if (!bus || document.hidden || !enabled || context.state !== 'running') return;
  if (phase !== 'lobby' && phase !== 'question') return;
  const now = context.currentTime;
  next = Math.max(next, now + .01);
  while (next < now + .15) {
    const questioning = phase === 'question';
    const left = (questionEnd - performance.now()) / 1000;
    if (questioning && left <= 0) return;
    const urgent = questioning && left <= 5;
    const step = questioning ? (urgent ? .26 : .39) : .48;
    const root = questioning ? [0, -2, -5, -1][Math.floor(beat / 16) % 4] : [0, 5, 7, 5][Math.floor(beat / 16) % 4];
    // Low heartbeat, minor suspended harmony and a restrained high pulse.
    if (beat % 2 === 0) {
      voice(pitch(root - 24), next, .32, .22, 'sine');
      voice(pitch(root - 12), next, .27, .12, 'triangle');
      voice(pitch(root - 24), next + .11, .15, .11, 'sine');
    }
    if (beat % 8 === 0) chord([root - 12, root + 3, root + 7, root + 14], next, step * 7, .035);
    const sequence = questioning ? [0, 7, 3, 10, 7, 14, 3, 7] : [12, 7, 15, 7, 12, 19, 15, 7];
    voice(pitch(root + sequence[beat % 8]), next, step * .8, questioning ? .085 : .06, 'triangle');
    if (urgent) voice(pitch(24), next, .055, .05);
    beat++; next += step;
  }
}
function stop() {
  clearInterval(timer); timer = undefined;
  if (bus) {
    bus.gain.cancelScheduledValues(context.currentTime);
    bus.gain.setTargetAtTime(0, context.currentTime, .015);
    for (const source of sources) { try { source.stop(context.currentTime + .06); } catch {} }
    const previous = bus; setTimeout(() => previous.disconnect(), 100); bus = undefined;
  }
}
function start() {
  stop();
  if (!context || context.state !== 'running' || !enabled || document.hidden || !phase) return;
  bus = context.createGain(); bus.connect(master); bus.gain.value = .85;
  const at = context.currentTime + .04;
  if (phase === 'lobby' || phase === 'question') {
    next = at; beat = 0; schedule(); timer = setInterval(schedule, 70);
  } else if (['reveal', 'scoreboard'].includes(phase)) {
    answerCue(at);
  } else if (phase === 'finished' && ranks.length) {
    const passed = elapsed(), count = ranks.length;
    if (passed < .25) [0, .12, .24, .36].forEach((offset, i) => voice(105 + i * 12, at + offset, .12, .1, 'triangle', 48));
    ranks.forEach(rank => { const delay = revealTime(rank, count) - passed; if (delay >= 0) medal(rank, at + delay); });
    const delay = celebrationTime(count) - passed;
    if (delay >= 0) fanfare(at + delay);
  }
}
function announce() { document.dispatchEvent(new Event('quiz-audio-change')); }
function remember(value) {
  wanted = value;
  try { localStorage.setItem('qr.music', value ? 'on' : 'off'); } catch {}
}
function prepareAudio() {
  // Safari can otherwise classify Web Audio as ambient and silence it on phones.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  if (context && context.state !== 'closed') return;
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) throw new Error('Audio is not supported in this browser.');
  context = new Audio({ latencyHint: 'interactive' });
  master = context.createGain(); master.gain.value = .38;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14; limiter.knee.value = 12; limiter.ratio.value = 8;
  master.connect(limiter); limiter.connect(context.destination);
  context.addEventListener('statechange', () => {
    if (context.state === 'running' && enabled && wanted) start();
    else if (context.state !== 'running') stop();
    announce();
  });
}
function activateAudio() {
  if (activation) return activation;
  prepareAudio();
  remember(true);
  let timeout;
  // Call resume directly in the tap handler, before waiting for anything else.
  const resumed = context.resume();
  activation = Promise.race([
    resumed,
    new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Tap to resume audio.')), 1800); }),
  ]).then(() => {
    if (context.state !== 'running') throw new Error('Tap to resume audio.');
    enabled = true; start();
    announce(); return true;
  }).catch(error => { enabled = false; stop(); announce(); throw error; }).finally(() => { clearTimeout(timeout); activation = undefined; });
  return activation;
}
export async function toggleMusic() {
  if (enabled && context?.state === 'running') {
    enabled = false; remember(false); stop(); announce(); return false;
  }
  return activateAudio();
}
export function musicEnabled() { return enabled && context?.state === 'running'; }
export function musicNeedsGesture() { return wanted && !musicEnabled(); }
export function setMusicPhase(value, { key = '', elapsed: passed = 0, remainingSeconds = Infinity, places = [] } = {}) {
  if (phase === value && phaseKey === key) return;
  phase = value; phaseKey = key; origin = performance.now() - passed * 1000;
  questionEnd = performance.now() + remainingSeconds * 1000; ranks = places;
  start();
  if (wanted && phase && (!context || context.state !== 'running')) recover();
}
function recover() {
  if (!wanted || !phase || document.hidden) return;
  activateAudio().catch(() => { /* The button offers a fresh user gesture. */ });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else recover(); });
window.addEventListener('pageshow', recover);
window.addEventListener('focus', recover);
for (const event of ['pointerdown', 'keydown']) {
  document.addEventListener(event, event => {
    if (event.target.closest?.('[data-do="music"]')) return;
    if (wanted && (!context || context.state !== 'running')) recover();
  }, { capture: true, passive: true });
}
