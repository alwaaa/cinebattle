import { inventoryEntries } from './inventory.js';
import { clearRehearsal } from './event-effects.js';
import { partialBossDamage } from './boss-config.js';
import { ROUND_OUTCOMES } from './run-history.js';

// Hooks only see the fight, never the main run or its inventory.
function applyEffects(battle, event, data = {}) {
  for (const { id, count, hooks } of battle.effects) {
    hooks?.[event]?.(battle, data, count, id);
  }
  return data;
}

function damage(battle, target, amount) {
  const event = target === 'boss' ? 'beforeBossDamage' : 'beforePlayerDamage';
  const hit = applyEffects(battle, event, { amount, blocked: false });
  const hp = target === 'boss' ? 'bossHp' : 'playerHp';
  const loss = hit.blocked ? 0 : Math.min(battle[hp], Math.max(0, Math.round(hit.amount)));
  battle[hp] -= loss;
  return loss;
}

function victoryReward(run, config, roundNumber) {
  const missing = run.maxHealth - run.health;
  const heal = Math.min(missing, Math.round(missing * config.healFraction));
  return {
    points: config.points, heal,
    state: { ...run, score: run.score + config.points, health: run.health + heal, lastBossRound: roundNumber }
  };
}

export function createBossBattle(config, roundNumber, run, entries = inventoryEntries(run.inventory, 'boss')) {
  const battle = {
    bossId: config.id, roundNumber, status: 'ready',
    bossHp: config.bossMaxHp, bossMaxHp: config.bossMaxHp,
    playerHp: config.playerStartHp, playerMaxHp: config.playerMaxHp,
    correct: 0, partial: 0, wrong: 0, question: 0,
    effects: entries.map(({ item, count }) => ({ id: item.id, hooks: item.bossEffects, count })),
    modifiers: {}, charges: {}, rehearsal: { ...run.events?.rehearsal }
  };
  const questions = [];
  let reward;

  function checkEnd() {
    battle.playerHp = Math.min(battle.playerMaxHp, Math.max(0, battle.playerHp));
    if (battle.bossHp > 0 && battle.playerHp > 0) return;
    battle.status = battle.playerHp > 0 ? 'won' : 'lost';
    if (battle.status === 'won') {
      reward = victoryReward(clearRehearsal(run), config, roundNumber);
      applyEffects(battle, 'victory');
    }
    applyEffects(battle, 'end');
    battle.rehearsal = {};
  }

  const start = applyEffects(battle, 'start', { openingDamage: 0 });
  if (start.openingDamage > 0) damage(battle, 'boss', start.openingDamage);
  checkEnd();

  return {
    config, battle, questions,
    get reward() { return reward; },
    beginQuestion() {
      if (battle.status !== 'ready') return false;
      battle.question++;
      battle.status = 'active';
      return true;
    },
    answer(outcome, elapsedMs) {
      if (battle.status !== 'active' || !Number.isFinite(elapsedMs) || elapsedMs < 0 ||
          !ROUND_OUTCOMES.includes(outcome) ||
          (elapsedMs >= config.questionMs) !== (outcome === 'timeout')) return false;
      battle.status = 'ready';
      // Use whole milliseconds in both hooks and the compact server replay.
      elapsedMs = Math.floor(elapsedMs);
      questions.push([outcome, elapsedMs]);
      const correct = outcome === 'correct';
      if (outcome === 'partial') {
        battle.partial++;
        const loss = damage(battle, 'boss', partialBossDamage(config));
        checkEnd();
        return { correct, loss };
      }
      if (!correct && battle.rehearsal.defense) {
        delete battle.rehearsal.defense;
        return { correct, loss: 0, blocked: true };
      }
      if (correct) battle.correct++;
      else battle.wrong++;
      const loss = correct
        ? damage(battle, 'boss', config.damageToBoss + (battle.rehearsal.attack ?? 0))
        : damage(battle, 'player', config.damageToPlayer);
      applyEffects(battle, correct ? 'correct' : 'mistake', { outcome, elapsedMs, loss });
      checkEnd();
      return { correct, loss };
    }
  };
}
