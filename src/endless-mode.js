import { CLASSIC_MODE } from './classic-mode.js';

export const ENDLESS_MODE = Object.freeze({
  id: 'endless',
  rounds: Infinity,
  rewardEvery: CLASSIC_MODE.rewardEvery
});
