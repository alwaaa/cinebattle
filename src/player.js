export const ANONYMOUS_NAME = 'Рандомный гау';
export const MAX_NICKNAME_LENGTH = 24;

export function createPlayer(nickname, anonymous) {
  if (anonymous) return { nickname: ANONYMOUS_NAME, anonymous: true };
  const clean = String(nickname ?? '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > MAX_NICKNAME_LENGTH || /[\p{Cc}\p{Cf}]/u.test(clean)) {
    throw new Error('Введи ник длиной от 1 до 24 символов или выбери «Анонимно».');
  }
  return { nickname: clean, anonymous: false };
}
