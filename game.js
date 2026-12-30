import { createClassicRoundSource, createEndlessRoundSource, fetchMovies } from './src/movie-catalog.js';
import { CLASSIC_MODE } from './src/classic-mode.js';
import { ENDLESS_MODE } from './src/endless-mode.js';
import { RULES, createRun, isRunFinished, resolveRound, rewardChoices, roundDurationMs, roundOutcome } from './rules.js';
import { planRound } from './src/boss-config.js';
import { createBossBattle } from './src/boss-battle.js';
import { showBossIntro, renderBossHud, showVictory, closeBossScreen } from './src/boss-screen.js';
import { acquireItem, scoreModifiers } from './src/inventory.js';
import { ITEMS } from './src/items.js';
import { createItemCatalogPage, renderInventory, renderReward } from './src/item-ui.js';
import { EVENT_HISTORY_VERSION, createRunHistory } from './src/run-history.js';
import { createEventManager } from './src/event-manager.js';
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
const preparationTimeoutMs = 30000;
let mode, state, roundSource, currentRound, completedRounds, results;
let runHistory, selectedItemId;
let pendingBoss, fight;
let events;
let startedAt, durationMs, raf, transition, session = 0;
let phase = 'idle', reward, lastRewardRound, loadingController;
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
  phase = 'idle';
  cancelAnimationFrame(raf);
  clearTimeout(transition);
  healthAnimation?.cancel();
  healthAnimation = null;
  reward = null;
  pendingBoss = fight = null;
  events = null;
  closeEvent();
  closeBossScreen();
  lastRewardRound = undefined;
  roundSource = null;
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
  const modifiers = scoreModifiers(state.inventory, state.health, Infinity, { state, roundNumber: completedRounds + 1, mode });
  displayMetric('multiplier', '×' + fmt(modifiers.permanentScore));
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
async function start(selectedMode, createRoundSource) {
  enableAudio();
  cancel();
  phase = 'loading';
  const token = session;
  loadingController = new AbortController();
  const { signal } = loadingController;
  setStartControls(true);
  try {
    $('load-status').dataset.state = 'loading';
    $('load-status').textContent = 'Загружаем кадры…';
    const movies = await fetchMovies({ signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
    const sourceSignal = selectedMode === CLASSIC_MODE
      ? AbortSignal.any([signal, AbortSignal.timeout(preparationTimeoutMs)])
      : signal;
    const source = await createRoundSource(movies, sourceSignal);
    if (token !== session) return;
    mode = selectedMode;
    roundSource = source;
    state = createRun();
    completedRounds = 0;
    events = createEventManager();
    runHistory = createRunHistory(EVENT_HISTORY_VERSION, events.seed);
    selectedItemId = undefined;
    results = mode === CLASSIC_MODE ? [] : null;
    $('round-total').textContent = results ? ' / ' + mode.rounds : '';
    $('dots').hidden = !results;
    $('dots').replaceChildren();
    screen('game');
    delete $('load-status').dataset.state;
    $('load-status').textContent = '';
    advanceRound();
  } catch (error) {
    if (token !== session) return;
    cancel();
    screen('start');
    $('load-status').dataset.state = 'error';
    $('load-status').textContent = 'Каталог или кадры недоступны. Проверь подключение к серверу и попробуй ещё раз.';
  } finally {
    if (token === session) setStartControls(false);
  }
}
function advanceRound() {
  const plan = planRound(state, mode, completedRounds + 1);
  if (plan.reward) openReward();
  else afterReward(plan.boss);
}
function afterReward(boss) {
  const pending = events.open(state, { roundNumber: completedRounds + 1, mode });
  if (!pending) return beginPlannedRound(boss);
  phase = 'event';
  const token = session;
  $('round-view').hidden = true;
  setAnswerEnabled(false);
  hud();
  showEvent(pending, result => {
    if (token !== session || phase !== 'event') return;
    state = result.state;
    runHistory.recordEvent(result);
    hud();
  }, () => {
    if (token !== session || phase !== 'event') return;
    closeEvent();
    beginPlannedRound(boss);
  });
}
function beginPlannedRound(boss) {
  if (!boss) return nextQuestion();
  phase = 'boss-intro';
  pendingBoss = boss;
  renderEventStatus(state, state.events.rehearsal ?? {});
  showBossIntro(boss, completedRounds + 1, state.events.rehearsal);
}
$('boss-start').addEventListener('click', () => {
  if (phase !== 'boss-intro') return;
  fight = createBossBattle(pendingBoss, completedRounds + 1, state);
  pendingBoss = null;
  currentRound = null;
  window.scrollTo(0, 0);
  if (fight.battle.status !== 'ready') finishBattle();
  else nextQuestion();
});
function openReward() {
  if (lastRewardRound === completedRounds) return;
  lastRewardRound = completedRounds;
  phase = 'reward';
  const context = { roundNumber: completedRounds + 1, mode };
  const offer = rewardChoices(state, context);
  reward = offer;
  setAnswerEnabled(false);
  $('round-view').hidden = true;
  $('reward').hidden = false;
  hud();
  const choices = $('reward-choices');
  renderReward(choices, offer, item => {
    if (phase !== 'reward' || reward !== offer) return;
    reward = null;
    for (const button of choices.querySelectorAll('button')) button.disabled = true;
    const previousHealth = state.health;
    const updated = acquireItem(state, item, context);
    if (updated !== state) selectedItemId = item.id;
    state = updated;
    $('reward').hidden = true;
    choices.replaceChildren();
    afterReward();
    showHealthLoss(previousHealth, state.health);
  });
  $('reward-title').focus({ preventScroll: true });
}
async function nextQuestion() {
  const token = session;
  phase = 'waiting-frame';
  let round;
  try {
    round = roundSource.nextRound();
    if (round?.then) {
      $('round-view').hidden = true;
      $('frame-wait').hidden = false;
      $('frame-status').textContent = 'Загружаем кадр…';
      $('retry-frame').hidden = true;
      hud();
      round = await round;
    }
  } catch {
    if (token !== session) return;
    phase = 'frame-error';
    $('frame-status').textContent = 'Не удалось загрузить кадр.';
    $('retry-frame').hidden = false;
    $('retry-frame').focus();
    return;
  }
  if (token !== session) return;
  currentRound = round;
  $('frame-wait').hidden = true;
  phase = 'presenting';
  durationMs = fight?.config.questionMs ?? roundDurationMs(state.inventory, { state, roundNumber: completedRounds + 1, mode });
  hud();
  paintDots();
  $('round-view').hidden = false;
  timeTrack.setAttribute('aria-valuemax', durationMs / 1000);
  timeTrack.setAttribute('aria-valuenow', durationMs / 1000);
  paintTime(durationMs);
  $('round-result').className = 'round-result';
  $('feedback').replaceChildren();
  $('answer').value = '';
  // Present the already loaded image before starting the timer.
  const previous = $('frame');
  currentRound.image.id = previous.id;
  currentRound.image.alt = previous.alt;
  previous.replaceWith(currentRound.image);
  const stage = currentRound.image.closest('.round-stage');
  stage.style.setProperty('--frame-light', `url(${JSON.stringify(currentRound.image.src)})`);
  const marks = stage.querySelector('.focus-marks');
  marks.replaceWith(marks.cloneNode(false));
  raf = requestAnimationFrame(() => {
    raf = requestAnimationFrame(() => {
      if (token !== session || phase !== 'presenting') return;
      if (fight && !fight.beginQuestion()) return;
      setAnswerEnabled(true);
      $('answer').focus({preventScroll:true});
      startedAt = performance.now();
      phase = 'active';
      raf = requestAnimationFrame(tick);
    });
  });
}
function afterFeedback(callback, delay = 1250) {
  const token = session;
  transition = setTimeout(() => {
    if (token === session && phase === 'feedback') callback();
  }, delay);
}
function finishBattle(outcome, loss) {
  phase = 'feedback';
  runHistory.recordBoss(fight);
  completedRounds++;
  if (fight.reward) state = fight.reward.state;
  state = { ...state, correct: state.correct + fight.battle.correct, partial: state.partial + fight.battle.partial };
  if (fight.battle.status === 'lost') {
    // The leaderboard uses zero terminal HP for all endless defeats.
    queueFinishedResult(0);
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
    advanceRound();
  }, 2500);
}
function settleBoss(outcome, elapsed) {
  const { correct, loss, blocked } = fight.answer(outcome, elapsed);
  const partial = outcome === 'partial';
  if (outcome !== 'skip') playFeedback(outcome);
  if (fight.battle.status !== 'ready') return finishBattle(outcome, loss);
  hud();
  const detail = blocked ? 'Репетиция защитила от ошибки' : (correct || partial ? 'Босс' : 'Ты') + ' −' + fmt(loss) + ' HP';
  showFeedback(partial ? 'partial' : correct ? 'good' : 'bad', outcome, [detail]);
  afterFeedback(nextQuestion);
}
function settle(classification, elapsed) {
  if (phase !== 'active') return;
  phase = 'feedback';
  cancelAnimationFrame(raf);
  setAnswerEnabled(false);
  const answer = roundOutcome(classification, elapsed, durationMs);
  const skipped = answer === 'skip', partial = answer === 'partial';
  paintTime(Math.max(0, durationMs - elapsed));
  if (fight) return settleBoss(answer, elapsed);
  const previousHealth = state.health;
  const contract = state.events.contract;
  const result = resolveRound(state, answer, elapsed, durationMs, {
    roundNumber: completedRounds + 1, mode
  });
  const { valid, earned, damageFeedback, ...nextState } = result;
  state = nextState;
  runHistory.record(state.inventory.previousRound.outcome, elapsed, selectedItemId);
  selectedItemId = undefined;
  const outcome = skipped ? 'skipped' : partial ? 'partial' : valid ? 'good' : 'bad';
  if (results) results[completedRounds] = outcome;
  completedRounds++;
  const finished = isRunFinished(state.health, completedRounds, mode);
  const showGameOver = state.health === 0 || (finished && !valid && !partial);
  if (finished) queueFinishedResult();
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
  if (!showGameOver) afterFeedback(finished ? end : advanceRound);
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
  onStatus({ id, status, durable, place }) {
    if (id !== finishedResultId) return;
    const messages = {
      sending: 'Сохраняем результат…',
      saved: 'Результат сохранён в рейтинге.',
      local: 'Результат сохранён в этом браузере.',
      rejected: 'Сервер отклонил результат как некорректный.',
      queued: durable
        ? 'Результат сохранён в браузере и ждёт отправки.'
        : 'Хранилище браузера недоступно. Результат ждёт отправки, пока страница открыта.'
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
function queueFinishedResult(health = state.health) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  finishedResultId = id;
  resultQueue.add({
    ...player, score: state.score, health, id, mode: mode.id, completedRounds,
    ...runHistory.result()
  });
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
  settle(currentRound.classifyAnswer($('answer').value), elapsed);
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
        await start(endless ? ENDLESS_MODE : CLASSIC_MODE,
          endless ? createEndlessRoundSource : createClassicRoundSource);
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
$('retry-frame').addEventListener('click', () => {
  if (phase === 'frame-error') void nextQuestion();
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
