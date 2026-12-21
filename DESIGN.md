---
name: Trim
description: A portfolio rebalancer drawn as a nautical chart; every stock is measured against its waterline.
colors:
  paper: "#ffffff"
  ink: "#14304a"
  ink-2: "#4a6278"
  ink-3: "#5d7387"
  rule: "#d6e2e9"
  rule-strong: "#b4c7d3"
  water-1: "#e5eff5"
  water-2: "#cfe2ec"
  magenta: "#a3195b"
  magenta-hover: "#87114a"
  magenta-tint: "#f8e4ee"
  port: "#b42318"
  port-fill: "#d9534a"
  port-tint: "#fde9e6"
  starboard: "#0d7446"
  starboard-fill: "#2f9466"
  starboard-tint: "#dcf1e6"
  live: "#2a76a8"
  warn: "#7a4f00"
  warn-tint: "#fff2d4"
  stock-1: "#2E5E8C"
  stock-2: "#B26B00"
  stock-3: "#6B4C9A"
  stock-4: "#137C72"
  stock-5: "#9C4F2B"
  stock-6: "#46713A"
  stock-7: "#8A3F6E"
  stock-8: "#4F6B7D"
typography:
  brand:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    letterSpacing: "-0.005em"
  heading:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 650
  body:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  figure:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    fontFeature: "tnum"
  label:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 600
  caption:
    fontFamily: "Public Sans Variable, system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 400
rounded:
  bar: "3px"
  sm: "4px"
  md: "6px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.magenta}"
    textColor: "{colors.paper}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 14px"
  button-primary-hover:
    backgroundColor: "{colors.magenta-hover}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "36px"
    padding: "0 14px"
  button-secondary-hover:
    backgroundColor: "{colors.water-1}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.magenta}"
    rounded: "{rounded.md}"
    padding: "0 10px"
  button-ghost-hover:
    backgroundColor: "{colors.magenta-tint}"
  panel:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "18px 20px 20px"
  side-sell:
    backgroundColor: "{colors.port-tint}"
    textColor: "{colors.port}"
    rounded: "{rounded.sm}"
    typography: "{typography.label}"
  side-buy:
    backgroundColor: "{colors.starboard-tint}"
    textColor: "{colors.starboard}"
    rounded: "{rounded.sm}"
    typography: "{typography.label}"
  status-pill:
    backgroundColor: "{colors.magenta-tint}"
    textColor: "{colors.magenta}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "34px"
  segmented-track:
    backgroundColor: "{colors.water-1}"
    rounded: "{rounded.md}"
    padding: "3px"
---

# Design System: Trim

## Overview

**Creative North Star: "The Trim Chart"**

Rebalancing is trimming a boat back to its waterline. The screen is a nautical chart printed on white paper: navy chart ink for text and rules, pale water tints below the line, port red for what sits too high, starboard green for what sits too low, and chart magenta for the marks the navigator adds (actions, selection, where the orders will leave each stock).

It is a working instrument, not a dashboard. Numbers are the voice: tabular, exact, never decorated. It refuses the dark trading terminal and the grey fintech card grid.

**Key Characteristics:**
- White ground, white panels, 1px hairline borders, no panel shadows.
- Red and green mean only over/sell and under/buy, always with a sign or a word.
- One fixed ink per stock, shared by chart and table.
- Tabular numerals everywhere.

## Colors

Chart print: one navy ink in three strengths, water tints, two navigation lights and one magenta overprint.

### Primary
- **Chart Magenta** (#a3195b): primary button, links, ghost buttons, focus ring, caret, checkbox accent, the "N orders" status pill and the after-orders mark in the chart. Hover darkens to #87114a; #f8e4ee is its tint for selection and hover wash.

### Secondary
- **Port Red** (#b42318 text, #d9534a fill, #fde9e6 tint): overweight drift, sell orders, invalid fields and errors.
- **Starboard Green** (#0d7446 text, #2f9466 fill, #dcf1e6 tint): underweight drift, buy orders, the "on target" status.

### Neutral
- **Chart Ink** (#14304a): text, the waterline itself, and the top bar band. #4a6278 for secondary text and headers, #5d7387 for placeholders, affixes and quiet icons.
- **Hairlines** (#b4c7d3 panel borders, #d6e2e9 inner rules and dividers).
- **Shallow Water** (#e5eff5, #cfe2ec): the gradient below the waterline, the info notice, row highlight, hover fills, segmented track.
- **Stock inks** (stock-1 to stock-8): mid-tone swatches assigned by row position (`web/src/components/swatch.ts`), each at least 3:1 on white, chosen to stay clear of port and starboard.
- **Live** (#2a76a8) dot on live prices; **Warn** (#7a4f00 on #fff2d4) for below-minimum and stale states.

### Named Rules
**The Port and Starboard Rule.** Red means over or sell, green means under or buy, nothing else; every red or green value also carries a sign (+18.50 / −7.42) or a word (Sell / Buy).

**The Magenta Overprint Rule.** Magenta is for what the user does or what the plan will do; it never encodes a data state.

**The One Stock, One Ink Rule.** A stock's swatch dot is the same in the chart label and the table row, fixed by position.

## Typography

**Font:** Public Sans Variable (fallback system-ui, sans-serif), loaded from `@fontsource-variable/public-sans`; chart-lettering plainness. Tabular numerals are set on `:root`, so every figure aligns in columns.

### Hierarchy
- **Brand** (700, 18px, -0.01em): "Trim" in the top bar only.
- **Title** (700, 17px, -0.005em): the Orders panel title.
- **Heading** (650, 15px): chart, Settings and table section heads.
- **Body** (400, 15px, 1.45): default; plan summary rows, notices at 14px.
- **Figure** (400, 14.5px, tnum): table numbers; buttons and order rows at 14px/600 and 14px.
- **Label** (600, 12.5px): column headers, legend, chart labels, side tags.
- **Caption** (400, 11.5px): price source line under each price.

Weight 650 is the emphasis step for tickers and heads; 700 is reserved for the brand, the panel title and summary totals.

## Layout

A single screen, max 1440px, padding 20px 24px 48px. Desktop: a fluid work column (chart above table, 20px gap) beside a 360px plan column (Orders, then Settings), 24px gutter; notices span both. At 1240px the plan column narrows to 312px. At 900px everything stacks, Orders and Settings side by side. At 720px and below the order is chart, Orders, Settings, then the table: the orders are what the visit is for. On phones the refresh button becomes icon-only, the chart legend hides, and the table scrolls sideways with the symbol column sticky.

Spacing steps are 4, 8, 12, 16, 20, 24px; panels pad 18px 20px 20px (16px under 1240px).

## Elevation & Depth

Flat. Panels sit on the same white as the page and are separated only by a 1px #b4c7d3 border; there is no shadow token. Depth exists only where something floats or is pressed:

**Shadow Vocabulary**
- Menu popover: `0 8px 28px rgba(20, 48, 74, 0.18)`.
- Segmented selected thumb: `0 1px 3px rgba(20, 48, 74, 0.16)`.
- Field focus halo: `0 0 0 3px #f8e4ee` with a magenta border.
- After-orders mark: `0 0 0 1.5px #ffffff` knockout so it reads over bars.

**The Flat Chart Rule.** A panel never gets a shadow; if it needs separation, it gets a hairline.

## Shapes

Square-ish: 6px on panels, buttons, fields, notices and the menu; 4px on side tags and segmented options; 3px on the free ends of drift bars (the waterline end stays square); full pill only on the plan status. Swatches and the live dot are circles. The waterline is a 1.5px ink rule; water below it carries 1px contour lines every 20px.

## Components

### Buttons
Plain and compact: 36px high, 14px/600, 6px radius, 150ms colour transitions, 0.55 opacity when disabled.
- **Primary** (magenta, white text): one per panel at most ("Mark as placed").
- **Secondary** (white, #b4c7d3 border; hover water-1 with darker border): "Copy orders".
- **Ghost / Link** (magenta text): "Add stock", "Start empty"; ghost hovers to magenta tint, link underlines.
- **On dark** (8% white fill, 20% white border, pink #f3a3c8 focus ring): top bar refresh and menu.
- **Icon buttons** 32px (36px on the bar), quiet ink-3 icons that darken on hover. Icons are Lucide line icons.

### Inputs
Table fields are borderless until hovered or focused, so the table reads as a printed table; focus adds the magenta border and tint halo. Settings fields are boxed. Invalid fields turn port tint with a 12px port message. Numeric inputs right-align; tickers uppercase at 650.

### Waterline chart (signature)
One column per stock plus cash on one shared scale: bar length is exactly proportional to drift. Over bars rise above the ink line in port fill, under bars hang below into the water in starboard fill, and a 3px magenta mark shows where the orders leave each one. Hovering a stock or row dims the other columns to 0.35 and highlights its table row. Bars settle in 220ms; stale prices drop the chart to 0.5 opacity.

### Orders panel
Title, status pill, then sells before buys: side tag, shares, symbol (650), price, amount. A summary list follows (sells raise, buys cost, cash after, largest drift now → after), then the secondary and primary actions side by side.

### Notices
Full-width 6px boxes: info on water-1, warning on warn tint; text left, one action and a dismiss on the right.

## Do's and Don'ts

### Do:
- **Do** keep the ground and panels #ffffff and separate panels with a 1px #b4c7d3 hairline.
- **Do** pair every port or starboard colour with a sign or a word.
- **Do** take each stock's colour from `swatch()` so chart and table agree.
- **Do** keep bar lengths on one linear scale per chart.
- **Do** honour reduced motion: transitions and the spinner drop to 0ms.

### Don't:
- **Don't** add shadows to panels or cards; only the floating menu lifts.
- **Don't** use magenta for gains, losses or any data state.
- **Don't** use red or green for decoration, brand or stock swatches.
- **Don't** darken the working surface; navy ink belongs to text, the waterline and the top bar band only.
- **Don't** set proportional (non-tabular) figures in any numeric column.
