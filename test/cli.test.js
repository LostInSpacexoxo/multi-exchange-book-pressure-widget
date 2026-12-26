import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { run } from "../dist/commands.js";

const fetcher = async (asset) => ({
  asset,
  timestamp: 123,
  books: [
    { venue: "kraken", pair: "BTC/USD", bids: [[99.99, 1]], asks: [[100.01, 2]] },
    { venue: "bybit", pair: "BTC/USDT", error: "Unavailable" },
  ],
});
async function output(...args) {
  const lines = [];
  await run(args, fetcher, (line) => lines.push(line));
  return lines;
}
test("snapshot table, JSON, NDJSON and finite watch", async () => {
  const [table] = await output("snapshot");
  for (const label of ["kraken", "Unavailable", "Composite", "100bps"])
    assert.ok(table.includes(label));
  for (const format of ["json", "ndjson"]) {
    const [json] = await output("snapshot", "--format", format, "--bands", "2,3,4,5");
    assert.equal(JSON.parse(json).composite[3].bps, 5);
    if (format === "ndjson") assert.ok(!json.includes("\n"));
  }
  const lines = await output("watch", "--count", "1", "--asset", "ETH");
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).asset, "ETH");
});
test("embed includes validated script and iframe, rejects unsafe origins or unsupported flags", async () => {
  const [embed] = await output("embed", "--theme", "light", "--asset", "SOL");
  assert.match(embed, /<script.*widget.js/);
  assert.match(embed, /<book-pressure asset="SOL"/);
  assert.match(embed, /<iframe.*theme=light/);
  for (const args of [
    ["embed", "--origin", "javascript:alert()"],
    ["embed", "--origin", "http://localhost/?key="],
    ["snapshot", "--key", ""],
    ["watch", "--count", "0"],
    ["serve", "--port", "-1"],
    ["snapshot", "--format", "csv"],
  ]) {
    await assert.rejects(output(...args));
  }
});
test("executable prints help and returns nonzero on invalid input without echoing it", () => {
  const cli = (...args) =>
    spawnSync(process.execPath, ["dist/cli.js", ...args], { encoding: "utf8" });
  const help = cli("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /snapshot.*watch.*serve.*embed/s);
  const bad = cli("snapshot", "--unrecognized");
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stderr, /unrecognized/);
});

test("serve binds loopback and exposes the iframe without fetching books", {
  timeout: 10000,
}, async (t) => {
  const child = spawn(process.execPath, ["dist/cli.js", "serve", "--port", "0"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const line = await Promise.race([
    once(child.stdout, "data").then(([chunk]) => String(chunk)),
    once(child, "exit").then(() => {
      throw new Error("Server exited before listening");
    }),
  ]);
  assert.match(line, /^Book pressure at http:\/\/127\.0\.0\.1:\d+\//);
  const response = await fetch(new URL("iframe", line.split(" ").at(-1).trim()));
  assert.match(await response.text(), /widget.js/);
});
