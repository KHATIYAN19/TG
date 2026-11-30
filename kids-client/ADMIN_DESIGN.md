# Store admin: design specification (version 2)

Scope: everything under `/admin`. The shop is not changed. Light theme only.

## 1. Why version 1 looked cheap

| Problem seen in version 1 | Effect | Version 2 answer |
|---|---|---|
| No home page; admin opens on a raw table | Nothing says what to do today | **Dashboard**: work waiting first, then numbers and trends |
| Every block is the same white box with the same weight | The eye has no starting point | One hierarchy: page title → key figure → section title → body → caption |
| Operating-system font, tiny uppercase table headers | Reads like a text dump | Inter, a fixed type scale, sentence-case headers |
| Records are only text (no pictures or faces) | Rows look identical | Product covers, buyer avatars, icons on figures and sections |
| Flat rectangular status tags, many of them tinted | Status does not stand out | Pill with a dot **and** a word; colour used only for status |
| Order page is lists of "label: value" | The next step is hidden | Status header with **one primary action**, visual stepper, activity timeline |
| Long edit forms in a small centred popup | Cramped | Right-hand **drawer** with a fixed header |
| Success messages push the page down | Layout jumps | **Toasts** that float over the page |
| A spinner on a blank page | Feels slow and unfinished | **Skeletons** shaped like the content |

## 2. What the research says, and what we do with it

| Finding | Decision |
|---|---|
| Let type and space make the hierarchy; draw few borders | Cards get one soft border and a very light shadow; inside them, space separates |
| One accent colour; keep other colour for status | Indigo for actions and selection; green/amber/red/blue only mean a state |
| An operational home page should surface time-sensitive exceptions first; if everything is emphasised, nothing is | "Needs your attention" is the first block; only items with work in them are highlighted |
| Length and position are read most accurately | Bar charts for revenue and best sellers; no pie charts or gauges |
| An index table gives an overview; a row opens a full page for the item | Orders, Users and Products: whole row opens the record |
| Detail pages: main column about two thirds, side column one third | Order and user pages use this split |
| Common row heights are 40 / 48 / 56 px | 56 px rows when there is a picture or two lines, 48 px otherwise |
| Right-align numbers and their headers; use tabular figures | All money and counts |
| Show bulk actions only once rows are selected | Floating selection bar |
| Offer a visible "clear all filters" and keep filter state | Filter bar shows how many filters are on, with one clear button |
| A status badge needs text; colour or a dot alone is not enough | Dot + word, always |
| Show form errors next to the field; avoid mixing marker styles | Words "Required" / "Optional" beside the label, never asterisks |
| 14 px is the usual body size for dense admin screens | Body 14 px |

Sources:
[Admin dashboard design (AdminLTE)](https://adminlte.io/blog/admin-dashboard-design/) ·
[Dashboards and preattentive processing (NN/g)](https://www.nngroup.com/articles/dashboards-preattentive/) ·
[Index table (Shopify Polaris)](https://polaris.shopify.com/components/index-table) ·
[Details page pattern (Shopify)](https://shopify.dev/docs/api/app-home/patterns/templates/details) ·
[Data table practices (LogRocket)](https://blog.logrocket.com/ux-design/data-table-design-best-practices/) ·
[Numbers in tables (Alberta design system)](https://design.alberta.ca/examples/display-numbers-in-a-table-so-they-can-be-scanned-easily) ·
[Table (Adobe Spectrum)](https://spectrum.adobe.com/page/table) ·
[Badge accessibility (PatternFly)](https://www.patternfly.org/components/badge/accessibility) ·
[Form error guidelines (NN/g)](https://www.nngroup.com/articles/errors-forms-design-guidelines/) ·
[Inline validation (Baymard)](https://baymard.com/blog/inline-form-validation) ·
[Type and scale (Shopify Polaris)](https://polaris.shopify.com/design/typography/font-and-typescale)

These findings come from search-result summaries, not a reading of each full article.
The searches gave no firm source for spacing units. The 4 px grid below is our own choice.

## 3. Principles

1. **Work first.** Every screen answers "what needs me now?" before "what happened?".
2. **One primary action per view.** Filled indigo appears once; everything else is quiet.
3. **Scan, then read.** Picture, name and status can be read without reading sentences.
4. **Nothing destructive by accident.** Delete and refund are visually separate and confirmed.
5. **The same thing looks the same everywhere.**

## 4. Foundations

### Colour

| Token | Value | Use |
|---|---|---|
| Canvas | `#F5F6FA` | page background |
| Surface | `#FFFFFF` | cards, tables, drawers |
| Subtle | `#F8F9FC` | table header, hover |
| Line | `#E6E8F0` | card and row borders |
| Ink | `#111827` | headings and body |
| Muted | `#5B6478` | captions and secondary text |
| Accent | `#4F46E5` (hover `#4338CA`, soft `#EEF2FF`) | actions, links, selection, chart bars |
| Sidebar | `#0F1629`, text `#B6BED2`, active `#FFFFFF` on `#232C48` | navigation |

Status (text on soft background): success `#067647` on `#ECFDF3` · warning `#93370D` on `#FFF6E9` ·
danger `#B42318` on `#FEF3F2` · info `#175CD3` on `#EFF8FF` · test or special `#5925DC` on `#F4F3FF` · neutral `#344054` on `#F2F4F7`.

Input borders are `#CDD2DE`: lighter than the 3:1 guideline for control edges, chosen for a calmer form.
Every input has a visible label and a strong focus ring.

### Type (Inter)

| Role | Size / weight |
|---|---|
| Key figure | 28 / 700, tabular |
| Page title | 24 / 700 |
| Card title | 15 / 600 |
| Body, table cell | 14 / 400–500 |
| Secondary | 13 / 400 |
| Label, table header, badge | 12 / 600 |

### Space and shape

4 px grid (4, 8, 12, 16, 20, 24, 32). Page gap 20. Card padding 20.
Radius: controls 8, cards 12, drawers 16, badges full.
Shadow: cards `0 1px 2px rgb(16 24 40 / .05)`; floating things `0 12px 32px -8px rgb(16 24 40 / .22)`.
Icons: Phosphor, 18 px in navigation and buttons, 20 px in icon tiles.

## 5. Frame

```
┌────────────┬─────────────────────────────────────────────────────────┐
│ ▣ Store    │  Sales / Orders          [⌕ Find an order…  /]   (AV) ▾ │ top bar, 64
│            ├─────────────────────────────────────────────────────────┤
│ Dashboard  │  Page title                              [Primary]      │
│ SALES      │  one line of purpose                                    │
│  Orders  3 │                                                         │
│  Payments  │  content, max width 1280                                │
│ CATALOGUE  │                                                         │
│ CUSTOMERS  │                                                         │
│ SYSTEM     │                                                         │
│ View store │                                                         │
└────────────┴─────────────────────────────────────────────────────────┘
  248, dark
```

- Count chips in the sidebar show work waiting (orders to pack, refunds due).
- The top search opens Orders with that search. `/` focuses it.
- Below 1024 px the sidebar becomes a slide-over menu.

## 6. Components

| Component | Specification |
|---|---|
| Button | primary (filled), secondary (white, border), quiet, danger, danger-quiet; heights 40 and 34 |
| Badge | pill, 6 px dot + word, six tones |
| Figure tile | icon tile, label, key figure; on the dashboard, the change against the previous period (arrow + words) |
| Attention card | icon, count, what to do; coloured only when the count is above zero; the whole card is a link |
| Table | sticky subtle header, sentence case; row hover; whole row clickable; numbers right; below 768 px rows become stacked blocks |
| Filter bar | search grows; selects with their own chevron; "Clear (n)" when filters are on |
| Selection bar | floats at the bottom while rows are selected |
| Drawer | right side, 560 px, title fixed; for editing |
| Dialog | centred, for confirmations only |
| Toast | `react-hot-toast`, top centre; success closes after 3.5 s, errors after 5.5 s. Admin and buyer actions get theirs from the API layer (`src/lib/notify.js`) |
| Skeleton | grey blocks in the shape of the content |
| Empty state | icon in a soft circle, what is empty, what to do |

## 7. Screens

### 7.1 Dashboard (new)

```
Good morning, Priya                         [7 days | 30 days | 90 days]  [Live | Test]
Needs your attention
[ 4 To pack ] [ 2 Awaiting address ] [ 1 Refund due ] [ 0 Out of stock ] [ 0 Email failed ]
[₹ Revenue ▲12%] [# Paid orders ▲] [≈ Average order] [☺ New accounts]
┌ Revenue by day (bars, tooltip, table view) ─────────┐ ┌ Best sellers (bars) ───┐
└─────────────────────────────────────────────────────┘ └────────────────────────┘
┌ Recent orders ──────────────────────────────────────┐ ┌ Latest reviews ────────┐
```

Revenue = paid orders by payment day (India time), less refunds completed on those orders.
Live and test money are never added together.

### 7.2 Orders

Status tabs with counts → filter bar → table: **cover + item**, order ID and date, buyer with avatar,
total, payment, fulfilment. Row opens the order.

### 7.3 One order

```
← Orders
KID_… [Paid] [Packed]                      [Primary: Mark shipped] [More ▾]
● Paid ──── ● Address ──── ◉ Packed ──── ○ Shipped ──── ○ Delivered
┌ Items (covers, totals) ───────────┐ ┌ Customer ───────────┐
├ Delivery (address card, courier) ─┤ ├ Payment ────────────┤
├ Activity (one timeline: payment,  │ ├ Refund ─────────────┤
│ delivery, admin changes) ─────────┘ └ Private note ───────┘
```

"More" holds cancel, resend email, check with gateway and **delete permanently** (red, last, separated).

### 7.4 Payments

Four money tiles (live; a second row for test only when it exists), status tabs, filter bar, table.

### 7.5 Users and one user

List: avatar + name + email, status, orders, spent, last sign-in.
User page: profile banner with actions; four figure tiles; orders / reviews / devices tabs; account card.

### 7.6 Products and the product form

List: large cover, title and facts, status, price per format, stock, format switches, menu.
Form: three columns: section steps · fields in titled cards with icons · publish checklist with a progress ring.
Empty fields keep a red border that updates while typing (an explicit requirement):
required = red border, soft red ring and the word "Required"; optional = thin light-red border and "Optional".
A switch turns highlighting off.

### 7.7 Reviews

Product list with cover and score → score card with star bars → review cards.

### 7.8 Bundles, Coupons

Table with covers (bundles) or ticket-style codes and a usage bar (coupons). Creating and editing in a drawer.

### 7.9 Settings

Section menu; each setting is a row with its explanation; payment gateways as rows with status badges; fixed save bar.

## 8. States, accessibility, performance

- Lists have loading and empty states. Dashboard, Orders, Users and Products offer "Try again" after an error;
  Payments has a Refresh button. Bundles, Coupons and Reviews show the error only.
- Keyboard: visible focus ring; menus and dialogs close with Escape; rows have a real link inside.
- Status is never colour alone. Charts have a text table.
- No new libraries: charts are small SVG/HTML parts. Admin code and styles load only for admins.
- No sideways page scrolling at 390 px.
