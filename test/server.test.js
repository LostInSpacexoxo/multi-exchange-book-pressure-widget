import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { createProxyHandler } from "../dist/index.js";

async function start(t, options = {}) {
  const calls = [];
  const server = createServer(
    createProxyHandler({
      fetcher: async (asset) => {
        calls.push(asset);
        return {
          asset,
          timestamp: 123,
          books: [
            { venue: "kraken", pair: `${asset}/USD`, bids: [[99.99, 2]], asks: [[100.01, 1]] },
          ],
        };
      },
      ...options,
    }),
  );
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return {
    calls,
    get: (path = "", options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options),
  };
}
const api = "/api/pressure";
test("validates before loading, allows public CORS and rejects credential channels", async (t) => {
  const { calls, get } = await start(t);
  const preflight = await get(api, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
  assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
  for (const query of [
    "?asset=bad",
    "?bands=1,2",
    "?asset=BTC&asset=SOL",
    "?key=",
    "?stream=yes",
    "?url=x",
  ]) {
    assert.equal((await get(api + query)).status, 400);
  }
  for (const name of ["authorization", "x-api-key", "cookie", "access-key"]) {
    assert.equal((await get(api, { headers: { [name]: "" } })).status, 400);
  }
  assert.equal((await get(api, { method: "POST" })).status, 405);
  assert.equal((await get("/package.json")).status, 404);
  assert.deepEqual(calls, []);
});
test("JSON and SSE share books across band selections and isolate assets", async (t) => {
  const { calls, get } = await start(t);
  const [a, b] = await Promise.all([get(api), get(`${api}?bands=1,2,3,4`)]);
  assert.match(a.headers.get("content-type"), /application\/json/);
  const first = await a.json();
  assert.equal(first.rows[0].mid, 100);
  assert.equal((await b.json()).composite[3].bps, 4);
  const sse = await get(api, { headers: { accept: "text/event-stream" } });
  assert.match(sse.headers.get("content-type"), /text\/event-stream/);
  const reader = sse.body.getReader();
  const text = new TextDecoder().decode((await reader.read()).value);
  assert.deepEqual(JSON.parse(text.slice(6)), first);
  await reader.cancel();
  assert.equal((await (await get(`${api}?asset=eth`)).json()).asset, "ETH");
  assert.deepEqual(calls, ["BTC", "ETH"]);
});
test("limits requests and sanitizes upstream errors", async (t) => {
  const { get } = await start(t, {
    requestsPerMinute: 1,
    fetcher: async () => {
      throw new Error("upstream details");
    },
  });
  const first = await get(api);
  assert.equal(first.status, 503);
  assert.doesNotMatch(await first.text(), /upstream details/);
  assert.equal((await get(api)).status, 429);
});
test("serves iframe, script, CSS and demo assets only with valid options", async (t) => {
  const { calls, get } = await start(t);
  for (const [path, type, pattern] of [
    ["/", "text/html", /widget.js/],
    ["/iframe?theme=light&asset=SOL", "text/html", /demo.js/],
    ["/iframe.html", "text/html", /widget.js/],
    ["/widget.js", "text/javascript", /customElements.define/],
    ["/widget.css", "text/css", /:host/],
    ["/demo.js", "text/javascript", /BookPressure.mount/],
  ]) {
    const res = await get(path);
    assert.ok(res.headers.get("content-type").startsWith(type));
    assert.match(await res.text(), pattern);
  }
  assert.equal((await get("/iframe?theme=invalid")).status, 400);
  assert.equal((await get("/widget.js?key=")).status, 400);
  assert.equal(calls.length, 0);
});

test("rejects unsupported configuration and refreshes cached snapshots after five seconds", async (t) => {
  assert.throws(() => createProxyHandler({ key: "" }));
  const { get, calls } = await start(t);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await get(api);
  now += 4999;
  await get(api);
  assert.equal(calls.length, 1);
  now++;
  await get(api);
  assert.equal(calls.length, 2);
});
