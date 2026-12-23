import { movies } from './movies.js';
import { RULES, matchesMovie, resolveRound, shuffled } from './rules.js';

const $ = id => document.getElementById(id);
const fmt = value => new Intl.NumberFormat('ru-RU').format(value);
let state, order, index, results, startedAt, raf, transition, session = 0, active = false;
let loaded = false;
const cached = new Map();

async function preload() {
  await Promise.all(movies.map(movie => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => { cached.set(movie.image, image); resolve(); };
    image.onerror = () => reject(new Error('Не удалось загрузить кадр.'));
    image.src = 'images/' + movie.image;
  })));
  loaded = true;
}

function screen(name) {
  for (const id of ['start', 'game', 'finish']) $(id).hidden = id !== name;
  $('restart').hidden = name !== 'game';
}
function cancel() {
  active = false;
  cancelAnimationFrame(raf);
  clearTimeout(transition);
  session++;
}
function hud() {
  $('health-value').textContent = state.health + ' / 100';
  $('health-fill').style.width = state.health + '%';
  $('health-fill').style.background = state.health <= 40 ? 'var(--red)' : 'var(--green)';
  $('health-track').setAttribute('aria-valuenow', state.health);
  $('score').textContent = fmt(state.score);
  $('round-no').textContent = String(index + 1).padStart(2, '0');
  $('dots').replaceChildren(...order.map((_, i) => {
    const dot = document.createElement('span');
    dot.className = 'dot ' + (results[i] ?? (i === index ? 'active' : ''));
    dot.title = 'Раунд ' + (i + 1) + (results[i] === 'good' ? ': верно' : results[i] === 'bad' ? ': ошибка' : '');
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
  cancel();
  const token = session;
  $('play').disabled = true;
  $('again').disabled = true;
  try {
    if (!loaded) {
      $('load-status').textContent = 'Загружаем десять кадров…';
      await preload();
    }
    if (token !== session) return;
    order = shuffled(movies);
    state = { score: 0, health: RULES.maxHealth, correct: 0 };
    index = 0;
    results = [];
    screen('game');
    nextRound();
  } catch (error) {
    if (token !== session) return;
    screen('start');
    $('load-status').textContent = 'Кадры не загрузились. Попробуй начать ещё раз.';
  } finally {
    $('play').disabled = false;
    $('again').disabled = false;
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
  // Cached image has already loaded; allow it to render before starting the timer.
  const frame = $('frame');
  frame.src = cached.get(movie.image).src;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (token !== session) return;
    $('answer').disabled = false;
    $('submit').disabled = false;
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
  const result = resolveRound(state, correct, elapsed);
  state = { score: result.score, health: result.health, correct: result.correct };
  results[index] = result.valid ? 'good' : 'bad';
  hud();
  paintTime(Math.max(0, RULES.roundMs - elapsed));
  $('feedback').className = 'feedback ' + results[index];
  const title = order[index].title + ' (' + order[index].year + ')';
  $('feedback').textContent = result.valid ? 'Верно! ' + title + ' · +' + fmt(result.earned) + ' очков' : (timeout ? 'Время вышло!' : 'Неверно!') + ' ' + title + ' · −20 здоровья';
  if (!state.health) { end(); return; }
  const token = session;
  transition = setTimeout(() => {
    if (token !== session) return;
    if (index + 1 >= order.length) end();
    else { index++; nextRound(); }
  }, 1250);
}
function end() {
  cancel();
  screen('finish');
  $('end-title').textContent = state.health === 0 ? 'Игра окончена' : state.correct === movies.length ? 'Идеальное прохождение!' : 'Все раунды пройдены';
  $('end-description').textContent = state.health === 0 ? 'Здоровье закончилось. Попробуй ещё раз!' : 'Ты завершил все десять раундов.';
  $('end-score').textContent = fmt(state.score);
  $('end-health').textContent = state.health + ' / 100';
  $('end-correct').textContent = state.correct + ' / 10';
  $('again').focus();
}
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!active || !$('answer').value.trim()) return;
  const elapsed = performance.now() - startedAt;
  settle(matchesMovie($('answer').value, order[index]), elapsed >= RULES.roundMs, elapsed);
});
$('play').addEventListener('click', start);
$('again').addEventListener('click', start);
$('restart').addEventListener('click', () => { cancel(); screen('start'); $('load-status').textContent = 'Принимаются названия на русском и английском.'; $('play').focus(); });
