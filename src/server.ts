import { readFileSync } from "node:fs";
import type { RequestListener, ServerResponse } from "node:http";
import { fetchBooks } from "./books.js";
import {
  type Asset,
  computePressure,
  defaultBands,
  parseAsset,
  parseBands,
  type Snapshot,
} from "./pressure.js";

export interface ProxyOptions {
  fetcher?: (asset: Asset) => Promise<Snapshot>;
  requestsPerMinute?: number;
}

const interval = 5000;
const maxStreams = 16;

function error(res: ServerResponse, status: number, message: string) {
  res
    .writeHead(status, { "Content-Type": "application/json" })
    .end(JSON.stringify({ error: message }));
}

function query(path: string) {
  if (
    path.length > 256 ||
    !/^\/[\w./-]*(\?[^#]*)?$/.test(path) ||
    path.includes("..") ||
    path.startsWith("//")
  )
    throw new Error();
  const { pathname, searchParams: params } = new URL(path, "http://localhost");
  const api = pathname === "/api/pressure";
  const page = ["/", "/iframe", "/iframe.html"].includes(pathname);
  const allowed = api ? ["asset", "bands", "stream"] : page ? ["asset", "bands", "theme"] : [];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) throw new Error();
  }
  if (params.has("theme") && !["light", "dark"].includes(params.get("theme") ?? ""))
    throw new Error();
  if (params.has("stream") && params.get("stream") !== "1") throw new Error();
  return {
    pathname,
    api,
    stream: params.has("stream"),
    asset: parseAsset(params.get("asset") ?? "BTC"),
    bands: parseBands(params.get("bands") ?? defaultBands.join(",")),
  };
}

/** Public GET-only handler. Each instance owns a bounded cache and stream budget. */
export function createProxyHandler(options: ProxyOptions = {}): RequestListener {
  if (Object.keys(options).some((key) => key !== "fetcher" && key !== "requestsPerMinute"))
    throw new Error("Unsupported proxy option");
  const { fetcher = fetchBooks, requestsPerMinute = 120 } = options;
  if (!Number.isSafeInteger(requestsPerMinute) || requestsPerMinute < 1)
    throw new Error("Invalid request limit");
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const file of ["iframe.html", "widget.js", "widget.css", "demo.js"]) {
    const type = file.endsWith(".js")
      ? "text/javascript"
      : file.endsWith(".css")
        ? "text/css"
        : "text/html";
    files.set(`/${file}`, {
      body: readFileSync(new URL(`../public/${file}`, import.meta.url)),
      type,
    });
  }
  const cache = new Map<Asset, { expires: number; data: Promise<Snapshot> }>();
  function load(asset: Asset) {
    const cached = cache.get(asset);
    if (cached && cached.expires > Date.now()) return cached.data;
    const entry = { expires: Infinity, data: Promise.resolve().then(() => fetcher(asset)) };
    cache.set(asset, entry);
    // Keep in-flight requests shared, including during slow exchange responses.
    const expire = () => {
      entry.expires = Date.now() + interval;
    };
    entry.data.then(expire, expire);
    return entry.data;
  }

  let reset = 0,
    requests = 0,
    streams = 0;
  return (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Accept");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    );
    if (req.method !== "GET" && req.method !== "OPTIONS") {
      res.setHeader("Allow", "GET, OPTIONS");
      return error(res, 405, "Method not allowed");
    }
    if (
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"] ?? 0) !== 0 ||
      Object.keys(req.headers).some((key) =>
        /auth|cookie|key|token|secret|sign|passphrase/i.test(key),
      )
    ) {
      return error(res, 400, "Public requests only");
    }
    let input: ReturnType<typeof query>;
    try {
      input = query(req.url ?? "");
    } catch {
      return error(res, 400, "Invalid request");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const { pathname, api, asset, bands } = input;
    if (!api) {
      const file = files.get(
        pathname === "/" || pathname === "/iframe" ? "/iframe.html" : pathname,
      );
      if (!file) return error(res, 404, "Not found");
      res.writeHead(200, { "Content-Type": `${file.type}; charset=utf-8` }).end(file.body);
      return;
    }
    const stream = input.stream || req.headers.accept?.includes("text/event-stream");
    if (Date.now() >= reset) {
      reset = Date.now() + 60000;
      requests = 0;
    }
    if (++requests > requestsPerMinute || (stream && streams >= maxStreams)) {
      res.setHeader("Retry-After", "60");
      return error(res, 429, "Request limit reached");
    }

    let timer: NodeJS.Timeout;
    if (stream) {
      streams++;
      res.on("close", () => {
        clearTimeout(timer);
        streams--;
      });
      res.writeHead(200, { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
      res.flushHeaders();
    }
    async function send() {
      try {
        const snapshot = await load(asset);
        if (res.destroyed) return;
        const body = JSON.stringify(computePressure(snapshot, bands));
        if (!stream) {
          res.writeHead(200, { "Content-Type": "application/json" }).end(body);
          return;
        }
        if (!res.write(`data: ${body}\n\n`)) {
          res.end();
          return;
        }
        timer = setTimeout(send, interval);
      } catch {
        if (stream) res.end();
        else error(res, 503, "Snapshot unavailable");
      }
    }
    void send();
  };
}
