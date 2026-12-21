# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript, in the same repo as the engine (`src/`), which the app imports unchanged.
Static build; live prices go through the Vite dev/preview server proxy (browsers cannot call the price
source directly).

## Users

- **An individual investor** who holds a handful to a few dozen stocks plus cash, has decided on a
  target allocation (e.g. 40% META / 60% AAPL), and every so often wants to know exactly what to sell
  and buy to get back on target before placing orders at their broker.
- **A reviewer** of the original exercise, who opens the app once and must see the engine working
  within seconds, on realistic sample data.

## Product Purpose

Turn "my portfolio drifted" into a short, exact order list: which stocks to sell, which to buy, how
many shares, at what price, and the cash left over. Success: the investor can copy the list to a
broker and, after executing it, rebalancing again says there is nothing to do.

## Positioning

The plan is computed with exact decimals and broker lots (whole shares or fractional), is always
affordable (never spends cash it does not have), never moves the portfolio further from target, and
is stable on re-run. Most rebalancing calculators round each stock on its own and can produce a
plan that overspends.

## Operating Context

Used at a desk, occasionally (monthly or after a deposit), next to a broker's site. The investor
edits holdings and targets, checks the plan, then places orders by hand. The app never places orders.

## Capabilities and Constraints

- Holdings (ticker, quantity), cash, a target allocation that must sum to exactly 100%.
- Prices: last price fetched live (Yahoo Finance chart endpoint, unofficial, keyless, via local proxy),
  each overridable by hand; a failed or stale fetch never blocks planning.
- Options: lot size (whole shares, fractional, custom), drift tolerance, minimum trade value.
- One currency per portfolio (USD by default); long-only; no margin; fees, slippage and taxes out of scope.
- Data stays in the browser (localStorage). No accounts, no backend.
- Prices are fetched only when asked or on load; the plan recomputes instantly on every edit.

## Evidence on Hand

- The engine, its tests and its guarantees (README.md).
- A sample portfolio is authored for the first run and labeled as sample data.
- No real users, testimonials or performance claims exist; none may be invented.

## Product Principles

1. **Never mislead about money.** Every number shown is exact, and the source and age of every price is visible.
2. **Degrade, don't break.** A missing price or failed fetch shows where and why, and everything else keeps working.
3. **The plan is the product.** Inputs exist to produce an order list someone can act on.
4. **Familiar over clever.** Standard controls and keyboard behavior; nothing to learn.

## Accessibility & Inclusion

WCAG 2.1 AA (inferred default, not stated by the user): full keyboard use, visible focus, AA contrast,
reduced-motion respected, numbers readable by screen readers.
