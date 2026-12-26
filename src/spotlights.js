const settings = {
  brightness: 0.96,
  beamSpread: 0.96,
  compactBeamSpread: 0.48,
  beamOpening: 0.04,
  response: 6,
  maxTurnSpeed: 1.45,
  minAngle: 0.17,
  maxAngle: 1.31,
  idleAngle: 0.64,
  pivotInset: 0.24,
  sweep: 0.12,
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
const protectedElements = [header, home, footer];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = matchMedia('(any-pointer: fine)');
const forcedColors = matchMedia('(forced-colors: active)');
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const beamProfile = distance => settings.beamOpening + (1 - settings.beamOpening) * distance;

function surface(width, height) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  return image.getContext('2d');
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
  const sizes = new ResizeObserver(measure);

  function releasePointer() {
    pointer = undefined;
  }

  function followPointer(event) {
    if (event.pointerType !== 'touch') pointer = { x: event.clientX, y: event.clientY };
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

  function measure() {
    if (!sceneEvents) return;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    const [top, card, bottom] = protectedElements.map(element => element.getBoundingClientRect());
    const gutter = Math.min(top.left, card.left, width - top.right, width - card.right);
    const bandTop = Math.max(0, top.bottom);
    const bandHeight = Math.min(height, card.top) - bandTop;
    const compact = gutter < 76;
    const fits = height >= 340 && (!compact || (width >= 380 && bandHeight >= 49));

    const previousEdges = layout?.softEdges;
    layout = undefined;
    if (fits && !load) {
      load = loadHead()
        .then(sprite => {
          head = sprite;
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
      mask.rect(top.left, top.top, top.width, top.height);
      mask.roundRect(card.left, card.top, card.width, card.height,
        parseFloat(getComputedStyle(home).borderTopLeftRadius));
      mask.rect(bottom.left, bottom.top, bottom.width, bottom.height);
      const softEdges = [top, bottom].map((rect, index) => featherRect(rect, previousEdges?.[index]));
      layout = { width, height, size, x, y, length, mask, softEdges, compact };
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
      for (const light of lights) light.angle = settings.idleAngle;
      draw();
    } else if (frame === undefined) {
      frame = requestAnimationFrame(tick);
    }
  }

  function drawBeam(light, lens, size, length, compact) {
    const spread = compact ? settings.compactBeamSpread : settings.beamSpread;
    const halfWidth = length * spread;
    context.globalAlpha = settings.brightness * (compact ? 0.64 : 1);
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

  function draw() {
    const { width, height, x, y, size, length, mask, softEdges, compact } = layout;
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
      context.globalAlpha = 1;
      context.drawImage(head, -size * 0.365, -size * 0.53, size, size);
      context.restore();
    }
    context.restore();
    context.globalCompositeOperation = 'destination-out';
    for (const edge of softEdges) context.drawImage(edge.image, edge.x, edge.y);
    context.globalCompositeOperation = 'source-over';
  }

  function tick(now) {
    const step = Math.min((now - (lastTime ?? now)) / 1000, 0.04);
    lastTime = now;
    elapsed += step;
    const easing = 1 - Math.exp(-settings.response * step);
    const limit = settings.maxTurnSpeed * step;
    const { width, x, y } = layout;
    for (const light of lights) {
      const origin = light.side === 1 ? x : width - x;
      const idle = finePointer.matches ? settings.idleAngle
        : settings.idleAngle + Math.sin(elapsed * 0.72 + light.side) * settings.sweep;
      // Mirror the horizontal axis for the right fixture and limit its tilt.
      const target = pointer ? clamp(Math.atan2(pointer.y - y,
        Math.max(1, (pointer.x - origin) * light.side)), settings.minAngle, settings.maxAngle) : idle;
      light.angle += clamp((target - light.angle) * easing, -limit, limit);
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
      for (const element of protectedElements) sizes.observe(element);
      measure();
    } else if (!visible && sceneEvents) {
      sceneEvents.abort();
      sceneEvents = undefined;
      sizes.disconnect();
      layout = undefined;
      canvas.hidden = true;
      syncPointer();
      stopFrame();
      if (lights) for (const light of lights) light.angle = settings.idleAngle;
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
