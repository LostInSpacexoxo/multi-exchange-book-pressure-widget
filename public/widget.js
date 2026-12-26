(() => {
  if (customElements.get("book-pressure")) return;
  const origin = new URL(document.currentScript.src).origin;
  const venues = {
    binance: [
      "Binance",
      "#f3ba2f",
      "M12 0l7 7-3 3-4-4-4 4-3-3zM0 12l3-3 3 3-3 3zM9 12l3-3 3 3-3 3zM18 12l3-3 3 3-3 3zM5 17l3-3 4 4 4-4 3 3-7 7z",
    ],
    bybit: ["Bybit", "#ffa92f", "M3 5h4v16H3zM10 1h4v16h-4zM17 5h4v16h-4z"],
    coinbase: ["Coinbase", "#427bff", "M24 10a12 12 0 1 0 0 4h-6a6.4 6.4 0 1 1 0-4z"],
    okx: [
      "OKX",
      "currentColor",
      "M1 1h7v7H1zM16 1h7v7h-7zM8.5 8.5h7v7h-7zM1 16h7v7H1zM16 16h7v7h-7z",
    ],
    kraken: [
      "Kraken",
      "#9c79ff",
      "M1 21V12a11 11 0 1 1 22 0v9q-2 4-4 0v-5q-1-2-2 0v5q-2 4-4 0v-5q-1-2-2 0v5q-2 4-4 0v-5q-1-2-2 0v5q-2 4-4 0",
    ],
    gateio: ["Gate.io", "#36a0ff", "M23 11H12v5h5a6.5 6.5 0 1 1 0-8l4-4a11.5 11.5 0 1 0 2 7"],
    kucoin: [
      "KuCoin",
      "#25cc99",
      "M1 5h4v6L15 1l3 3-8 8 8 8-3 3L5 13v6H1zM14 12l3-3 3 3-3 3zM18 7l3-3 3 3-3 3zM18 17l3-3 3 3-3 3z",
    ],
    bitget: ["Bitget", "#19c6e4", "M2 5h13l-4-4h5l8 8H2zM22 19H9l4 4H8l-8-8h22z"],
    htx: [
      "HTX",
      "#5795ff",
      "M11 0C11 9 2 11 3 17q1 6 8 7c-5-8 10-10 0-24M18 10c6 7 3 13-5 14-1-5 6-7 5-14",
    ],
    hyperliquid: ["Hyperliquid", "#56dfc2", "M0 12C0 2 7 1 11 8S20 0 23 8 20 24 13 17 2 27 0 12"],
  };
  const names = ["asset", "theme", "bands"];
  function config({ asset = "BTC", theme = "dark", bands = "10,25,50,100" }) {
    const widths = String(bands).split(",").map(Number);
    if (
      !["BTC", "ETH", "SOL"].includes(asset.toUpperCase()) ||
      !["dark", "light"].includes(theme) ||
      !/^\d{1,4}(,\d{1,4}){3}$/.test(bands) ||
      widths.some((n, i) => n <= (widths[i - 1] ?? 0) || n > 1000)
    )
      throw new Error("Invalid widget options");
    return { asset: asset.toUpperCase(), theme, bands: widths.join(",") };
  }
  const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
  const price = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const score = (n) => (n === null ? "—" : (n > 0 ? "+" : "") + n.toFixed(3));
  const tone = (n) => (n > 0 ? "bid" : n < 0 ? "ask" : "neutral");
  function node(tag, parent, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function mark(parent, color, path) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const shape = document.createElementNS(ns, "path");
    shape.setAttribute("d", path);
    shape.setAttribute("fill", color);
    svg.append(shape);
    parent.append(svg);
  }
  class BookPressure extends HTMLElement {
    static observedAttributes = names;
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      this.find = (selector) => root.querySelector(selector);
      root.innerHTML = `
        <link rel="stylesheet" crossorigin="anonymous" referrerpolicy="no-referrer">
        <article>
          <header>
            <svg class="logo" viewBox="0 0 28 28" aria-hidden="true" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M3 12v5m7-11v16m7-19v15m7-8v5"/></svg>
            <h1>Book pressure</h1>
            <select aria-label="Spot asset"><option>BTC</option><option>ETH</option><option>SOL</option></select>
            <span class="status" role="status">Loading</span>
            <button type="button" class="pause" aria-label="Pause updates"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg></button>
            <button type="button" class="theme" aria-label="Toggle theme"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4"/></svg></button>
          </header>
          <section class="summary">
            <div class="composite">
              <div class="label">Composite pressure</div>
              <div class="reading"><strong class="score">—</strong><span class="bias"></span></div>
              <div class="gauge"><i hidden></i></div>
              <div class="scale"><span>−1 Ask</span><span>0</span><span>Bid +1</span></div>
            </div>
            <div class="depth">
              <div class="label">Quote depth <span class="width"></span></div>
              <div class="reading"><b class="bid">—</b><b class="ask">—</b></div>
              <div class="bar"><div class="fill"></div></div>
              <div class="scale"><span class="buy">Bids</span><span class="sell">Asks</span></div>
            </div>
          </section>
          <div class="strip">
            <table aria-label="Order book pressure by distance from mid">
              <thead><tr><th>Venue</th><th>Mid price</th><th>Spread <small>bps</small></th></tr></thead>
              <tbody></tbody><tfoot></tfoot>
            </table>
          </div>
          <aside class="detail">Loading public order books…</aside>
          <footer><span class="coverage"></span><span class="updated"></span></footer>
        </article>`;
      this.find("link").href = new URL("/widget.css", origin);
      this.find("select").onchange = (e) => this.setAttribute("asset", e.target.value);
      this.find(".theme").onclick = () =>
        this.setAttribute("theme", this.getAttribute("theme") === "light" ? "dark" : "light");
      this.find(".pause").onclick = () => {
        this.paused = !this.paused;
        this.find(".pause path").setAttribute(
          "d",
          this.paused ? "M6 3l14 9-14 9z" : "M6 4h4v16H6zM14 4h4v16h-4z",
        );
        this.find(".pause").setAttribute(
          "aria-label",
          this.paused ? "Resume updates" : "Pause updates",
        );
        this.restart();
      };
    }
    connectedCallback() {
      this.initialized = true;
      this.restart();
    }
    disconnectedCallback() {
      this.stop();
    }
    stop() {
      clearTimeout(this.timer);
      this.controller?.abort();
      this.controller = undefined;
    }
    attributeChangedCallback(name, before, after) {
      if (this.initialized && this.isConnected && before !== after && name !== "theme")
        this.restart();
    }
    status(label) {
      this.find(".status").textContent = label;
      this.find(".status").classList.toggle("live", label === "Live");
    }
    restart() {
      this.stop();
      if (
        this.getAttributeNames().some((key) =>
          /key|secret|passphrase|token|authorization/i.test(key),
        )
      ) {
        this.status("Invalid options");
        return;
      }
      let options;
      try {
        options = config(
          Object.fromEntries(
            names.filter((n) => this.hasAttribute(n)).map((n) => [n, this.getAttribute(n)]),
          ),
        );
      } catch {
        this.status("Invalid options");
        return;
      }
      const { asset, bands } = options;
      this.find("select").value = asset;
      const url = new URL("/api/pressure", origin);
      url.search = new URLSearchParams({ asset, bands });
      if (this.url !== url.href) {
        this.url = url.href;
        this.reset(bands.split(","));
      }
      if (this.paused) {
        this.status("Paused");
        return;
      }
      this.status("Loading");
      const poll = async () => {
        const controller = new AbortController();
        this.controller = controller;
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
          const response = await fetch(url, {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
            signal: controller.signal,
          });
          if (!response.ok) throw new Error();
          const matrix = await response.json();
          if (!controller.signal.aborted) this.render(matrix);
        } catch {
          if (this.controller === controller) this.status("Offline");
        } finally {
          clearTimeout(timeout);
          if (this.controller === controller && this.isConnected && !this.paused)
            this.timer = setTimeout(poll, 5000);
        }
      };
      void poll();
    }
    reset(bands) {
      this.find("tbody").replaceChildren();
      this.find("tfoot").replaceChildren();
      const tr = this.find("thead tr");
      while (tr.children.length > 3) tr.lastChild.remove();
      for (const width of bands) node("th", tr, `${width} bps`);
      this.find(".width").textContent = `· ${bands.at(-1)} bps`;
      for (const selector of [".bias", ".updated", ".coverage"])
        this.find(selector).textContent = "";
      this.summary({ bid: 0, ask: 0, pressure: null });
      this.find(".detail").textContent = "Waiting for public order books…";
    }
    summary({ bid, ask, pressure }) {
      this.find(".score").textContent = score(pressure);
      this.find(".bias").textContent =
        pressure === null
          ? ""
          : pressure > 0
            ? "Bid heavy"
            : pressure < 0
              ? "Ask heavy"
              : "Balanced";
      this.find(".bias").className = `bias ${tone(pressure)}`;
      const share = (1 + (pressure ?? 0)) * 50;
      this.find("i").hidden = pressure === null;
      this.find("i").style.left = `${share}%`;
      this.find(".bar div").style.width = pressure === null ? "0" : `${share}%`;
      this.find(".bar").classList.toggle("empty", pressure === null);
      this.find(".depth .bid").textContent = pressure === null ? "—" : compact.format(bid);
      this.find(".depth .ask").textContent = pressure === null ? "—" : compact.format(ask);
      this.find(".buy").textContent = pressure === null ? "Bids" : `Bids ${share.toFixed(1)}%`;
      this.find(".sell").textContent =
        pressure === null ? "Asks" : `Asks ${(100 - share).toFixed(1)}%`;
    }
    row(parent, index, row) {
      const [name, color, path] = venues[row.venue] ?? ["Composite"];
      let tr = parent.rows[index];
      if (!tr || tr.dataset.name !== name) {
        tr = parent.insertRow(index);
        parent.rows[index + 1]?.remove();
        tr.dataset.name = name;
        const label = node("th", tr);
        const box = node("div", label);
        if (path) mark(box, color, path);
        node("span", box, name);
        if (row.pair) node("small", box, row.pair.split("/")[1]);
        node("td", tr);
        node("td", tr);
        for (let i = 0; i < 4; i++) {
          const button = node("button", node("td", tr));
          button.type = "button";
          button.className = "cell";
          button.onclick =
            button.onfocus =
            button.onmouseenter =
              () => {
                this.selected = button;
                this.find(".detail").textContent = button.title;
              };
        }
      }
      tr.cells[1].textContent = row.mid ? price.format(row.mid) : (row.error ?? "");
      tr.cells[2].textContent = row.mid ? row.spreadBps.toFixed(2) : "";
      for (const [i, cell] of tr.querySelectorAll(".cell").entries()) {
        const band = row.bands?.[i];
        cell.disabled = !band;
        cell.textContent = band ? score(band.pressure) : "—";
        cell.className = `cell ${tone(band?.pressure)}`;
        cell.style.setProperty("--intensity", `${10 + Math.abs(band?.pressure ?? 0) * 44}%`);
        cell.classList.toggle("cut", !!band?.truncated);
        cell.title = band
          ? `${name} ${row.pair ?? ""} · ${band.bps} bps · Bid ${price.format(band.bid)} · Ask ${price.format(band.ask)} · Ratio ${band.ratio?.toFixed(3) ?? "—"}${band.truncated ? " · Limited depth" : ""}`
          : "Unavailable";
      }
    }
    render({ rows, composite, timestamp }) {
      const count = rows.filter((row) => !row.error).length;
      this.status(count ? "Live" : "Unavailable");
      this.summary(composite.at(-1));
      const body = this.find("tbody");
      for (const [i, row] of rows.entries()) this.row(body, i, row);
      while (body.rows.length > rows.length) body.deleteRow(-1);
      this.row(this.find("tfoot"), 0, { bands: composite });
      this.find(".coverage").textContent = `${count} / ${rows.length} venues · Spot L2`;
      this.find(".updated").textContent =
        `Updated ${new Date(timestamp).toISOString().slice(11, 19)} UTC`;
      this.find(".detail").textContent = this.selected?.isConnected
        ? this.selected.title
        : "Select a cell for depth and ratio. Corner marks indicate potentially limited depth.";
    }
  }
  customElements.define("book-pressure", BookPressure);
  window.BookPressure = Object.freeze({
    mount(target, options = {}) {
      if (Object.keys(options).some((key) => !names.includes(key)))
        throw new Error("Unsupported widget option");
      const el = document.createElement("book-pressure");
      for (const [key, value] of Object.entries(config(options))) el.setAttribute(key, value);
      (typeof target === "string" ? document.querySelector(target) : target).append(el);
      return el;
    },
  });
})();
