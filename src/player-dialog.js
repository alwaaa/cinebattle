import { createPlayer, MAX_NICKNAME_LENGTH } from './player.js';

export function createPlayerDialog() {
  const dialog = document.createElement('dialog');
  dialog.id = 'player-dialog';
  dialog.className = 'player-dialog';
  dialog.setAttribute('aria-labelledby', 'player-dialog-title');
  dialog.innerHTML = `
    <form>
      <div class="player-details">
        <svg class="player-clapper" aria-hidden="true"><use href="#player-clapper"/></svg>
        <h2 id="player-dialog-title">Начать игру</h2>
        <p class="muted">Укажи ник для таблицы результатов.</p>
        <label for="player-name">Ник</label>
        <input id="player-name" class="text-input" maxlength="${MAX_NICKNAME_LENGTH}" autocomplete="nickname" placeholder="Твой ник" aria-describedby="player-error">
        <label class="anonymous-option"><input type="checkbox" name="anonymous"> Анонимно</label>
        <p class="player-error" id="player-error" role="alert"></p>
      </div>
      <div class="dialog-actions">
        <button type="button" class="quiet"><span>Отмена</span></button>
        <button class="primary" type="submit"><span>Играть</span></button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const name = form.querySelector('#player-name');
  const anonymous = form.elements.anonymous;
  const error = form.querySelector('.player-error');
  anonymous.addEventListener('change', () => {
    name.disabled = anonymous.checked;
    error.textContent = '';
    if (!anonymous.checked) name.focus();
  });
  let pending;
  function dismiss() {
    if (pending) { pending(null); pending = null; }
    dialog.close();
  }
  form.querySelector('button[type="button"]').addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    let player;
    try { player = createPlayer(name.value, anonymous.checked); }
    catch (e) { error.textContent = e.message; name.focus(); return; }
    const resolve = pending;
    pending = null;
    dialog.close();
    resolve?.(player);
  });
  return () => new Promise(resolve => {
    pending = resolve;
    error.textContent = '';
    dialog.showModal();
    (anonymous.checked ? anonymous : name).focus();
  });
}
