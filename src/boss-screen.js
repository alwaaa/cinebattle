import { partialBossDamage } from './boss-config.js';

const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('ru-RU').format;
const hp = value => fmt(value) + ' HP';

export function showBossIntro(config, roundNumber, rehearsal) {
  $('run-hud').hidden = $('inventory').hidden = $('round-view').hidden = true;
  $('boss-intro').hidden = false;
  $('boss-round').textContent = roundNumber;
  $('boss-title').textContent = config.name;
  $('boss-start-hp').textContent = hp(config.playerStartHp);
  $('boss-max-hp').textContent = hp(config.bossMaxHp);
  $('boss-seconds').textContent = fmt(config.questionMs / 1000) + ' с';
  $('boss-hit').textContent = hp(config.damageToBoss + (rehearsal?.attack ?? 0));
  $('boss-partial-hit').textContent = hp(partialBossDamage(config));
  $('player-hit').textContent = hp(config.damageToPlayer);
  $('boss-points').textContent = '+' + fmt(config.points) + ' очков';
  $('boss-heal').textContent = fmt(config.healFraction * 100) + '%';
  $('boss-title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function gauge(id, value, max) {
  $(id + '-hp').textContent = fmt(value) + ' / ' + hp(max);
  const track = $(id + '-track');
  track.setAttribute('aria-valuenow', value);
  track.setAttribute('aria-valuemax', max);
  track.firstElementChild.style.width = value / max * 100 + '%';
}

export function renderBossHud({ config, battle }, score, upcoming) {
  $('boss-intro').hidden = true;
  $('boss-hud').hidden = false;
  $('rival-name').textContent = config.name;
  const question = battle.question + Number(upcoming);
  $('battle-progress').textContent = 'Раунд ' + battle.roundNumber + ' · Вопрос ' + question;
  $('battle-score').textContent = fmt(score) + ' очков';
  gauge('fighter', battle.playerHp, battle.playerMaxHp);
  gauge('rival', battle.bossHp, battle.bossMaxHp);
}

export function showVictory({ points, heal }, movie, partialLoss) {
  const title = document.createElement('strong');
  title.className = 'feedback-title';
  title.textContent = 'Босс побеждён!';
  const prize = document.createElement('strong');
  prize.className = 'victory-points';
  prize.textContent = '+' + fmt(points) + ' очков';
  $('round-view').hidden = false;
  $('round-result').className = partialLoss === undefined ? 'round-result good' : 'round-result partial';
  const hit = partialLoss === undefined ? '' : 'Франшиза угадана! Босс −' + hp(partialLoss) + ' · ';
  $('feedback').replaceChildren(hit, movie ? movie.title + ' (' + movie.year + ')' : '',
    title, prize, '+' + hp(heal) + ' к здоровью в забеге');
  $('feedback').scrollIntoView({ block: 'nearest' });
}

export function closeBossScreen() {
  $('boss-intro').hidden = $('boss-hud').hidden = true;
  $('run-hud').hidden = false;
}
