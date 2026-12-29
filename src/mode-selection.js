import { modeHalls } from './mode-config.js';

const asset = path => new URL(`../images/${path}`, import.meta.url).href;

// Position, size (% of the doorway) and initial rotation of the floating kernels.
const particles = [
  [19, 13, 4, 25], [63, 8, 11, 112], [29, 21, 10, -35], [52, 33, 10, 60],
  [68, 27, 5, 24], [20, 42, 8, 95], [34, 48, 7, 5], [76, 35, 7, 150],
  [40, 36, 3, 70], [22, 61, 5, -12], [78, 67, 4, 32], [19, 73, 4, 165],
  [80, 16, 3.5, 55], [15, 33, 4, 160], [71, 47, 6, 90], [29, 53, 3, 70]
];

function decoration(path, className) {
  const image = new Image();
  image.className = className;
  image.alt = '';
  image.draggable = false;
  image.src = asset(path);
  return image;
}

// Bend live text with the marquee. The button exposes the unsplit name to screen readers.
function arch(label, title) {
  const letters = Array.from(title);
  letters.forEach((letter, index) => {
    const span = document.createElement('span');
    const x = 2 * index / (letters.length - 1 || 1) - 1;
    span.textContent = letter;
    span.style.transform = `translateY(${x * x * 2.1}cqh) skewY(${x * 10}deg)`;
    label.append(span);
  });
}

function createHall({ id, title, subtitle, theme, artwork, effects = {} }) {
  const hall = document.createElement('button');
  hall.type = 'button';
  hall.className = 'mode-hall';
  hall.value = id;
  hall.setAttribute('aria-label', `${title}, ${subtitle}`);
  hall.style.setProperty('--light', theme.light);
  hall.style.setProperty('--neon', theme.neon);
  hall.style.setProperty('--tint', theme.tint);
  hall.innerHTML = `
    <span class="hall-view" aria-hidden="true">
      <span class="hall-scene"></span>
    </span>
    <span class="hall-sign" aria-hidden="true">
      <span class="hall-name"><b></b></span>
      <span class="hall-subtitle"><b></b></span>
    </span>`;
  arch(hall.querySelector('.hall-name b'), title);
  hall.querySelector('.hall-subtitle b').textContent = subtitle;
  const scene = hall.querySelector('.hall-scene');
  scene.append(decoration(artwork, 'hall-art'));
  if (effects.pulse) scene.append(decoration(artwork, 'hall-pulse'));
  if (effects.mist) scene.append(decoration(effects.mist, 'hall-mist'));
  if (effects.particles) {
    particles.forEach(([x, y, size, angle], index) => {
      const kernel = decoration(effects.particles, 'hall-kernel');
      Object.assign(kernel.style, {
        left: x + '%', top: y + '%', width: size + '%', rotate: angle + 'deg',
        animationDelay: -index * .73 + 's', animationDuration: 4 + index % 4 + 's'
      });
      scene.append(kernel);
    });
  }
  hall.append(decoration('modes/door.webp', 'hall-door left'),
    decoration('modes/door.webp', 'hall-door right'));
  return hall;
}

export function createModeSelection(dialog) {
  const stage = dialog.querySelector('.mode-stage');
  const halls = dialog.querySelector('.mode-halls');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = matchMedia('(max-aspect-ratio: 1/1)');
  const modes = modeHalls.filter(mode => mode.available).sort((a, b) => a.order - b.order);
  halls.append(...modes.map(createHall));
  for (const file of ['marquee', portrait.matches || modes.length !== 2 ? 'portrait' : 'foyer']) {
    const preload = new Image();
    preload.fetchPriority = 'low';
    preload.src = asset(`modes/${file}.webp`);
  }

  // Fit different title lengths and fallback fonts to the available sign width.
  const fit = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const box = target.closest('#mode-title, .hall-name, .hall-subtitle');
      const label = box.firstElementChild;
      const limit = box.classList.contains('hall-name') ? 1.09 : 1;
      if (label.offsetWidth) label.style.setProperty('--fit', Math.min(limit, box.clientWidth / label.offsetWidth));
    }
  });
  for (const label of stage.querySelectorAll('b')) {
    fit.observe(label);
    fit.observe(label.parentElement);
  }

  let resolveChoice, entering;
  halls.addEventListener('focusin', ({ target }) => {
    if (halls.scrollWidth > halls.clientWidth) {
      target.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  });
  halls.addEventListener('click', async event => {
    const hall = event.target.closest('.mode-hall');
    if (!hall || entering) return;
    if (reduced.matches) return dialog.close(hall.value);
    const rect = hall.getBoundingClientRect();
    const bounds = stage.getBoundingClientRect();
    stage.style.transformOrigin = `${rect.x - bounds.x + rect.width / 2}px ${rect.y - bounds.y + rect.height * .7}px`;
    entering = hall;
    hall.classList.add('entering');
    // Wait for the camera only. The animations inside the halls loop indefinitely.
    await Promise.allSettled(stage.getAnimations().map(animation => animation.finished));
    if (dialog.open && entering === hall) dialog.close(hall.value);
  });
  dialog.querySelector('.mode-back').addEventListener('click', () => dialog.close(''));
  dialog.addEventListener('close', () => {
    entering?.classList.remove('entering');
    entering = undefined;
    resolveChoice(dialog.returnValue);
  });

  return () => new Promise(resolve => {
    resolveChoice = resolve;
    dialog.returnValue = '';
    dialog.showModal();
  });
}
