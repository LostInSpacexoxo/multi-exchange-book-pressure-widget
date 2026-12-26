# Multi-exchange book pressure v0.1.0

## Goal
Show live, public L2 liquidity across ten venues in an embeddable browser strip, a CLI and a typed ESM library.

## Decisions
- Poll public REST snapshots through the ten Siebly SDKs. Compare BTC, ETH and SOL spot markets. Label each quote currency and use Hyperliquid wrapped spot assets. Pool USD, USDT and USDC at nominal parity. Isolate timeouts, missing markets and invalid books.
- Measure cumulative price times size on each side inside inclusive mid-price bands (10, 25, 50 and 100 bps by default). Weight pressure by observed quote depth across venues. Use the widest band once for the headline score. Explain finite snapshots and quote differences.
- Serve static assets, JSON and shared SSE snapshots from a loopback server with four increasing integer bands (1–1000 bps), five-second caching per asset, rate limits and public CORS. Accept no credentials. Provide a vanilla custom element, mount helper and iframe.
- Ship strict TypeScript ESM and declarations, an executable CLI, static assets and documentation.

## Acceptance criteria
All ten real clients support keyless snapshots. Partial failures remain visible. Script and iframe embeds render per-band pressure, composite, totals and themes. CLI supports snapshot, watch, serve and embed. The installed package works with Node and strict TypeScript.

## Test plan
Use offline fixtures over loopback HTTP for every SDK. Test math and validation, CLI formats, streaming, browser rendering and server protections. Run typecheck, build, lint, offline tests and packed consumer verification. Check the live test fails closed without opt-in. Do not contact production during development.
