import { replayRun, RANDOM_ALGORITHM } from '../shared/skybound-rules.mjs';

/**
 * Replays the submitted run using the seed issued by the server.
 * Client-reported score and crystals are accepted only when they match
 * the deterministic replay exactly.
 */
export async function verifyRunReport({ run, clientReport } = {}) {
  if (
    !run ||
    !clientReport ||
    !Number.isSafeInteger(run.seed) ||
    run.seed < 0 ||
    run.seed > 0xffffffff ||
    clientReport.seed !== run.seed ||
    clientReport.randomAlgorithm !== RANDOM_ALGORITHM ||
    !Number.isSafeInteger(clientReport.elapsedMs) ||
    clientReport.elapsedMs < 1 ||
    !Array.isArray(clientReport.inputEvents)
  ) {
    return { verified: false, reason: 'INVALID_VERIFIER_INPUT' };
  }

  const finalTick = Math.round(clientReport.elapsedMs * 60 / 1000);
  const replay = replayRun({
    seed: run.seed,
    inputEvents: clientReport.inputEvents,
    finalTick,
    inputOverflow: clientReport.inputOverflow === true
  });

  if (!replay.verified) {
    return { verified: false, reason: replay.reason };
  }

  if (
    replay.score !== clientReport.score ||
    replay.crystals !== clientReport.crystals
  ) {
    return { verified: false, reason: 'CLIENT_RESULT_MISMATCH' };
  }

  return {
    verified: true,
    score: replay.score,
    crystals: replay.crystals
  };
}

export function validateVerifierResult(result, clientReport) {
  if (!result || result.verified !== true) return null;

  if (
    !Number.isSafeInteger(result.score) ||
    result.score < 0 ||
    result.score > 10_000_000 ||
    result.score !== clientReport.score ||
    !Number.isSafeInteger(result.crystals) ||
    result.crystals < 0 ||
    result.crystals !== clientReport.crystals ||
    result.crystals > 1_000_000
  ) {
    throw new Error('The configured game verifier returned an invalid result.');
  }

  return Object.freeze({
    score: result.score,
    crystals: result.crystals
  });
}
