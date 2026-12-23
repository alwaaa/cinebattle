import { movies } from './movies.js';
import { RULES, matchesMovie, resolveRound, skipRound, shuffled } from './rules.js';
import { createPlayerDialog } from './src/player-dialog.js';
import { createLeaderboard } from './src/leaderboard.js';
import { saveResult } from './src/results-api.js';

let audio;

function enableAudio() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  } catch {
    // Audio is optional when unavailable or blocked by the browser.
  }
}

function playFeedback(correct) {
  if (audio?.state !== 'running') return;
  const notes = correct ? [523.25, 659.25, 783.99] : [392, 311.13];
  const duration = correct ? 0.14 : 0.19;
  const now = audio.currentTime;
  notes.forEach((frequency, index) => {
    const start = now + index * 0.085;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = correct ? 'sine' : 'triangle';
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    tone.connect(gain);
    gain.connect(audio.destination);
    tone.start(start);
    tone.stop(start + duration);
  });
}

const $ = id => document.getElementById(id);
const fmt = value => new Intl.NumberFormat('ru-RU').format(value);
const answerHint = 'Принимаются названия на русском и английском.';
const frameTimeoutMs = 18000;
const preparationTimeoutMs = 30000;
let state, order, index, results, startedAt, raf, transition, session = 0, active = false;
let player, pendingResult;
let healthAnimation;
const cached = new Map();

function loadFrame(file, signal) {
  if (cached.has(file)) return Promise.resolve(cached.get(file));
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(fail, frameTimeoutMs);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
      image.onload = null;
      image.onerror = null;
    }
    function fail() {
      cleanup();
      image.removeAttribute('src');
      reject(new Error('Не удалось загрузить кадр.'));
    }
    image.onload = () => {
      cleanup();
      cached.set(file, image.src);
      resolve(image.src);
    };
    image.onerror = fail;
    signal.addEventListener('abort', fail, { once: true });
    image.src = 'images/' + file;
  });
}

async function prepareMovie(movie, signal) {
  for (const file of shuffled(movie.frames)) {
    signal.throwIfAborted();
    try {
      return { ...movie, frame: await loadFrame(file, signal) };
    } catch {
      // Try another frame before replacing the film.
    }
  }
  return null;
}

async function prepareGame() {
  const signal = AbortSignal.timeout(preparationTimeoutMs);
  const candidates = shuffled(movies);
  const selected = candidates.splice(0, RULES.rounds);
  const rounds = await Promise.all(selected.map(async movie => {
    let round = await prepareMovie(movie, signal);
    while (!round && candidates.length) {
      round = await prepareMovie(candidates.shift(), signal);
    }
    return round;
  }));
  if (rounds.length < RULES.rounds || rounds.some(round => !round)) {
    throw new Error('Не хватает кадров для партии.');
  }
  return rounds;
}

function screen(name) {
  for (const id of ['start', 'game', 'finish', 'leaderboard']) $(id).hidden = id !== name;
  $('restart').hidden = name !== 'game';
}
function cancel() {
  active = false;
  cancelAnimationFrame(raf);
  clearTimeout(transition);
  healthAnimation?.cancel();
  healthAnimation = null;
  session++;
}
function showHealthLoss(previous, current) {
  healthAnimation?.cancel();
  const loss = $('health-loss');
  const amount = Math.max(0, previous - current);
  if (!amount || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  loss.style.left = current / RULES.maxHealth * 100 + '%';
  healthAnimation = loss.animate([
    { width: amount / RULES.maxHealth * 100 + '%' },
    { width: '0%' }
  ], { duration: 850, delay: 250, easing: 'ease-in-out', fill: 'backwards' });
}
function hud() {
  $('health-value').textContent = state.health + ' / 100';
  $('health-fill').style.width = state.health + '%';
  $('health-track').setAttribute('aria-valuenow', state.health);
  $('score').textContent = fmt(state.score);
  $('round-no').textContent = String(index + 1).padStart(2, '0');
  $('dots').replaceChildren(...order.map((_, i) => {
    const dot = document.createElement('span');
    dot.className = 'dot ' + (results[i] ?? (i === index ? 'active' : ''));
    dot.title = 'Раунд ' + (i + 1) + (results[i] === 'good' ? ': верно' : results[i] === 'bad' ? ': ошибка' : results[i] === 'skipped' ? ': пропущен' : '');
    return dot;
  }));
}
function paintTime(remaining) {
  $('time').textContent = (Math.ceil(remaining / 100) / 10).toFixed(1) + ' с';
  $('time-fill').style.width = remaining / RULES.roundMs * 100 + '%';
  $('time-fill').style.background = remaining <= 3000 ? 'var(--red)' : 'var(--accent)';
  $('time').style.color = remaining <= 3000 ? 'var(--red)' : 'var(--accent)';
  $('time-track').setAttribute('aria-valuenow', (remaining / 1000).toFixed(1));
}
function tick(now) {
  if (!active) return;
  const elapsed = now - startedAt;
  paintTime(Math.max(0, RULES.roundMs - elapsed));
  if (elapsed >= RULES.roundMs) settle(false, true, elapsed);
  else raf = requestAnimationFrame(tick);
}
async function start() {
  enableAudio();
  cancel();
  const token = session;
  $('play').disabled = true;
  $('again').disabled = true;
  $('open-leaderboard').disabled = true;
  $('finish-home').disabled = true;
  try {
    $('load-status').textContent = 'Загружаем кадры…';
    const rounds = await prepareGame();
    if (token !== session) return;
    order = rounds;
    state = { score: 0, health: RULES.maxHealth, correct: 0 };
    index = 0;
    results = [];
    screen('game');
    $('load-status').textContent = answerHint;
    nextRound();
  } catch (error) {
    if (token !== session) return;
    screen('start');
    $('load-status').textContent = 'Кадры не загрузились. Попробуй начать ещё раз.';
  } finally {
    $('play').disabled = false;
    $('again').disabled = false;
    $('open-leaderboard').disabled = false;
    $('finish-home').disabled = false;
  }
}
function nextRound() {
  const token = session, movie = order[index];
  active = false;
  hud();
  paintTime(RULES.roundMs);
  $('feedback').className = 'feedback';
  $('feedback').textContent = 'Нажми Enter, чтобы отправить ответ.';
  $('answer').value = '';
  $('answer').disabled = true;
  $('submit').disabled = true;
  $('skip').disabled = true;
  // Cached image has already loaded; allow it to render before starting the timer.
  const frame = $('frame');
  frame.src = movie.frame;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (token !== session) return;
    $('answer').disabled = false;
    $('submit').disabled = false;
    $('skip').disabled = false;
    $('answer').focus({preventScroll:true});
    startedAt = performance.now();
    active = true;
    raf = requestAnimationFrame(tick);
  }));
}
function settle(correct, timeout, elapsed) {
  if (!active) return;
  active = false;
  cancelAnimationFrame(raf);
  $('answer').disabled = true;
  $('submit').disabled = true;
  $('skip').disabled = true;
  const result = resolveRound(state, correct, elapsed);
  playFeedback(result.valid);
  const previousHealth = state.health;
  state = { score: result.score, health: result.health, correct: result.correct };
  results[index] = result.valid ? 'good' : 'bad';
  hud();
  if (!result.valid) showHealthLoss(previousHealth, state.health);
  paintTime(Math.max(0, RULES.roundMs - elapsed));
  $('feedback').className = 'feedback ' + results[index];
  const title = order[index].title + ' (' + order[index].year + ')';
  $('feedback').textContent = result.valid ? 'Верно! ' + title + ' · +' + fmt(result.earned) + ' очков' : (timeout ? 'Время вышло!' : 'Неверно!') + ' ' + title + ' · −20 здоровья';
  const token = session;
  transition = setTimeout(() => {
    if (token !== session) return;
    if (!state.health || index + 1 >= order.length) end();
    else { index++; nextRound(); }
  }, 1250);
}
async function persistResult() {
  if (!pendingResult) return;
  const result = pendingResult;
  $('save-status').textContent = 'Сохраняем результат…';
  $('retry-save').hidden = true;
  try {
    const mode = await saveResult(result.player, result.score, result.health, result.id);
    if (pendingResult !== result) return;
    pendingResult = null;
    $('save-status').textContent = mode === 'local'
      ? 'Результат сохранён в этом браузере.'
      : 'Результат сохранён в лидерборде.';
  } catch {
    if (pendingResult !== result) return;
    $('save-status').textContent = 'Не удалось сохранить результат.';
    $('retry-save').hidden = false;
  }
}
function end() {
  cancel();
  screen('finish');
  $('end-title').textContent = state.health === 0 ? 'Игра окончена' : state.correct === order.length ? 'Идеальное прохождение!' : 'Все раунды пройдены';
  $('end-description').textContent = state.health === 0 ? 'Здоровье закончилось. Попробуй ещё раз!' : 'Ты завершил все десять раундов.';
  $('end-score').textContent = fmt(state.score);
  $('end-health').textContent = state.health + ' / 100';
  $('end-correct').textContent = state.correct + ' / ' + order.length;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  pendingResult = { player, score: state.score, health: state.health, id };
  void persistResult();
  $('again').focus();
}
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!active || !$('answer').value.trim()) return;
  const elapsed = performance.now() - startedAt;
  settle(matchesMovie($('answer').value, order[index]), elapsed >= RULES.roundMs, elapsed);
});
$('skip').addEventListener('click', () => {
  if (!active) return;
  active = false;
  cancelAnimationFrame(raf);
  const previousHealth = state.health;
  state = skipRound(state);
  results[index] = 'skipped';
  $('answer').disabled = true;
  $('submit').disabled = true;
  $('skip').disabled = true;
  hud();
  showHealthLoss(previousHealth, state.health);
  const token = session;
  transition = setTimeout(() => {
    if (token !== session) return;
    if (!state.health || index + 1 >= order.length) end();
    else { index++; nextRound(); }
  }, 1250);
});
const askPlayer = createPlayerDialog();
async function play() {
  const selected = await askPlayer();
  if (!selected) return;
  player = selected;
  await start();
}
createLeaderboard({ showScreen: screen });
$('play').addEventListener('click', play);
$('again').addEventListener('click', play);
$('retry-save').addEventListener('click', persistResult);
$('finish-home').addEventListener('click', () => {
  screen('start');
  $('play').focus();
});
$('restart').addEventListener('click', () => {
  cancel();
  screen('start');
  $('play').focus();
});
