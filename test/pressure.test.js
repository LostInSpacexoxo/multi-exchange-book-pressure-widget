import assert from "node:assert/strict";
import test from "node:test";
import { computePressure } from "../dist/index.js";

const book = {
  venue: "binance",
  pair: "BTC/USDT",
  bids: [
    [99, 4],
    [99.75, 2],
    [99.9, 1],
    [98, 20],
  ],
  asks: [
    [100.1, 2],
    [100.5, 1],
    [101, 3],
    [102, 20],
  ],
};
function matrix(books, bands) {
  return computePressure({ asset: "BTC", timestamp: 123, books }, bands);
}
test("cumulative inclusive mid bands, quote sizes, spread, ratios and scores", () => {
  const {
    rows: [row],
    composite,
  } = matrix([book]);
  assert.equal(row.mid, 100);
  assert.ok(Math.abs(row.spreadBps - 20) < 1e-10);
  assert.deepEqual(
    row.bands.map((b) => b.bps),
    [10, 25, 50, 100],
  );
  assert.deepEqual(
    row.bands.map((b) => +b.bid.toFixed(2)),
    [99.9, 299.4, 299.4, 695.4],
  );
  assert.deepEqual(
    row.bands.map((b) => +b.ask.toFixed(2)),
    [200.2, 200.2, 300.7, 603.7],
  );
  for (const b of row.bands) {
    assert.equal(b.ratio, b.bid / b.ask);
    assert.equal(b.pressure, (b.bid - b.ask) / (b.bid + b.ask));
    assert.equal(b.truncated, false);
  }
  assert.deepEqual(composite, row.bands);
});
test("weights by depth, ignores failures, uses widest band only for headline", () => {
  const other = { venue: "kraken", pair: "BTC/USD", bids: [[99.9, 200]], asks: [[100.1, 1]] };
  const failed = { venue: "htx", pair: "BTC/USDT", error: "Unavailable" };
  const m = matrix([book, other, failed]);
  assert.deepEqual(m.rows[2], failed);
  assert.equal(m.composite[3].truncated, true);
  assert.ok(
    Math.abs(m.pressure - (695.4 + 19980 - (603.7 + 100.1)) / (695.4 + 19980 + 603.7 + 100.1)) <
      1e-12,
  );
  assert.equal(m.pressure, m.composite.at(-1).pressure);
  assert.equal(matrix([failed]).pressure, null);
});
test("empty bands and invalid, empty or crossed books never produce numeric signals", () => {
  const m = matrix(
    [
      book,
      ...[[], [[102, 3]], [[99, -1]], [[99, NaN]], [["99", 1]], [[99, true]]].map((bids) => ({
        ...book,
        bids,
      })),
    ],
    [1, 2, 3, 4],
  );
  assert.equal(m.pressure, null);
  assert.ok(m.rows.slice(1).every((row) => row.error));
  assert.equal(m.rows[0].bands[0].ratio, null);
  for (const bands of [
    [],
    Array(4),
    [1, 2, 3],
    [0, 2, 3, 4],
    [10, 10, 20, 30],
    [10, 25, 50, Infinity],
    [10, 25, 100, 50],
  ]) {
    assert.throws(() => matrix([], bands), /bands/);
  }
});
