import { SpotClient as Htx } from "@siebly/htx-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { MainClient as Binance } from "binance";
import { RestClientV3 as Bitget } from "bitget-api";
import { RestClientV5 as Bybit } from "bybit-api";
import { CBAdvancedTradeClient as Coinbase } from "coinbase-api";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as Kucoin } from "kucoin-api";
import { RestClient as Okx } from "okx-api";
import {
  type Asset,
  type Level,
  normalize,
  parseAsset,
  type Snapshot,
  type Venue,
  venues,
} from "./pressure.js";

function levels(rows: readonly (readonly unknown[])[]): Level[] {
  function decimal(value: unknown) {
    if (typeof value === "number") return value;
    if (typeof value !== "string" || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
      throw new Error("Invalid decimal");
    return Number(value);
  }
  return rows.map((row) => {
    if (!Array.isArray(row)) throw new Error("Invalid level");
    return [decimal(row[0]), decimal(row[1])];
  });
}
function tuples(
  book:
    | { bids: readonly (readonly unknown[])[]; asks: readonly (readonly unknown[])[] }
    | undefined,
) {
  if (!book) throw new Error("Missing book");
  return { bids: levels(book.bids), asks: levels(book.asks) };
}

// Reuse clients, including the Hyperliquid SDK's cached spot alias metadata.
// The optional loopback transport is internal to the offline adapter tests.
export function createBookFetcher(port?: number) {
  const options = port ? { baseUrl: `http://127.0.0.1:${port}` } : {};
  const network = {
    timeout: 5000,
    maxRedirects: 0,
    maxContentLength: 8 * 1024 * 1024,
    proxy: false as const,
  };
  const gate = new Gate(options, network);
  const kucoin = new Kucoin(options, network);
  const coinbase = new Coinbase(options, network);
  const hyper = new Hyperliquid(options, network);
  const kraken = new Kraken(options, network);
  const htx = new Htx(options, network);
  const binance = new Binance(options, network);
  const bybit = new Bybit(options, network);
  const okx = new Okx(options, network);
  const bitget = new Bitget(options, network);

  return async function fetchBooks(base: Asset = "BTC"): Promise<Snapshot> {
    const asset = parseAsset(base);
    const timestamp = Date.now();
    const symbol = `${asset}USDT`;
    const coin = `U${asset}/USDC`;
    async function read(venue: Venue) {
      switch (venue) {
        case "gateio":
          return tuples(
            await gate.getSpotOrderBook({ currency_pair: `${asset}_USDT`, limit: 500 }),
          );
        case "kucoin":
          return tuples((await kucoin.getOrderBookLevel100({ symbol: `${asset}-USDT` })).data);
        case "coinbase": {
          const { pricebook } = await coinbase.getPublicProductBook({
            product_id: `${asset}-USD`,
            limit: 500,
          });
          const convert = (side: typeof pricebook.bids) =>
            levels(side.map(({ price, size }) => [price, size]));
          return { bids: convert(pricebook.bids), asks: convert(pricebook.asks) };
        }
        case "hyperliquid": {
          const {
            levels: [b, a],
          } = await hyper.getOrderBook({ coin });
          const convert = (side: typeof b) => levels(side.map(({ px, sz }) => [px, sz]));
          return { bids: convert(b), asks: convert(a) };
        }
        case "kraken": {
          const pair = asset === "BTC" ? "XBTUSD" : `${asset}USD`;
          const { result } = await kraken.getOrderBook({ pair, count: 500 });
          return tuples(Object.values(result)[0]);
        }
        case "htx":
          return tuples(
            (await htx.getMarketDepth({ symbol: symbol.toLowerCase(), type: "step0" })).tick,
          );
        case "binance":
          return tuples(await binance.getOrderBook({ symbol, limit: 500 }));
        case "bybit": {
          const { result } = await bybit.getOrderbook({ category: "spot", symbol, limit: 200 });
          return tuples({ bids: result.b, asks: result.a });
        }
        case "okx":
          return tuples((await okx.getOrderBook({ instId: `${asset}-USDT`, sz: "400" }))[0]);
        case "bitget": {
          const { data } = await bitget.getOrderBook({ category: "SPOT", symbol, limit: "150" });
          return tuples({ bids: data.b, asks: data.a });
        }
      }
    }
    const books = await Promise.all(
      venues.map(async (venue) => {
        const pair =
          venue === "hyperliquid"
            ? coin
            : `${asset}/${venue === "coinbase" || venue === "kraken" ? "USD" : "USDT"}`;
        try {
          return normalize({ venue, pair, ...(await read(venue)) });
        } catch {
          // Never expose request configuration or upstream error bodies.
          return { venue, pair, error: "Unavailable" };
        }
      }),
    );
    return { asset, timestamp, books };
  };
}

export const fetchBooks = createBookFetcher();
