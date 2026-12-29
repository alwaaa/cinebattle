import { CLASSIC_MODE } from './classic-mode.js';
import { ENDLESS_MODE } from './endless-mode.js';

export const modeHalls = [
  {
    id: ENDLESS_MODE.id,
    title: 'Бесконечный забег',
    subtitle: 'С битвами против боссов',
    order: 1,
    available: true,
    theme: { light: '#ff254f', neon: '#ff637a', tint: '0deg' },
    artwork: 'modes/director.webp',
    effects: { pulse: true, mist: 'modes/mist.webp' }
  },
  {
    id: CLASSIC_MODE.id,
    title: 'Классика',
    subtitle: `${CLASSIC_MODE.rounds} раундов`,
    order: 2,
    available: true,
    theme: { light: '#bd41ff', neon: '#f5bcff', tint: '-58deg' },
    artwork: 'modes/popcorn.webp',
    effects: { particles: 'home/kernel.webp' }
  }
];
