# multi-exchange-book-pressure-widget

```sh
npm install multi-exchange-book-pressure-widget
npx multi-exchange-book-pressure-widget serve
```

Open [the local widget](http://127.0.0.1:8787/) to compare public spot liquidity across ten exchanges. Requires Node.js 22.12+ and a modern browser. To install from GitHub, use

```sh
npm install github:LostInSpacexoxo/multi-exchange-book-pressure-widget
npx multi-exchange-book-pressure-widget snapshot
```

**Public market data only.** No accounts, API credentials, orders, telemetry or postinstall scripts. Never put credentials into HTML, URLs, headers or configuration. The browser polls the local proxy. Only the Node process connects to the exchange SDKs.

## CLI

```sh
npx multi-exchange-book-pressure-widget snapshot
npx multi-exchange-book-pressure-widget snapshot --asset ETH --format json
npx multi-exchange-book-pressure-widget snapshot --bands 5,15,30,60 --format ndjson
npx multi-exchange-book-pressure-widget watch --asset SOL --interval 10 --count 3
npx multi-exchange-book-pressure-widget serve --port 8787
# In another terminal
npx multi-exchange-book-pressure-widget embed --asset BTC --theme light
```

- Choose BTC (default), ETH or SOL. Distance bands are four strictly increasing whole numbers from 1 through 1000 bps. Defaults are 10, 25, 50 and 100.
- The table shows signed pressure and marks potentially truncated bands with an asterisk. JSON includes ratios, bid and ask totals and per-venue failures. NDJSON emits one complete matrix per line.
- Watch waits at least five seconds between completed reads and the next poll. Omit `--count` for continuous output. Stop with Ctrl+C.
- Embed prints both alternatives below. Use `--origin http://127.0.0.1:9000` for a different local port.

## Example output

Keyless live snapshot on 26 December 2026:

```sh
npx multi-exchange-book-pressure-widget snapshot --asset BTC
```

```text
Venue          Market         Mid            Spread bps     10bps          25bps          50bps          100bps
binance        BTC/USDT       49397.425      0.00           +0.425         +0.297*        +0.297*        +0.297*
bybit          BTC/USDT       49398.25       0.02           +0.118         -0.201*        -0.201*        -0.201*
coinbase       BTC/USD        49354.715      0.00           +0.095         -0.043         +0.114         +0.284*
okx            BTC/USDT       49399.95       0.02           +0.648         +0.407         +0.242*        +0.242*
kraken         BTC/USD        49355.350000000006 0.02           -0.022         -0.010         -0.002         -0.006
gateio         BTC/USDT       49388.850000000006 0.02           +0.034         +0.176         +0.128         +0.190
kucoin         BTC/USDT       49387.05       0.02           -0.046         +0.095*        -0.684*        -0.684*
bitget         BTC/USDT       49398.225000000006 0.00           -0.056         -0.080*        -0.080*        -0.080*
htx            BTC/USDT       49382.785      0.00           -0.337         -0.451         -0.404         -0.397*
hyperliquid    UBTC/USDC      49360.5        0.20           +0.178*        +0.178*        +0.178*        +0.178*
Composite                                                   +0.213*        +0.072*        +0.059*        +0.094*
```

## Embed

Keep the server running. Use the script with the custom element, or paste just the iframe. The script resolves its stylesheet and API against its own origin. Embeds using loopback require the proxy on the viewer's device. Use a trusted, cookie-free HTTPS origin for remote embedding. Browsers can restrict cross-origin access to local HTTP services from HTTPS pages.

```html
<script src="http://127.0.0.1:8787/widget.js" crossorigin="anonymous"
        referrerpolicy="no-referrer" defer></script>
<book-pressure asset="BTC" bands="10,25,50,100" theme="dark"></book-pressure>
```

```html
<iframe title="Book pressure" width="100%" height="940" style="border:0"
        referrerpolicy="no-referrer"
        src="http://127.0.0.1:8787/iframe?asset=BTC&amp;theme=light"></iframe>
```

For programmatic mounting, load the same script, provide a container, then call the helper after the script loads.

```html
<div id="depth"></div>
<script src="http://127.0.0.1:8787/widget.js" crossorigin="anonymous"
        referrerpolicy="no-referrer"></script>
<script>
  const strip = window.BookPressure.mount("#depth", {
    asset: "ETH", bands: [10, 25, 50, 100], theme: "light"
  });
  // Call strip.remove() to stop polling and unmount.
</script>
```

The element isolates styles in a shadow root. Choose a market, pause updates or switch themes in the header. Hover, focus or tap a cell for the pair, quote amounts and bid/ask ratio. At compact widths, the strip prioritizes the four bands over price and spread columns. On a connection failure, the last snapshot remains visible with an offline status and UTC timestamp.

## Reading the strip

Each REST snapshot fetches venues concurrently. A level is a price and a base-asset quantity. The library sorts bids descending and asks ascending, then computes each venue's own midpoint and spread.

- `mid = (bestBid + bestAsk) / 2`
- `spreadBps = 10000 × (bestAsk − bestBid) / mid`
- For each distance `b`, include levels with `|price − mid| ≤ mid × b / 10000`. Sum `price × size` separately to get bid and ask quote depth.
- `ratio = bid / ask` is null when ask is zero. `pressure = (bid − ask) / (bid + ask)` ranges from −1 (all asks) through zero (balanced) to +1 (all bids). Empty bands have null pressure, displayed as a dash.
- The composite pools bids and asks for each distance, equivalent to weighting venue pressure by total quote depth. The gauge and totals use the widest band once. For example, 600,000 bid and 400,000 ask give a ratio of 1.5 and pressure of +0.200.

**Limits.** Finite books can underestimate depth. A cell corner and `truncated: true` indicate at least one returned side ends inside the band. Even the composite can be incomplete. A failed, empty, malformed or crossed book becomes an error row and contributes nothing. If all venues fail, the matrix has null pressure. The timestamp is the start of the fetch, and exchange updates are asynchronous.

USD, USDT and USDC are treated as equivalent quote units without FX conversion. Hyperliquid uses the SDK's spot aliases UBTC, UETH and USOL against USDC. Wrapped assets and stablecoins can diverge from their reference markets. Availability, depth limits and geographic restrictions vary by venue. Displayed liquidity can change or disappear before execution. This is a market-data monitor, not trading advice.

## Typed ESM

```js
import { createServer } from "node:http";
import {
  fetchBooks, computePressure, createProxyHandler
} from "multi-exchange-book-pressure-widget";

const snapshot = await fetchBooks("BTC");
const matrix = computePressure(snapshot, [10, 25, 50, 100]);
console.log(matrix.pressure, matrix.composite, matrix.rows);

createServer(createProxyHandler({ requestsPerMinute: 120 }))
  .listen(8787, "127.0.0.1");
```

`Snapshot.books` contains normalized `Book` objects with numeric `[price, size]` tuples or `Failure` objects. Use `"error" in row` to distinguish failed rows from `PressureRow` results. The package exports `Asset`, `Venue`, `Level`, `Band`, `Matrix`, `ProxyOptions`, `venues` and `defaultBands`. For offline use, supply a typed `fetcher(asset)` returning a snapshot promise to the handler.

## Local HTTP interface

```sh
curl 'http://127.0.0.1:8787/api/pressure?asset=BTC&bands=10,25,50,100'
curl -N -H 'Accept: text/event-stream' 'http://127.0.0.1:8787/api/pressure?asset=ETH'
```

- GET `/` opens the demo. GET `/iframe` and `/iframe.html` accept the same asset, bands and theme options. The server serves only the listed widget assets and routes.
- GET `/api/pressure` returns the matrix as JSON. Use `stream=1` or the event-stream Accept header for SSE. Each data event is a full matrix. Clients can reconnect after disconnects.
- The browser and SSE poll every five seconds after completion. Requests share in-flight work and a five-second book cache per asset, including across band choices. SDK requests have five-second timeouts. Initial Hyperliquid resolution can require an additional metadata round trip.
- The loopback server supports public CORS with GET and OPTIONS, no credentialed CORS, no request bodies and no arbitrary upstream URLs. Unknown or repeated parameters return 400. Each handler limits API requests to 120 per minute by default and allows 16 simultaneous SSE connections. Excess requests return 429. Public CORS lets other sites read this public data and consume the shared allowance.

## SDKs

This project uses the Siebly SDKs because they are easy to use: they provide consistent signing, reconnect handling, and TypeScript types. This widget uses their unsigned public REST methods. The browser retries reads on the next poll.

| Venue | Market | npm | GitHub |
| --- | --- | --- | --- |
| Gate.io | USDT | [gateio-api](https://www.npmjs.com/package/gateio-api) | [Source](https://github.com/sieblyio/gateio-api) |
| KuCoin | USDT | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [Source](https://github.com/sieblyio/kucoin-api) |
| Coinbase | USD | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [Source](https://github.com/sieblyio/coinbase-api) |
| Hyperliquid | USDC | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [Source](https://github.com/sieblyio/hyperliquid-api) |
| Kraken | USD | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [Source](https://github.com/sieblyio/kraken-api) |
| HTX | USDT | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [Source](https://github.com/sieblyio/htx-api) |
| Binance | USDT | [binance](https://www.npmjs.com/package/binance) | [Source](https://github.com/sieblyio/binance) |
| Bybit | USDT | [bybit-api](https://www.npmjs.com/package/bybit-api) | [Source](https://github.com/sieblyio/bybit-api) |
| OKX | USDT | [okx-api](https://www.npmjs.com/package/okx-api) | [Source](https://github.com/sieblyio/okx-api) |
| Bitget | USDT | [bitget-api](https://www.npmjs.com/package/bitget-api) | [Source](https://github.com/sieblyio/bitget-api) |

## Development

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

The prepare script builds TypeScript and declarations. Tests use loopback fixtures, including real SDK request and response processing. Package verification requires tar and npm registry access. It scans every packed file, installs the archive in a temporary consumer and checks CLI help, strict TypeScript and ESM runtime imports.

Live checks are separate. Only `RUN_LIVE_TESTS=1 npm run test:live` opts into real public reads. The command reports PASS or FAIL per venue and exits nonzero for missing opt-in or any failure.

[MIT license](LICENSE)
