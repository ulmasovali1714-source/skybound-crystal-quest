// SKYBOUND: CRYSTAL QUEST — shared, deterministic gameplay rules.
// This module is intentionally platform-neutral: browser and Node import this
// same file. Rendering, audio, particles, and screen shake are not simulation.

export const LOGICAL_WIDTH = 360;
export const LOGICAL_HEIGHT = 640;
export const FIXED_DT = 1 / 60;
export const FIXED_STEP_MS = 1000 / 60;
export const RULESET_VERSION = 'skybound-60hz-360x640-v1';
export const RANDOM_ALGORITHM = 'mulberry32-v1';
export const WORLD_LEN = 10;
export const MAX_RUN_SECONDS = 3600;
export const MAX_REPLAY_TICKS = MAX_RUN_SECONDS * 60;
export const MAX_INPUT_EVENTS = 12_000;

const UINT32_RANGE = 0x1_0000_0000;
const UINT32_MASK = 0xffff_ffff;
const QUARTER_TURN_MASK = 0x3fff_ffff;
const TAU = 2 * Math.PI;
const Q30_SCALE = 0x4000_0000;
const Q16_SCALE = 0x1_0000;

export const WORLDS = Object.freeze([
  Object.freeze({ name: 'Twilight Skies', tint: null, fog: '#b28cff', particle: '#fff6b0' }),
  Object.freeze({ name: 'Emerald Falls', tint: 'rgba(40,200,140,0.22)', fog: '#7dffc8', particle: '#c8ffd8' }),
  Object.freeze({ name: 'Ember Peaks', tint: 'rgba(255,90,30,0.28)', fog: '#ff8a50', particle: '#ffb040' }),
  Object.freeze({ name: 'Frost Aurora', tint: 'rgba(120,200,255,0.28)', fog: '#bff0ff', particle: '#ffffff' }),
]);

// atan(2^-i), measured in unsigned Q0.32 turns. These constants are checked
// in rather than computed with platform Math.atan at runtime.
const CORDIC_ATAN_TURNS = Object.freeze([
  0x20000000, 0x12e4051d, 0x09fb385b, 0x051111d4, 0x028b0d43,
  0x0145d7e1, 0x00a2f61e, 0x00517c55, 0x0028be53, 0x00145f2f,
  0x000a2f98, 0x000517cc, 0x00028be6, 0x000145f3, 0x0000a2fa,
  0x0000517d, 0x000028be, 0x0000145f, 0x00000a30, 0x00000518,
  0x0000028c, 0x00000146, 0x000000a3, 0x00000051, 0x00000029,
  0x00000014, 0x0000000a, 0x00000005, 0x00000003, 0x00000001,
  0x00000001,
]);
const CORDIC_GAIN_Q30 = 652_032_874;

/** Convert radians to a modulo-one-turn unsigned Q0.32 integer. */
export function angleToTurnQ32(angleRadians) {
  if (!Number.isFinite(angleRadians)) {
    throw new RangeError('CORDIC angle must be finite.');
  }
  const scaledTurns = (angleRadians / TAU) * UINT32_RANGE;
  const roundedTurns = Math.round(scaledTurns);
  if (!Number.isSafeInteger(roundedTurns)) {
    throw new RangeError('CORDIC angle exceeds the safe Q0.32 conversion range.');
  }
  let wrapped = roundedTurns % UINT32_RANGE;
  if (wrapped < 0) wrapped += UINT32_RANGE;
  // ToUint32 is specified by ECMAScript; wrapped is already an integer in range.
  return wrapped >>> 0;
}

function cordicQuarterTurn(remainder) {
  if (remainder === 0) return { sin: 0, cos: Q30_SCALE };

  let x = CORDIC_GAIN_Q30;
  let y = 0;
  let z = remainder;

  for (let i = 0; i < CORDIC_ATAN_TURNS.length; i++) {
    const xShift = x >> i;
    const yShift = y >> i;
    if (z >= 0) {
      const nextX = x - yShift;
      const nextY = y + xShift;
      z -= CORDIC_ATAN_TURNS[i];
      x = nextX;
      y = nextY;
    } else {
      const nextX = x + yShift;
      const nextY = y - xShift;
      z += CORDIC_ATAN_TURNS[i];
      x = nextX;
      y = nextY;
    }
    if (Math.abs(x) > 0x7fff_ffff || Math.abs(y) > 0x7fff_ffff) {
      throw new RangeError('CORDIC Q30 intermediate exceeded signed 32-bit range.');
    }
  }
  return { sin: y, cos: x };
}

/** Deterministic sine/cosine integers in signed Q30. */
export function sinCosQ30(angleRadians) {
  const turn = angleToTurnQ32(angleRadians);
  const quadrant = turn >>> 30;
  const remainder = turn & QUARTER_TURN_MASK;
  const base = cordicQuarterTurn(remainder);

  let result;

  if (quadrant === 0) result = base;
  else if (quadrant === 1) {
    result = { sin: base.cos, cos: -base.sin };
  } else if (quadrant === 2) {
    result = { sin: -base.sin, cos: -base.cos };
  } else {
    result = { sin: -base.cos, cos: base.sin };
  }

  return {
    sin: result.sin === 0 ? 0 : result.sin,
    cos: result.cos === 0 ? 0 : result.cos,
  };
}

/** Deterministic sine/cosine as binary64 values scaled exactly by 2^-30. */
export function sinCosDet(angleRadians) {
  const value = sinCosQ30(angleRadians);
  const sin = value.sin / Q30_SCALE;
  const cos = value.cos / Q30_SCALE;
  return {
    sin: sin === 0 ? 0 : sin,
    cos: cos === 0 ? 0 : cos,
  };
}

/** Q16.16 conversion. Math.round's specified ties-toward-positive-infinity rule is intentional. */
export function toQ16(value) {
  if (!Number.isFinite(value)) throw new RangeError('Collision coordinate must be finite.');
  const quantized = Math.round(value * Q16_SCALE);
  if (!Number.isSafeInteger(quantized)) throw new RangeError('Collision coordinate exceeds safe Q16.16 range.');
  return quantized === 0 ? 0 : quantized;
}

function assertSafeSquare(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Q16.16 collision square exceeded the safe integer range.');
  }
  return value;
}

/** Strict circle collision using quantized coordinate differences and integer squares. */
export function withinCircleQ16(ax, ay, bx, by, radius) {
  const dx = toQ16(ax) - toQ16(bx);
  const dy = toQ16(ay) - toQ16(by);
  const r = toQ16(radius);
  const distanceSquared = assertSafeSquare(dx * dx + dy * dy);
  const radiusSquared = assertSafeSquare(r * r);
  return distanceSquared < radiusSquared;
}

function qGreater(a, b) {
  return toQ16(a) > toQ16(b);
}

function qLess(a, b) {
  return toQ16(a) < toQ16(b);
}

function gameRandom(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let value = state.rngState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / UINT32_RANGE;
}

export function speedForScore(score) {
  return 130 + Math.min(score, 120) * 1.15;
}

export function gapSizeForScore(score) {
  return Math.max(150, 200 - score * 1.5);
}

function spawnSpecial(state, type, x) {
  const phase = gameRandom(state) * Math.PI * 2;
  if (type === 'saw') {
    state.specials.push({ type, x, phase, length: 124 + gameRandom(state) * 20, anchorY: 18, radius: 35 });
  } else {
    const baseY = Math.max(175, Math.min(LOGICAL_HEIGHT - 175,
      LOGICAL_HEIGHT * 0.52 + (gameRandom(state) - 0.5) * 50));
    state.specials.push({ type, x, phase, baseY, radius: 36 });
  }
}

function spawnUnlockedSpecial(state, x) {
  let type = null;
  if (state.score >= 50 && !state.sawSpawned) {
    type = 'saw';
    state.sawSpawned = true;
  } else if (state.score >= 100 && !state.bladeSpawned) {
    type = 'blade';
    state.bladeSpawned = true;
  } else if (state.score >= 100) {
    const roll = gameRandom(state);
    if (roll < 0.22) type = 'blade';
    else if (roll < 0.56) type = 'saw';
  } else if (state.score >= 50 && gameRandom(state) < 0.34) {
    type = 'saw';
  }
  if (type) spawnSpecial(state, type, x);
}

function spawnPillar(state) {
  const gap = gapSizeForScore(state.score);
  const margin = 70;
  const gy = margin + gameRandom(state) * (LOGICAL_HEIGHT - 2 * margin - gap - 40);
  const moving = state.score >= 6 && gameRandom(state) < 0.35;
  state.pillars.push({
    x: state.spawnX,
    gy,
    gap,
    w: 64,
    passed: false,
    moving,
    phase: gameRandom(state) * 6,
    baseGy: gy,
  });

  // Keep the original call order: special unlocks precede all gem draws.
  spawnUnlockedSpecial(state, state.spawnX + 110);
  state.gems.push({ x: state.spawnX + 32, y: gy + gap / 2, t: gameRandom(state) * 6, got: false });
  if (gameRandom(state) < 0.6) {
    const midY = 90 + gameRandom(state) * (LOGICAL_HEIGHT - 220);
    for (let i = 0; i < 3; i++) {
      state.gems.push({
        x: state.spawnX + 120 + i * 26,
        y: midY + sinCosDet(i).sin * 20,
        t: i,
        got: false,
      });
    }
  }
  state.spawnX += 220;
}

/** Return the collision-relevant pose for a spawned special hazard. */
export function specialPose(state, obstacle) {
  const sx = obstacle.x - state.scroll;
  if (obstacle.type === 'saw') {
    const swingA = sinCosDet(state.t * 1.38 + obstacle.phase).sin * 0.43;
    const swingB = sinCosDet(state.t * 0.57 + obstacle.phase).sin * 0.055;
    const swing = swingA + swingB;
    const swingPose = sinCosDet(swing);
    return {
      x: sx + swingPose.sin * obstacle.length,
      y: obstacle.anchorY + swingPose.cos * obstacle.length,
    };
  }
  return {
    x: sx + sinCosDet(state.t * 0.76 + obstacle.phase).sin * 24,
    y: obstacle.baseY + sinCosDet(state.t * 1.28 + obstacle.phase).sin * 54,
  };
}

function die(state) {
  if (state.mode !== 'play') return false;
  state.mode = 'over';
  state.hero.vy = 0;
  state.terminalTick = state.simTick;
  return true;
}

/** Create the exact gameplay state for a launched run; event 0 is the launch impulse. */
export function createRunState(seed) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > UINT32_MASK) {
    throw new RangeError('Run seed must be an unsigned 32-bit integer.');
  }
  return {
    mode: 'play',
    hero: { x: 100, y: LOGICAL_HEIGHT * 0.42, vy: -330, rot: 0, frame: 0 },
    pillars: [],
    specials: [],
    gems: [],
    score: 0,
    crystals: 0,
    t: 0,
    scroll: 0,
    safeTime: 1.8,
    worldIdx: 0,
    sawSpawned: false,
    bladeSpawned: false,
    spawnX: LOGICAL_WIDTH + 120,
    seed: seed >>> 0,
    rngState: seed >>> 0,
    simTick: 0,
    terminalTick: null,
  };
}

/** Advance exactly one 1/60-second gameplay update. flapCount applies before physics. */
export function stepRun(state, flapCount = 0) {
  if (!state || state.mode !== 'play') return { advanced: false, died: false };
  if (!Number.isSafeInteger(flapCount) || flapCount < 0 || flapCount > MAX_INPUT_EVENTS) {
    throw new RangeError('Flap count for a simulation tick is invalid.');
  }

  state.simTick += 1;
  if (flapCount > 0) state.hero.vy = -330;

  const dt = FIXED_DT;
  const h = state.hero;
  state.t += dt;
  state.safeTime = Math.max(0, state.safeTime - dt);
  state.scroll += speedForScore(state.score) * dt;

  h.vy += 980 * dt;
  h.y += h.vy * dt;
  h.rot = Math.max(-0.5, Math.min(1.2, h.vy / 500));
  h.frame += dt * (h.vy < 0 ? 18 : 8);

  while (state.spawnX - state.scroll < LOGICAL_WIDTH + 80) spawnPillar(state);

  if (qGreater(h.y, LOGICAL_HEIGHT - 20) || qLess(h.y, -40)) {
    return { advanced: true, died: die(state), tick: state.simTick };
  }

  for (const pillar of state.pillars) {
    if (pillar.moving) {
      pillar.gy = pillar.baseGy + sinCosDet(state.t * 1.6 + pillar.phase).sin * 35;
    }
    const sx = pillar.x - state.scroll;
    const r = 11;
    if (state.safeTime <= 0 &&
        qGreater(h.x + r, sx + 6) && qLess(h.x - r, sx + pillar.w - 6) &&
        (qLess(h.y - r, pillar.gy) || qGreater(h.y + r, pillar.gy + pillar.gap))) {
      return { advanced: true, died: die(state), tick: state.simTick };
    }
    if (!pillar.passed && qLess(sx + pillar.w, h.x)) {
      pillar.passed = true;
      state.score++;
      if (state.score === 50 && !state.sawSpawned) {
        state.sawSpawned = true;
        spawnSpecial(state, 'saw', state.scroll + LOGICAL_WIDTH + 22);
      }
      if (state.score === 100 && !state.bladeSpawned) {
        state.bladeSpawned = true;
        spawnSpecial(state, 'blade', state.scroll + LOGICAL_WIDTH + 22);
      }
      state.worldIdx = Math.min(WORLDS.length - 1, Math.floor(state.score / WORLD_LEN));
    }
  }

  for (const obstacle of state.specials) {
    const pose = specialPose(state, obstacle);
    if (state.safeTime <= 0 &&
        withinCircleQ16(pose.x, pose.y, h.x, h.y, obstacle.radius + 11)) {
      return { advanced: true, died: die(state), tick: state.simTick };
    }
  }

  for (const gem of state.gems) {
    if (gem.got) continue;
    const gx = gem.x - state.scroll;
    if (withinCircleQ16(gx, gem.y, h.x, h.y, 26)) {
      gem.got = true;
      state.crystals += 1;
    }
  }

  state.pillars = state.pillars.filter((pillar) => pillar.x - state.scroll > -100);
  state.specials = state.specials.filter((obstacle) => obstacle.x - state.scroll > -150);
  state.gems = state.gems.filter((gem) => gem.x - state.scroll > -40);
  return { advanced: true, died: false, tick: state.simTick };
}

/** Replay a validated-format trace. The caller still owns HTTP/schema validation. */
export function replayRun({ seed, inputEvents, finalTick, inputOverflow = false, maxTicks = MAX_REPLAY_TICKS }) {
  if (inputOverflow === true) return { verified: false, reason: 'INPUT_OVERFLOW' };
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > UINT32_MASK ||
      !Array.isArray(inputEvents) || inputEvents.length < 1 || inputEvents.length > MAX_INPUT_EVENTS ||
      inputEvents[0] !== 0 || !Number.isSafeInteger(finalTick) || finalTick < 1 ||
      !Number.isSafeInteger(maxTicks) || maxTicks < 1 || finalTick > maxTicks || finalTick > MAX_REPLAY_TICKS) {
    return { verified: false, reason: 'INVALID_REPLAY_SHAPE' };
  }

  let previous = 0;
  for (let i = 1; i < inputEvents.length; i++) {
    const tick = inputEvents[i];
    if (!Number.isSafeInteger(tick) || tick < previous || tick < 1 || tick > finalTick) {
      return { verified: false, reason: 'INVALID_INPUT_TICKS' };
    }
    previous = tick;
  }

  const state = createRunState(seed);
  let eventIndex = 1;
  for (let tick = 1; tick <= finalTick; tick++) {
    let flaps = 0;
    while (eventIndex < inputEvents.length && inputEvents[eventIndex] === tick) {
      flaps++;
      eventIndex++;
    }
    const result = stepRun(state, flaps);
    if (result.died) {
      if (tick !== finalTick) return { verified: false, reason: 'EARLY_DEATH', terminalTick: tick };
      return {
        verified: true,
        score: state.score,
        crystals: state.crystals,
        finalTick: state.terminalTick,
        state,
      };
    }
  }
  return { verified: false, reason: 'INCOMPLETE_REPLAY' };
}
