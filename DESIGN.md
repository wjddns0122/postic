---
# gstack: design-md-format=spec
name: POSTIC
description: Break-silence. White ground, 1px black rules, square corners, and an uppercase condensed face (Oswald) for the wordmark, the menu and every code. No blue, no shadow, no gradient.
colors:
  bg: "#FFFFFF"
  surface: "#FFFFFF"
  soft: "#F2F2F2"
  ink: "#111111"
  on-ink: "#FFFFFF"
  text-secondary: "#5A5A5A"
  text-tertiary: "#8A8A8A"
  line-inactive: "#E5E7EB"
  ok: "#22C55E"
  ok-text: "#15803D"
  caution: "#F59E0B"
  caution-soft: "#FEF3C7"
  caution-text: "#B45309"
  critical: "#EF4444"
  critical-text: "#B91C1C"
typography:
  display:
    fontFamily: Oswald
    fontWeight: 700
    textTransform: uppercase
  code:
    fontFamily: Oswald
    fontWeight: 400
    textTransform: uppercase
  title:
    fontFamily: Pretendard
    fontWeight: 800
    fontSize: 1.75rem
    lineHeight: 2.25rem
    letterSpacing: -0.28px
  body:
    fontFamily: Pretendard
    fontWeight: 400
    fontSize: 0.9375rem
    lineHeight: 1.375rem
  label:
    fontFamily: Pretendard
    fontWeight: 500
    fontSize: 0.75rem
    lineHeight: 1rem
rounded:
  none: 0px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.none}"
  button-secondary:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  card:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.ink}"
    rounded: "{rounded.none}"
  chip:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
  table-row:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.ink}"
    rounded: "{rounded.none}"
---

# POSTIC

## Overview

**Source of truth:** the Figma pages `Customer · Break-silence` and `Admin · Break-silence` (file `VyjEpgvKSKm9Z1jQ5anMoc`). Tokens live in `src/index.css` (`@theme`), shared parts in `src/ui.tsx`, navigation in `src/components/SiteNav.tsx`, Figma assets in `src/assets/bs/`.
**Product context:** BLE tags sewn into clothes, an in-store gateway, a server, and a mobile web app. Customers see what hangs in front of them and request a fitting, pay (demo payment) and pick up. Staff watch tag health and process orders on a laptop or tablet.
**Surfaces:** staff dashboard (`/admin`), staff ERP (`/erp`), privacy page (`/privacy`). The ERP has no Figma mockups; it follows the same rules by extension.

> **Customer front = EGON HAUS (since 2026-12-16, user decision).** The customer screens at `/` are the EGON HAUS page in `public/egon/` (hash routes `#rail-N`, `#product-<id>`, `#lookbook`, `#fitting`, `#buy-<id>`, `#pickup`) and do **not** follow the Break-silence rules below: Egon Wide Latin + Noto Sans KR, blue live accent, steel rail, rounded pills. Phones (≤600px) use `public/egon/mobile.css`: compact top bar, five-tab bottom bar, one hanger per screen. Source of truth: Figma file `ZQXtrqN5FCYMf99NlQMWko` (EGONHAUS 손님 화면, desktop and phone frames). Old customer paths (`/hanger/:id`, `/p/:id`, `/order/:id`, `/fitting`, `/pickup`) forward to the matching hash route (`src/egonRedirect.tsx`). The rest of this document still governs `/admin`, `/erp` and `/privacy`.
**Key characteristics:**
- White ground, `ink` text, 1px `ink` borders on every box and every table rule.
- Square corners. No shadows, no gradients, no blue.
- Everything is uppercase. Korean is unaffected; Latin labels and codes become capitals.
- Oswald for the wordmark, the menu, and Latin codes (`HG-01`, `FR-03`, `B-41`, MAC, RSSI). Pretendard for everything Korean.
- Colour appears only as state: green dot (live, online), amber (simulation, preparing), red text (offline, failure). Photography carries the rest.

## Colors

**Strategy:** monochrome plus state colours.
`ink` is the text, the border, the divider and the primary button. `soft` is the only fill: chips, icon chips, secondary buttons, the selected option, disabled buttons. `line-inactive` is not a border colour; use it only for things that are switched off or not reached yet (progress line ahead of the current step, slider track, signal bars, sheet grabber, the hanger rail). `text-secondary` is supporting copy, `text-tertiary` is meta and placeholders.
State: `ok` for the live and online dots, `caution-soft` with `caution-text` for the simulation badge and the "preparing" status, `critical-text` for offline and error copy, `critical` for the offline dot. A state colour never fills a large area.
Inverted blocks (`ink` ground, white text) are allowed for one emphasis per screen: the first KPI card, the fitting promo card, the raw payload box, the footer.

## Typography

- **Oswald** (SIL OFL 1.1), weights 400/500/600/700, loaded from `https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&display=swap`. Use the `font-display` utility. Wordmark and menu are Bold. Codes in running rows are Regular 15/22, emphasised codes SemiBold, small code labels Medium 12/16, big numbers (pickup code, KPI value) Bold 28/36 with -0.28px tracking. The pickup number on the ticket uses `t-display` (72/80, Regular).
- **Pretendard** (SIL OFL 1.1), loaded from `https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css`. Scale: `t-title` 28/36 ExtraBold, `t-heading` 20/28 Bold, `t-section` 17/24 Bold, `t-body` 15/22 Regular, `t-body-strong` 15/22 SemiBold, `t-meta` 12/16 Medium.
- A value is set in Oswald when it is Latin-only. `isCode()` in `src/ui.tsx` decides this for shared parts (it also accepts `·`, `→`, `−`, `—`); a string with any Korean stays in Pretendard.
- **Uppercase** is applied once on the screen wrapper. Buttons need `uppercase` on themselves (browsers reset it). Keep the original case with `normal-case` for anything a person copies or types: URLs, raw gateway JSON, e-mail addresses, device tokens.

## Layout

- **Customer, mobile (below 768):** 20px gutters, a top bar with the wordmark, a `MENU` button and the live pill. `MENU` opens a full-screen overlay: store photo under a 50% black scrim, 44px Oswald links, the active one underlined in white.
- **Customer, 768 and up:** a sticky left nav rail (176px, 220px from 1024) replaces the top-bar wordmark and menu; a black footer closes the page. Rail links carry a 2px `ink` underline, one at a time: it rests on the current item and moves to another item while that item is hovered or keyboard-focused, then returns (100ms colour fade, off under `prefers-reduced-motion`). The underline's space is always reserved so rows never shift. The staff rail behaves the same. Page content is capped at 1200px and, on screens wider than rail + cap, centred in the space to the right of the rail (equal gaps on both sides), not pinned against the rail. Two-column page layouts start at 1024, because the rail takes the width a second column would need at 768.
- **Staff dashboard:** below 1024 a header with the wordmark and the live pill, 16px gutters, KPI cards in a horizontal scroller, tables as stacked bordered cards. From 1024 the rail appears (Dashboard, Tags, Orders, Gateway, Simulator: in-page anchors), the header becomes a bordered 60px bar, gutters are 40px, and tables are real tables. Header and content are capped at 1400px and centred in the space to the right of the rail, same as the customer screens.
- Section gaps are 16px on mobile and 24px from 1024. Card padding is 16px on mobile and 24px on desktop.

## Elevation & Depth

None. Separation is a 1px `ink` border or a `soft` fill. The payment sheet sits on a black scrim with a top border, not a shadow. The home hero and the menu are photographs under a black scrim (58% and 50%).

## Shapes

Radius is 0 for cards, buttons, inputs, chips, badges, thumbnails, table cells and the toggle track. Round is reserved for things that are round by nature: the back button, radio and step circles, status dots, the slider knob, the toggle knob, the ring gauge.

## Components

- **Button:** 52px tall, no radius, `t-body-strong`, uppercase. Primary is `ink` with a white label. Secondary is `soft` with an `ink` label. Disabled is `soft` with a `text-tertiary` label. Compact table buttons are 36px. Loading keeps the label and adds a spinner.
- **Card:** white, 1px `ink` border, no radius, no shadow. A card inside a card is allowed only for the mobile table blocks in the staff dashboard, as in the mockups.
- **Card header (staff):** a 36px `soft` square holding an 18px line icon, a `t-section` title, and a `t-meta` note on the right.
- **Chip and badge:** square, `soft` fill, `t-meta`. The live pill is the exception: white with a 1px `ink` border and a pulsing green dot. The simulation badge is `caution-soft` with `caution-text` and must appear whenever simulated data is on screen.
- **Size chip:** 1px `ink` border; selected is a 2px border with a `soft` fill; sold out is `text-tertiary` on white.
- **Status badge:** preparing is `caution-soft` with `caution-text`; ready is `soft` with `ink`; done is `soft` with `text-secondary`.
- **Table (staff):** header row 40px with `t-meta` `text-tertiary` labels, body rows 56px (tags) or 64px (orders), every row ruled with 1px `ink`. Codes in Oswald. Offline rows keep full opacity but put the state in `critical-text` and dim the readings to `text-tertiary`.
- **KPI card:** bordered, 20px padding, label in `t-body`, value in Oswald Bold 28/36. The first card is inverted and carries a ring gauge that is driven by the real online ratio.
- **Slider, toggle, checkbox:** 4px `ink` fill on a `line-inactive` track with a white, `ink`-ringed knob; a 48 by 28 square toggle, `ink` when on; a 24px square checkbox with a 2px `ink` border, filled `ink` with a white check when on.
- **Ticket (order):** bordered card, dashed perforation line, `t-display` pickup number, barcode label in Oswald.
- **Product thumbnail:** square. Without a photo it is a flat tone block with the garment outline from the mockups.
- **Focus:** a 2px `ink` outline offset by 2px.

## Do's and Don'ts

- Do: draw every box and every table rule with 1px `ink`.
- Do: use `soft` as the only fill, and `line-inactive` only for inactive tracks.
- Do: set Latin codes and numbers-as-identifiers in Oswald; leave Korean in Pretendard.
- Do: show the simulation badge whenever a value on screen did not come from a real tag.
- Do: give empty, offline, loading and error states their own design.
- Don't: use blue, violet, gradients, shadows or blur.
- Don't: round a box. Only the listed round things are round.
- Don't: use a light grey border around a box.
- Don't: uppercase a URL, raw payload, e-mail or token.
- Don't: present decorative data as real. See the open item on the KPI sparkline.

## Motion

- **Approach:** minimal-functional
- **Easing:** enter(ease-out) exit(ease-in) move(ease-in-out)
- **Duration:** micro(100ms) short(200ms) medium(300ms)
- Live and online dots pulse (1.6s). The payment sheet slides up (250ms). Pressed buttons drop to 80% opacity. All of it stops under `prefers-reduced-motion`.

## Open items

- The KPI sparkline in the staff mockup is decorative (fixed bar heights). It is implemented as drawn and hidden from assistive tech, but it conflicts with the project rule against showing fake data as real. Either feed it real history or remove it.
- The hero and menu photographs come from the Figma file. Their licence has not been confirmed for production use.
- The ERP (`/erp`) has no Break-silence mockups. It was restyled by extension of these rules and should be reviewed when mockups exist.
- Footer links (Agreement, Privacy policy, Guide) are text only; the pages do not exist yet.

## Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-10-27 | Initial design system created | /design-consultation after Figma v2 read as a generated UI template (gradient CTA, r24 shadow cards, icon chips, decorative data). Based on W Concept, 29CM and Musinsa screens plus the memorable-thing answer: garments being caught live. |
| 2026-10-27 | Pretendard plus JetBrains Mono | Pretendard is the Korean fashion standard; mono is reserved for measured BLE data. |
| 2026-10-27 | Radius 0 and no shadows | Reference sites use 0 to 4px and no shadows; rounded cards were the strongest template tell. |
| 2026-12-02 | Break-silence replaces the previous direction | The team's Figma redesign (`Customer · Break-silence`, `Admin · Break-silence`) is the approved baseline for customer screens, `/admin` and `/erp`. This document was rewritten to match it. |
| 2026-12-02 | Blue `signal` accent removed | Break-silence is monochrome. Recognition is shown with the green live dot, `ink` signal bars and `soft` fills instead of a blue highlight. |
| 2026-12-02 | Oswald replaces JetBrains Mono | The mockups set the wordmark, menu and all Latin codes in uppercase Oswald. The mono face is no longer loaded. |
| 2026-12-02 | Box borders and table rules are `ink`, not a light hairline | Matches the mockups. `#E5E7EB` is kept only for inactive tracks. |
| 2026-12-02 | Radius 0 for controls too | The 2px control radius is gone; only naturally round elements are round. |
| 2026-12-02 | `soft` icon chips are allowed | The mockups use a `soft` square behind card-header and KPI icons, which the previous rules forbade. |
| 2026-12-02 | Nav rail from 768, two-column layouts from 1024 | The Figma tablet frame shows the rail at 768; the rail leaves too little width for two columns until 1024. |
| 2026-12-04 | Content is centred in the space right of the nav rail | On wide screens the capped content sat against the rail and left the right side empty, so it read as shifted left. Requested by the designer; the rail stays on the left edge. |
| 2026-12-04 | Rail underline also shows on hover and focus | The underline only appeared after a click, so the rail gave no feedback under the cursor. Requested by the designer. |
| 2026-12-04 | Only one rail underline at a time | Showing the current-item underline together with the hover underline read as two selections. The current item's underline hides while another item is hovered or focused. Requested by the designer. |
