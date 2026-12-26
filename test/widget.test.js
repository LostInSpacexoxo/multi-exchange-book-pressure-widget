import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { computePressure } from "../dist/index.js";

const script = readFileSync("public/widget.js", "utf8");
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("script mount polls the script origin, renders safe text, switches theme and stops on removal", async (t) => {
  const { window } = new JSDOM("<main></main>", {
    url: "https://embed.example",
    runScripts: "outside-only",
  });
  t.after(() => window.close());
  const calls = [];
  window.fetch = async (url, options) => {
    calls.push({ url: new URL(url), options });
    return {
      ok: true,
      json: async () =>
        computePressure({
          asset: "BTC",
          timestamp: 123,
          books: [
            { venue: "kraken", pair: "BTC/USD", bids: [[99.99, 2]], asks: [[100.01, 1]] },
            { venue: "htx", pair: "BTC/USDT", error: "Unavailable" },
          ],
        }),
    };
  };
  Object.defineProperty(window.document, "currentScript", {
    value: { src: "https://widget.example/widget.js" },
  });
  window.eval(script);
  assert.throws(() => window.BookPressure.mount("main", { key: "" }));
  assert.throws(() => window.BookPressure.mount("main", { asset: "invalid" }));
  const el = window.BookPressure.mount("main", { theme: "light" });
  await tick();
  const root = el.shadowRoot;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.origin, "https://widget.example");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.referrerPolicy, "no-referrer");
  assert.equal(root.querySelectorAll("tbody tr").length, 2);
  assert.match(root.textContent, /Unavailable/);
  assert.match(root.querySelector(".score").textContent, /\+0.33/);
  root.querySelector(".cell").click();
  assert.match(root.querySelector(".detail").textContent, /Ratio/);
  root.querySelector(".theme").click();
  assert.equal(el.getAttribute("theme"), "dark");
  root.querySelector(".pause").click();
  assert.match(root.textContent, /Paused/);
  root.querySelector(".pause").click();
  await tick();
  el.remove();
  assert.equal(calls.length, 2);
  assert.ok(calls.at(-1).options.signal.aborted);
});

test("declarative embed starts once, validates options and handles offline state", async (t) => {
  const { window } = new JSDOM('<book-pressure asset="ETH" bands="1,2,3,4"></book-pressure>', {
    runScripts: "outside-only",
  });
  t.after(() => window.close());
  Object.defineProperty(window.document, "currentScript", {
    value: { src: "https://widget.example/widget.js" },
  });
  const calls = [];
  window.fetch = async (url) => {
    calls.push(url);
    throw new Error("Offline");
  };
  window.eval(script);
  await tick();
  const el = window.document.querySelector("book-pressure");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.get("asset"), "ETH");
  assert.equal(calls[0].searchParams.get("bands"), "1,2,3,4");
  assert.match(el.shadowRoot.textContent, /Offline/);
  el.setAttribute("bands", "1,3,2,4");
  assert.match(el.shadowRoot.textContent, /Invalid options/);
  el.remove();
  const blocked = window.document.createElement("book-pressure");
  blocked.setAttribute("api-key", "");
  window.document.body.append(blocked);
  assert.match(blocked.shadowRoot.textContent, /Invalid options/);
  assert.equal(calls.length, 1);
});
