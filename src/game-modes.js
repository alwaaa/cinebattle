import { CLASSIC_MODE } from './classic-mode.js';
import { ENDLESS_MODE } from './endless-mode.js';

export function isGameMode(value) {
  return value === CLASSIC_MODE.id || value === ENDLESS_MODE.id;
}

export function resultMode({ mode }) {
  return mode === undefined ? CLASSIC_MODE.id : mode;
}
