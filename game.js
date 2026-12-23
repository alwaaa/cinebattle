import { movies } from './movies.js';
import { RULES, isRewardRound, matchesMovie, resolveRound, rewardChoices, roundDurationMs, skipRound, shuffled } from './rules.js';
import { acquireItem, createInventory } from './src/inventory.js';
import { renderInventory, renderReward } from './src/item-ui.js';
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
let state, order, index, results, startedAt, durationMs, raf, transition, session = 0;
let phase = 'idle', reward, offeredRounds;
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
  phase = 'idle';
  cancelAnimationFrame(raf);
  clearTimeout(transition);
  healthAnimation?.cancel();
  healthAnimation = null;
  reward = null;
  offeredRounds = new Set();
  $('reward').hidden = true;
  $('reward-choices').replaceChildren();
  $('round-view').hidden = true;
  $('frame').removeAttribute('src');
  setAnswerEnabled(false);
  session++;
}
function setAnswerEnabled(enabled) {
  for (const id of ['answer', 'submit', 'skip']) $(id).disabled = !enabled;
}
function healthLabel() {
  return state.health + ' / ' + state.maxHealth;
}
function showHealthLoss(previous, current) {
  healthAnimation?.cancel();
  const loss = $('health-loss');
  const amount = Math.max(0, previous - current);
  if (!amount || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  loss.style.left = current / state.maxHealth * 100 + '%';
  healthAnimation = loss.animate([
    { width: amount / state.maxHealth * 100 + '%' },
    { width: '0%' }
  ], { duration: 850, delay: 250, easing: 'ease-in-out', fill: 'backwards' });
}
function hud() {
  $('health-value').textContent = healthLabel();
  $('health-fill').style.width = state.health / state.maxHealth * 100 + '%';
  $('health-track').setAttribute('aria-valuemax', state.maxHealth);
  $('health-track').setAttribute('aria-valuenow', state.health);
  $('score').textContent = fmt(state.score);
  $('round-no').textContent = String(index + 1).padStart(2, '0');
  renderInventory($('inventory'), state.inventory, state.health);
}
function paintDots() {
  $('dots').replaceChildren(...order.map((_, i) => {
    const dot = document.createElement('span');
    dot.className = 'dot ' + (results[i] ?? (i === index ? 'active' : ''));
    dot.title = 'Раунд ' + (i + 1) + (results[i] === 'good' ? ': верно' : results[i] === 'bad' ? ': ошибка' : results[i] === 'skipped' ? ': пропущен' : '');
    return dot;
  }));
}
function paintTime(remaining) {
  $('time').textContent = (Math.ceil(remaining / 100) / 10).toFixed(1) + ' с';
  $('time-fill').style.width = remaining / durationMs * 100 + '%';
  $('time-fill').style.background = remaining <= 3000 ? 'var(--red)' : 'var(--accent)';
  $('time').style.color = remaining <= 3000 ? 'var(--red)' : 'var(--accent)';
  $('time-track').setAttribute('aria-valuenow', remaining / 1000);
}
function tick(now) {
  if (phase !== 'active') return;
  const elapsed = Math.max(0, now - startedAt);
  paintTime(Math.max(0, durationMs - elapsed));
  if (elapsed >= durationMs) settle(false, elapsed);
  else raf = requestAnimationFrame(tick);
}
async function start() {
  enableAudio();
  cancel();
  phase = 'loading';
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
    state = { score: 0, health: RULES.maxHealth, maxHealth: RULES.maxHealth, correct: 0, inventory: createInventory() };
    index = 0;
    results = [];
    screen('game');
    $('load-status').textContent = answerHint;
    openReward();
  } catch (error) {
    if (token !== session) return;
    cancel();
    screen('start');
    $('load-status').textContent = 'Кадры не загрузились. Попробуй начать ещё раз.';
  } finally {
    $('play').disabled = false;
    $('again').disabled = false;
    $('open-leaderboard').disabled = false;
    $('finish-home').disabled = false;
  }
}
function openReward() {
  if (offeredRounds.has(index)) return;
  offeredRounds.add(index);
  phase = 'reward';
  const offer = rewardChoices(state);
  reward = offer;
  setAnswerEnabled(false);
  $('round-view').hidden = true;
  $('reward').hidden = false;
  hud();
  const choices = $('reward-choices');
  renderReward(choices, offer, item => {
    if (phase !== 'reward' || reward !== offer) return;
    reward = null;
    for (const card of choices.children) card.disabled = true;
    const previousHealth = state.health;
    state = acquireItem(state, item);
    $('reward').hidden = true;
    choices.replaceChildren();
    nextRound();
    showHealthLoss(previousHealth, state.health);
  });
  $('reward-title').focus();
}
function nextRound() {
  const token = session, movie = order[index];
  phase = 'presenting';
  durationMs = roundDurationMs(state.inventory);
  hud();
  paintDots();
  $('round-view').hidden = false;
  $('time-track').setAttribute('aria-valuemax', durationMs / 1000);
  paintTime(durationMs);
  $('feedback').className = 'feedback';
  $('feedback').textContent = 'Нажми Enter, чтобы отправить ответ.';
  $('answer').value = '';
  // Cached image has already loaded; allow it to render before starting the timer.
  const frame = $('frame');
  frame.src = movie.frame;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (token !== session || phase !== 'presenting') return;
    setAnswerEnabled(true);
    $('answer').focus({preventScroll:true});
    startedAt = performance.now();
    phase = 'active';
    raf = requestAnimationFrame(tick);
  }));
}
function settle(correct, elapsed, skipped = false) {
  if (phase !== 'active') return;
  phase = 'feedback';
  cancelAnimationFrame(raf);
  setAnswerEnabled(false);
  const timeout = elapsed >= durationMs;
  skipped &&= !timeout;
  const previousHealth = state.health;
  const result = skipped
    ? { ...skipRound(state), valid: false, earned: 0 }
    : resolveRound(state, correct, elapsed, durationMs);
  const { valid, earned, ...nextState } = result;
  state = nextState;
  if (!skipped) playFeedback(valid);
  results[index] = skipped ? 'skipped' : valid ? 'good' : 'bad';
  hud();
  paintDots();
  if (!valid) showHealthLoss(previousHealth, state.health);
  paintTime(Math.max(0, durationMs - elapsed));
  $('feedback').className = 'feedback ' + results[index];
  const title = order[index].title + ' (' + order[index].year + ')';
  const damage = previousHealth - state.health;
  const failureText = skipped ? 'Раунд пропущен.' : (timeout ? 'Время вышло! ' : 'Неверно! ') + title;
  $('feedback').textContent = valid
    ? 'Верно! ' + title + ' · +' + fmt(earned) + ' очков'
    : failureText + (damage ? ' · −' + damage + ' здоровья' : ' · Второй дубль защитил от урона');
  const token = session;
  transition = setTimeout(() => {
    if (token !== session || phase !== 'feedback') return;
    const completed = index + 1;
    if (state.health === 0 || completed >= order.length) {
      end();
    } else {
      index = completed;
      if (isRewardRound(completed, order.length)) openReward();
      else nextRound();
    }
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
  $('end-description').textContent = state.health === 0 ? 'Здоровье закончилось. Попробуй ещё раз!' : 'Ты завершил все раунды.';
  $('end-score').textContent = fmt(state.score);
  $('end-health').textContent = healthLabel();
  $('end-correct').textContent = state.correct + ' / ' + order.length;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  pendingResult = { player, score: state.score, health: state.health, id };
  void persistResult();
  $('again').focus();
}
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  if (phase !== 'active' || !$('answer').value.trim()) return;
  const elapsed = performance.now() - startedAt;
  settle(matchesMovie($('answer').value, order[index]), elapsed);
});
$('skip').addEventListener('click', () => {
  if (phase === 'active') settle(false, performance.now() - startedAt, true);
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
  state = null;
  screen('start');
  $('play').focus();
});
