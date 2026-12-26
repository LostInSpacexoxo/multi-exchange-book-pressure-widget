import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { fetchBooks } from "./books.js";
import { computePressure, defaultBands, type Matrix, parseAsset, parseBands } from "./pressure.js";
import { createProxyHandler } from "./server.js";

const help = `multi-exchange-book-pressure-widget <command> [options]

  snapshot  [--format table|json|ndjson]      One public spot snapshot
  watch     [--interval 5] [--count N]        NDJSON, seconds between reads
  serve     [--port 8787]                     Local widget and JSON/SSE API
  embed     [--origin http://127.0.0.1:8787] [--theme dark|light]

snapshot, watch and embed accept --asset BTC|ETH|SOL and --bands 10,25,50,100.
Use four increasing whole bps values (1 to 1000). No credentials supported.`;

function table(matrix: Matrix) {
  const sign = (n: number | null) => (n === null ? "—" : (n > 0 ? "+" : "") + n.toFixed(3));
  const cells = (bands: Matrix["composite"]) =>
    bands.map((b) => sign(b.pressure) + (b.truncated ? "*" : ""));
  const lines = [
    ["Venue", "Market", "Mid", "Spread bps", ...matrix.composite.map((b) => `${b.bps}bps`)],
    ...matrix.rows.map((r) =>
      "error" in r
        ? [r.venue, r.pair, r.error]
        : [r.venue, r.pair, String(r.mid), r.spreadBps.toFixed(2), ...cells(r.bands)],
    ),
    ["Composite", "", "", "", ...cells(matrix.composite)],
  ];
  const total = matrix.composite.at(-1);
  return (
    lines
      .map((line) =>
        line
          .map((v) => v.padEnd(14))
          .join(" ")
          .trimEnd(),
      )
      .join("\n") +
    `\n${total?.bps} bps quote depth: bid ${total?.bid.toFixed(2)}  ask ${total?.ask.toFixed(2)}  (* possibly truncated)`
  );
}

function integer(raw: string, min: number, max: number) {
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < min || n > max)
    throw new Error("Number out of range");
  return n;
}
function origin(raw: string) {
  const url = new URL(raw);
  if (!["https:", "http:"].includes(url.protocol) || ![url.origin, `${url.origin}/`].includes(raw))
    throw new Error("Expected an HTTP(S) origin");
  return url.origin;
}

export async function run(
  args: string[],
  fetcher = fetchBooks,
  print: (line: string) => void = console.log,
) {
  const [command, ...flags] = args;
  if (!command || command === "--help" || command === "-h" || flags.includes("--help"))
    return print(help);
  const shared = ["asset", "bands"];
  const allowed = new Map([
    ["snapshot", [...shared, "format"]],
    ["watch", [...shared, "interval", "count"]],
    ["serve", ["port"]],
    ["embed", [...shared, "origin", "theme"]],
  ]).get(command);
  if (!allowed) throw new Error("Unknown command");
  const { values } = parseArgs({
    args: flags,
    options: Object.fromEntries(allowed.map((k) => [k, { type: "string" as const }])),
  });
  const asset = parseAsset(values.asset ?? "BTC");
  const bands = parseBands(values.bands ?? defaultBands.join(","));

  if (command === "serve") {
    const port = integer(values.port ?? "8787", 0, 65535);
    const server = createServer(createProxyHandler({ fetcher }));
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server address");
    print(`Book pressure at http://127.0.0.1:${address.port}/`);
    return;
  }
  if (command === "embed") {
    const base = origin(values.origin ?? "http://127.0.0.1:8787");
    const theme = values.theme ?? "dark";
    if (theme !== "dark" && theme !== "light") throw new Error("Invalid theme");
    print(`<script src="${base}/widget.js" crossorigin="anonymous" referrerpolicy="no-referrer" defer></script>
<book-pressure asset="${asset}" bands="${bands}" theme="${theme}"></book-pressure>

<iframe title="Book pressure" src="${base}/iframe?asset=${asset}&amp;bands=${bands}&amp;theme=${theme}" width="100%" height="940" referrerpolicy="no-referrer" style="border:0"></iframe>`);
    return;
  }
  const watch = command === "watch";
  const format = watch ? "ndjson" : (values.format ?? "table");
  if (!["table", "json", "ndjson"].includes(format)) throw new Error("Unsupported format");
  const count = watch ? (values.count === undefined ? Infinity : integer(values.count, 1, 1e9)) : 1;
  const seconds = integer(values.interval ?? "5", 5, 86400);
  for (let i = 0; i < count; i++) {
    if (i > 0) await delay(seconds * 1000);
    const matrix = computePressure(await fetcher(asset), bands);
    print(
      format === "table" ? table(matrix) : JSON.stringify(matrix, null, format === "json" ? 2 : 0),
    );
  }
}
