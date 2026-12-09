import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState, stepRun, replayRun } from '../../shared/skybound-rules.mjs';

function simulate(seed, inputEvents, maxTicks = 1000) {
  const state = createRunState(seed);
  let eventIndex = 1;

  while (state.mode === 'play' && state.simTick < maxTicks) {
    let flaps = 0;
    while (eventIndex < inputEvents.length &&
           inputEvents[eventIndex] === state.simTick + 1) {
      flaps++;
      eventIndex++;
    }
    stepRun(state, flaps);
  }

  return state;
}

test('replay reproduces a run with no additional flaps', () => {
  const seed = 12345;
  const original = simulate(seed, [0]);
  const replay = replayRun({
    seed,
    inputEvents: [0],
    finalTick: original.terminalTick,
  });

  assert.equal(original.mode, 'over');
  assert.equal(replay.verified, true);
  assert.equal(replay.score, original.score);
  assert.equal(replay.crystals, original.crystals);
  assert.equal(replay.finalTick, original.terminalTick);
});

test('replay reproduces multiple flaps on the same tick', () => {
  const seed = 12345;
  const events = [0, 20, 20, 40, 60];
  const original = simulate(seed, events);
  const replay = replayRun({
    seed,
    inputEvents: events,
    finalTick: original.terminalTick,
  });

  assert.equal(original.mode, 'over');
  assert.equal(replay.verified, true);
  assert.equal(replay.score, original.score);
  assert.equal(replay.crystals, original.crystals);
  assert.equal(replay.finalTick, original.terminalTick);
});

test('replay rejects input overflow', () => {
  const result = replayRun({
    seed: 1, inputEvents: [0], finalTick: 75, inputOverflow: true,
  });
  assert.deepEqual(result, { verified: false, reason: 'INPUT_OVERFLOW' });
});

test('replay rejects missing launch event', () => {
  const result = replayRun({
    seed: 1, inputEvents: [10], finalTick: 75,
  });
  assert.equal(result.verified, false);
  assert.equal(result.reason, 'INVALID_REPLAY_SHAPE');
});

test('replay rejects decreasing input ticks', () => {
  const result = replayRun({
    seed: 1, inputEvents: [0, 20, 10], finalTick: 75,
  });
  assert.equal(result.verified, false);
  assert.equal(result.reason, 'INVALID_INPUT_TICKS');
});

test('replay rejects input ticks beyond final tick', () => {
  const result = replayRun({
    seed: 1, inputEvents: [0, 76], finalTick: 75,
  });
  assert.equal(result.verified, false);
  assert.equal(result.reason, 'INVALID_INPUT_TICKS');
});

test('replay rejects a run that dies before the reported final tick', () => {
  const result = replayRun({
    seed: 12345, inputEvents: [0], finalTick: 76,
  });
  assert.equal(result.verified, false);
  assert.equal(result.reason, 'EARLY_DEATH');
  assert.equal(result.terminalTick, 75);
});

test('replay rejects an incomplete run', () => {
  const result = replayRun({
    seed: 1, inputEvents: [0], finalTick: 1,
  });
  assert.equal(result.verified, false);
  assert.equal(result.reason, 'INCOMPLETE_REPLAY');
});

test('replay rejects invalid seed and tick limits', () => {
  const cases = [
    { seed: -1, inputEvents: [0], finalTick: 75 },
    { seed: 1, inputEvents: [0], finalTick: 0 },
    { seed: 1, inputEvents: [0], finalTick: 75, maxTicks: 0 },
    { seed: 1, inputEvents: [0], finalTick: 75, maxTicks: 10 },
  ];

  for (const args of cases) {
    assert.equal(replayRun(args).verified, false);
  }
});
