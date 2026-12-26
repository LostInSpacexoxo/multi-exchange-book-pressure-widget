import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Socket } from "node:net";
import test from "node:test";
import { createBookFetcher } from "../dist/books.js";
import { venues } from "../dist/index.js";

const bids = [
  ["99", "1"],
  ["99.99", "2"],
];
const asks = [
  ["101", "4"],
  ["100.01", "3"],
];
const tuples = { bids, asks };
const prices = (levels) => levels.map(([price, size]) => ({ price, size }));
const hyper = (levels) => levels.map(([px, sz]) => ({ px, sz, n: 1 }));
const spotMeta = {
  tokens: [
    { name: "USDC", index: 0 },
    { name: "UBTC", index: 1 },
  ],
  universe: [{ index: 20, name: "@20", tokens: [1, 0] }],
};
const fixtures = {
  "/spot/order_book": ["currency_pair", "BTC_USDT", tuples],
  "/api/v1/market/orderbook/level2_100": ["symbol", "BTC-USDT", { code: "200000", data: tuples }],
  "/api/v3/brokerage/market/product_book": [
    "product_id",
    "BTC-USD",
    { pricebook: { bids: prices(bids), asks: prices(asks) } },
  ],
  "/0/public/Depth": [
    "pair",
    "XBTUSD",
    {
      error: [],
      result: {
        XXBTZUSD: {
          bids: bids.map((level) => [...level, 1]),
          asks: asks.map((level) => [...level, 1]),
        },
      },
    },
  ],
  "/market/depth": [
    "symbol",
    "btcusdt",
    {
      status: "ok",
      tick: { bids: bids.map((l) => l.map(Number)), asks: asks.map((l) => l.map(Number)) },
    },
  ],
  "/api/v3/depth": ["symbol", "BTCUSDT", tuples],
  "/v5/market/orderbook": ["symbol", "BTCUSDT", { retCode: 0, result: { b: bids, a: asks } }],
  "/api/v5/market/books": ["instId", "BTC-USDT", { code: "0", msg: "", data: [tuples] }],
  "/api/v3/market/orderbook": ["symbol", "BTCUSDT", { code: "00000", data: { b: bids, a: asks } }],
};

test("ten keyless SDKs fetch and normalize spot books over loopback HTTP", async (t) => {
  const connect = Socket.prototype.connect;
  t.mock.method(Socket.prototype, "connect", function (...args) {
    const target = args[0][0] ?? args[0];
    assert.equal(target.host, "127.0.0.1");
    return connect.apply(this, args);
  });
  const seen = new Set();
  let outage = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    for (const key of [...Object.keys(req.headers), ...url.searchParams.keys()]) {
      assert.doesNotMatch(key, /authorization|api.?key|access-key|sign|passphrase|cookie/i);
    }
    res.setHeader("Content-Type", "application/json");
    if (url.pathname === "/info") {
      assert.equal(req.method, "POST");
      let body = "";
      for await (const chunk of req) body += chunk;
      const request = JSON.parse(body);
      if (request.type === "l2Book") {
        assert.deepEqual(request, { type: "l2Book", coin: "@20" });
        seen.add("hyperliquid");
      }
      return res.end(
        JSON.stringify(
          {
            spotMeta,
            perpDexs: [null],
            allPerpMetas: [{ universe: [] }],
            l2Book: { coin: "@20", levels: [hyper(bids), hyper(asks)] },
          }[request.type],
        ),
      );
    }
    assert.equal(req.method, "GET");
    const [key, symbol, response] = fixtures[url.pathname];
    assert.equal(url.searchParams.get(key), symbol);
    seen.add(url.pathname);
    if (outage && url.pathname === "/api/v3/depth") {
      res.writeHead(503).end("upstream details");
    } else if (outage && url.pathname === "/market/depth") {
      res.end(JSON.stringify({ status: "ok", tick: { bids: [[99, true]], asks } }));
    } else res.end(JSON.stringify(response));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const fetchBooks = createBookFetcher(server.address().port);
  const { books } = await fetchBooks("BTC");
  assert.deepEqual(
    books.map((b) => b.venue),
    venues,
  );
  assert.deepEqual(
    books.filter((b) => b.error),
    [],
  );
  assert.equal(seen.size, 10);
  for (const book of books) {
    assert.deepEqual(book.bids, [
      [99.99, 2],
      [99, 1],
    ]);
    assert.deepEqual(book.asks, [
      [100.01, 3],
      [101, 4],
    ]);
  }
  outage = true;
  const next = await fetchBooks("BTC");
  assert.deepEqual(
    next.books.filter((b) => b.error),
    [
      { venue: "binance", pair: "BTC/USDT", error: "Unavailable" },
      { venue: "htx", pair: "BTC/USDT", error: "Unavailable" },
    ],
  );
});
