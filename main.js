
// SKYBOUND: CRYSTAL QUEST
import { createRunState, stepRun, specialPose as sharedSpecialPose, RANDOM_ALGORITHM } from "./shared/skybound-rules.mjs";
const W = 360;
const FIXED_DT = 1 / 60;
const FIXED_STEP_MS = 1000 / 60;

const container = document.getElementById('game-container');
const canvas = document.createElement('canvas');
container.appendChild(canvas);
const ctx = canvas.getContext('2d');

const H = 640;
let scale = 1;
let offsetX = 0;
let offsetY = 0;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = container.getBoundingClientRect();
  const cssWidth = Math.max(1, rect.width || window.innerWidth);
  const cssHeight = Math.max(1, rect.height || window.innerHeight);

  scale = Math.min(cssWidth / W, cssHeight / H);
  offsetX = (cssWidth - W * scale) / 2;
  offsetY = (cssHeight - H * scale) / 2;

  canvas.width = Math.floor(cssWidth * dpr);
  canvas.height = Math.floor(cssHeight * dpr);
  canvas.style.width = cssWidth + 'px';
  canvas.style.height = cssHeight + 'px';

  ctx.setTransform(
    dpr * scale, 0, 0, dpr * scale,
    dpr * offsetX, dpr * offsetY
  );
  ctx.imageSmoothingEnabled = false;
}

window.addEventListener('resize', resize);
resize();

function loadImage(src) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  return img;
}

const IMG = {
  hero: loadImage('assets/hero-fly-neon-ready.png'),
  sky: loadImage('assets/sky-bg-premium.png'),
  islands: loadImage('assets/islands-layer.webp'),
  pillar: loadImage('assets/crystal-pillar.webp'),
  gem: loadImage('assets/crystal-gem.webp'),
  crystalSaw: loadImage('assets/hanging-crystal-saw.webp'),
  crystalBlade: loadImage('assets/giant-crystal-blade.webp'),
};

const HERO_FRAMES = [
  { x: 38, y: 257, w: 435, h: 423 },
  { x: 528, y: 335, w: 480, h: 345 },
  { x: 1052, y: 364, w: 455, h: 316 },
  { x: 1565, y: 365, w: 454, h: 315 },
];

const ready = (img) => img.complete && img.naturalWidth > 0;

// ---------- Audio ----------
const music = new Audio('assets/audio/sky-music.mp3');
music.loop = true;
music.volume = 0.45;

const sfxPickup = new Audio('assets/audio/crystal-pickup.mp3');
const sfxCrash = new Audio('assets/audio/crash.mp3');

let muted = localStorage.getItem('sb_muted') === '1';
let actx = null;

function playSfx(a) {
  if (muted) return;
  a.currentTime = 0;
  a.play().catch(() => {});
}

function beep(freq, dur, type = 'square', vol = 0.06) {
  if (muted || !actx) return;

  const o = actx.createOscillator();
  const g = actx.createGain();

  o.type = type;
  o.frequency.setValueAtTime(freq, actx.currentTime);
  o.frequency.exponentialRampToValueAtTime(
    freq * 1.8,
    actx.currentTime + dur
  );

  g.gain.setValueAtTime(vol, actx.currentTime);
  g.gain.exponentialRampToValueAtTime(
    0.001,
    actx.currentTime + dur
  );

  o.connect(g).connect(actx.destination);
  o.start();
  o.stop(actx.currentTime + dur);
}

function unlockAudio() {
  if (S.mode !== 'play' || muted) return;
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (music.paused) {
    music.play().catch(() => {});
  }
}

// ---------- Worlds ----------
const WORLDS = [
  {
    name: 'Crystal Kingdom',
    tint: null,
    fog: '#a78bfa',
    particle: '#c4b5fd'
  },
  {
    name: 'Shadow Mines',
    tint: 'rgba(78,55,125,0.16)',
    fog: '#8b6fc1',
    particle: '#b8a4ef'
  },
  {
    name: 'Astral City',
    tint: 'rgba(43,74,130,0.14)',
    fog: '#7d9ce8',
    particle: '#a9c7ff'
  },
  {
    name: 'Eternal Void',
    tint: 'rgba(95,45,130,0.16)',
    fog: '#bd75e8',
    particle: '#e0b5ff'
  },
];

const VISUAL_WORLD_LEN = 100;
const visualWorldIdx = () =>
  Math.min(WORLDS.length - 1, Math.floor(S.score / VISUAL_WORLD_LEN));

// ---------- State ----------
const S = {
  mode: 'suspended',
  hero: null,
  pillars: [],
  specials: [],
  gems: [],
  parts: [],
  ambient: [],

  score: 0,
  crystals: 0,
  t: 0,
  scroll: 0,
  shake: 0,

  flash: 0,
  worldIdx: 0,
  banner: 0,
  specialBanner: 0,
  specialName: '',

  safeTime: 0,
  overT: 0,
  sawSpawned: false,
  bladeSpawned: false,

  runId: null,
  runStartedAt: 0,
  seed: 1,
  rngState: 1,
  inputEvents: [],
    inputOverflow: false,
    pendingFlaps: 0,
    gameOverDispatched: false,

  // Number of completed fixed simulation steps.
  simTick: 0,

  // Time waiting for the next fixed simulation step.
  accumulator: 0,

  spawnX: W + 120,
};

function reset() {
  S.hero = {
    x: 100,
    y: H * 0.42,
    vy: 0,
    rot: 0,
    frame: 0
  };

  S.pillars = [];
  S.specials = [];
  S.gems = [];
  S.parts = [];

  S.score = 0;
  S.crystals = 0;
  S.t = 0;
  S.scroll = 0;
  S.shake = 0;

  S.flash = 0;
  S.worldIdx = 0;
  S.banner = 2;
  S.specialBanner = 0;
  S.specialName = '';

  S.safeTime = 1.8;
  S.overT = 0;

  S.runId = null;
  S.runStartedAt = 0;

  S.seed = 1;
  S.rngState = 1;
  S.inputEvents = [];
  S.inputOverflow = false;
  S.pendingFlaps = 0;
  S.gameOverDispatched = false;

  S.simTick = 0;
  S.accumulator = 0;

  S.sawSpawned = false;
  S.bladeSpawned = false;
  S.spawnX = W + 120;
}

reset();

for (let i = 0; i < 40; i++) {
  S.ambient.push({
    x: Math.random() * W,
    y: Math.random() * 900,
    s: 0.3 + Math.random(),
    p: Math.random() * 6
  });
}

function gameRandom() {
  S.rngState = (S.rngState + 0x6d2b79f5) >>> 0;

  let value = S.rngState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);

  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

const speed = () => 130 + Math.min(S.score, 120) * 1.15;
const gapSize = () => Math.max(150, 200 - S.score * 1.5);

function spawnSpecial(type, x) {
  const phase = gameRandom() * Math.PI * 2;

  if (type === 'saw') {
    S.specials.push({
      type,
      x,
      phase,
      length: 124 + gameRandom() * 20,
      anchorY: 18,
      radius: 35,
      sparkTimer: 0.1
    });

    S.specialName = 'HANGING CRYSTAL SAW';
  } else {
    const baseY = Math.max(
      175,
      Math.min(
        H - 175,
        H * 0.52 + (gameRandom() - 0.5) * 50
      )
    );

    S.specials.push({
      type,
      x,
      phase,
      baseY,
      radius: 36,
      sparkTimer: 0.15
    });

    S.specialName = 'GIANT CRYSTAL BLADE';
  }

  S.specialBanner = 2.6;
}

function spawnUnlockedSpecial(x) {
  let type = null;

  if (S.score >= 50 && !S.sawSpawned) {
    type = 'saw';
    S.sawSpawned = true;
  } else if (S.score >= 100 && !S.bladeSpawned) {
    type = 'blade';
    S.bladeSpawned = true;
  } else if (S.score >= 100) {
    const roll = gameRandom();

    if (roll < 0.22) type = 'blade';
    else if (roll < 0.56) type = 'saw';
  } else if (S.score >= 50 && gameRandom() < 0.34) {
    type = 'saw';
  }

  if (type) spawnSpecial(type, x);
}

function spawnPillar() {
  const gap = gapSize();
  const margin = 70;

  const gy = margin + gameRandom() * (
    H - 2 * margin - gap - 40
  );

  const moving = S.score >= 6 && gameRandom() < 0.35;

  S.pillars.push({
    x: S.spawnX,
    gy,
    gap,
    w: 64,
    passed: false,
    moving,
    phase: gameRandom() * 6,
    baseGy: gy
  });

  // Existing pillar course remains unchanged.
  spawnUnlockedSpecial(S.spawnX + 110);

  // Scattered crystals.
  S.gems.push({
    x: S.spawnX + 32,
    y: gy + gap / 2,
    t: gameRandom() * 6
  });

  if (gameRandom() < 0.6) {
    const midY = 90 + gameRandom() * (H - 220);

    for (let i = 0; i < 3; i++) {
      S.gems.push({
        x: S.spawnX + 120 + i * 26,
        y: midY + Math.sin(i) * 20,
        t: i
      });
    }
  }

  S.spawnX += 220;
}

function specialPose(obstacle) {
  const position = sharedSpecialPose(S, obstacle);

  if (obstacle.type === 'saw') {
    const anchorX = obstacle.x - S.scroll;

    return {
      ...position,
      rotation: S.t * 3.15 + obstacle.phase,
      anchorX,
      anchorY: obstacle.anchorY
    };
  }

  return {
    ...position,
    rotation: S.t * 2.4 + obstacle.phase
  };
}

function burst(x, y, color, n, spd = 120) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = spd * (0.3 + Math.random());

    S.parts.push({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      life: 0.5 + Math.random() * 0.5,
      color,
      size: 2 + (Math.random() * 3 | 0)
    });
  }
}

// ---------- Input ----------
function flap() {
  if (S.mode !== 'play') return;

  unlockAudio();

  // Record input on the fixed simulation timeline,
  // not on the phone's wall clock.
  if (S.inputEvents.length < 12000) {
    S.inputEvents.push(S.simTick + 1);
  } else {
    S.inputOverflow = true;
  }

  S.pendingFlaps += 1;
  beep(320, 0.08, 'triangle', 0.05);
  burst(S.hero.x - 10, S.hero.y + 6, '#ffffff', 5, 60);
}

function die() {
  if (S.gameOverDispatched || (S.mode !== "play" && S.mode !== "over")) return;
  S.gameOverDispatched = true;

  S.mode = 'over';
  music.pause();
  S.overT = 0;
  S.hero.vy = 0;
  S.shake = 8;
  S.flash = 0.35;

  playSfx(sfxCrash);
  burst(S.hero.x, S.hero.y, '#ff6ad5', 30, 200);

  window.dispatchEvent(new CustomEvent('skybound:gameover', {
    detail: {
      runId: S.runId,
      score: S.score,
      crystals: S.crystals,

      // Duration is measured in completed fixed steps.
      elapsedMs: Math.round(S.simTick * FIXED_STEP_MS),

      seed: S.seed,
      randomAlgorithm: RANDOM_ALGORITHM,
      inputEvents: S.inputEvents.slice(),
      inputOverflow: S.inputOverflow
    }
  }));
    }

// ---------- Input Events ----------
const muteBtn = {
  x: W - 48,
  y: 0,
  w: 40,
  h: 40
};

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left - offsetX) / scale;
  const py = (e.clientY - rect.top - offsetY) / scale;

  if (px < 0 || px >= W || py < 0 || py >= H) return;

  if (S.mode === 'over') {
    flap();
    return;
  }

  muteBtn.y = H * 0.05;

  if (
    px > muteBtn.x &&
    px < muteBtn.x + muteBtn.w &&
    py > muteBtn.y &&
    py < muteBtn.y + muteBtn.h
  ) {
    muted = !muted;
    localStorage.setItem('sb_muted', muted ? '1' : '0');

    if (muted) music.pause();
    else unlockAudio();

    return;
  }

  flap();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowUp') {
    e.preventDefault();

    if (!e.repeat) flap();
  }
});

window.addEventListener('skybound:layout', resize);

window.addEventListener('skybound:launch', (event) => {
  reset();

  S.runId = event.detail?.runId || null;

  const runSeed = Number(event.detail?.seed);

  S.seed =
    Number.isSafeInteger(runSeed) &&
    runSeed >= 0 &&
    runSeed <= 0xffffffff
      ? runSeed >>> 0
      : 1;

  const launchRunId = S.runId;
  Object.assign(S, createRunState(S.seed));
  S.runId = launchRunId;
  S.pendingFlaps = 0;
  S.gameOverDispatched = false;
  S.inputEvents = [0];
  S.inputOverflow = false;

  // Keep a monotonic start reference for local timing if needed.
  S.runStartedAt = performance.now();

  S.mode = 'play';

  resize();

  // Start this run with a clean fixed-step accumulator.
  S.accumulator = 0;
  S.simTick = 0;

  unlockAudio();



  beep(320, 0.08, 'triangle', 0.05);
  burst(S.hero.x - 10, S.hero.y + 6, '#ffffff', 5, 60);
});

window.addEventListener('skybound:stop', () => {
  S.mode = 'suspended';
  music.pause();

  if (S.hero) {
    S.hero.vy = 0;
  }

  S.accumulator = 0;
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) music.pause();
});
window.addEventListener('pagehide', () => music.pause());

// ---------- Update ----------
function update(dt) {
  if (S.mode === 'over') {
    // Let only the brief impact feedback and retry hint settle.
    S.overT += dt;
    S.shake = Math.max(0, S.shake - dt * 40);
    S.flash = Math.max(0, S.flash - dt * 3);

    for (const particle of S.parts) {
      particle.life -= dt;
    }

    S.parts = S.parts.filter((particle) => particle.life > 0);
    return;
  }

  if (S.mode !== 'play') return;

  S.banner = Math.max(0, S.banner - dt);
  S.specialBanner = Math.max(0, S.specialBanner - dt);
  S.shake = Math.max(0, S.shake - dt * 40);
  S.flash = Math.max(0, S.flash - dt * 3);

  const previousScore = S.score;
  const previousVisualWorldIdx = visualWorldIdx();
  const previousGemStates = new Map(
    S.gems.map((gem) => [gem, gem.got])
  );

  const flapCount = S.pendingFlaps;
  S.pendingFlaps = 0;

  const result = stepRun(S, flapCount);

  if (S.score > previousScore) {
    beep(660, 0.1, 'square', 0.04);
  }

  if (visualWorldIdx() !== previousVisualWorldIdx) {
    S.banner = 2.5;
    S.flash = 0.6;
  }

  for (const gem of S.gems) {
    if (gem.got && previousGemStates.get(gem) !== true) {
      const gx = gem.x - S.scroll;
      playSfx(sfxPickup);
      burst(gx, gem.y, '#7ff6ff', 14);
      burst(gx, gem.y, '#ff7ae0', 8);
    }
  }

  // Keep special-obstacle sparks as visual-only effects.
  for (const obstacle of S.specials) {
    if (typeof obstacle.sparkTimer !== 'number') {
      obstacle.sparkTimer = 0;
    }

    obstacle.sparkTimer -= dt;

    if (obstacle.sparkTimer <= 0) {
      const pose = specialPose(obstacle);
      const color =
        obstacle.type === 'saw' ? '#75f5ff' : '#ff83f0';

      burst(pose.x, pose.y, color, 2, 24);
      obstacle.sparkTimer = 0.3 + Math.random() * 0.28;
    }
  }

  for (const particle of S.parts) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 200 * dt;
    particle.life -= dt;
  }

  S.parts = S.parts.filter((particle) => particle.life > 0);

  if (result.died) {
    die();
  }
}

// ---------- Draw ----------
function drawLayer(img, factor, y, hgt, alpha = 1) {
  if (!ready(img)) return;

  const w = img.naturalWidth * (hgt / img.naturalHeight);

  let x = -((S.scroll * factor) % w);

  ctx.globalAlpha = alpha;

  for (; x < W; x += w) {
    ctx.drawImage(img, x, y, w, hgt);
  }

  ctx.globalAlpha = 1;
}

function drawSkyCover(img) {
  if (!ready(img)) return;

  const imageRatio = img.naturalWidth / img.naturalHeight;
  const viewRatio = W / H;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imageRatio > viewRatio) {
    sw = img.naturalHeight * viewRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / viewRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  ctx.restore();
}

function drawPillar(p) {
  const sx = Math.round(p.x - S.scroll);
  const top = p.gy;
  const bot = p.gy + p.gap;
  const fog = WORLDS[visualWorldIdx()].fog;

  ctx.save();

  function drawSegment(y, h, capAtBottom) {
    if (h <= 0) return;

    const x = sx;
    const w = p.w;
    const capH = Math.min(22, h * 0.3);

    ctx.save();

    const stone = ctx.createLinearGradient(x, 0, x + w, 0);
    stone.addColorStop(0, '#090817');
    stone.addColorStop(0.2, '#21183d');
    stone.addColorStop(0.5, '#302052');
    stone.addColorStop(0.8, '#17112f');
    stone.addColorStop(1, '#080714');

    ctx.fillStyle = stone;
    ctx.fillRect(x + 5, y, w - 10, h);

    ctx.fillStyle = '#0b091b';
    ctx.fillRect(x + 1, y, 7, h);
    ctx.fillRect(x + w - 8, y, 7, h);

    ctx.strokeStyle = '#6650a0';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.moveTo(x + 8, y);
    ctx.lineTo(x + 8, y + h);
    ctx.moveTo(x + w - 8, y);
    ctx.lineTo(x + w - 8, y + h);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const innerTop = y + 12;
    const innerBottom = y + h - 12;
    const crystalH = Math.min(76, Math.max(0, innerBottom - innerTop));

    if (crystalH > 18) {
      const cy = innerTop + (innerBottom - innerTop - crystalH) / 2;
      const cx = x + w / 2;

      ctx.save();
      ctx.shadowColor = '#a52cff';
      ctx.shadowBlur = 13;

      const crystal = ctx.createLinearGradient(cx - 10, cy, cx + 10, cy + crystalH);
      crystal.addColorStop(0, '#f0a4ff');
      crystal.addColorStop(0.35, '#c12cff');
      crystal.addColorStop(1, '#4c168f');

      ctx.fillStyle = crystal;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 10, cy + 13);
      ctx.lineTo(cx + 8, cy + crystalH - 12);
      ctx.lineTo(cx, cy + crystalH);
      ctx.lineTo(cx - 8, cy + crystalH - 12);
      ctx.lineTo(cx - 10, cy + 13);
      ctx.closePath();
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ed9cff';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 7);
      ctx.lineTo(cx, cy + crystalH - 9);
      ctx.stroke();
      ctx.restore();
    }

    const capY = capAtBottom ? y + h - capH : y;
    ctx.shadowColor = '#9b36ff';
    ctx.shadowBlur = 9;
    ctx.fillStyle = '#21163b';
    ctx.fillRect(x, capY, w, capH);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#594080';
    ctx.fillRect(x + 3, capY + 2, w - 6, 3);

    ctx.fillStyle = '#100c25';
    ctx.fillRect(x + 4, capY + 7, w - 8, capH - 9);

    ctx.strokeStyle = '#9b54e8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 2, capY + 1);
    ctx.lineTo(x + w / 2, capY + capH - 2);
    ctx.lineTo(x + w - 2, capY + 1);
    ctx.stroke();

    ctx.fillStyle = '#d34bff';
    ctx.shadowColor = '#c32bff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, capY + 5);
    ctx.lineTo(x + w / 2 + 6, capY + capH / 2);
    ctx.lineTo(x + w / 2, capY + capH - 5);
    ctx.lineTo(x + w / 2 - 6, capY + capH / 2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  drawSegment(0, top, true);
  drawSegment(bot, H - bot, false);

  ctx.restore();

  ctx.save();
  ctx.fillStyle = fog;
  ctx.globalAlpha = 0.28 + Math.sin(S.t * 4) * 0.08;
  ctx.shadowColor = fog;
  ctx.shadowBlur = 8;
  ctx.fillRect(sx + 5, top - 2, p.w - 10, 2);
  ctx.fillRect(sx + 5, bot, p.w - 10, 2);
  ctx.restore();
}
function drawChain(pose) {
  const dx = pose.x - pose.anchorX;
  const dy = pose.y - pose.anchorY;

  const endX = pose.anchorX + dx * 0.72;
  const endY = pose.anchorY + dy * 0.72;

  const angle = Math.atan2(
    endY - pose.anchorY,
    endX - pose.anchorX
  );

  ctx.save();

  ctx.lineCap = 'square';
  ctx.strokeStyle = '#171d38';
  ctx.lineWidth = 7;

  ctx.beginPath();
  ctx.moveTo(pose.anchorX, pose.anchorY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.strokeStyle = '#75839b';
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.moveTo(pose.anchorX, pose.anchorY);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  const links = Math.max(
    5,
    Math.floor(Math.hypot(dx, dy) / 10)
  );

  for (let i = 0; i <= links; i++) {
    const f = i / links;

    const x = Math.round(
      pose.anchorX + (endX - pose.anchorX) * f
    );

    const y = Math.round(
      pose.anchorY + (endY - pose.anchorY) * f
    );

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + (i % 2 ? 0 : Math.PI / 2));

    ctx.fillStyle = '#26314a';
    ctx.fillRect(-3, -5, 6, 10);

    ctx.fillStyle = '#a9bfd1';
    ctx.fillRect(-1, -4, 2, 7);

    ctx.restore();
  }

  ctx.fillStyle = '#d5e4eb';
  ctx.fillRect(
    Math.round(pose.anchorX - 7),
    Math.round(pose.anchorY - 3),
    14,
    8
  );

  ctx.fillStyle = '#4b6077';
  ctx.fillRect(
    Math.round(pose.anchorX - 4),
    Math.round(pose.anchorY - 1),
    8,
    4
  );

  ctx.restore();
}

function drawSpecial(obstacle) {
  const pose = specialPose(obstacle);

  const isSaw = obstacle.type === 'saw';
  const img = isSaw ? IMG.crystalSaw : IMG.crystalBlade;

  const size = isSaw ? 88 : 104;
  const glow = isSaw ? '#4deaff' : '#ff58e6';

  if (isSaw) drawChain(pose);

  ctx.save();

  ctx.globalAlpha =
    0.22 + Math.sin(S.t * 5 + obstacle.phase) * 0.07;

  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(pose.x, pose.y, size * 0.63, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  ctx.save();

  ctx.translate(Math.round(pose.x), Math.round(pose.y));
  ctx.rotate(pose.rotation);

  ctx.shadowColor = glow;
  ctx.shadowBlur = 20;

  if (ready(img)) {
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
  } else if (isSaw) {
    ctx.fillStyle = '#75839b';
    ctx.strokeStyle = '#17213a';
    ctx.lineWidth = 8;

    ctx.beginPath();
    ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#58eaff';
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.17, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#a8b8d1';
    ctx.strokeStyle = '#17213a';
    ctx.lineWidth = 7;

    ctx.beginPath();
    ctx.moveTo(0, -size * 0.48);
    ctx.lineTo(size * 0.17, -size * 0.16);
    ctx.lineTo(size * 0.48, 0);
    ctx.lineTo(size * 0.17, size * 0.16);
    ctx.lineTo(0, size * 0.48);
    ctx.lineTo(-size * 0.17, size * 0.16);
    ctx.lineTo(-size * 0.48, 0);
    ctx.lineTo(-size * 0.17, -size * 0.16);
    ctx.closePath();

    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  // Animated crystal sparks.
  for (let i = 0; i < 4; i++) {
    const a =
      S.t * (isSaw ? -1.1 : 1.4) +
      obstacle.phase +
      i * Math.PI / 2;

    const r =
      size * (0.52 + 0.05 * Math.sin(S.t * 3 + i));

    const x = Math.round(pose.x + Math.cos(a) * r);
    const y = Math.round(pose.y + Math.sin(a) * r);

    ctx.fillStyle = i % 2 ? '#ff83f0' : '#80faff';
    ctx.globalAlpha = 0.65 + Math.sin(S.t * 7 + i) * 0.3;

    ctx.fillRect(x - 2, y - 2, 4, 4);
    ctx.fillRect(x - 1, y - 5, 2, 10);
  }

  ctx.globalAlpha = 1;
}

// ---------- Hero ----------
function drawHero() {
  const h = S.hero;
  const img = IMG.hero;

  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(h.rot);

  if (ready(img)) {
    const fr = HERO_FRAMES[Math.floor(h.frame) % 4];
    const dw = 58;
    const dh = dw * (fr.h / fr.w);

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      img,
      fr.x, fr.y, fr.w, fr.h,
      -dw / 2, -dh / 2, dw, dh
    );
  } else {
    ctx.fillStyle = "#ffcc44";
    ctx.fillRect(-12, -10, 24, 20);
  }

  ctx.restore();
}

function pixelText(
  txt,
  x,
  y,
  size,
  color = '#fff',
  align = 'center'
) {
  ctx.font = `700 ${size}px Orbitron, monospace`;
  ctx.textAlign = align;

  ctx.fillStyle = '#1a0b2e';
  ctx.fillText(txt, x + 2, y + 2);

  ctx.fillStyle = color;
  ctx.fillText(txt, x, y);
}

// ---------- Main Drawing ----------
function draw() {
  const world = WORLDS[visualWorldIdx()];

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  ctx.save();

  if (S.shake > 0) {
    ctx.translate(
      (Math.random() - 0.5) * S.shake,
      (Math.random() - 0.5) * S.shake
    );
    }
// Premium sky: centered cover, without horizontal tiling.
  if (ready(IMG.sky)) {
    drawSkyCover(IMG.sky);
  } else {
    ctx.fillStyle = '#090714';
    ctx.fillRect(0, 0, W, H);
  }


  if (world.tint) {
    ctx.fillStyle = world.tint;
    ctx.fillRect(0, 0, W, H);
  }

  // Ambient drifting motes.
  ctx.fillStyle = world.particle;

  for (const a of S.ambient) {
    const x =
      (((a.x - S.scroll * a.s * 0.3) % W) + W) % W;

    const y = (a.y + S.t * 12 * a.s) % H;

    ctx.globalAlpha =
      0.4 + Math.sin(S.t * 2 + a.p) * 0.3;

    ctx.fillRect(x | 0, y | 0, 2, 2);
  }

  ctx.globalAlpha = 1;

  for (const p of S.pillars) {
    drawPillar(p);
  }

  for (const obstacle of S.specials) {
    drawSpecial(obstacle);
  }

  for (const g of S.gems) {
    if (g.got) continue;

    const gx = g.x - S.scroll;
    const gy = g.y + Math.sin(S.t * 3 + g.t) * 5;

    ctx.save();

    ctx.shadowColor = '#7ff6ff';
    ctx.shadowBlur = 16;

    if (ready(IMG.gem)) {
      ctx.drawImage(IMG.gem, gx - 13, gy - 13, 26, 26);
    }

    ctx.restore();
  }

  if (S.mode === 'play' && S.safeTime > 0) {
    ctx.save();

    ctx.globalAlpha =
      0.18 + Math.sin(S.t * 9) * 0.06;

    ctx.strokeStyle = '#a4faff';
    ctx.lineWidth = 2;

    ctx.shadowColor = '#6fefff';
    ctx.shadowBlur = 14;

    ctx.beginPath();
    ctx.arc(S.hero.x, S.hero.y, 34, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  drawHero();

  for (const p of S.parts) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x | 0, p.y | 0, p.size, p.size);
  }

  ctx.globalAlpha = 1;

  // Bottom fog.
  const fog = ctx.createLinearGradient(
    0,
    H - 120,
    0,
    H
  );

  fog.addColorStop(0, 'rgba(0,0,0,0)');
  fog.addColorStop(1, world.fog + '88');

  ctx.fillStyle = fog;
  ctx.fillRect(0, H - 120, W, 120);

  ctx.restore();

  if (S.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${S.flash * 0.6})`;
    ctx.fillRect(0, 0, W, H);
  }

  drawHUD(world);
  ctx.restore();
}

// ---------- HUD ----------
function drawHUD(world) {
  const top = H * 0.05;

  pixelText(
    muted ? '♪×' : '♪',
    W - 28,
    top + 26,
    20,
    muted ? '#888' : '#fff'
  );

  pixelText(
    String(S.score),
    W / 2,
    top + 50,
    44
  );

  pixelText(
    `◆ ${S.crystals}`,
    20,
    top + 26,
    16,
    '#7ff6ff',
    'left'
  );

  if (S.banner > 0 && S.mode === 'play') {
    ctx.globalAlpha = Math.min(1, S.banner);

    pixelText(
      `WORLD ${visualWorldIdx() + 1}`,
      W / 2,
      H * 0.3,
      16,
      world.fog
    );

    pixelText(
      world.name.toUpperCase(),
      W / 2,
      H * 0.3 + 30,
      24,
      '#fff'
    );

    ctx.globalAlpha = 1;
  }

  if (S.specialBanner > 0 && S.mode === 'play') {
    ctx.globalAlpha = Math.min(1, S.specialBanner);

    pixelText(
      S.specialName,
      W / 2,
      H * 0.37,
      14,
      '#7ff6ff'
    );

    ctx.globalAlpha = 1;
  }

  if (S.mode === 'over') {
    ctx.fillStyle = 'rgba(20,8,40,0.7)';
    ctx.fillRect(40, H * 0.3, W - 80, 220);

    ctx.strokeStyle = '#7ff6ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(40, H * 0.3, W - 80, 220);

    pixelText(
      'GAME OVER',
      W / 2,
      H * 0.3 + 45,
      28,
      '#ff6ad5'
    );

    pixelText(
      `SCORE ${S.score}`,
      W / 2,
      H * 0.3 + 90,
      18
    );

    pixelText(
      `CRYSTALS ${S.crystals}`,
      W / 2,
      H * 0.3 + 120,
      18,
      '#7ff6ff'
    );

    pixelText(
      'RUN COMPLETE',
      W / 2,
      H * 0.3 + 150,
      16,
      '#ffe27a'
    );

    pixelText(
      'RETURNING TO HOME',
      W / 2,
      H * 0.3 + 195,
      13
    );
  }
}

// ---------- Fixed Timestep Game Loop ----------
let last = performance.now();

function loop(now) {
  const frameTime = Math.max(0, (now - last) / 1000);
  last = now;

  if (S.mode === 'suspended') {
    S.accumulator = 0;
    requestAnimationFrame(loop);
    return;
  }

  // Add real elapsed frame time to the simulation accumulator.
  S.accumulator += frameTime;

  // Run gameplay only in fixed 1/60-second steps.
  while (S.accumulator >= FIXED_DT) {
    update(FIXED_DT);
    S.accumulator -= FIXED_DT;

    if (S.mode === 'suspended') {
      S.accumulator = 0;
      break;
    }
  }

  draw();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
  
