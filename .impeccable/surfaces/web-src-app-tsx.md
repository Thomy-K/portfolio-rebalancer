---
version: 1
slug: "web-src-app-tsx"
primary_target: "web/src/App.tsx"
related_targets: []
---

# Surface: Trim (rebalancer app), single screen

Mode: Operate. Audience and job: see PRODUCT.md. Scene: an investor at a desk in daylight, next to
a broker tab, monthly or after a deposit: light ground.

## Direction contract

- THESIS: Rebalancing is trimming a boat back to its waterline. The target weight is the waterline;
  every number on screen says how far each stock sits above or below it and the order that brings it
  back. Refuses the dark trading-terminal default and the grey fintech card grid.
- OWN-WORLD: Nautical chart print. Chart-paper white ground, pale water tints for panels, navy chart
  ink for text and rules, chart magenta for primary actions and selection, port red (sell / overweight)
  and starboard green (buy / underweight), always paired with words and signs. Public Sans
  (government chart lettering lineage) with tabular numerals; hairline rules, square-ish 6px radii.
- STORY: The visitor sees their holdings against targets, reads the waterline, edits shares, cash,
  prices or targets, and immediately gets an exact order list they can copy to a broker, then marks it
  executed (apply) and sees "on target".
- FIRST VIEWPORT: Top bar (name, currency, price status + refresh, menu). Left: holdings table
  (ticker, shares, price with live/manual source, value, current %, target %, drift), cash row, target
  total. Right: the plan (status, sells then buys, totals, cash after, copy and mark-executed actions,
  options). Above the table, full width: the waterline chart, one column per stock.
- FORM: grounded candidate 5 of 7 (nautical chart / boat trim), seed:61f434b1c4f0f508. Raises:
  dense tabular numerals as the measurement voice (from the data-field challenger); one fixed colour
  per stock reused in chart and table (from the transit-map challenger); bar length exactly
  proportional to weight (from the dance-score challenger); selection mutes everything but the
  hovered stock (from the catalog-sleeve challenger).
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Signature move: the waterline chart. Motion: bars settle to their new drift in 200ms on edits;
none under reduced motion.
