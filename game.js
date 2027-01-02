import { loadFrame } from './src/movie-catalog.js';
import { gameRequest, requestMove, retryResult, revealFrame } from './src/session-api.js';
import { createPendingResults } from './src/local-results.js';
import { CLASSIC_MODE } from './src/classic-mode.js';
import { ENDLESS_MODE } from './src/endless-mode.js';
import { RULES } from './rules.js';
import { showBossIntro, renderBossHud, showVictory, closeBossScreen } from './src/boss-screen.js';
import { ITEMS } from './src/items.js';
import { createItemCatalogPage, renderInventory, renderReward } from './src/item-ui.js';
import { renderEventStatus, showEvent, closeEvent } from './src/event-ui.js';
import { createPlayerDialog } from './src/player-dialog.js';
import { createModeSelection } from './src/mode-selection.js';
import { createLeaderboard } from './src/leaderboard.js';
import { createResultQueue } from './src/results-api.js';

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

function playFeedback(outcome) {
  if (audio?.state !== 'running') return;
  const correct = outcome === 'correct', partial = outcome === 'partial';
  const notes = partial ? [440, 554.37] : correct ? [523.25, 659.25, 783.99] : [392, 311.13];
  const duration = partial ? 0.12 : correct ? 0.14 : 0.19;
  const now = audio.currentTime;
  notes.forEach((frequency, index) => {
    const start = now + index * 0.085;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = correct || partial ? 'sine' : 'triangle';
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
const timerRow = $('time-row');
const fmt = new Intl.NumberFormat('ru-RU').format;
const partialPercent = fmt(RULES.partialAnswerMultiplier * 100) + '%';
$('partial-percent').textContent = partialPercent;
const timeLabel = $('time');
const timeFill = $('time-fill');
const timeTrack = $('time-track');
let mode, state, currentRound, completedRounds, results, fight, multiplier;
let gameToken, version;
let displayAck, objectUrl;
function releaseImage() {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
}
let startedAt, durationMs, raf, transition, session = 0;
let phase = 'idle', loadingController;
let player, finishedResultId;
let healthAnimation;
function screen(name) {
  for (const id of ['start', 'game', 'finish', 'leaderboard', 'item-catalog', 'how-to-play']) $(id).hidden = id !== name;
  $('home-nav').hidden = name !== 'start';
  $('restart').hidden = name !== 'game';
}
function cancel() {
  session++;
  loadingController?.abort();
  displayAck = null;
  releaseImage();
  if (gameToken) void gameRequest('act', { token: gameToken, action: 'cancel' }).catch(() => {});
  gameToken = null;
  phase = 'idle';
  cancelAnimationFrame(raf);
  clearTimeout(transition);
  healthAnimation?.cancel();
  healthAnimation = null;
  fight = null;
  closeEvent();
  closeBossScreen();
  currentRound = null;
  $('reward').hidden = true;
  $('reward-choices').replaceChildren();
  $('round-view').hidden = true;
  $('frame-wait').hidden = true;
  $('show-results').hidden = true;
  $('frame').removeAttribute('src');
  setAnswerEnabled(false);
  setStartControls(false);
}
function setStartControls(disabled) {
  for (const id of ['play', 'again', 'open-leaderboard', 'open-items', 'open-rules', 'finish-home']) $(id).disabled = disabled;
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
  loss.style.width = amount / state.maxHealth * 100 + '%';
  healthAnimation = loss.animate([
    { opacity: 1, offset: 0 },
    { opacity: 1, offset: .4 },
    { opacity: 0, offset: 1 }
  ], { duration: 1200, easing: 'ease-in-out' });
}
function displayMetric(id, text) {
  const metric = $(id);
  metric.textContent = text;
  metric.style.setProperty('--characters', text.length);
}
function hud() {
  renderEventStatus(state, fight?.battle.rehearsal);
  if (fight) return renderBossHud(fight, state.score, phase !== 'feedback');
  $('health-value').textContent = healthLabel();
  $('health-fill').style.width = state.health / state.maxHealth * 100 + '%';
  $('health-track').setAttribute('aria-valuemax', state.maxHealth);
  $('health-track').setAttribute('aria-valuenow', state.health);
  displayMetric('score', fmt(state.score));
  const betweenRounds = phase === 'feedback' || phase === 'event' || (phase === 'reward' && completedRounds > 0);
  const roundNumber = completedRounds + (betweenRounds ? 0 : 1);
  $('round-no').textContent = String(roundNumber).padStart(2, '0');
  displayMetric('multiplier', '×' + fmt(multiplier));
  renderInventory($('inventory'), state.inventory);
}
function paintDots() {
  if (!results) return;
  const labels = { good: ': верно', partial: ': франшиза угадана', bad: ': ошибка', skipped: ': пропущен' };
  $('dots').replaceChildren(...Array.from({ length: mode.rounds }, (_, i) => {
    const dot = document.createElement('span');
    const active = phase !== 'feedback' && i === completedRounds;
    dot.className = 'dot ' + (results[i] ?? (active ? 'active' : ''));
    dot.title = 'Раунд ' + (i + 1) + (labels[results[i]] ?? '');
    return dot;
  }));
}
function paintTime(remaining) {
  timeFill.style.transform = 'scaleX(' + remaining / durationMs + ')';
  const label = (Math.ceil(remaining / 100) / 10).toFixed(1) + ' с';
  if (timeLabel.textContent !== label) {
    timeLabel.textContent = label;
    timerRow.classList.toggle('is-urgent', remaining <= 3000);
    timeTrack.setAttribute('aria-valuenow', remaining / 1000);
  }
}
function tick(now) {
  if (phase !== 'active') return;
  const elapsed = Math.max(0, now - startedAt);
  paintTime(Math.max(0, durationMs - elapsed));
  if (elapsed >= durationMs) settle('timeout', elapsed);
  else raf = requestAnimationFrame(tick);
}
const byId = new Map(ITEMS.map(item => [item.id, item]));
const asItems = ids => ids.map(id => byId.get(id));

function waitForRetry(signal, message = 'Связь с сервером прервалась.') {
  const panel = $('frame-wait');
  const retry = $('retry-frame');
  const wasHidden = panel.hidden;
  panel.hidden = false;
  $('frame-status').textContent = message;
  retry.hidden = false;
  retry.focus();
  return new Promise((resolve, reject) => {
    function cleanup() {
      signal.removeEventListener('abort', abort);
      retry.onclick = null;
      retry.hidden = true;
      panel.hidden = wasHidden;
    }
    function abort() { cleanup(); reject(signal.reason); }
    signal.addEventListener('abort', abort, { once: true });
    retry.onclick = () => { cleanup(); resolve(); };
  });
}

function sync(view) {
  state = view.state;
  completedRounds = view.completed;
  multiplier = view.multiplier;
  fight = view.fight;
  version = view.version;
}

async function move(action, fields = {}) {
  const { signal } = loadingController;
  try {
    const view = await requestMove({ token: gameToken, version, action, ...fields }, signal, waitForRetry);
    if (signal.aborted) return;
    sync(view);
    if (view.receipt) saveStatus(view.receipt);
    return view;
  } catch {
    if (signal.aborted) return;
    goHome();
    $('load-status').dataset.state = 'error';
    $('load-status').textContent = 'Сессия недоступна. Начни новую игру.';
  }
}

async function start(selectedMode) {
  enableAudio();
  cancel();
  phase = 'loading';
  loadingController = new AbortController();
  const { signal } = loadingController;
  setStartControls(true);
  try {
    $('load-status').dataset.state = 'loading';
    $('load-status').textContent = 'Загружаем кадры…';
    const view = await gameRequest('start', { ...player, mode: selectedMode.id }, signal);
    if (signal.aborted) return;
    gameToken = view.token;
    mode = selectedMode;
    sync(view);
    results = mode === CLASSIC_MODE ? [] : null;
    $('round-total').textContent = results ? ' / ' + mode.rounds : '';
    $('dots').hidden = !results;
    $('dots').replaceChildren();
    screen('game');
    delete $('load-status').dataset.state;
    $('load-status').textContent = '';
    display(view);
  } catch {
    if (signal.aborted) return;
    goHome();
    $('load-status').dataset.state = 'error';
    $('load-status').textContent = 'Каталог или кадры недоступны. Проверь подключение к серверу и попробуй ещё раз.';
  } finally {
    if (!signal.aborted) setStartControls(false);
  }
}

async function advance(action = 'next', fields) {
  phase = 'sending';
  const view = await move(action, fields);
  if (view) display(view);
}

function display(view) {
  phase = view.phase;
  if (phase === 'frame') return nextQuestion(view.frame, view.sealed);
  if (phase === 'reward') return openReward(view.offer);
  if (phase === 'event') return openEvent(view);
  if (phase === 'boss-intro') {
    renderEventStatus(state, state.events.rehearsal ?? {});
    showBossIntro(view.boss, completedRounds + 1, state.events.rehearsal);
    return;
  }
  if (fight) finishBattle();
}

function openEvent(view) {
  const token = session;
  $('round-view').hidden = true;
  setAnswerEnabled(false);
  hud();
  showEvent({
    ...view.event, state, normalMs: view.normalMs,
    offer: key => asItems(view.event.offers[key ?? 'pick'] ?? []),
    async choose(index, ...ids) {
      const updated = await move('event', { index, ids });
      if (!updated || token !== session) return;
      return { ...updated.eventResult, state, normalMs: updated.normalMs, items: asItems(updated.eventResult.items) };
    }
  }, hud, () => {
    if (token !== session || phase !== 'event') return;
    closeEvent();
    advance();
  });
}

$('boss-start').addEventListener('click', () => {
  if (phase !== 'boss-intro') return;
  currentRound = null;
  window.scrollTo(0, 0);
  advance('boss');
});

function openReward(offer) {
  setAnswerEnabled(false);
  $('round-view').hidden = true;
  $('reward').hidden = false;
  hud();
  const choices = $('reward-choices');
  renderReward(choices, asItems(offer), async item => {
    if (phase !== 'reward') return;
    phase = 'sending';
    for (const button of choices.querySelectorAll('button')) button.disabled = true;
    const previousHealth = state.health;
    const view = await move('reward', { item: item.id });
    if (!view) return;
    $('reward').hidden = true;
    choices.replaceChildren();
    display(view);
    showHealthLoss(previousHealth, state.health);
  });
  $('reward-title').focus({ preventScroll: true });
}

async function nextQuestion(url, sealed) {
  const token = session;
  const { signal } = loadingController;
  phase = 'waiting-frame';
  $('round-view').hidden = true;
  $('frame-wait').hidden = false;
  $('retry-frame').hidden = true;
  displayAck = null;
  releaseImage();
  hud();
  let image, unlocked;
  try {
    while (!image) {
      $('frame-status').textContent = 'Загружаем кадр…';
      try {
        if (sealed) {
          const packet = await gameRequest('frame', { token: gameToken, version }, signal);
          signal.throwIfAborted();
          unlocked ??= await move('ready');
          if (!unlocked) return;
          url = await revealFrame(packet, unlocked.frameKey);
          if (signal.aborted) { URL.revokeObjectURL(url); return; }
          objectUrl = url;
        }
        image = await loadFrame(url, AbortSignal.any([signal, AbortSignal.timeout(4500)]));
      } catch (error) {
        signal.throwIfAborted();
        if (sealed) {
          releaseImage();
          if (error.status === 410 || error.status === 409) {
            goHome();
            $('load-status').textContent = 'Сессия недоступна. Начни новую игру.';
            return;
          }
          await waitForRetry(signal, 'Не удалось загрузить кадр.');
          continue;
        }
        const view = await move('unavailable');
        if (!view) return;
        if (view.exhausted || !navigator.onLine) await waitForRetry(signal, 'Не удалось загрузить кадр.');
        url = view.frame;
      }
    }
  } catch { return; }
  if (token !== session) return;
  currentRound = { image };
  $('frame-wait').hidden = true;
  phase = 'presenting';
  if (sealed) {
    durationMs = unlocked.durationMs;
    timeTrack.setAttribute('aria-valuemax', durationMs / 1000);
    paintTime(durationMs);
  }
  hud();
  paintDots();
  $('round-view').hidden = false;
  $('round-result').className = 'round-result';
  $('feedback').replaceChildren();
  $('answer').value = '';
  const previous = $('frame');
  image.id = previous.id;
  image.alt = previous.alt;
  previous.replaceWith(image);
  const stage = image.closest('.round-stage');
  stage.style.setProperty('--frame-light', `url(${JSON.stringify(image.src)})`);
  const marks = stage.querySelector('.focus-marks');
  marks.replaceWith(marks.cloneNode(false));
  raf = requestAnimationFrame(() => {
    raf = requestAnimationFrame(async () => {
      if (token !== session || phase !== 'presenting') return;
      if (sealed) {
        // Start input and the acknowledgement together, without waiting for a round trip.
        displayAck = move('shown');
        startTimer(durationMs);
        const ack = await displayAck;
        if (!ack || session !== token || phase !== 'active') return;
        startedAt -= Math.max(0, durationMs - ack.remainingMs);
        return;
      }
      const view = await move('ready');
      if (!view) return;
      durationMs = view.durationMs;
      timeTrack.setAttribute('aria-valuemax', durationMs / 1000);
      startTimer(view.remainingMs);
    });
  });
}

function startTimer(remaining) {
  startedAt = performance.now() - (durationMs - remaining);
  phase = 'active';
  paintTime(remaining);
  setAnswerEnabled(remaining > 0);
  if (remaining > 0) $('answer').focus({ preventScroll: true });
  raf = requestAnimationFrame(tick);
}
function afterFeedback(callback, delay = 1250) {
  const token = session;
  transition = setTimeout(() => {
    if (token === session && phase === 'feedback') callback();
  }, delay);
}
function finishBattle(outcome, loss) {
  phase = 'feedback';
  if (fight.battle.status === 'lost') {
    if (!currentRound) return end(fight.config.name);
    hud();
    showFeedback('bad', outcome, [healthFeedback(-loss)], true);
    return;
  }
  hud();
  showVictory(fight.reward, currentRound, outcome === 'partial' ? loss : undefined);
  fight = null;
  afterFeedback(() => {
    closeBossScreen();
    advance();
  }, 2500);
}
function settleBoss({ outcome, correct, loss, blocked }) {
  const partial = outcome === 'partial';
  if (outcome !== 'skip') playFeedback(outcome);
  if (fight.battle.status !== 'ready') return finishBattle(outcome, loss);
  hud();
  const detail = blocked ? 'Репетиция защитила от ошибки' : (correct || partial ? 'Босс' : 'Ты') + ' −' + fmt(loss) + ' HP';
  showFeedback(partial ? 'partial' : correct ? 'good' : 'bad', outcome, [detail]);
  afterFeedback(advance);
}
async function settle(action, elapsed) {
  if (phase !== 'active') return;
  phase = 'sending';
  cancelAnimationFrame(raf);
  setAnswerEnabled(false);
  paintTime(Math.max(0, durationMs - elapsed));
  const previousHealth = state.health;
  const contract = state.events.contract;
  const token = session;
  if (displayAck && (!(await displayAck) || token !== session)) return;
  const view = await move(action, action === 'answer' ? { text: $('answer').value } : {});
  if (!view) return;
  if (view.phase === 'active') return startTimer(view.remainingMs);
  phase = 'feedback';
  const { outcome: answer, title, year, valid, earned, damageFeedback } = view.feedback;
  currentRound = { title, year };
  const skipped = answer === 'skip', partial = answer === 'partial';
  if (answer === 'timeout') paintTime(0);
  if (fight) return settleBoss(view.feedback);
  const outcome = skipped ? 'skipped' : partial ? 'partial' : valid ? 'good' : 'bad';
  if (results) results[completedRounds - 1] = outcome;
  const finished = view.phase === 'finished';
  const showGameOver = state.health === 0 || (finished && !valid && !partial);
  if (!skipped) playFeedback(answer);
  hud();
  paintDots();
  if ((!valid && !partial) || previousHealth > state.health) showHealthLoss(previousHealth, state.health);
  const tone = showGameOver && !valid ? 'bad' : outcome;
  const healthChange = state.health - previousHealth;
  const details = [];
  if (valid || partial) details.push('+' + fmt(earned) + ' очков');
  if (partial) details.push(partialPercent);
  if (contract && !state.events.contract) {
    const notice = document.createElement('strong');
    notice.className = valid ? 'feedback-health-gain' : 'feedback-health-loss';
    notice.textContent = valid ? 'Контракт выполнен! +' + fmt(contract.reward) + ' очков'
      : 'Контракт провален (штраф ' + contract.penalty + ' HP)';
    details.push(notice);
  }
  if (healthChange !== 0) details.push(healthFeedback(healthChange));
  if (damageFeedback?.skipGuardId) {
    details.push('Монтажные ножницы сохранили HP и серии');
  } else if (damageFeedback?.shielded) {
    details.push('Второй дубль защитил от урона');
  } else {
    if (damageFeedback?.reducedDamage !== undefined) {
      details.push('Низкобюджетное кино снизило урон до ' + fmt(damageFeedback.reducedDamage) + ' HP');
    }
    if (damageFeedback?.survived) details.push('Каскадёр спас от смертельного урона');
  }
  if (damageFeedback?.streakGuardId) details.push('Дублёр сохранил серии');
  showFeedback(tone, answer, details, showGameOver);
  if (!showGameOver) afterFeedback(finished ? end : advance);
}
function healthFeedback(change) {
  const health = document.createElement('strong');
  health.className = change > 0 ? 'feedback-health-gain' : 'feedback-health-loss';
  health.textContent = (change > 0 ? '+' : '−') + fmt(Math.abs(change)) + ' HP';
  return health;
}
function showFeedback(tone, answer, details, showGameOver = false) {
  const feedback = $('feedback');
  $('round-result').className = 'round-result ' + tone;
  const title = document.createElement('strong');
  title.className = 'feedback-title';
  title.textContent = currentRound.title;
  const status = {
    correct: 'Верно!', partial: 'Франшиза угадана!', mistake: 'Неверно!', timeout: 'Время вышло!',
    skip: fight ? 'Вопрос пропущен.' : 'Раунд пропущен.'
  }[answer];
  feedback.replaceChildren(status + ' ', title, ' (' + currentRound.year + ')');
  for (const detail of details) feedback.append(' · ', detail);

  if (showGameOver) {
    const notice = document.createElement('span');
    notice.className = 'feedback-game-over';
    notice.textContent = 'Игра окончена';
    feedback.append(notice);
    $('show-results').hidden = false;
    $('show-results').focus({ preventScroll: true });
    $('round-result').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }

  feedback.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const resultQueue = createResultQueue({
  pending: createPendingResults(undefined, true),
  send: retryResult,
  onStatus({ id, status, durable, place }) {
    if (id !== finishedResultId) return;
    const messages = {
      sending: 'Сохраняем результат…',
      saved: 'Результат сохранён в рейтинге.',
      local: 'Результат сохранён в этом браузере.',
      rejected: 'Не удалось подтвердить сохранение. Проверь рейтинг.',
      queued: durable
        ? 'Сервер повторит сохранение. Запрос подтверждения в очереди.'
        : 'Хранилище браузера недоступно. Ожидаем подтверждения от сервера.'
    };
    $('save-status').textContent = messages[status];
    $('retry-save').hidden = status !== 'queued';
    const rank = $('end-rank');
    const inTopTen = Number.isInteger(place) && place >= 1 && place <= 10;
    rank.textContent = inTopTen
      ? `${place}-е место в ${status === 'local' ? 'локальном рейтинге' : 'рейтинге'}`
      : '';
    rank.hidden = !inTopTen;
  }
});
function saveStatus(receipt) {
  finishedResultId = receipt.id;
  gameToken = null;
  $('retry-save').hidden = true;
  const rank = $('end-rank');
  rank.hidden = !receipt.place;
  rank.textContent = receipt.place ? receipt.place + '-е место в рейтинге' : '';
  if (receipt.saved) $('save-status').textContent = 'Результат сохранён в рейтинге.';
  else resultQueue.add({ id: receipt.id });
}
function end(defeatedBy) {
  cancel();
  screen('finish');
  const won = !defeatedBy && state.health > 0;
  const [title, accent] = !won ? ['Игра', 'окончена']
    : state.correct === mode.rounds ? ['Идеальное', 'прохождение!'] : ['Все раунды', 'пройдены'];
  const heading = $('end-title');
  heading.classList.toggle('victory', won);
  heading.querySelector('span').textContent = title;
  heading.querySelector('em').textContent = accent;
  $('end-description').textContent = defeatedBy ? 'Поражение в битве с боссом «' + defeatedBy + '».'
    : state.health === 0 ? 'Здоровье закончилось. Попробуй ещё раз!' : 'Ты завершил все раунды.';
  $('end-score').textContent = fmt(state.score);
  $('end-score').style.setProperty('--digits', String(state.score).length);
  $('end-health').textContent = healthLabel();
  $('end-health-stat').hidden = mode === ENDLESS_MODE;
  $('end-rounds-stat').hidden = mode === CLASSIC_MODE;
  $('end-rounds').textContent = fmt(completedRounds);
  $('end-correct').textContent = mode === CLASSIC_MODE ? state.correct + ' / ' + mode.rounds : fmt(state.correct);
  $('end-partial').textContent = fmt(state.partial);
  $('again').focus();
}
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  if (phase !== 'active' || !$('answer').value.trim()) return;
  const elapsed = performance.now() - startedAt;
  settle('answer', elapsed);
});
$('skip').addEventListener('click', () => {
  if (phase === 'active') settle('skip', performance.now() - startedAt);
});
const askPlayer = createPlayerDialog();
const askMode = createModeSelection($('mode-dialog'));
let choosing = false;
async function play(replayMode) {
  if (choosing || phase !== 'idle') return;
  choosing = true;
  try {
    do {
      const selectedMode = replayMode ?? (await askMode());
      if (!selectedMode) {
        $('play').focus();
        return;
      }
      const selected = await askPlayer();
      if (selected) {
        player = selected;
        const endless = selectedMode === ENDLESS_MODE.id;
        await start(endless ? ENDLESS_MODE : CLASSIC_MODE);
        return;
      }
    } while (!replayMode);
    $('again').focus();
  } finally {
    choosing = false;
  }
}
createLeaderboard({ showScreen: screen });
const itemsPerPage = 12;
const itemCatalogPages = $('item-catalog-pages');
const itemPages = Array.from({ length: Math.ceil(ITEMS.length / itemsPerPage) }, (_, index) => {
  const firstItem = index * itemsPerPage;
  return createItemCatalogPage(ITEMS.slice(firstItem, firstItem + itemsPerPage));
});
$('item-catalog-grid').append(...itemPages);
$('item-catalog-pagination').hidden = itemPages.length <= 1;
let itemPage = 1;
function showItemPage(page) {
  itemPage = page;
  itemCatalogPages.scrollTop = 0;
  itemPages.forEach((list, index) => { list.inert = index !== page - 1; });
  $('items-page').textContent = `Страница ${page} из ${itemPages.length}`;
  $('items-previous').disabled = page <= 1;
  $('items-next').disabled = page >= itemPages.length;
  window.scrollTo(0, 0);
  $('item-catalog-title').focus({ preventScroll: true });
}
$('open-items').addEventListener('click', () => {
  screen('item-catalog');
  showItemPage(1);
});
$('items-previous').addEventListener('click', () => showItemPage(itemPage - 1));
$('items-next').addEventListener('click', () => showItemPage(itemPage + 1));
$('items-home').addEventListener('click', () => {
  screen('start');
  $('open-items').focus();
});
$('open-rules').addEventListener('click', () => {
  screen('how-to-play');
  $('rules-title').focus();
});
$('rules-home').addEventListener('click', () => {
  screen('start');
  $('open-rules').focus();
});
$('play').addEventListener('click', () => play());
$('again').addEventListener('click', () => play(mode.id));
$('show-results').addEventListener('click', () => {
  if (phase === 'feedback' && !$('show-results').hidden) end(fight?.config.name);
});
$('retry-save').addEventListener('click', () => { void resultQueue.resume(); });
window.addEventListener('online', () => { void resultQueue.resume(); });
$('finish-home').addEventListener('click', () => {
  screen('start');
  $('play').focus();
});
function goHome() {
  cancel();
  state = null;
  delete $('load-status').dataset.state;
  $('load-status').textContent = '';
  screen('start');
  $('play').focus();
}
$('restart').addEventListener('click', goHome);
$('brand-home').addEventListener('click', goHome);
void resultQueue.resume();
