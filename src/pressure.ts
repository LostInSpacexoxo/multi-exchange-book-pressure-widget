export const venues = [
  "binance",
  "bybit",
  "coinbase",
  "okx",
  "kraken",
  "gateio",
  "kucoin",
  "bitget",
  "htx",
  "hyperliquid",
] as const;
export type Venue = (typeof venues)[number];
export type Asset = "BTC" | "ETH" | "SOL";
export type Level = readonly [price: number, size: number];
interface Market {
  venue: Venue;
  pair: string;
}
export interface Book extends Market {
  bids: readonly Level[];
  asks: readonly Level[];
}
export interface Failure extends Market {
  error: string;
}
export interface Snapshot {
  asset: Asset;
  /** Start of the snapshot in Unix milliseconds. */
  timestamp: number;
  books: readonly (Book | Failure)[];
}
export interface Band {
  bps: number;
  bid: number;
  ask: number;
  ratio: number | null;
  pressure: number | null;
  /** A returned side ends inside this band. More depth may exist. */
  truncated: boolean;
}
export interface PressureRow extends Market {
  mid: number;
  spreadBps: number;
  bands: Band[];
}
export interface Matrix {
  asset: Asset;
  timestamp: number;
  rows: (PressureRow | Failure)[];
  composite: Band[];
  pressure: number | null;
}
export const defaultBands = [10, 25, 50, 100] as const;

export function parseAsset(value: string): Asset {
  const asset = value.toUpperCase();
  if (asset !== "BTC" && asset !== "ETH" && asset !== "SOL")
    throw new Error("Expected BTC, ETH or SOL");
  return asset;
}
export function checkBands(bands: readonly number[]) {
  if (
    bands.length !== 4 ||
    !Array.from(bands).every((n, i) => Number.isInteger(n) && n > (bands[i - 1] ?? 0) && n <= 1000)
  )
    throw new Error("Expected four increasing integer bands from 1 to 1000 bps");
  return bands;
}
export function parseBands(input: string) {
  if (!/^\d{1,4}(,\d{1,4}){3}$/.test(input)) throw new Error("Expected comma-separated bands");
  return checkBands(input.split(",").map(Number));
}
export function normalize(book: Book): Book {
  function sorted(levels: readonly Level[], direction: number) {
    if (
      !levels.length ||
      levels.some(
        ([p, q]) =>
          !(Number.isFinite(p) && Number.isFinite(q) && p > 0 && q > 0 && Number.isFinite(p * q)),
      )
    )
      throw new Error("Invalid levels");
    return levels.toSorted(([a], [b]) => direction * (a - b));
  }
  const bids = sorted(book.bids, -1);
  const asks = sorted(book.asks, 1);
  const bid = bids[0],
    ask = asks[0];
  if (!bid || !ask || bid[0] >= ask[0]) throw new Error("Invalid spread");
  return { ...book, bids, asks };
}

function band(bps: number, bid: number, ask: number, truncated: boolean): Band {
  return {
    bps,
    bid,
    ask,
    truncated,
    ratio: ask ? bid / ask : null,
    pressure: bid + ask ? (bid - ask) / (bid + ask) : null,
  };
}

function measure(book: Book | Failure, widths: readonly number[]): PressureRow | Failure {
  if ("error" in book) return book;
  const { venue, pair } = book;
  try {
    const { bids, asks } = normalize(book);
    const bid = bids[0]?.[0],
      ask = asks[0]?.[0];
    if (!bid || !ask) throw new Error("Empty book");
    const mid = (bid + ask) / 2;
    const spreadBps = ((ask - bid) / mid) * 10000;
    const bands = widths.map((bps) => {
      // Include decimal prices on the boundary despite floating point roundoff.
      const distance = mid * (bps / 10000 + Number.EPSILON);
      function depth(side: readonly Level[]) {
        let total = 0;
        for (const [price, size] of side) {
          if (Math.abs(price - mid) > distance) return { total, truncated: false };
          total += price * size;
        }
        return { total, truncated: true };
      }
      const b = depth(bids),
        a = depth(asks);
      return band(bps, b.total, a.total, b.truncated || a.truncated);
    });
    return { venue, pair, mid, spreadBps, bands };
  } catch {
    return { venue, pair, error: "Invalid book" };
  }
}

/** Pool observed quote notional within each band. Never sum overlapping bands. */
export function computePressure(
  snapshot: Snapshot,
  bands: readonly number[] = defaultBands,
): Matrix {
  const widths = checkBands(bands);
  const rows = snapshot.books.map((book) => measure(book, widths));
  const composite = widths.map((bps, i) => {
    let bid = 0,
      ask = 0,
      truncated = false;
    for (const row of rows) {
      const cell = "bands" in row && row.bands[i];
      if (cell) {
        bid += cell.bid;
        ask += cell.ask;
        truncated ||= cell.truncated;
      }
    }
    return band(bps, bid, ask, truncated);
  });
  return {
    asset: snapshot.asset,
    timestamp: snapshot.timestamp,
    rows,
    composite,
    pressure: composite.at(-1)?.pressure ?? null,
  };
}
