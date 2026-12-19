/**
 * Split-by-shares and even-split rounding (src/lib/split.ts). Pure, in-memory.
 *
 *   npm run test:split
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { evenShares, sharesSplit } from "../src/lib/split";

const sum = (r: Record<string, number>) => Math.round(Object.values(r).reduce((a, b) => a + b, 0) * 100) / 100;

test("2 shares out of 4 pays half", () => {
  assert.deepEqual(sharesSplit({ a: 2, b: 1, c: 1 }, 100), { a: 50, b: 25, c: 25 });
});

test("0 shares leaves a person out", () => {
  assert.deepEqual(sharesSplit({ a: 1, b: 0, c: 1 }, 30), { a: 15, c: 15 });
});

test("rounding pennies land on the last counted person, like the even split", () => {
  assert.deepEqual(sharesSplit({ a: 1, b: 1, c: 1 }, 10), { a: 3.33, b: 3.33, c: 3.34 });
  assert.deepEqual(sharesSplit({ a: 1, b: 1, c: 1 }, 10), evenShares(["a", "b", "c"], 10));
  assert.deepEqual(sharesSplit({ a: 2, b: 1, c: 1 }, 10), { a: 5, b: 2.5, c: 2.5 });
});

test("amounts always add up to the total", () => {
  for (const total of [0.01, 1, 9.99, 33.33, 100, 1234.57]) {
    for (const counts of [{ a: 1, b: 2 } as Record<string, number>, { a: 3, b: 7, c: 11 }, { a: 5, b: 0, c: 1, d: 2 }]) {
      assert.equal(sum(sharesSplit(counts, total)), total, `${total} ${JSON.stringify(counts)}`);
    }
  }
});

test("no shares means no split", () => {
  assert.deepEqual(sharesSplit({ a: 0, b: 0 }, 50), {});
  assert.deepEqual(sharesSplit({}, 50), {});
});
