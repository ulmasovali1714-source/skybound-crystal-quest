import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState, stepRun, RANDOM_ALGORITHM } from '../../shared/skybound-rules.mjs';
import { verifyRunReport } from '../score-verifier.mjs';

function makeValidRun(seed = 12345) {
  const state = createRunState(seed);

  while (state.mode === 'play' && state.simTick < 1000) {
    stepRun(state, 0);
  }

  assert.equal(state.mode, 'over', 'test run should reach game over');

  return {
    run: { seed },
    clientReport: {
      score: state.score,
      crystals: state.crystals,
      elapsedMs: Math.round(state.simTick * 1000 / 60),
      seed,
      randomAlgorithm: RANDOM_ALGORITHM,
      inputEvents: [0],
      inputOverflow: false
    }
  };
}

test('verifies a genuine deterministic replay', async () => {
  const input = makeValidRun();
  assert.deepEqual(await verifyRunReport(input), {
    verified: true,
    score: input.clientReport.score,
    crystals: input.clientReport.crystals
  });
});

test('rejects a forged score', async () => {
  const input = makeValidRun();
  input.clientReport.score += 1;
  assert.deepEqual(await verifyRunReport(input), {
    verified: false,
    reason: 'CLIENT_RESULT_MISMATCH'
  });
});

test('rejects forged crystals', async () => {
  const input = makeValidRun();
  input.clientReport.crystals += 1;
  assert.deepEqual(await verifyRunReport(input), {
    verified: false,
    reason: 'CLIENT_RESULT_MISMATCH'
  });
});

test('rejects a client seed different from the server-issued seed', async () => {
  const input = makeValidRun();
  input.clientReport.seed += 1;
  assert.deepEqual(await verifyRunReport(input), {
    verified: false,
    reason: 'INVALID_VERIFIER_INPUT'
  });
});

test('rejects input event overflow', async () => {
  const input = makeValidRun();
  input.clientReport.inputOverflow = true;
  assert.deepEqual(await verifyRunReport(input), {
    verified: false,
    reason: 'INPUT_OVERFLOW'
  });
});

test('rejects an unsupported random algorithm', async () => {
  const input = makeValidRun();
  input.clientReport.randomAlgorithm = 'unknown';
  assert.deepEqual(await verifyRunReport(input), {
    verified: false,
    reason: 'INVALID_VERIFIER_INPUT'
  });
});
