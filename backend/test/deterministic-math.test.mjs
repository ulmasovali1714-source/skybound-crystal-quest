import test from 'node:test';
import assert from 'node:assert/strict';
import {
  angleToTurnQ32,
  sinCosQ30,
  toQ16,
  withinCircleQ16,
} from '../../shared/skybound-rules.mjs';

test('Q0.32 angle conversion wraps complete and negative turns exactly', () => {
  const tau = 2 * Math.PI;
  assert.equal(angleToTurnQ32(0), 0x00000000);
  assert.equal(angleToTurnQ32(tau / 8), 0x20000000);
  assert.equal(angleToTurnQ32(tau / 4), 0x40000000);
  assert.equal(angleToTurnQ32(tau / 2), 0x80000000);
  assert.equal(angleToTurnQ32((tau * 3) / 4), 0xc0000000);
  assert.equal(angleToTurnQ32(tau), 0x00000000);
  assert.equal(angleToTurnQ32(-tau / 4), 0xc0000000);
});

test('CORDIC cardinal vectors are exact signed Q30 values', () => {
  const one = 0x40000000;
  assert.deepEqual(sinCosQ30(0), { sin: 0, cos: one });
  assert.deepEqual(sinCosQ30(Math.PI / 2), { sin: one, cos: 0 });
  assert.deepEqual(sinCosQ30(Math.PI), { sin: 0, cos: -one });
  assert.deepEqual(sinCosQ30((3 * Math.PI) / 2), { sin: -one, cos: 0 });
  assert.deepEqual(sinCosQ30(-Math.PI / 2), { sin: -one, cos: 0 });
});

test('CORDIC diagonal vector is close to the independently rounded Q30 reference', () => {
  const expected = 759_250_125;
  const result = sinCosQ30(Math.PI / 4);
  assert.ok(Math.abs(result.sin - expected) <= 256, `sin Q30 was ${result.sin}`);
  assert.ok(Math.abs(result.cos - expected) <= 256, `cos Q30 was ${result.cos}`);
});

test('CORDIC output is deterministic for repeated inputs', () => {
  for (const angle of [-18.75, -Math.PI / 3, 0.125, Math.PI / 7, 23.4]) {
    assert.deepEqual(sinCosQ30(angle), sinCosQ30(angle));
  }
});

test('unsafe and non-finite angles fail rather than overflowing bitwise conversion', () => {
  assert.throws(() => angleToTurnQ32(Number.POSITIVE_INFINITY), RangeError);
  assert.throws(() => angleToTurnQ32(Number.NaN), RangeError);
  assert.throws(() => angleToTurnQ32(1e100), RangeError);
});

test('Q16.16 uses ECMAScript Math.round tie behavior', () => {
  assert.equal(toQ16(1 / 65536), 1);
  assert.equal(toQ16(0.5 / 65536), 1);
  assert.equal(toQ16(-0.5 / 65536), 0);
  assert.equal(Object.is(toQ16(-0.5 / 65536), -0), false);
  assert.equal(toQ16(-1.5 / 65536), -1);
  assert.throws(() => toQ16(Number.NaN), RangeError);
});

test('Q16.16 circle checks retain strict boundary semantics', () => {
  assert.equal(withinCircleQ16(0, 0, 25.999, 0, 26), true);
  assert.equal(withinCircleQ16(0, 0, 26, 0, 26), false);
  assert.equal(withinCircleQ16(0, 0, 0, 0, 26), true);
});
0

