const scenes = [
  { id: 'classic', left: ['film', 'ticket'], right: ['popcorn', 'shield', 'kernel', 'kernel', 'kernel'] },
  { id: 'dark', left: ['contract'], right: ['cursed'] },
  { id: 'premiere', left: ['award'], right: ['clapper', 'vip'] },
];

const home = document.getElementById('start');
const art = home.querySelector('.intro-art');
const storageKey = 'cinebattle.homeScene';
let previous;
try {
  previous = sessionStorage.getItem(storageKey);
} catch { /* Storage may be disabled. Keep the last scene in memory. */ }

function decorations(side, names) {
  const group = document.createElement('div');
  group.className = `props props-${side}`;
  for (const name of names) {
    const prop = document.createElement('span');
    const image = new Image();
    image.alt = '';
    image.crossOrigin = 'anonymous'; // Share the same request with CSS masks.
    image.decoding = 'async';
    image.onload = () => prop.classList.add('ready');
    image.onerror = () => { prop.hidden = true; };
    image.src = new URL(`../images/home/${name}.webp`, import.meta.url);
    prop.className = `prop prop-${name}`;
    prop.append(image);
    group.append(prop);
  }
  return group;
}

function updateScene() {
  if (home.hidden) {
    art.replaceChildren();
    return;
  }
  if (art.childElementCount) return;

  const choices = scenes.filter(scene => scene.id !== previous);
  const random = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const scene = choices[Math.floor(random * choices.length)] ?? scenes[0];
  previous = scene.id;
  try {
    sessionStorage.setItem(storageKey, previous);
  } catch { /* The in-memory fallback still prevents repeats on navigation. */ }
  art.dataset.scene = scene.id;
  art.append(decorations('left', scene.left), decorations('right', scene.right));
}

new MutationObserver(updateScene).observe(home, { attributes: true, attributeFilter: ['hidden'] });
updateScene();
