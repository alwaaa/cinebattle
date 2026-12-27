const settings = {
  brightness: 0.96,
  beamSpread: 0.96,
  compactBeamSpread: 0.48,
  beamOpening: 0.04,
  maxTurnSpeed: 1.45,
  minAngle: 0.17,
  maxAngle: 1.31,
  idleAngle: 0.64,
  pivotInset: 0.24,
  turn: { frequency: 8.5, damping: 0.73 }, // Radians per second and damping ratio.
  sway: {
    amplitude: 3 * Math.PI / 180,
    periods: [6.1, 7.4],
    phases: [0.35, 2.4],
    activeScale: 0.22,
    pointerHold: 0.14,
    fadeOut: 11,
    fadeIn: 2.6,
  },
  pulse: { depth: 0.07, periods: [5.4, 6.7], phases: [0.9, 3.1] },
  reflection: { opacity: 0.23, color: [210, 169, 197], travel: 0.24 },
  doors: { frequency: 11, damping: 0.6, gain: 3, maxFlex: 0.36 },
  dustCount: 24,
  dustOpacity: 0.32,
  colors: [
    { near: [255, 190, 168], far: [223, 104, 173] },
    { near: [255, 180, 181], far: [165, 104, 228] },
  ],
};

const canvas = document.querySelector('.spotlights');
const context = canvas.getContext('2d');
const home = document.getElementById('start');
const header = document.querySelector('.top');
const footer = document.querySelector('.shell > footer');
const layoutElements = [header, home, footer];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(any-pointer: fine)');
const forcedColors = matchMedia('(forced-colors: active)');
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const beamProfile = distance => settings.beamOpening + (1 - settings.beamOpening) * distance;
const cycle = (time, period, phase) => Math.sin(time / period * 2 * Math.PI + phase);

function surface(width, height) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  return image.getContext('2d');
}

function springStep({ frequency, damping }, step) {
  const decay = frequency * damping;
  const damped = frequency * Math.sqrt(1 - damping ** 2);
  const envelope = Math.exp(-decay * step);
  const cosine = envelope * Math.cos(damped * step);
  const sine = envelope * Math.sin(damped * step) / damped;
  return { position: cosine + decay * sine, drift: sine,
    pull: -(frequency ** 2) * sine, momentum: cosine - decay * sine };
}

function beamTexture({ near, far }) {
  const texture = surface(320, 192);
  const { width, height } = texture.canvas;
  const pixels = texture.createImageData(width, height);

  // The profile mixes a feathered core and wider scattered light at each distance.
  for (let x = 0; x < width; x++) {
    const distance = x / (width - 1);
    const halfWidth = beamProfile(distance);
    const falloff = (1 - distance) ** 1.75;
    const tint = Math.min(1, distance * 2);
    for (let y = 0; y < height; y++) {
      const offset = Math.abs((y + 0.5) * 2 / height - 1);
      const fromAxis = offset / halfWidth;
      const core = Math.max(0, 1 - (fromAxis / 0.72) ** 2) ** 2;
      const haze = Math.max(0, 1 - fromAxis ** 2) ** 1.8;
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        pixels.data[index + channel] = near[channel] + (far[channel] - near[channel]) * tint;
      }
      pixels.data[index + 3] = 255 * falloff * (0.52 * core + 0.25 * haze);
    }
  }
  texture.putImageData(pixels, 0, 0);
  return texture.canvas;
}

function glowTexture({ near, far }) {
  const glow = surface(128, 128);
  const gradient = glow.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, `rgba(${near}, .58)`);
  gradient.addColorStop(0.27, `rgba(${near}, .30)`);
  gradient.addColorStop(0.58, `rgba(${far}, .10)`);
  gradient.addColorStop(1, `rgba(${far}, 0)`);
  glow.fillStyle = gradient;
  glow.fillRect(0, 0, 128, 128);
  return glow.canvas;
}

function softEllipse(target, x, y, rx, ry, color, feather) {
  target.save();
  target.translate(x, y);
  target.scale(rx, ry);
  const gradient = target.createRadialGradient(0, 0, feather, 0, 0, 1);
  gradient.addColorStop(0, `rgba(${color}, 1)`);
  gradient.addColorStop(1, `rgba(${color}, 0)`);
  target.fillStyle = gradient;
  target.fillRect(-1, -1, 2, 2);
  target.restore();
}

// The first edge of each mask lies along its hinge in the 448 px sprite.
const doorShapes = [
  { outline: [[258, 126], [345, 151], [448, 67], [448, 0], [252, 0], [252, 115]],
    opening: 0.72, shear: 0.48, swing: 0.9 },
  { outline: [[347, 152], [349, 317], [448, 350], [448, 123]],
    opening: 0.28, shear: 0.72, swing: 0.8 },
  { outline: [[347, 324], [258, 342], [248, 355], [248, 448], [448, 448], [448, 383]],
    opening: -0.65, shear: 0.43, swing: 1.1 },
];

function doorPath(outline) {
  const path = new Path2D();
  path.moveTo(...outline[0]);
  for (const point of outline.slice(1)) path.lineTo(...point);
  path.closePath();
  return path;
}

function splitHead(sprite) {
  const body = surface(sprite.naturalWidth, sprite.naturalHeight);
  body.drawImage(sprite, 0, 0);
  body.globalCompositeOperation = 'destination-out';
  const doors = doorShapes.map(({ outline, opening, shear, swing }) => {
    const [[hingeX, hingeY], [endX, endY]] = outline;
    const length = Math.hypot(endX - hingeX, endY - hingeY);
    const tx = (endX - hingeX) / length;
    const ty = (endY - hingeY) / length;
    const nx = ty;
    const ny = -tx;
    body.fill(doorPath(outline));

    // Keep a small strip behind the stationary hinge so no gap opens during flex.
    const overlap = outline.map(([x, y], i) => i < 2 ? [x - nx * 7, y - ny * 7] : [x, y]);
    const xs = overlap.map(([x]) => x);
    const ys = overlap.map(([, y]) => y);
    // Transparent padding gives the resampling filter room around each cutout.
    const x = Math.floor(Math.min(...xs)) - 2;
    const y = Math.floor(Math.min(...ys)) - 2;
    const cutout = surface(Math.ceil(Math.max(...xs)) + 2 - x, Math.ceil(Math.max(...ys)) + 2 - y);
    cutout.translate(-x, -y);
    cutout.clip(doorPath(overlap));
    cutout.drawImage(sprite, 0, 0);
    return { image: cutout.canvas, x: x - hingeX, y: y - hingeY, hingeX, hingeY,
      nx, ny, tx, ty, opening, shear, swing };
  });
  return { body: body.canvas, doors };
}

function headTextures(sprite) {
  const size = 128;
  const padding = 32;
  const { body, doors } = splitHead(sprite);
  const metal = surface(size, size);
  metal.drawImage(body, 0, 0, size, size);
  const pixels = metal.getImageData(0, 0, size, size);
  // Keep the silhouette and let lit ridges reflect more than the grooves.
  for (let i = 0; i < pixels.data.length; i += 4) {
    const luminance = pixels.data[i] * 0.21 + pixels.data[i + 1] * 0.72 + pixels.data[i + 2] * 0.07;
    pixels.data[i + 3] *= clamp(luminance / 120, 0, 1);
  }
  metal.putImageData(pixels, 0, 0);

  const lens = surface(size, size);
  // Coordinates follow the glass inside the bezel in spotlight-head.webp.
  softEllipse(lens, size * 0.678, size * 0.528, size * 0.064, size * 0.227, [0, 0, 0], 0.68);
  const highlight = surface(38, 22);
  softEllipse(highlight, 19, 11, 19, 11, settings.reflection.color, 0);
  return { sprite, body, doors, padding, assembled: surface(body.width + 2 * padding, body.height + 2 * padding),
    metal: metal.canvas, lens: lens.canvas, highlight: highlight.canvas,
    reflection: surface(size, size) };
}

function featherRect(rect, previous) {
  const padding = 48;
  const width = Math.ceil(rect.width + 2 * padding);
  const height = Math.ceil(rect.height + 2 * padding);
  let image = previous?.image;
  if (image?.width !== width || image.height !== height) {
    const feather = surface(width, height);
    feather.shadowColor = '#000';
    feather.shadowBlur = 30;
    feather.fillRect(padding, padding, rect.width, rect.height);
    image = feather.canvas;
  }
  return { image, x: rect.left - padding, y: rect.top - padding };
}

function makeLights() {
  return settings.colors.map((color, index) => ({
    side: index === 0 ? 1 : -1,
    angle: settings.idleAngle,
    turnAngle: settings.idleAngle,
    doorAngle: settings.idleAngle,
    doorVelocity: 0,
    velocity: 0,
    intensity: 1,
    beam: beamTexture(color),
    glow: glowTexture(color),
    dust: Array.from({ length: settings.dustCount }, () => ({
      phase: Math.random(),
      offset: (Math.random() * 2 - 1) * 0.52,
      speed: 0.017 + Math.random() * 0.018,
      size: 0.4 + Math.random() * 0.65,
    })),
  }));
}

async function loadHead() {
  const image = new Image();
  image.src = new URL('../images/spotlight-head.webp', import.meta.url);
  await image.decode();
  return image;
}

function initSpotlights() {
  let head, lights, layout, load;
  let sceneEvents, pointerEvents, frame, lastTime, pointer;
  let elapsed = 0;
  let swayScale = 1;
  const sizes = new ResizeObserver(measure);

  function releasePointer() {
    pointer = undefined;
  }

  function followPointer(event) {
    if (event.pointerType === 'touch') return;
    const { clientX: x, clientY: y } = event;
    if (pointer?.x !== x || pointer?.y !== y) pointer = { x, y, movedAt: elapsed };
  }

  function syncPointer() {
    const follow = layout && finePointer.matches && !reducedMotion.matches;
    if (follow && !pointerEvents) {
      pointerEvents = new AbortController();
      const options = { passive: true, signal: pointerEvents.signal };
      window.addEventListener('pointermove', followPointer, options);
      document.documentElement.addEventListener('pointerleave', releasePointer, options);
      window.addEventListener('pointercancel', releasePointer, options);
      window.addEventListener('blur', releasePointer, options);
    } else if (!follow && pointerEvents) {
      pointerEvents.abort();
      pointerEvents = undefined;
      releasePointer();
    }
  }

  function stopFrame() {
    cancelAnimationFrame(frame);
    frame = undefined;
    lastTime = undefined;
  }

  function resetLights() {
    swayScale = 1;
    for (const light of lights ?? []) {
      light.angle = light.turnAngle = light.doorAngle = settings.idleAngle;
      light.velocity = light.doorVelocity = 0;
      light.intensity = 1;
    }
  }

  function measure() {
    if (!sceneEvents) return;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    const [top, card, bottom] = layoutElements.map(element => element.getBoundingClientRect());
    const gutter = Math.min(card.left, width - card.right);
    const bandTop = Math.max(0, top.bottom);
    const bandHeight = Math.min(height, card.top) - bandTop;
    const compact = gutter < 76;
    const fits = height >= 340 && (!compact || (width >= 380 && bandHeight >= 49));

    const previousEdge = layout?.footerEdge;
    layout = undefined;
    if (fits && !load) {
      load = loadHead()
        .then(sprite => {
          head = headTextures(sprite);
          lights = makeLights();
          measure();
        })
        .catch(() => { /* Keep the decorative layer hidden if a sprite fails to load. */ });
    }
    if (fits && lights) {
      const size = compact ? Math.min(77, bandHeight * 0.75) : Math.min(183, gutter * 0.76);
      // Keep the rear housing partially outside the viewport as the head turns.
      const x = size * settings.pivotInset;
      const y = compact ? bandTop + bandHeight * 0.46 : Math.max(42, size * 0.64);
      const length = compact ? clamp(width * 0.75, 280, 540)
        : clamp(Math.max(height * 1.22, width * 0.55), 560, 1450);
      const mask = new Path2D();
      mask.rect(0, 0, width, height);
      mask.roundRect(card.left, card.top, card.width, card.height,
        parseFloat(getComputedStyle(home).borderTopLeftRadius));
      mask.rect(bottom.left, bottom.top, bottom.width, bottom.height);
      const footerEdge = featherRect(bottom, previousEdge);
      layout = { width, height, size, x, y, length, mask, footerEdge, compact };
      const density = Math.min(devicePixelRatio || 1, 1.25, Math.sqrt(2300000 / (width * height)));
      const pixelsWide = Math.round(width * density);
      const pixelsHigh = Math.round(height * density);
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    }

    canvas.hidden = !layout;
    syncPointer();
    if (!layout) {
      stopFrame();
      return;
    }
    if (reducedMotion.matches) {
      stopFrame();
      resetLights();
      draw();
    } else if (frame === undefined) {
      frame = requestAnimationFrame(tick);
    }
  }

  function drawBeam(light, lens, size, length, compact) {
    const spread = compact ? settings.compactBeamSpread : settings.beamSpread;
    const halfWidth = length * spread;
    context.globalAlpha = settings.brightness * light.intensity * (compact ? 0.64 : 1);
    context.drawImage(light.beam, lens, -halfWidth, length, halfWidth * 2);
    context.drawImage(light.glow, lens - size * 0.45, -size * 0.55, size, size * 1.1);
    if (reducedMotion.matches) return;
    context.fillStyle = '#ffe1d8';
    const count = compact || !finePointer.matches ? Math.ceil(light.dust.length / 2) : light.dust.length;
    for (let i = 0; i < count; i++) {
      const particle = light.dust[i];
      const distance = (particle.phase + elapsed * particle.speed) % 1;
      const drift = Math.sin(elapsed * 0.45 + particle.phase * 17) * 0.055;
      const particleSpread = halfWidth * beamProfile(distance);
      const fade = Math.sin(distance * Math.PI) * (1 - distance);
      context.globalAlpha = settings.dustOpacity * fade;
      context.beginPath();
      context.arc(lens + length * distance, (particle.offset + drift) * particleSpread,
        particle.size, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawHeadSprite(light, x, y, size) {
    let image = head.sprite;
    let margin = 0;
    if (!reducedMotion.matches) {
      const { maxFlex, gain } = settings.doors;
      const flex = maxFlex * Math.tanh(gain * (light.doorAngle - light.angle) / maxFlex);
      const { assembled, padding } = head;
      assembled.clearRect(0, 0, assembled.canvas.width, assembled.canvas.height);
      for (const door of head.doors) {
        const angle = flex * door.swing;
        const sine = Math.sin(angle);
        const opening = Math.cos(angle) - 1 + door.opening * sine;
        const skew = door.shear * sine;
        const dx = opening * door.nx + skew * door.tx;
        const dy = opening * door.ny + skew * door.ty;
        // Project the leaf around its hinge, keeping the hinge fixed.
        assembled.setTransform(1 + dx * door.nx, dy * door.nx, dx * door.ny, 1 + dy * door.ny,
          door.hingeX + padding, door.hingeY + padding);
        assembled.drawImage(door.image, door.x, door.y);
      }
      assembled.resetTransform();
      assembled.drawImage(head.body, padding, padding);
      image = assembled.canvas;
      margin = padding * size / head.body.width;
    }

    // Resample the assembled fixture once, so the layers share the same subpixel edges.
    context.save();
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, x - margin, y - margin, size + 2 * margin, size + 2 * margin);
    context.restore();
  }

  function drawHead(light, size) {
    const x = -size * 0.365;
    const y = -size * 0.53;
    context.globalAlpha = 1;
    drawHeadSprite(light, x, y, size);
    if (reducedMotion.matches) return;

    const { reflection, highlight } = head;
    const textureSize = reflection.canvas.width;
    const tilt = (light.angle - settings.minAngle) / (settings.maxAngle - settings.minAngle);
    reflection.clearRect(0, 0, textureSize, textureSize);
    reflection.drawImage(highlight, textureSize * (0.18 + tilt * settings.reflection.travel) - highlight.width / 2,
      textureSize * (0.39 + tilt * 0.045) - highlight.height / 2);
    reflection.globalCompositeOperation = 'destination-in';
    reflection.drawImage(head.metal, 0, 0);
    reflection.globalCompositeOperation = 'source-over';
    context.globalAlpha = settings.reflection.opacity;
    context.drawImage(reflection.canvas, x, y, size, size);

    context.globalAlpha = 1 - light.intensity;
    context.drawImage(head.lens, x, y, size, size);
  }

  function draw() {
    const { width, height, x, y, size, length, mask, footerEdge, compact } = layout;
    const lens = size * 0.29;
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);
    context.save();
    context.clip(mask, 'evenodd');
    for (const light of lights) {
      context.save();
      context.translate(light.side === 1 ? x : width - x, y);
      context.scale(light.side, 1);
      context.rotate(light.angle);
      drawBeam(light, lens, size, length, compact);
      drawHead(light, size);
      context.restore();
    }
    context.restore();
    context.globalCompositeOperation = 'destination-out';
    context.drawImage(footerEdge.image, footerEdge.x, footerEdge.y);
    context.globalCompositeOperation = 'source-over';
  }

  function tick(now) {
    if (reducedMotion.matches) {
      measure();
      return;
    }
    const step = Math.min((now - (lastTime ?? now)) / 1000, 0.04);
    lastTime = now;
    elapsed += step;
    const { sway, turn, pulse } = settings;
    const active = pointer && elapsed - pointer.movedAt < sway.pointerHold;
    const swayTarget = active ? sway.activeScale : 1;
    const swayRate = active ? sway.fadeOut : sway.fadeIn;
    swayScale += (swayTarget - swayScale) * (1 - Math.exp(-swayRate * step));
    const amplitude = sway.amplitude * swayScale;

    // Advance both damped springs over the elapsed frame time.
    const bodyStep = springStep(turn, step);
    const doorStep = springStep(settings.doors, step);
    const limit = settings.maxTurnSpeed * step;
    const { width, x, y } = layout;
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index];
      const origin = light.side === 1 ? x : width - x;
      // Mirror the horizontal axis for the right fixture and limit its tilt.
      const aim = pointer ? Math.atan2(pointer.y - y,
        Math.max(1, (pointer.x - origin) * light.side)) : settings.idleAngle;
      const target = clamp(aim, settings.minAngle + amplitude, settings.maxAngle - amplitude);
      const offset = light.turnAngle - target;
      const nextAngle = target + offset * bodyStep.position + light.velocity * bodyStep.drift;
      light.velocity = clamp(light.velocity * bodyStep.momentum + offset * bodyStep.pull,
        -settings.maxTurnSpeed, settings.maxTurnSpeed);
      light.turnAngle += clamp(nextAngle - light.turnAngle, -limit, limit);
      const swayingAngle = light.turnAngle + amplitude * cycle(elapsed, sway.periods[index], sway.phases[index]);
      light.angle = clamp(swayingAngle, settings.minAngle, settings.maxAngle);
      const doorOffset = light.doorAngle - light.angle;
      light.doorAngle = light.angle + doorOffset * doorStep.position + light.doorVelocity * doorStep.drift;
      light.doorVelocity = light.doorVelocity * doorStep.momentum + doorOffset * doorStep.pull;
      if (light.angle !== swayingAngle && Math.sign(light.velocity) === Math.sign(swayingAngle - light.angle)) {
        light.velocity = 0;
      }
      light.intensity = 1 - pulse.depth * (1 + cycle(elapsed, pulse.periods[index], pulse.phases[index])) / 2;
    }
    draw();
    frame = requestAnimationFrame(tick);
  }

  function syncScene() {
    const visible = !home.hidden && !document.hidden && !forcedColors.matches;
    if (visible && !sceneEvents) {
      sceneEvents = new AbortController();
      const options = { passive: true, signal: sceneEvents.signal };
      window.addEventListener('resize', measure, options);
      window.addEventListener('scroll', measure, options);
      for (const element of layoutElements) sizes.observe(element);
      measure();
    } else if (!visible && sceneEvents) {
      sceneEvents.abort();
      sceneEvents = undefined;
      sizes.disconnect();
      layout = undefined;
      canvas.hidden = true;
      syncPointer();
      stopFrame();
      resetLights();
    }
  }

  new MutationObserver(syncScene).observe(home, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('visibilitychange', syncScene);
  forcedColors.addEventListener('change', syncScene);
  finePointer.addEventListener('change', measure);
  reducedMotion.addEventListener('change', measure);
  syncScene();
}

if (context) initSpotlights();
