import { roundDurationMs } from '../rules.js';
import { scoreModifiers } from './inventory.js';
import { inventorySize, removableItems, safeGifts } from './event-items.js';
import { ENDLESS_MODE } from './endless-mode.js';

const fmt = new Intl.NumberFormat('ru-RU').format;
const neutral = title => ({ title, note: 'Без последствий', skip: true });
const points = (title, value) => ({ title, good: '+' + fmt(value) + ' очков', stats: { points: value } });
const heal = (title, hp) => ({ title, good: '+' + hp + ' HP', stats: { hp } });
const permanent = 'До конца забега';

function deal(state, title, cost, multiplier) {
  return {
    title, good: '+' + fmt(multiplier / 100) + ' к множителю', bad: '−' + cost + ' HP', note: permanent,
    disabled: state.health <= cost && 'Нужно хотя бы ' + (cost + 1) + ' HP',
    stats: { hp: -cost, multiplier }
  };
}

function contract(context, title, target, reward, penalty) {
  return {
    title, note: 'Угадай подряд ' + target + (target === 3 ? ' фильма' : ' фильмов'),
    good: '+' + fmt(reward) + ' очков', bad: 'При провале −' + penalty + ' HP',
    disabled: context.mode.rounds - context.roundNumber + 1 < target && 'До конца игры меньше ' + target + ' раундов',
    stats: { contract: { target, reward, penalty, progress: 0 } }
  };
}

export const EVENTS = [
  {
    id: 'break', name: 'Антракт',
    story: 'Сеанс неожиданно прерывается. У тебя есть несколько минут, чтобы перевести дух.',
    choices: () => [
      heal('Посетить буфет', 30),
      { title: 'Отдохнуть', good: '+10 HP к максимуму и текущему здоровью', stats: { max: 10, hp: 10 } },
      points('Остаться в зале', 15000)
    ]
  },
  {
    id: 'deal', name: 'Сомнительная сделка',
    story: 'В тёмном углу кинотеатра незнакомец предлагает тебе сделку. У него явно есть то, что тебе нужно.',
    choices: state => [
      deal(state, 'Малая сделка', 15, 35),
      deal(state, 'Большая сделка', 35, 100),
      neutral('Отказаться')
    ]
  },
  {
    id: 'slot', name: 'Кинослот',
    story: 'В холле кинотеатра ты обнаруживаешь игровой автомат. Кто-то оставил в нём 10 000 призовых очков. Заберёшь их или испытаешь удачу?',
    choices: () => [
      points('Забрать выигрыш', 10000),
      { title: 'Осторожная игра', good: '75% • +20 000 очков', bad: '25% • без выигрыша', chance: 0.75, prize: 20000 },
      { title: 'Ва-банк', good: '50% • +35 000 очков', bad: '50% • без выигрыша', chance: 0.5, prize: 35000 }
    ]
  },
  {
    id: 'studio', name: 'Контракт со студией',
    story: 'Крупная киностудия заинтересовалась твоими способностями. Однако сотрудничество предполагает определённые обязательства.',
    choices: (state, context) => [
      contract(context, 'Короткий контракт', 3, 25000, 10),
      contract(context, 'Долгосрочный контракт', 5, 75000, 25),
      neutral('Отказаться')
    ]
  },
  {
    id: 'screening', name: 'Закрытый показ',
    story: 'Ты получил приглашение на закрытый показ. Организаторы предлагают выбрать один из подарков.',
    choices: (state, context) => [
      { title: 'Подарочный набор', good: '2 случайных предмета', action: 'gifts',
        disabled: !safeGifts(state, context).length && 'Нет предметов без риска' },
      { title: 'Персональный подарок', good: 'Выбери 1 предмет из 5', action: 'pick' },
      points('Денежная компенсация', 20000)
    ]
  },
  {
    id: 'horror', name: 'Фильм ужасов',
    story: 'Свет в кинозале гаснет. На экране появляется надпись с предложением испытать свои нервы.',
    choices: () => [
      { title: 'Остаться в зале', note: '5 обычных раундов', good: 'Очки за ответ ×2', bad: 'Урон за ошибку ×2',
        stats: { horror: { factor: 2, left: 5 } } },
      { title: 'Закрыть глаза', note: '5 обычных раундов', good: 'Урон за ошибку ×0,5', bad: 'Очки за ответ ×0,5',
        stats: { horror: { factor: 0.5, left: 5 } } },
      neutral('Покинуть зал')
    ]
  },
  {
    id: 'recut', name: 'Перемонтаж',
    story: 'Режиссёр недоволен итоговой версией фильма. У тебя появилась возможность кое-что изменить.',
    choices(state) {
      const disabled = !removableItems(state).length && 'Нет подходящих постоянных предметов';
      const bad = 'Отдай 1 постоянный предмет';
      return [
        { title: 'Вырезать сцену', good: '+30 HP', bad, disabled, action: 'cut', stats: { hp: 30 } },
        { title: 'Переписать сценарий', good: 'Выбери 1 предмет из 3', bad, disabled, action: 'exchange' },
        points('Оставить всё как есть', 5000)
      ];
    }
  },
  {
    id: 'pace', name: 'Ускоренная съёмка',
    story: 'Съёмочная группа выбивается из графика. Режиссёр предлагает изменить темп работы.',
    choices(state) {
      const duration = roundDurationMs(state.inventory, { state, permanentOnly: true });
      const { permanentScore } = scoreModifiers(state.inventory, state.health, Infinity, { state, permanentOnly: true });
      return [
        { title: 'Ускориться', note: permanent, good: '+0,5 к множителю', bad: '−2 с на ответ',
          disabled: duration < 7000 && 'Нужно минимум 7 с без временных бонусов', stats: { time: -2000, multiplier: 50 } },
        { title: 'Замедлиться', note: permanent, good: '+3 с на ответ', bad: '−0,25 к множителю',
          disabled: Math.round(permanentScore * 100) < 50 && 'Нужен постоянный множитель от ×0,5',
          stats: { time: 3000, multiplier: -25 } },
        neutral('Сохранить темп')
      ];
    }
  },
  {
    id: 'awards', name: 'Церемония награждения',
    story: 'Настало время подвести промежуточные итоги твоей карьеры.',
    choices(state) {
      const count = inventorySize(state.inventory);
      return [
        { ...points('Приз зрительских симпатий', Math.min(50000, count * 2000)), note: count + ' × 2 000, до 50 000' },
        { ...heal('Награда за достижения', Math.min(50, count * 3)), note: count + ' × 3 HP, до 50 HP' },
        { title: 'Специальный приз жюри', good: '+0,3 к множителю', note: permanent, stats: { multiplier: 30 } }
      ];
    }
  },
  {
    id: 'film', name: 'Проклятая плёнка',
    story: 'В старом архиве ты обнаруживаешь плёнку с предупреждением. Кто-то явно не хотел, чтобы её смотрели.',
    choices: state => [
      { title: 'Посмотреть фильм', good: '+1,5 к множителю', bad: '−30 HP от максимума', note: permanent,
        disabled: state.maxHealth < 40 && 'Должно остаться хотя бы 10 макс. HP', stats: { max: -30, multiplier: 150 } },
      points('Продать плёнку', 10000),
      heal('Уничтожить плёнку', 15)
    ]
  },
  {
    id: 'rehearsal', name: 'Репетиция',
    story: 'Перед следующим сеансом тебе предлагают подготовиться к встрече с серьёзным противником.',
    choices(state, context) {
      const disabled = context.mode.id !== ENDLESS_MODE.id && 'В классике нет боссов';
      const note = 'Следующий босс';
      return [
        { title: 'Подготовиться к бою', good: '+5 урона за каждый верный ответ', note,
          disabled: disabled || (state.events.rehearsal?.attack && 'Атака уже усилена'),
          stats: { rehearsal: { ...state.events.rehearsal, attack: 5 } } },
        { title: 'Подготовить защиту', good: 'Защита от первой ошибки', note,
          disabled: disabled || (state.events.rehearsal?.defense && 'Защита уже готова'),
          stats: { rehearsal: { ...state.events.rehearsal, defense: true } } },
        heal('Пропустить репетицию', 20)
      ];
    }
  }
];
