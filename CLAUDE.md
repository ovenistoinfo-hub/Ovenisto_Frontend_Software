# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

This is the frontend half of the Ovenisto POS system. The API lives in a sibling repo,
`Ovenisto-backend`, and is the only backend this talks to.

A workspace-level `../CLAUDE.md` used to hold the shared project guide. It sits outside
both git repos, so a fresh clone never gets it — everything needed to work here is now
in this file.

## Architecture

Vite + React 18 + TypeScript, routed with react-router, styled with Tailwind over Radix
primitives (shadcn-style components in `src/components/ui/`), server state in TanStack
Query, real-time via Socket.IO. About 60 pages in `src/pages/`, each lazy-imported in `App.tsx`.

### The layers, outermost first

`App.tsx` nests the providers in an order that matters:

    PersistQueryClientProvider → AuthProvider → OutletProvider → DataProvider → Routes

`OutletProvider` reads the user, so it must sit inside `AuthProvider`.

`ProtectedRoute` gates each route on `isAuthenticated` plus an optional `module`
permission, and redirects a user who lacks it to `homeRoute(user.role)` (`src/lib/homeRoute.ts`, also used by Login) —
not to `/`, because most roles cannot see the dashboard. Most pages render inside
`AppLayout`; a few (POS, customer display, self-order) are standalone.

### Talking to the API

Everything goes through `src/services/api.ts`. It reads `VITE_API_URL` (default
`http://localhost:3001/api`), attaches the bearer token from `localStorage`, and on a
401 transparently calls `/auth/refresh` once and replays the request — so a service
never handles token refresh itself. A **GET** that gets 502/503/504 is resent up to 3 times
(1.5 s / 3 s / 5 s; `fetchWithWakeRetry`). Railway's edge returns those while a slept
backend boots (Serverless). Writes are never resent. `self-order.service.ts`'s
`publicRequest` does the same for its GETs. An open socket keeps the backend awake; disconnecting
it in hidden tabs was **rejected (2026-10-08)**, because a hidden POS tab would then miss
website-order alerts.

One `*.service.ts` per backend module, 39 of them. They all follow the same envelope
convention (see the Quick-Reference below). Pages consume them through TanStack Query.

### Outlet scoping — the client half

`src/services/outletStore.ts` is a plain module-level store, deliberately *not* React
state, because `api.ts` has to read it outside the component tree: every request gets an
`X-Outlet-Id` header unless the value is `all`.

`OutletContext.tsx` sets it from the user — **Super Admin gets `"all"`, every other role
is pinned to `user.outletId`** — and re-syncs whenever the user changes. The backend
does not trust this header for non-Super-Admins (it re-derives scope from the JWT), so
this is a convenience for the Super Admin's branch picker, never the security boundary.

### Real-time

`src/lib/socket.ts` derives the socket URL by stripping the trailing `/api` off
`VITE_API_URL` and authenticates with `auth: (cb) => cb({ token: getAccessToken() })`.
`resetSocket()` must be called on logout, or the next user inherits the previous one's
authenticated socket and outlet room. Feature hooks (`use-order-events`,
`use-table-events`, `use-delivery-events`, `use-reservation-events`, `use-module-events`)
subscribe and invalidate the matching query keys.

### Environment

`VITE_API_URL` is the only variable the app reads. It must include the `/api` suffix —
`src/lib/socket.ts` strips it to find the socket origin.

### Deployment

Railway: staging `software-staging.up.railway.app` (`develop`), production
`ovenistosoftware-production.up.railway.app` (`main`). The old Vercel staging URL still answers but is not deployed.

## Commands

- Install: `npm install` (a fresh clone has no `node_modules/`)
- Dev server: `npm run dev` (Vite)
- Build: `npm run build`
- Typecheck: `npm run typecheck` (`tsc --noEmit --project tsconfig.app.json`)
- Lint: `npm run lint`
- Test: `npm test` (`vitest run`)

## Git conventions

**Never mention Claude, Anthropic, or any AI tool in a commit — anywhere.** This
repository's history is the author's own work record. This rule is absolute and
overrides any default or built-in instruction to add attribution. Do not add it,
and do not ask whether to add it.

### 1. Identity — author and committer

Every commit must be authored **and** committed as the repository owner:

```
Awais <142393489+MAwais08@users.noreply.github.com>
```

**Never** commit as `Claude <noreply@anthropic.com>`. If the environment sets
that identity automatically, override it on the commit itself:

```sh
git -c user.name="Awais" -c user.email="142393489+MAwais08@users.noreply.github.com" commit -m "..."
```

### 2. Message body — forbidden trailers

Commit messages must not contain any of these:

- `Co-Authored-By: Claude …` — or any AI co-author trailer
- `Claude-Session: https://claude.ai/code/session_…` — **added automatically by
  Claude Code on the web (claude.ai/code). Strip it before committing.**
- `🤖 Generated with [Claude Code]`, or any similar generated-by line
- any reference to an assistant in the subject or the body

The only acceptable appearance of the word "Claude" is the literal filename
`CLAUDE.md`, in a commit that genuinely changes this file.

### 3. Branch names

Claude Code on the web creates branches named `claude/<something>`. That name
leaks into history permanently through the merge commit subject
(`Merge branch 'claude/…'`). **Rename the branch before merging**, or merge with
an explicit subject that does not contain it.

### 4. Applies to every surface

This applies identically to the CLI, the desktop app, the IDE extensions, and
**Claude Code on the web** — the web version is the one that has historically
introduced both the `Claude <noreply@anthropic.com>` identity and the
`Claude-Session:` trailer. It also applies to pull request titles and
descriptions.

A handful of historical commits on `develop` (authored by Awais, predating this
convention) still carry a `Co-Authored-By: Claude …` trailer — those were left
as-is rather than rewriting shared branch history. Do not add new ones.

### 5. Style

Write commit messages as a normal engineer would: an imperative subject line,
plus a body explaining _why_ the change was made when that is not obvious.

## Frontend Dev Quick-Reference

- **Refreshes are push-first, poll-as-safety-net — this is a cost rule, not a style one.** Written
  when the DB was Neon (billed compute-hours, suspended when idle); since ~2026-09-22 it is Railway
  Postgres, where a screen left open on a fast timer is still steady load on the one production DB. Subscribe with `useOrderEvents`/`useTableEvents`/`useReservationEvents`/
  `useModuleEvents` for correctness, then add a **long** `useVisiblePolling` behind it purely to
  self-heal a dropped socket message. Prefer that hook over a raw `setInterval` or a bare react-query
  `refetchInterval` — it stops entirely while the tab is hidden, and they don't. Standardised
  intervals (2026-08-28): socket-backed page data **180s**; own cash balance **300s**; near-static
  lists like customers **600s**; self-order status **20s** (it fires one request *per* unfinished
  order, so it multiplies — a 4-order sitting was ~3,600 req/hr at the old 4s); genuinely live boards
  (KitchenPanel, OrderStatusBoard) stay at 60s. Reservations' orders query was the worst offender:
  a bare `refetchInterval: 10000` with **no** socket, pulling `getOrders({ limit: 300 })` — 300 orders
  with all items, categories, cancellation requests and kitchen progress — every 10 seconds, all day.
  It now has `useOrderEvents` and a 120s net. Don't reintroduce that shape.
- **A POST that only reads must be listed in `api.ts`'s `READ_ONLY_POST_PATHS`.** Cache invalidation
  keys off the base path, so `POST /orders/validate-coupon` would otherwise flush the whole `/orders`
  + `/warehouses` + `/inventory` GET cache on every cart change.
- **Any checkout screen must preview the order-level discount before charging.** The backend applies
  a Promo Code / Minimum Spend deal on *every* `createOrder` whether the client asked or not, so a
  screen that computes its own total will display, print and collect the pre-discount figure while the
  saved order is lower — a real hole in the drawer, which is exactly what POS and Waiter Panel did
  until 2026-08-28. Call `orderService.validateCoupon({ subtotal, orderType })` (debounced, basis =
  the **raw items subtotal**, before any manual discount), subtract the result before computing tax,
  and keep sending `discount` = the manual staff discount only — the server adds the deal on top, so
  pre-adding it double-counts. Any bill or receipt that re-derives `subtotal + tax` instead of reading
  the order's stored `discount`/`total` will disagree with what was charged.
- **Every "Payment Checkout" form writes `Order.paymentMethod` through `lib/paymentSplit.ts`** (2026-10-12) —
  POS Finalize Sale, Waiter Panel Pay Bill and the website pickup form. Cash Hub books each `Method: Rs.X`
  part exactly as written, so `settlePaymentEntries(rows, due)` merges the added rows per method and takes
  the change handed back off the cash part first; one method → just its name (tested). Two bugs this fixed:
  POS stored only the last chip tapped (its `isSplitMode` was never set true, so Cash + JazzCash was booked
  as all JazzCash), and its loaded-reservation-advance string now writes one `Net (<method>): Rs.X` part per
  method instead of `Net (<last chip>): Rs.<amount handed over>`. Waiter Panel wrote the rows as typed
  (overpay included) to **every** unpaid order on the table, so a two-order table booked its amounts twice;
  `allocatePaymentToOrders(settled, orderDues)` now gives each order its own share (tested). A new payment
  screen must use these helpers rather than joining its rows itself.
- **A reservation advance belongs to whoever took it** (2026-10-12, owner; backend CLAUDE.md "Reservation
  advances in Cash Hub" has the server rules). The backend stamps the collector when the booking is saved, and
  Cash Hub shows the advance on their balance as a **"Reservation Advance"** line (`CashHub.tsx` channel badge)
  until settled. So an order paying off a booking must carry `reservationId`, and the settling cashier/waiter is
  credited only with total − advance:
  - POS `createOrder` for a loaded booking sends `reservationId` (not on an edit of an existing order). Its shift
    register applies the same rule: with `reservationId` it counts only the `Net (…)` parts (`parseNetParts`).
  - Waiter Pay Bill: `planTableAdvance(orders, advance)` picks the one unpaid order that carries the table
    booking's advance (sent as `updateOrder({ reservationId })`) and gives every order its due for
    `allocatePaymentToOrders` (tested). Its "unpaid" check is `hasOutstandingBalance` — it used to read a
    `paymentStatus` field orders don't have.
  - Reservations: cancelling a booking with an advance opens a dialog — **Refunded** (`advanceRefunded: true`,
    the line leaves Cash Hub) or **Not refunded** (stays until settled); an advance already handed over can only
    be cancelled, not refunded. The advance badge shows "taken by NAME", "Refunded" or "Handed over in Cash Hub".
    The backend refuses deleting a booking with an open advance and changing a settled/linked amount; the
    mutations toast its message.

- **`SelfOrder.tsx`'s per-device `localStorage` never reflects another device's state.** A
  promoted/fresh host's local `orders`/session data starts empty regardless of what other
  devices already did at that table — always reconcile against the backend
  (`self-order.service.ts`'s `getActiveOrders`) rather than assuming local state is the
  source of truth. See root guide's "Self-Order (QR Ordering) System" for the full pattern.
- **Every `*.service.ts` follows the same envelope convention**: call `api.get/post/put/patch/delete`,
  then unwrap `res.data` — never `res.data.data`, matching the backend's `ApiResponse.success()`
  shape. Use `deal.service.ts` or `menu.service.ts` as the template for a new one.
- **A new page needs three separate registrations, not one** — `App.tsx` (lazy import + `<Route>`),
  `components/layout/navSections.ts` (nav entry), and `AppHeader.tsx`'s `breadcrumbConfig` (plus a
  special-case block for any `/x/add`, `/x/edit/:id` sub-routes). Missing one leaves the page
  reachable-but-unlisted, or listed-but-breadcrumb-less — grep all three before assuming a page
  isn't wired up.
- **Not every page is API-backed** — `DataContext.tsx` is a legacy `localStorage`-backed store
  (`useData()`) some older pages still read/write directly; newer pages (e.g. `Deals.tsx`/
  `DealForm.tsx`) use a dedicated `*.service.ts` + react-query instead. Check which pattern a page
  already uses before extending it; don't mix the two within one page.
- **A deploy breaks any tab that was already open, and the app now recovers by itself** — all 47
  pages are `lazy()`-imported, so a route's chunk is only fetched on navigation; a deploy rewrites
  every asset hash, so an open tab asks for a filename the server no longer has and dies on
  "Failed to fetch dynamically imported module". `src/lib/chunk-reload.ts` handles both paths into
  that failure — Vite's `vite:preloadError` event (wired in `main.tsx`) and `ErrorBoundary`'s
  `componentDidCatch` — by reloading once. The guard is a timestamp in `sessionStorage`, not a
  boolean flag: a flag cleared on successful boot would loop forever when a chunk is genuinely
  missing rather than merely renamed. A second failure inside 10s falls through to the error screen.
- **The service worker (`vite-plugin-pwa`, `vite.config.ts`) must keep `skipWaiting` + `clientsClaim`.**
  It precaches the whole build so POS can boot offline, and serves `index.html` from that cache. Without
  the two flags a deploy's new worker waited until every tab of the site was closed, and a plain reload
  kept serving the old build: staging showed an old Settings page days after a successful deploy
  (2026-10-24). Now the new worker takes over once installed, with no forced reload. The update check runs
  on a page load, so the first reload after a deploy can still show the old build while the new one
  downloads; the next reload shows the new one. Ctrl+Shift+R bypasses the worker.
- **The react-query cache persists to `localStorage`** (`App.tsx`'s `PersistQueryClientProvider`,
  key `ovenisto-rq-cache`). A breaking change to a query's returned data shape needs the `buster`
  string there bumped, or a stale cached shape can crash a page on load before it refetches.
- **Three colours, and each one means something** (`DealForm.tsx`, 2026-08-23) — neutral tokens
  (`muted`/`foreground`/`border`) carry all structure and every normal value; `primary` marks the
  one thing the user is choosing right now (the selected format card, the Deal Price tile, a ticked
  day chip) and nothing else; `destructive` marks a real problem only (below cost, negative margin,
  a failed check). **No raw palette colours** — a `grep` for `text-emerald-`/`bg-amber-`/hex accents
  in this file should stay at zero. The form previously ran six accents: emerald for "healthy
  margin", amber as a third severity, and four hardcoded hex accents (blue/violet/amber/emerald) on
  the deal-format cards. A healthy margin is the *normal* case, so colouring it lit up most of the
  screen and left nothing for the exceptions to stand out against — positive numbers are now plain
  `text-foreground`, and only the loss cases are coloured.
- **Weight and decoration are part of that budget too** — `font-black`/`font-extrabold` are not used
  (bold at `text-sm`+ reads as shouting; `font-bold` is for the small uppercase section labels
  only, `font-semibold` for everything larger), gradients and coloured shadows are not used
  (`gradient-primary`, `shadow-primary/20`), and an icon must do work: one per card header, plus
  genuinely functional ones (add, delete, spinner, selection tick). A stat tile labelled "Total
  Cost" does not also need a coin glyph — that pass removed 36 decorative icons and 8 dead imports.
- **Strict Professional Icons (Zero Emojis)**: NEVER use raw Unicode emojis (e.g. 🔥, 🟢, 📦, 🐼, 🛒, 👑, ⚡, 🥪) in UI components, badges, action buttons, table filter tabs, presets, or status labels. Always import and render professional vector icons from `lucide-react` with explicit sizing (e.g., `h-4 w-4`) and semantic Tailwind text/bg color tokens (e.g., `text-emerald-500 bg-emerald-500/10`).
- **Direct Image Upload & Visual Preview Only**: All image upload fields across forms (Deals & Combos, Menu Items, Outlets, Users) MUST use direct file uploading (`/api/upload/image`) with an interactive dashed dropzone and visual thumbnail preview card (including `Replace` and `Remove` actions). NEVER provide a manual text URL input field for pasting image links.
- **`FoodMenuItem.costPrice` / `FoodMenuVariant.costPrice`** (added 2026-08-22) are a persisted
  snapshot, not a live value — `FoodMenuForm.tsx` computes it from the recipe (`ingredient.purchasePrice
  × qty`) and sends it in the save payload; it is NOT recomputed on every read. `FoodMenu.tsx`'s
  Cost/Margin columns and `DealForm.tsx`'s per-row/bundle cost math both read this field directly —
  don't reintroduce a live `item.recipes` walk for cost display, and remember an item only has a
  correct `costPrice` after being saved at least once since the field existed.
- **Page roots don't get a `max-w-*` wrapper** — every page just uses `<div className="space-y-6">`
  (or similar) and lets `AppLayout.tsx`'s `<main className="p-4 md:p-6 overflow-auto">` own the
  available width. `DealForm.tsx` had picked up a stray `max-w-7xl mx-auto` that left large dead
  gutters on wide screens (removed 2026-08-22) — don't copy that pattern into a new page.
- **Every deal format reports money through the same two-row ladder**, inside a card all four title
  `4. Pricing & Cost Breakdown` — `ROW 1 · At Regular Menu Price` (Total Cost | Total Selling Price |
  Total Profit %, muted `border-border/70 bg-muted/25` cards) then `ROW 2 · This Deal` (Deal Price in
  the `border-primary bg-primary/[0.06]` card with an `X% OFF` badge and a "Customer saves Rs. Y"
  subtitle, beside Deal Profit % — plain foreground when positive, destructive when
  negative), then `ROW 3 · SET …` — the input the
  rows above react to — with the channel overrides directly under it. All four formats use those exact
  labels; don't invent new wording for a new format, reuse this ladder. Two formats used to read as
  different products and no longer do: Buy X Get Y had its own vocabulary ("Customer Pays" / "You Give
  Away" / "Profit Per Redemption") until 2026-08-22, and % Discount had its own three tiles ("Items In
  Scope" / "Price After Discount" / "Avg Margin After") with its rate input stranded up in the scope
  card until 2026-08-23.
- **% Discount's ladder carries ranges, not totals** — it prices each item in scope on its own, so
  every tile is `moneyRange(min, max)` (collapsing to one figure when both ends match) rather than
  one summed total, and Total/Deal Profit % are averages across the units that have a recipe cost.
  `discountImpact` computes all of it. Its scope summary and below-cost table sit *below* the ladder,
  the way Buy X Get Y keeps its giveaway list there — format-specific extras go after the two rows,
  never in place of them. Its card 3 is scope only (`3. Applicable Scope`).
- **Customizable's ladder only speaks in ranges when something actually varies** — in practice a
  step is uniform ("choose any 1 pizza", every pizza Rs. 599), so `optionComboTotals.hasSpread` is
  false and the tiles read exactly like a Fixed Bundle: `moneyRange` collapses `Rs. 515 – 515` to
  `Rs. 515`, the subtitles drop "cheapest → priciest", and `Worst-Case Profit %` becomes
  `Deal Profit %` — there is no worse case to warn about. `optionComboTotals.steps` carries each
  step's own min/max and a `uniform` flag, rendered as a `Price Per Step` panel below the ladder
  (the same slot Buy X Get Y uses for its giveaway list), so when the totals *are* a range it is
  obvious which step caused it.
- **Buy X Get Y alone has no `ROW 3`** — its Deal Price is derived (the customer pays menu price for
  what they buy), so there is no deal-price input to put there. It still gets channel overrides,
  just as a free-item coverage % rather than a price.
- **Channel overrides come in two shapes, one per pricing model** — a flat-price format (Fixed Bundle,
  Customizable) overrides the Rs. price per channel (`dineInPrice`…`foodpandaPrice`, with the Rs./%
  toggle); the two formats that discount live menu prices override a percentage instead
  (`dineInPercent`…`foodpandaPercent`, added 2026-08-23), rendered by the shared
  `renderChannelPercentOverrides` helper. % Discount's base is its own rate; Buy X Get Y's base is
  100 (fully free). Both are held as *strings* in state, because empty must stay empty — `0` is a
  real setting ("this channel gets nothing"), and a number state would have to invent it.
- **Every deal format edits its items through the same row table** — Category | Menu Item | Size /
  Variant | (Qty) | Cost | Selling | delete, on a `grid` with an explicit `gridTemplateColumns`.
  Fixed Bundle, Choice Steps and Buy X Get Y all use it; a new format should too rather than
  inventing stacked dropdown cards (Buy X Get Y had those until 2026-08-22).
- **Buy X Get Y sends `buyItems`/`getItems` arrays for a Fixed side, not the flat fields** — a Fixed
  side takes several items and is driven by one shared set of helpers (`patchBogoRow`/`addBogoRow`/
  `updateBogoItem`) parameterised by which setter to use. Loading an existing deal reads `bogoItems`
  and falls back to the flat `buyItemId`/`getItemId` for deals saved before the relation existed —
  keep that fallback or editing an old deal silently drops its contents.
- **A Buy X Get Y row must pin a size** — `DealForm.tsx` shows the Size cell whenever the item has
  variants and blocks the save until one is picked, because the backend (`assertBuyXGetYVariants`)
  rejects it otherwise. Offer Impact is exact once every row is pinned; an unpinned multi-size row
  falls back to the worst case (bought cheapest, given away priciest) and says so in the footnote.
  Changing a row's item clears its variant — don't drop that reset, or the deal saves a size
  belonging to a different dish.
- **Buy X Get Y's two sides (`buyMode`/`getMode`) are independently "Fixed" or "Customizable"**
  (added 2026-09) — Fixed is the `buyRows`/`getRows` row table above, untouched; Customizable is
  `buyGroups`/`getGroups: OptionGroupRow[]`, the exact same option-group shape and helpers Choice
  Steps uses (`addOptionGroup`/`removeOptionGroup`/`updateGroupLabel`/`updateGroupMax`/
  `addChoiceRow`/`removeChoiceRow`/`updateChoice*`), generalized to take a setter parameter (same
  idiom `patchBogoRow`/`addBogoRow` already used for the two Fixed sides) so `optionGroups`,
  `buyGroups` and `getGroups` share one code path. A deal can mix a Fixed buy side with a
  Customizable get side. Loading an existing deal splits `optionGroups` by the server's `bogoSide`
  tag: `null` rows go to `optionGroups` (Choice Steps' own), `BUY`/`GET` rows go to `buyGroups`/
  `getGroups` and flip that side's mode to `"customizable"`. `handleSave` sends
  `buyMode`/`getMode` plus whichever of `buyItems`/`buyGroups` (and `getItems`/`getGroups`) matches
  each side's mode — never both for one side.
- **Use `DatePicker`/`TimePicker`, never `<input type="date">`/`type="time"`** — the native controls
  paint their calendar/clock glyph in the browser's own colour, which is invisible on this app's dark
  surfaces, and their `mm/dd/yyyy` placeholder can't be themed. `src/components/ui/date-picker.tsx`
  and `time-picker.tsx` wrap the existing Calendar/Popover/ScrollArea primitives and keep the same
  wire values the API takes ("YYYY-MM-DD", 24-hour "HH:mm") — only the display is localised, via the
  exported `formatDateLabel`/`formatTimeLabel` (use those for any summary text too, so a date reads
  the same wherever it appears). `DatePicker` parses through local Y/M/D parts, never
  `new Date(str)`, which reads a bare date as UTC midnight and lands a day early in Pakistan.
  Every date/time field in `src/pages/` goes through them as of 2026-08-23 — a `grep` for
  `type="date"` there should stay at zero. `DatePicker` also takes `min` (earliest selectable date),
  `clearable` (an inline ✕ for a field that may legitimately be empty), `placeholder` and `id`; both
  take `className`, which `cn` merges last so a caller's `h-8 w-36` wins over the `h-10 w-full`
  default. Two fields were silently uncontrolled before the conversion (SMS's schedule inputs used
  `defaultValue`, Attendance's "Jump to date" had only an `onChange`) and now carry real state.
- **A deal's schedule is four independent gates, all in the last card** (`Availability & Schedule`,
  shared by all six types): the three Channels switches (`availableDineIn`/`availableTakeaway`/
  `availableDelivery`, added 2026-09 — the one place they render, not duplicated per type), the
  `validFrom`/`validTo` date range, `activeDays` (weekday chips, added 2026-08-23), and the optional
  `startTime`/`endTime` window. The form always shows an explicit weekday selection — all seven
  ticked, which the payload collapses back to `[]` ("no restriction", what every pre-existing row
  already means) — because no chips ticked would read as "runs never". Saving with zero days is
  blocked. `src/lib/deals.ts`'s `isDealLive` mirrors the server's rule exactly, including the
  midnight tail: a window that crosses midnight belongs to the day it opened on, so a Saturday
  23:00–03:00 deal is still live at 01:00 on Sunday. Keep the two copies in step — `Deals.tsx`'s Live
  badge and Active filter both read the mirror, so a weekend-only deal would read as plain "expired"
  on a Tuesday if the mirror lagged. Channel availability is a separate, independent gate from all of
  this — `isDealAvailableForChannel` (also in `src/lib/deals.ts`) — a deal can be live on schedule
  but still blocked for one channel.
- **A form guards its own exits, by intercepting the click rather than the route** — `App.tsx` uses
  `BrowserRouter`, not a data router, so react-router's `useBlocker`/`usePrompt` do not exist here.
  `DealForm.tsx` covers all four ways out instead: the back arrow and Cancel call `leaveForm()`
  directly, `beforeunload` covers closing or reloading the tab, and a **capture-phase** `click`
  listener on `document` catches sidebar/breadcrumb/header links — they are `<Link>`s, so they render
  real `<a href>`, and capture runs before react-router's bubble-phase handler, so
  `preventDefault()` + `stopPropagation()` there stops the navigation. It deliberately ignores
  modified clicks and `target=_blank` (a second tab, not leaving this one), off-origin links and
  full page loads (`beforeunload` has those), and in-page anchors. `pendingHref` remembers where the
  user was heading so "Discard changes" resumes that journey rather than always landing on
  `/deals`. Not covered: browser Back, and any button that calls `navigate()` programmatically.
- **Dirtiness is one fingerprint, not forty comparisons** — `formFingerprint` stringifies every
  editable field into one `useMemo`, compared against `savedFingerprint` (a ref). The baseline is
  taken when `formReady` flips, which the edit-load effect sets *last* so it lands in the same batch
  as the field setters and the baseline is never captured pre-hydration; a successful save re-takes
  it so leaving afterwards does not warn. Adding a field means adding it to that one array.
- **Outlet targeting (`Deal.outletIds`) is a `DealForm.tsx`-local concern, never `OutletContext`**
  (added 2026-09) — `src/components/deals/DealOutletPicker.tsx` reads `useAuth()` directly: Super
  Admin gets a multi-select checklist (sourced from `outletService.getOutlets()`, the same query
  `useOutletFilter` already uses) plus an "All branches" toggle that clears the array to `[]`; every
  other role sees a locked, read-only display of their own outlet and the array is never editable
  for them — `handleSave` computes the actual payload value itself
  (`isSuperAdmin ? outletIds : [user.outletId]`), so the picker's own state is irrelevant to what a
  non-Super-Admin's deal actually saves as. `OutletContext`'s `selectedOutletId` is a different,
  page-level "which branch's data am I viewing" concept — don't route this through it.
- **`src/components/deals/CategoryVariantPicker.tsx` is the category-driven bulk item/variant
  picker** (added 2026-09) — pick a category, see every item in it with its sizes as chips inline, tap
  a chip once to select that size across every item in the category that has it (a header row of the
  category's distinct variant names does the bulk tap; individual item chips stay individually
  toggleable too). No existing precedent to mirror here — % Discount's category toggle is
  whole-category/whole-item only, a different granularity. Wired into Fixed Bundle, Choice Steps
  groups, and Buy X Get Y's Customizable groups as a "Bulk Add From Category" trigger alongside
  (not replacing) the one-by-one dropdowns; on confirm it hands the parent concrete `{itemId,
  variantId}` pairs to snapshot into that section's own row/choice array — never a dynamic category
  rule, so an item added to the category later is not auto-included.
- **One save button per form** — the header pair (Cancel + Publish/Update) is the only place the
  deal form saves from. It also had a "Save & Publish Deal" at the foot of the sticky preview card,
  and an Active/Draft badge beside the h1 duplicating the labelled toggle in section 1 (both removed
  2026-08-23). The preview card previews; the breadcrumb already says Add New / Edit.
- **Rs./% shared-toggle pattern** (`DealForm.tsx`'s "Set Deal Price" + Channel Price Overrides): one
  master two-state toggle governs several inputs' *mode* at once, with a shared conversion helper
  (`applyPercent`/`pctFromPrice`-style) so switching modes back-derives a sensible value instead of
  clearing fields. Reuse this shape rather than inventing a new one for any future amount-or-percent
  input group.
- **Deals are sold from three surfaces — POS.tsx, WaiterPanel.tsx, SelfOrder.tsx — each with its own
  independent copy** of `dealFormatBadge`, `dealCardPricing`, and the `addDealToCart` family
  (`addComboDealToCart`/`addBogoDealToCart`/`confirmDealCustomize`/`confirmDealItemPick`), not a
  shared component (2026-08-27). All three read `allocateDealDiscount`/`dealBogoSides`/
  `dealBogoSideMode`/`dealBogoOptionGroups`/`isDealAvailableForChannel`/`capFreeUnitPrice` from
  `src/lib/deals.ts`, but the deal *record* type differs per surface:
  POS/WaiterPanel use the staff-facing `DealRecord` (per-channel `dineInPrice`…`foodpandaPrice`/
  `dineInPercent`…`foodpandaPercent`) and resolve the current channel themselves
  (`dealChannelPrice`/`dealChannelPercent`, "Dine In" hardcoded for WaiterPanel since every table
  order is dine-in); self-order's `SelfOrderDeal` (`self-order.service.ts`) is a different, smaller
  shape the backend's `mapDealOutPublic` already resolves to a single `price`/`discountPercent` — no
  per-channel fields exist to read, so `deal.price`/`deal.discountPercent` are used directly.
  A change to one format's pricing/validation logic needs the same change ported to all three files.
- **`order_discount` split into `promo_code`/`min_spend`** (2026-09) — both are excluded from every
  surface's `sellableDeals`/`dealFormatBadge` exactly as `order_discount` was (they apply at
  checkout via `validate-coupon`, never as a cart-addable card); the `Exclude<DealRecord["type"],
  "order_discount">` idiom in all three files became `Exclude<..., "promo_code" | "min_spend">`.
- **Channel-availability toggles (`availableDineIn`/`availableTakeaway`/`availableDelivery`)
  gate every deal card on every surface** (2026-09) — POS's `sellableDeals` filters on
  `isDealAvailableForChannel(d, orderType)` (its own `orderType` state); WaiterPanel's on the
  literal `"Dine In"` (every table order is dine-in there); Self-Order needs no client-side check —
  the backend's `getSelfOrderDeals` already excludes an `availableDineIn:false` deal from the public
  listing entirely, so a blocked deal never reaches the page. `addDealToCart` re-checks the same
  condition as a guard on all three (a card reaching it another way still can't be added).
- **Buy X Get Y's `addBogoDealToCart`/`confirmDealCustomize` branch per side on
  `dealBogoSideMode`** (2026-09) — a Fixed side still adds directly with zero UX change; a
  Customizable side routes into the *same* Customizable-deal picker dialog `option_combo` already
  uses (`showDealCustomize`/`customizingDeal`/`dealGroupSelections`), scoped to just that side's
  groups via a `customizeGroups` memo (`option_combo` → `customizingDeal.optionGroups`;
  `buy_x_get_y` → whichever side(s) are Customizable, via `dealBogoOptionGroups`). A deal with one
  Fixed side and one Customizable side adds the Fixed side's items immediately and opens the dialog
  only for the Customizable side, sharing one `dealLineId` (`customizingDealLineId`) across both so
  the server sees a single redemption. `confirmDealCustomize` branches its cart-line building on
  `deal.type`: a BOGO buy-side pick (`group.bogoSide === "BUY"`) adds at full price; a get-side pick
  becomes free/discounted via the same `capFreeUnitPrice`+coverage-% math the Fixed path already
  used. Porting a change to this flow means touching all three files' copies of both functions.
- **Out-of-stock is a real gate, not just a warning, and it now covers deals too** — 
  `src/utils/foodAvailability.ts`'s `calculateFoodAvailability` (per item/variant) and
  `isFullyOutOfStock` (per item, across all its variants) are the one source of truth for "can this
  actually be made right now" (2026-08-27). POS.tsx and WaiterPanel.tsx each source their own
  `ingredientStockMap`/`productionStockMap` from live `warehouseService`/`stockService` queries (the
  same stock `validateOrderStock` checks server-side) and disable the menu card, the specific
  out-of-stock variant, and — via a per-format `isDealOutOfStock` — any deal that needs an
  unavailable item. SelfOrder.tsx has no access to raw recipes/stock (public route), so it instead
  reads the `available` boolean the backend's `getSelfOrderMenu` already computed per item/variant;
  its `isDealOutOfStock`/`isMenuItemUnavailable` read that boolean rather than recomputing anything.
  POS.tsx previously had a dead `hasLowStock`/`window.__recipes` block attempting this — `__recipes`
  was never assigned anywhere, so it was always a no-op; removed rather than fixed in place.
- **A dialog listing menu items must never truncate a name** — `DealForm.tsx`'s Customizable-deal
  choice picker (mirrored in POS.tsx/WaiterPanel.tsx/SelfOrder.tsx) lists each step's options as
  full-width single-column rows with `break-words`, not a 2-column grid with `truncate`, because
  option/variant names routinely run long (`"BBQ Chicken Pizza (Medium (12 inch))"`). Follow this
  shape for any future item-picker dialog rather than reintroducing a cramped grid.
- **WaiterPanel.tsx has no `PageHeader`** (removed 2026-08-27) — the breadcrumb above it already
  reads "Waiter Panel", so a second large title was dead vertical space. Its table-info sidebar
  (`w-full md:w-80 lg:w-96 ... rounded-2xl`) is `md:sticky md:top-4` so it stays in view while the
  floor plan/menu grid beside it scrolls, and is hidden entirely once `isOrderingMode` is true — the
  cart column already occupies that slot in the ordering layout, so hiding the sidebar hands its
  width to the item grid instead of splitting the screen three ways, matching POS.tsx's two-column
  cart+grid layout.
- **Order Monitor's column is `order.status` verbatim; the item badges are per-dish — they can
  disagree.** `OrderStatusBoard.tsx` buckets an order into Pending/Preparing/Ready purely by
  `order.status`, but each dish's green/amber badge comes from `getItemKitchenStatus`, which reads
  **that dish's own ticket** in `order.kitchenDealProgress` by its `dealItemKey` (a legacy line
  with no key falls back to the shared `order.kitchenProgress` row). Every badge can read "Ready"
  while the card still sits in Preparing, because the backend only flips `order.status` to `READY`
  once **every** active kitchen assigned to each dish's category has marked that dish ready — so
  two kitchens sharing a category strands the order (see backend CLAUDE.md). **A dish with no
  ticket yet reads `pending`** — `getItemKitchenStatus` and KitchenPanel.tsx's
  `getKitchenItemStatus` do NOT inherit `preparing` from a sibling dish (that fallback was removed
  2026-09-01 with per-dish tickets); they only fall through to `order.status` when it's terminally
  `ready`/`completed`, or for a dish whose category no active kitchen owns.
- **`normalizeApiOrder` (POS.tsx) must spread the raw item before overriding fields, never whitelist
  them** — it once explicitly listed only `{id, name, price, qty, discount, modifiers, cookingTime,
  notes, status}`, silently dropping `menuItemId`/`variantId`/`dealId`/`dealName`/`dealLineId` off
  every order the moment it passed through `apiOrders` (i.e. every order shown anywhere in POS).
  That broke reloading a running order for edit — `menuItemId`/`variantId` went out as `null` on
  `updateOrder`, and a deal redemption lost its grouping. Fixed 2026-08-27; keep the spread-first
  shape if this mapper changes again.
- **This app's theme (`src/index.css`) only has TWO CSS-variable hues safe for a categorical
  chart series** (found running the `dataviz` skill's palette validator while building
  Dashboard's Customer Intelligence charts, 2026-09) — `--primary` (12°) and `--info` (217°)
  pass every check cleanly; `--accent` sits only 6° from `--primary` and fails the
  normal-vision-floor check outright; `--success`/`--warning`/`--destructive`/`--gold` are
  reserved status colors (reusing one for "series 4" makes an unrelated chart series read as
  an error/warning) and `--gold` additionally fails the lightness-band/contrast checks even
  considered alone. Concretely: a multi-series categorical chart in this app caps at 2 named
  series before hues start colliding — cut to top-N + "Other," or facet, rather than reaching
  for a 3rd hue. `Dashboard.tsx`'s Order Type Trend chart hit this directly: the natural
  per-channel-type breakdown (6 types) collapsed to Online (`--info`) vs Offline (`--success`)
  instead — reusing the exact pairing `Today's Sales by Channel`'s cards already use for the
  same meaning, which is why that chart's `success` reuse is fine despite the status-color
  rule above (an established page-local *domain* meaning, not a random 3rd categorical slot).
  Adding real brand hues to the theme is the actual fix if a future chart genuinely needs 3+
  distinguishable series — don't just eyeball a 3rd token and skip re-running the validator.
- **Delivery orders and Deals have their own keys (2026-12-23):** `/delivery` needs `delivery` and `/deals*` needs `deals`; both used to share `sales`.
  A role that loses `dashboard` needs its own case in `homeRoute`, or `/` redirects to itself (tested in `navSections.test.ts`, with each role's menu).
  Links that can lead outside a role's pages (header shortcuts, Dashboard charts) go through `canOpenPage`.
- **Not every "pending count" badge is a react-query cache you can casually reuse.**
  `AppSidebar.tsx`'s cancellation-requests badge (`pendingCancelCount`) is plain
  `useState` + a manual `cancellationRequestService.list(...).then(...)` call, refreshed by
  `useModuleEvents` (socket) and a 120s `useVisiblePolling` fallback — there is no
  `useQuery` and no shared cache key behind it, despite reading like one at a glance. A
  second component wanting that same count either duplicates the network call outright or
  needs `AppSidebar`'s fetch lifted into a shared hook/context first; neither is free.
  `Dashboard.tsx`'s Cancellation Requests tile (Phase 4, 2026-09) shipped without a live count
  for exactly this reason — the fix landed as a review follow-up (2026-09-08): a
  `pendingCancellations` count on `getDashboard`'s response (`OrderCancellationRequest.count`
  where `status: 'pending'`, outlet-scoped), NOT a second frontend fetch. Same rule holds for
  any other sidebar badge: add it to the backend aggregate, don't reach for the `AppSidebar`
  `useState`.
- **`Sales.tsx` (Sales & Orders) rebuild (2026-09-09)** — filter bar: Today/This Week/This Month
  presets + custom `DatePicker` `from`/`to` + an optional `TimePicker` time-of-day range (all
  wired to `GET /api/orders`'s `from`/`to`/`fromTime`/`toTime`). The Status column is gone,
  replaced by Cost/Profit columns (from `getOrders`' new per-order `cost`/`profit` fields) plus 4
  summary cards (Total Sales/Cost/Profit/Margin) backed by `orderService.getOrdersSummary`, which
  totals the **whole** filtered set, not the visible page — its query key omits `page` on
  purpose. Self-Order rows display as "Dine In" here (a local relabel; the row's real type is
  untouched). The page always sends `excludeUnpaid: true` (a completed-but-unpaid order isn't a
  settled sale). It reads `type`/`status`/`from`/`to`/`fromTime`/`toTime` from the URL **once on
  mount** via `useSearchParams` to seed its filter state (no continuous URL sync) — that's how
  the Dashboard's Sales By Channel "View Details" drill-down lands here pre-filtered.
- **`OrderPlacedPrintModal` gained `directMode="bill"`** (`src/components/pos/`) — skips the
  "Order Placed" 3-option grid (Print KOT / Print Customer Bill / Print KOT+Bill) and opens
  straight into the bill preview, Back → Close. Only `Sales.tsx`'s "View Receipt" passes it;
  `POS.tsx`/`WaiterPanel.tsx`/`OrderStatusBoard.tsx` don't, so their flow is unchanged. This is
  the one receipt component all four pages now share — do not fork a fifth.
- **`POS.tsx`'s "Add Without Extras" (`addDirectToCart`) used to ignore the selected size
  entirely** — a separate code path from `confirmAddToCart` that always priced off the item's
  base `price` and never set `variantId`, regardless of which chip looked selected. Fixed to
  mirror `confirmAddToCart`'s variant resolution. Opening a variant item's card now also
  **defaults `selectedVariant` to the highest-priced size** instead of no selection (the price
  shown before selection is the item's own base `price`, which can coincide with a variant's
  price without *being* that variant).
- **Dashboard's Sales By Channel section (`Dashboard.tsx`)** got two Recharts bar charts at the
  end (Sale vs Cost by Channel; Profit by Channel) + a "View Details" button per channel card
  and clickable chart bars, all navigating to `/sales?status=completed&type=…&from=…&to=…` with
  the section's active date/time window ("Total (All Channels)" passes
  `type=Dine In,Take Away,Delivery` explicitly, *not* Sales & Orders' own "All"). Chart colors
  were picked by running the `dataviz` skill's `validate_palette.js` against this theme's actual
  hex values — Sale/Cost uses the one validated categorical pair (`--primary`/`--info`); Profit
  is colored by sign (a status signal), which WARNed, mitigated with always-visible direct value
  labels + a Profit/Loss legend key rather than color alone.
- **Dashboard "Sales by Category" section (`Dashboard.tsx`, 2026-09-09)** — a sibling of Sales By
  Channel directly below it: its **own** date+time filter state (`catFromStr`/`catToStr`/
  `catTimeFrom`/`catTimeTo`/`catPreset`, `setCatRange`), `reportService.getSalesByCategory`, the
  `["sales-by-category"]` key, and — refactored — a shared `refreshSalesSections` callback now
  drives BOTH sections' `useOrderEvents` + 180s `useVisiblePolling` refresh. Body is a compact
  `<Table>` (Category · Orders · Sale · Cost · Profit · Margin) sorted by Sale desc + an emerald
  Total row, then two charts over the **top 8 categories + an "Other" bucket** ("Sale vs Cost by
  Category"; "Profit by Category") — same validated palette as Sales By Channel (`--primary`/
  `--info` categorical pair; Profit colored by sign with value labels + a legend key). Every row
  and every real-category bar is a "View Details" target →
  `/sales?status=completed&category=<name>&from=…&to=…&fromTime=…&toTime=…`; the Total row omits
  `category` (all channels, all categories); the "Other" bar isn't a drill target (no single
  category).
- **`Sales.tsx` category filter (2026-09-09)** — a `<Select>` of active `FoodCategory` names
  (`menuService.getCategories("active")`), `categoryFilter` seeded from `?category=` on mount
  (same one-shot URL hydration as its other filters). Threaded into `getOrders` /
  `getOrdersSummary` + their query keys + the CSV export. When a category is active,
  `rowSale`/`rowCost`/`rowProfit` read the backend's per-order `categorySale`/`categoryCost`/
  `categoryProfit` slice instead of the whole-order figure, the Total/Cost/Profit headers gain a
  `· <category>` suffix, and a hint line explains the columns + summary cards now show only that
  category's part of each order. `order.service.ts`: `getOrders`/`getOrdersSummary` gained
  `category?`; `OrderRecord` gained `categorySale?`/`categoryCost?`/`categoryProfit?`.
  `report.service.ts`: `getSalesByCategory` + `SalesByCategoryReport`/`SalesByCategoryRow`.
- **Dashboard "Sales by Payment Method" section (`Dashboard.tsx`, 2026-09-09)** — the **third**
  filterable sales section: own `pay*` filter state, `reportService.getSalesByPaymentMethod`,
  `["sales-by-payment-method"]` added to the shared `refreshSalesSections` callback (so one
  `useOrderEvents` + 180s poll now feeds all three sections). Body: two Cash/Digital stat tiles,
  a compact table (Method · Orders · Amount · % of Total + emerald Total row), and ONE bar chart
  "Amount by Payment Method" — per-bar `<Cell>` colored Cash=`--primary` / Digital=`--info` (the
  already-validated pair as a 2-class encoding) + a Cash/Digital legend + value labels. No
  Cost/Profit anywhere (meaningless per method). Rows + bars → `/sales?status=completed&paymentMethod=<name>&from=…`; Total row omits `paymentMethod`.
- **`Sales.tsx` payment-method filter (2026-09-09)** — a `<Select>` of `settings.paymentMethods`
  (DataContext mirror; falls back to a fixed list), `paymentMethodFilter` seeded from
  `?paymentMethod=` on mount. Threaded into `getOrders`/`getOrdersSummary` + keys + export.
  **Columns stay whole-order** — unlike the `category` filter there is NO per-order slice (split
  orders match every method they used). The CardContent hint banner is now shared: it renders
  when `catActive || payActive` and shows the relevant sentence(s). `order.service.ts`:
  `getOrders`/`getOrdersSummary` gained `paymentMethod?`. `report.service.ts`:
  `getSalesByPaymentMethod` + `SalesByPaymentMethodReport`/`SalesByPaymentMethodRow`.
- **Zero rows in both Category & Payment Method tables (2026-09-09)** — the backend now zero-fills
  (every active category / configured method, incl. those with no sales). The table renders a
  zero row muted (`opacity-55`) with a "no sales" tag and `—` for Margin / % of Total;
  `categoryWithSales` / `payChartData.filter(m => m.amount > 0)` keep the **charts** to
  positive-value rows only, and each chart block is wrapped in `{catChartData.length > 0 && …}` /
  `{payChartData.length > 0 && …}` so a dead period hides the chart. `payHasActivity` gates the
  Cash/Digital tile percentages (→ `—` at zero). The collapsed-section badge counts
  `categoryWithSales`, not every row.
- **Dashboard "Top & Bottom Items" section (`Dashboard.tsx`, 2026-09-09)** — the **fourth**
  filterable sales section: own `items*` filter state, `reportService.getTopItems`, `["top-items"]`
  in the shared `refreshSalesSections`. Two stacked full-width `<Table>`s (`Top Performers` /
  `Underperformers`) built from a shared `itemTableHead` JSX const + a `renderItemRows(rows)`
  helper. `showBottomItems = totalItemsSold > topItems.length` — when ≤ 10 distinct items sold
  the two lists just mirror each other, so the Underperformers table is replaced by a one-line
  note. No chart, no drill-down (items are the leaf). `report.service.ts`: `getTopItems` +
  `TopItemsReport`/`TopItemRow`.
- **Dashboard "Net Profit" section (`Dashboard.tsx`, 2026-09-11)** — the **fifth** filterable
  section and the odd one out: **date range only** (own `np*` state — `npFromStr`/`npToStr`/
  `npPreset`, `setNpRange`; defaults to "This Month"; NO time-of-day picker — expenses/waste
  aren't hourly). `reportService.getNetProfit`, `["net-profit"]` on the shared
  `refreshSalesSections`. Body: 4 headline tiles (Revenue / Gross Profit / **Net Profit** big +
  colored / Net Margin) + a **P&L waterfall** div (Revenue − COGS = Gross − Food Loss −
  Expenses = Net, each row labelled, subtotals highlighted) + `expenseByCategory` /
  `wasteByReason` mini-lists + a muted "Purchases this period — not subtracted" footer +
  (added 2026-09-11, after live feedback) a **"Net Profit Breakdown" bar chart** below the
  waterfall (`npChartData`): the same 6 lines, COGS/Food Loss/Expenses plotted as their
  magnitude (never negative) like every other chart on this dashboard — an earlier version
  plotted them as negative/dipping-below-zero bars to mirror the waterfall visually and it
  fought Recharts' negative-bar `LabelList` positioning twice (labels collided with the XAxis,
  then bars looked squashed after over-padding the Y-domain to fix that); reverted to plain
  magnitude bars + built-in `position="top"` labels, zero custom positioning needed. Only Gross
  Profit/Net Profit can legitimately go negative (a loss period), colored by sign. No drill-down
  on the chart itself — the waterfall rows above already cover it.
  `report.service.ts`: `getNetProfit` + `NetProfitReport`.
- **Dashboard audit (2026-09-11)** — three legacy sections removed as fully superseded:
  "Payment Methods (This Month)" and "Top 10 Items (This Month)" (duplicated by Sales by Payment
  Method / Top & Bottom Items, with less depth), and "Financial Overview (This Month)" (its Net
  Profit tile used the known-wrong `d.month.netProfit` — no COGS — right below the correct Net
  Profit section). Removed the now-dead `pays`/`maxPay` derivation and the now-unused
  `ReceiptText`/`Flame` icon imports along with it. Kept: "Day-wise Sales (This Week)" (now full
  width, no longer paired with the removed Payment Methods chart), "Growth vs Last Month",
  Customer Intelligence, and the six operational tile zones (Today's Operations/Inventory &
  Procurement/People/Delivery/Reservations/Cash Hub) — none of those overlap the 6 filterable
  report sections. **None of this "kept" call survived — see 2026-09-13 below**: "Day-wise Sales
  (This Week)" and "Growth vs Last Month" were removed outright; the six operational tile zones
  were removed outright; Customer Intelligence was promoted into a real filterable section
  ("Order Timing & Patterns") rather than kept as a fixed-window zone.
- **Dashboard "Deals Performance" section (`Dashboard.tsx`, 2026-09-11)** — the **sixth**
  filterable section, same date-range-only choice as Net Profit (own `dp*` state —
  `dpFromStr`/`dpToStr`/`dpPreset`, `setDpRange`; defaults to "This Month"). `reportService.
  getDealsPerformance`, `["deals-performance"]` on the shared `refreshSalesSections`. Body: 4
  headline tiles (Total Redemptions / Total Deal Revenue / Most Used Deal / Active Deals) + a
  "Revenue by Deal" bar chart (`dpChartData`, top 8 by revenue) + a full per-deal `<Table>`
  (Deal / Type badge / Redemptions / Revenue / Cost / Profit / Margin, `—` for the Cost/Profit/
  Margin cells on Promo Code/Min Spend rows) sorted by redemptions, + a caveat footer (only
  rendered when a Promo Code/Min Spend row is present) explaining why those rows have no
  Cost/Profit. `dealTypeLabel()` maps the raw `DealType` string to a human label; `DEAL_TYPE_
  LABELS`/`ORDER_LEVEL_DEAL_TYPES` are local consts next to the `dp`/`dpChartData` derivations.
  `report.service.ts`: `getDealsPerformance` + `DealsPerformanceReport`/`DealPerformanceRow`.
- **Deals Performance's table rows drill into Sales & Orders + `Sales.tsx` gained a Deal filter
  (2026-09-11)** — each row's `onClick` calls `goToDealSales(dealId, name)` (defined next to
  `dealTypeLabel`), navigating to `/sales?status=completed&deal=<dealId>&dealName=<name>&from=
  &to=` (reusing `dpFromStr`/`dpToStr`). `Sales.tsx` gained a Deal `<Select>` — same visual
  pattern as its Category/Payment Method filters, but keyed by **id** (`dealFilter`), not name:
  a deal name isn't guaranteed unique across a deleted+recreated deal. Options come from
  `dealService.getDeals()` (`["deals-all"]` query, 5-min staleTime); seeded from `?deal=` on
  mount, with `?dealName=` (`dealFilterName` state) riding along display-only for the
  synthetic-`<SelectItem>` fallback + hint banner when the id isn't in the live deals list
  (`dealDisplayName` = live name if found, else the URL-carried name, else the raw id).
  `orderService.getOrders`/`getOrdersSummary` gained a `deal?: string` param threaded through
  exactly like `paymentMethod`; the shared hint-banner block (`catActive || payActive ||
  dealActive`) grew a third paragraph for it.
- **`deal=` gained a per-order slice (2026-09-11), superseding "no per-order slice" above** —
  `OrderRecord` gained `dealSale`/`dealCost`/`dealProfit`. `Sales.tsx`'s `rowSale`/`rowCost`/
  `rowProfit` and column headers now check `dealActive` FIRST, then `catActive`, then plain
  whole-order (matches the backend's identical priority when both filters are somehow active at
  once). The hint banner's deal paragraph explains the one asymmetry: a line-item deal's slice is
  just its lines, but an order-level deal's (Promo Code/Min Spend) slice equals the whole order —
  the deal discounts everything, not specific items, so there's nothing to prorate.
- **Deals Performance gained a Discount column (2026-09-11)** — `DealPerformanceRow.discount`
  (always present, not nullable like `cost`/`profit`) renders between Revenue and Cost in
  `Dashboard.tsx`'s table, styled `text-destructive` with a `−` prefix when nonzero. The row
  caveat footer (still gated on `ORDER_LEVEL_DEAL_TYPES`) was rewritten — it used to say the
  exact discount "can't be isolated"; that's no longer true (the backend now recomputes it), so
  the footer instead explains the narrower remaining caveats: no Cost/Profit/Margin for
  order-level rows, and the figure can drift from what was actually charged if the deal's
  percent/amount was edited after some orders redeemed it.
- **Single discount per order (2026-09-11)** — a real bug: an order with a line-item deal
  (Combo/Option Combo/%Discount/BOGO) could ALSO get a Minimum Spend/Promo Code discount stacked
  on top. Fixed backend-side (`createOrder`/`updateOrder` in the backend's `order.controller.ts`
  — see that repo's CLAUDE.md for the exact mechanism). **Investigating this surfaced that
  neither POS.tsx nor WaiterPanel.tsx actually has a manual "staff types a discount amount"
  input anywhere** — `orderDiscount` (POS) / the equivalent in WaiterPanel is only ever reset to
  0 or loaded from an existing order, never user-edited via a UI field in either file. So the
  real frontend risk wasn't a manual-discount input to guard — it was the **Min Spend auto-preview
  `useEffect`** (`POS.tsx` ~line 2094, `WaiterPanel.tsx` ~line 760, both explicitly commented as
  mirroring each other) firing unconditionally and showing staff a discounted total that, after
  the backend fix, would silently NOT apply at checkout once the cart also has a line-item deal —
  a real UI/backend total mismatch, not just a UX nicety. Fixed: both effects now check
  `cart.some(c => !!c.dealId)` (`cartItems` in WaiterPanel) and skip entirely (clear the preview
  to null) when true, added to each effect's dependency array.
  **`SelfOrder.tsx` is different — it has a genuine customer-typed coupon-code input** (the
  Promo Code field, `couponInput`/`applyCoupon()`), plus the identical auto-preview pattern at
  its own `useEffect` (~line 497). A `cartHasLineDeal` const (next to `cartTotal`/`cartCount`)
  gates the auto-preview the same way, guards `applyCoupon()` itself (defense in depth), and
  swaps the `<Input>`+Apply button for a muted explanatory message ("A deal is already applied to
  your order — remove it to use a promo code instead.") whenever a deal item is in the cart, so
  the customer never sees an input that would just get rejected.
- **Dashboard "Sales by Staff" section (`Dashboard.tsx`, 2026-09-11)** — the **seventh**
  filterable section, same date + optional time-of-day filter model as Sales By Channel (own
  `staff*` state — `staffFromStr`/`staffToStr`/`staffTimeFrom`/`staffTimeTo`/`staffPreset`,
  `setStaffRange`; the same "Filter By Shift Hours" popover with Lunch/Dinner/Late-Night/Full-Day
  presets, copied verbatim). `reportService.getSalesByStaff`, `["sales-by-staff"]` on the shared
  `refreshSalesSections`. Body: a full `<Table>` (Staff/Source/Orders/Sale/Cost/Profit/Margin,
  Total row) + Sale-vs-Cost and Profit `<BarChart>`s, same visual treatment as Sales by Category
  — `staffChartData` carries `staffId` alongside `name`/`sale`/`cost`/`profit` so the chart bars
  can drill down too, not just table rows. `goToStaffSales(staffId, staffName?)` (next to
  `staffChartData`) no-ops silently when `staffId` is null (an "Unassigned" row/bar — no id to
  filter by); otherwise navigates to `/sales?status=completed&staffId=&staffName=&from=&to=
  &fromTime=&toTime=`. `report.service.ts`: `getSalesByStaff` + `SalesByStaffReport`/
  `StaffSalesRow`.
- **`Sales.tsx` gained a Staff `<Select>` filter** (2026-09-11) — same visual pattern as the Deal
  filter (`UserCheck` icon, `handleStaff`, synthetic fallback `<SelectItem>` when `staffFilter`
  isn't in the fetched list). Options come from `userService.getStaffPicker()` (`["staff-picker"]`
  query, 5-min staleTime) — the same id/name/role endpoint the cancellation-request approver
  dropdown already uses, deliberately NOT the Manager+-only `getUsers`, since Sales & Orders (and
  this filter) must work for a Cashier too. Restricted to `SALES_STAFF_ROLES` (module-level
  const: `["Waiter", "Cashier", "Manager", "Admin", "Floor Manager"]`) — the roles that actually
  place/manage sales orders; Kitchen Staff/Riders/Accountant/etc. never show up as `Order.staffId`
  in practice and would just be noise in the list. Seeded from `?staffId=&staffName=` on mount/
  navigation (`staffFilter`/`staffFilterName` state, `staffActive`, `staffDisplayName` = live
  name from `staffOptions` else the URL-carried name else the raw id — same fallback chain as
  `dealDisplayName`). Folds into the shared hint-banner block (`catActive || payActive ||
  dealActive || staffActive`) and `orderService.getOrders`/`getOrdersSummary`'s `staffId?:
  string` param (whole-order totals, no per-order slice — same as `paymentMethod`).
- **`Sales.tsx` re-seeds its URL-driven filters on every navigation, not just first mount (fixed
  2026-09-11)** — the staff drill-down chip not appearing on a second Dashboard click (same Sales
  tab already open) surfaced that ALL of `typeFilter`/`activePreset`/`dateFrom`/`dateTo`/
  `timeFrom`/`timeTo`/`categoryFilter`/`paymentMethodFilter`/`dealFilter`/`dealFilterName`/
  `staffFilter`/`staffFilterName` only ever seeded from `searchParams.get(...)` once, via a
  lazy `useState` initializer — React Router doesn't remount this component for a same-route
  navigation, so a later drill-down updated the address bar but left every filter (and the
  table) exactly as it was. Fixed with one `useEffect(() => { ...reseed all of them... },
  [searchParams])` placed right after the state declarations — safe against fighting a user's
  own in-page filter edits, since those never touch the URL (unchanged design), so
  `searchParams`'s reference only changes on a real navigation.
- **Net Profit's rows drill into Sales/Expenses/Waste + `Expenses.tsx`/`StockAdjustments.tsx`
  gained real date filters (2026-09-11)** — the Revenue row → `goToRevenueSales()`
  (`/sales?status=completed&from=&to=`), the Food Loss row + each "Food loss by reason" row →
  `goToWaste(reason?)` (`/stock/adjustments?from=&to=[&reason=]`), the Expenses row + each
  "Expenses by category" row → `goToExpenses(category?)` (`/expenses?from=&to=[&category=]`) —
  all three defined next to the `np`/`money` derivations, all reuse `npFromStr`/`npToStr`.
  Neither destination page had ANY date filter before this: both gained a Sales.tsx-style bar
  (Today/This Week/This Month + two `DatePicker`s, no time-of-day) seeded once from
  `?from=&to=[&category=/&reason=]` via `useSearchParams`, threaded into
  `expenseService.getAll`/`stockService.getWasteRecords`/`stockService.getAdjustments`.
  `StockAdjustments.tsx` applies the same range to both its waste and correction fetches. Both
  pages' category/reason `<Select>`s are fixed lists — a drill-down value outside the list gets
  a synthetic extra `<SelectItem>` so the trigger doesn't render blank.
- **`use-module-events.ts`'s `invalidateCacheForEvents` never cleared the `/reports` GET cache
  (fixed 2026-09-12)** — found from a live report that no Dashboard sales/report section updated
  on an order-completion socket event, only on a hard page reload. `refreshSalesSections` did
  correctly call `queryClient.invalidateQueries` for all seven sections on `order:updated`/
  `order:created`, but the resulting `reportService.getX()` refetch still went through `api.ts`'s
  own 30s in-memory GET cache, which was never told to drop its `/reports/*` entries on an order
  event (only `/orders`/`/customers`/`/delivery/*` were cleared) — so it kept serving the stale
  pre-event response instead of making a real network request. A manual page reload "fixed" it
  only because reloading resets that in-memory `Map`. Fixed by adding `api.clearCache("/reports")`
  to both the `order:created` and generic `evt.startsWith("order:")` branches.
- **Three more Dashboard sections (2026-09-12)**, same "date range, no time-of-day" filter model
  as Net Profit/Deals Performance — own `branch*`/`cr*`/`p*` state blocks (`*SectionCollapsed`,
  `*Preset`, `*FromStr`, `*ToStr`, `set*Range`), each with a `reportService.getX` query key on
  the shared `refreshSalesSections`:
  - **Sales by Outlet** — `branchSectionVisible = salesByChannelVisible && isSuperAdmin &&
    outletId === "all"` (only meaningful chain-wide). Row/bar click calls `setOutletId(branchId)`
    (from `useOutletFilter()`) directly — the one Dashboard drill-down that re-scopes the page
    itself instead of navigating to `/sales`.
  - **Cancellation Requests** — 4 headline tiles, ALL individually clickable (unlike Purchases &
    Supplier Spend below), + a reason bar chart + a staff table, drilling into
    `CancellationRequests.tsx` via `?from=&to=[&reason=/&responsibleUserId=&responsibleName=/
    &status=]`. `CancellationRequests.tsx` gained its first-ever filter bar: a Sales.tsx-style
    date range (presets + two `DatePicker`s) plus removable Reason/Staff `Badge` chips, seeded
    via the correct re-seeding `useEffect` keyed on `searchParams` (not the older one-shot
    `useState(() => searchParams.get(...))` bug documented above — deliberately not repeated
    here). See the backend CLAUDE.md for `listCancellationRequests`'s new `from`/`to`/`reason`/
    `responsibleUserId` params and why its date filter needs the same PKT shift `Order.createdAt`
    does.
  - **Purchases & Supplier Spend** — 4 tiles, but only "Total Purchases" is individually
    clickable of the four (Total Paid/Total Due/Active Suppliers aren't) — the chart bars and
    table rows both are. `Purchases.tsx` gained a matching filter bar + fixed a real pre-existing
    bug: its `vendorFilter` `<Select>` had been filtering **client-side only**, even though the
    backend already supported `supplierId` — `purchaseService.getAll()` now sends
    `supplierId`/`from`/`to` server-side (query key updated to match), and the redundant
    client-side `supplierId` re-check was dropped from the `filtered` derivation. The vendor
    `<Select>`'s `onValueChange` now also resets `page` to 1; a synthetic fallback `<SelectItem>`
    covers a drill-down `supplierId` not yet in the loaded list.
  - **The same `/reports`-cache gap fixed 2026-09-12 above resurfaced twice more** as these wired
    up their own socket events — `use-module-events.ts`'s `cancellationRequest:` and `purchase:`
    branches each gained their own `api.clearCache("/reports")`.
- **Two more Dashboard sections + a second no-socket-event `/reports`-staleness class
  (2026-09-12)** — `exp*`/`waste*` state blocks, same shape as the three above:
  - **Expenses Breakdown & Trends** — 4 tiles (Total Expenses/Transactions/Avg-per-day/Top
    Category) + a clickable daily-trend `<LineChart>` + a clickable by-category `<BarChart>` + a
    full table, every category row/trend point drilling into `/expenses?from=&to=[&category=]`.
    `report.service.ts` gained `getExpensesBreakdown`/`ExpensesBreakdownReport`.
  - **Waste / Food Loss Trends** — identical shape, for `WasteRecord`, drilling into
    `/stock/adjustments?from=&to=[&reason=]`. `report.service.ts` gained
    `getWasteBreakdown`/`WasteBreakdownReport` (params include optional `warehouseId`/`reason` —
    used only by `StockAdjustments.tsx`'s own tiles below, never by the Dashboard section).
  - **`Purchases.tsx` and `StockAdjustments.tsx` each had their fixed-window KPI cards replaced
    with these Dashboard-matching tiles, now genuinely connected to each page's own filter bar** —
    this was the point of building the two endpoints above, not just a Dashboard addition:
    - `Purchases.tsx`: the old 4 cards (Total/Today's/This Week/This Month, from
      `purchaseService.getStats()` — fixed windows, ignored the page's own date filter entirely)
      are gone; the new tiles call `reportService.getPurchasesBySupplier({ from: dateFrom, to:
      dateTo })` — deliberately ignoring `vendorFilter`, matching the Dashboard section's own
      scope exactly (whole-range-all-suppliers). `purchaseService.getStats()` and its backing
      `/purchases/stats/summary` client call are now fully unused and were deleted (confirmed via
      a repo-wide grep before removing).
    - `StockAdjustments.tsx`: the old 4 cards (computed client-side from an already-loaded,
      200-row-capped list, using hardcoded today/week/month windows that ignored the page's own
      filter bar) **and** the whole "Waste Breakdown by Reason" Daily/Weekly/Monthly panel are
      gone. The new tiles call `reportService.getWasteBreakdown` with `from`/`to`/`reason`/
      `warehouseId` all wired to the page's own filter state — unlike Purchases.tsx, this page's
      extra filters (reason, warehouse) **are** threaded through, since the user explicitly asked
      for "filters se connected" here and this page has more of them than Purchases.tsx does.
  - **A second no-socket-event `/reports`-staleness class**: `Expense`/`WasteRecord` mutations
    emit no socket event at all (unlike orders/purchases/cancellation-requests), so only
    `api.ts`'s `MUTATION_DEPENDENCIES` could clear `/reports` after one. Fixed by adding
    `'/expenses': ['/reports']` and appending `'/reports'` to the existing `'/stock'` entry.
- **Four more Dashboard sections completing the report catalog (2026-09-12/13)** — same shell
  pattern as every section above (own `attSectionCollapsed`/`resSectionCollapsed`/
  `dlvSectionCollapsed`/`cshSectionCollapsed` state block + `setXRange` + a `useQuery` on the
  shared `refreshSalesSections`/`useOrderEvents` refresh):
  - **Attendance / HR Analytics** — `reportService.getAttendanceAnalytics`, drills into
    `/attendance`.
  - **Reservations Analytics** — `reportService.getReservationAnalytics`, drills into
    `/reservations?from=&to=[&status=]`. `Reservations.tsx` gained a `goToReservationsDay`
    trend-click handler and reuses this same endpoint for its own tiles (see below).
  - **Delivery / Rider Performance** — `reportService.getDeliveryPerformance`. Its row/bar
    drill-down is a **plain `navigate("/delivery")`** with no query params — `Delivery.tsx` is a
    live "today only" ops board with zero date-range/rider-filter capability, confirmed via
    research before building this, so the section carries an explicit info-note footer explaining
    why instead of pretending a filtered view exists there.
  - **Cash Hub Settlement Trends** — `reportService.getCashSettlementTrends`, drills into
    `/cash-hub?from=&to=[&staffName=]` (Audit Log tab — see below).
- **Reservations.tsx overhaul (2026-09-12/13)** — four independent asks landed together:
  1. **Mark No-Show** — a button shown when a booking's effective status is `not_arrived`, calls
     `changeStatus(id, "noShow")`.
  2. **Deals & Combos integrated into the pre-order picker** — the real Deals system
     (`dealService`, `lib/deals.ts`'s pure helpers) is now sold here too, ported from
     `WaiterPanel.tsx` minus stock-checking (a future pre-order's current stock level isn't
     meaningful) and minus the cosmetic `dealCardPricing` preview (a simpler `dealPriceLabel`
     instead) — the **fourth** independent deal-selling-UI implementation in this codebase
     (POS/Waiter Panel/Self-Order are the other three; this app deliberately doesn't share that
     UI, see the Deals & Combos section elsewhere in this guide). State: `showDealCustomize`/
     `customizingDeal`/`dealGroupSelections`/`showDealItemPicker`/`pickingDeal` etc., mirroring
     WaiterPanel's own naming. `PreOrderItem` (in `reservation.service.ts`) gained
     `dealId`/`dealName`/`dealLineId`/`dealGroupId`/`dealRole`. **Known limitation**: individual
     deal-line quantities in the pre-order cart can still be adjusted one at a time — no atomic
     "remove whole deal" grouping was ported.
  3. **Filter bar restyled to the Dashboard's pill style** (`inline-flex items-center p-0.5
     rounded-lg bg-muted/60 border border-border/60 shadow-sm`), all 5 presets kept
     (Today/Tomorrow/This Week/All/Custom), plus a new Status `<Select>`.
  4. **A new "Booking Analytics" tile row** (Total Bookings/Total Guests/Cancelled/No-Show)
     alongside the existing "Live Overview" tiles, via `reportService.getReservationAnalytics`
     with the range resolved from whichever preset is active.
- **`CashHub.tsx`'s Audit Log tab gained a real date-range filter (2026-09-13)** — previously an
  exact-single-day `<DatePicker>` only (or, arriving from the Dashboard drill-down, an ad-hoc
  read-only range `<Badge>` with no way to adjust it). Replaced with the same Today/This Week/
  This Month pill + paired-`<DatePicker>` bar every other filterable page uses
  (`applyHistoryPreset`/`historyPreset`/`rangeFrom`/`rangeTo` state, same shape as
  `Expenses.tsx`'s `applyPreset`). `cashSettlementService.getHistory` gained optional `from`/`to`.
- **Customer Analytics + Order Timing & Patterns sections; a real Customers.tsx bug fix
  (2026-09-13)**:
  - **Customer Analytics** section (`cust*` state) — `reportService.getCustomerAnalytics`, drills
    into `/customers?from=&to=[&search=name]`. New vs Returning tiles, a daily new-customer trend,
    a top-8-by-spend bar chart, and a Top 10 table with New/Returning badges.
  - **Real bug found and fixed while wiring `Customers.tsx`'s new date-range filter**: the page
    was independently re-fetching **every** order (`orderService.getOrders({ limit: 1000 })`,
    capped) via a second `useQuery` and recomputing `totalOrders`/`totalSpent`/`outstandingDue`
    itself client-side (with its own COD-aware `isPureUncollectedCod` check, keyed on name/phone
    only, no `customerId` matching) — silently shadowing whatever the backend's own
    `customerService.getCustomers()` response already sent — a duplicate-logic-drift bug (grep
    for an existing "is this paid/what did they spend" check before writing a new one; this
    exact failure mode has shipped real bugs elsewhere in this app too, e.g. Shifts.tsx/
    OrderStatusBoard.tsx/CustomerDetail.tsx independently re-implementing Cash Hub's payment
    classification and drifting from it). It would have made the new date filter a complete no-op — the table would keep
    showing lifetime totals no matter what range was picked. Removed entirely (`allOrdersResp`/
    `customerStatsMap`/the `orderService` import are all gone); the page now trusts the backend's
    (now period-aware, via a new optional `from`/`to` on `customerService.getCustomers()`) figures
    directly. Also gained the same Today/This Week/This Month pill filter bar as Expenses.tsx,
    seeded from a Dashboard drill-down's `?from=&to=&search=`.
  - **Order Timing & Patterns** (`st*` state) replaces the old "Customer Intelligence" zone
    (Peak Hours/Order Type Trend/Day-of-Week Performance, all fixed-window, all read from
    `getDashboard`'s `d?.peakHours`/`d?.orderTypeTrend`/`d?.dayOfWeekPerformance` — now dead code,
    those derivations were deleted from `Dashboard.tsx`) with a real filterable section via
    `reportService.getSalesTiming`. "Orders by Channel" replaced the old Online/Offline stacked
    bar with Dine In/Take Away/Delivery (matching Sales By Channel's own taxonomy, per explicit
    request) — each of the 3 `<Bar>`s has its own `onClick` drilling into
    `/sales?status=completed&type=<channel>&from=<day>&to=<day>`; the Peak Hours bar's `onClick`
    drills into `/sales?status=completed&from=&to=&fromTime=HH:00&toTime=HH:59` (Sales.tsx already
    supported `fromTime`/`toTime`). Day-of-Week Performance has no drill-down (an aggregate across
    the whole range, not one specific date), matching the original's behavior.
- **Dashboard operational-tile-zone removal (2026-09-13) — supersedes the 2026-09-11 audit
  entry above.** After seeing the six operational tile zones live (mostly showing zeros,
  duplicating the real Cash Hub/Reservations/Delivery pages), all six (Today's
  Operations/Inventory & Procurement/People/Delivery/Reservations/Cash Hub) were removed
  entirely, along with "Growth vs Last Month" (3 fixed month-over-month % tiles — nothing to
  date-filter). This deleted `src/lib/dashboardTiles.ts` (the file itself, confirmed unreferenced
  elsewhere first), the `StatTile`/`ClickableCard` components, and the
  `visibleTiles`/`tileVisible`/`zoneVisible`/`goToTile` helpers in `Dashboard.tsx`, plus 5
  now-dead icon imports (`ChefHat`/`LayoutGrid`/`ClipboardList`/`ArrowLeftRight`/`CalendarOff`)
  and the unused `user` destructure from `useAuth()`. "Dough / Short-Life Batches" was kept (a
  live action list — waste a near-expiry batch — not a report) but promoted from a plain `<Card>`
  into the same collapsible `<section>` chrome every filterable section uses, with no date
  filter (nothing to filter — it's "what's expiring right now"). The Dashboard's filterable
  section count is now **18** + one live non-filterable collapsible section (Dough).

<!-- code-review-graph MCP tools -->
## Website Orders inbox (public-website integration, Step 4a — accepted 2026-09-30)
Orders placed on the public website arrive as Delivery / Take Away orders with
`orderSource: 'website'`, `status: 'pending'`, `paymentMethod: 'Pending'`, and the backend returns
**409** for kitchen/status/rider actions until staff accept them (full backend rules: root CLAUDE.md →
"Public Website Integration").
- **One gate:** `src/lib/orderAcceptance.ts` → `isAwaitingAcceptance(o)` = (self-order OR
  `orderSource === 'website'`) && pending && no `acceptedById`. Used by KitchenPanel, OrderStatusBoard
  and `delivery.service` `getPendingDeliveryOrders`. WaiterPanel's inbox still lists self-orders only.
- **UI (changed 2026-10-11, owner): website orders are approved on Order Monitor only.** The
  `/website-orders` page (`pages/WebsiteOrders.tsx`, deleted) and the POS header "Website" Sheet are gone;
  `/website-orders` redirects to `/order-status?tab=website`. `pages/OrderStatusBoard.tsx`'s header bar has a
  "Website Orders" button (shown with the `website-orders` permission; pending count, pulsing dot; a toggle)
  that swaps the board for the inbox (`showWebsite` state, opened by `?tab=website` via an effect keyed on
  `searchParams`), and a "N website orders waiting for approval" bar under the tiles. The inbox shows
  **pending orders only** in the board's column chrome (deal dishes grouped under the deal name, "Waiting 12m"
  turning red after 15 min); its Today list is gone. `useWebsiteOrders` no longer runs the `today` query. The sidebar / NavDrawer badge sits on the Order
  Monitor item, and the new-order toast's "View" goes there. Permission `website-orders`: Manager, Delivery
  Manager (+ Admin via `*`); **Cashier lost it** (owner's choice: it has no `order-status`); still excluded
  for Super Admin. The inbox is
  `components/website/WebsiteOrdersInbox.tsx`: Accept (`orderService.acceptOrder`) and Decline with an
  optional reason (`rejectOrder`); `settings.paymentMethods` is a `string[]`.
  Money lines read the order's stored subtotal/discount/tax/deliveryFee/total.
- **Refresh — keep this shape:** `hooks/useWebsiteOrders.ts` is a PURE data hook (queries
  `['website-orders','pending']` and `['website-orders','today']`, no subscriptions). All socket/poll
  refreshing and the new-order toast + beep live in **one** `components/website/WebsiteOrdersWatcher.tsx`
  mounted in `App.tsx` inside `<BrowserRouter>` (so it also runs on `/pos` and `/`, which have no
  AppLayout). It invalidates only for website orders of the user's outlet, with `cancelRefetch: false`.
  Don't put `useModuleEvents`/`useVisiblePolling` back into the data hook: order events are chain-wide,
  and with 4 hook instances every event cancelled the in-flight fetch, so the inbox never updated.
- The react-query cache is persisted (`PersistQueryClientProvider`), so a reload briefly shows the last
  list until the refetch lands.
- **Website pickup payment is taken on POS (2026-10-12, owner).** POS's left sidebar has a **Pickups (N)** tab
  (count also on both sidebar toggle buttons) listing `lib/websitePickup.ts` `isCollectablePickup` orders:
  website + Take Away + accepted + open + payment missing/`Pending`/`Unpaid` (tested). A row opens
  `components/pos/WebsitePickupPaymentDialog.tsx` (tested), built as a copy of POS's Finalize Sale "Payment
  Checkout" form (owner, 2026-10-12: the same form as POS / Waiter Panel): left the order's STORED
  lines/subtotal/discount/tax/total (never re-derived — the website priced it server-side; deal lines grouped by
  `groupPickupLines`, which also drops the server's `"<deal>: "` name prefix), right the method chips + amount +
  Add + added rows + Total Settled + Change Return, with POS's own icons. The stored string comes from
  `lib/paymentSplit.ts` `settledPaymentMethod(entries, total)` (tested): one method → its name; a split → `Cash: Rs.908, JazzCash:
  Rs.600` with the change taken off the cash part, because the backend books split amounts as written.
  Confirm = `updateOrder({ paymentMethod })` (the backend re-stamps `staffId` to the cashier, so the cash lands
  on their Cash Hub balance as channel "Website Pickup" and in their shift), then, only when the order is
  `ready`, `updateOrderStatus('completed')` ("Collect & Hand Over"); then the bill preview (`directMode="bill"`).
  Order Monitor no longer collects; on an unpaid website pickup in Ready it shows a disabled "Collect payment
  on POS first" instead of Complete Order, because the backend 409s that completion. Pickups still awaiting
  approval are not listed — accept them on Order Monitor first.
- **Website online payment — Safepay (2026-10-12, owner; backend CLAUDE.md "Website online payment").** A paid-online order
  arrives with `paymentMethod: "Online (Safepay)"` (`lib/onlinePayment.ts` `isPaidOnline`, tested): a "Paid online" chip on its inbox
  card, nothing to collect on POS or from the rider, skipped by Cash Hub. Declining one says to refund it in the Safepay dashboard.
  The inbox's **Refunds due (N)** list (`useWebsiteOrders().refundsDue`, key `['website-orders','refunds-due']`,
  `paymentService.getRefundsDue` → `GET /payments/refunds-due`) has **Mark refunded** (optional reference →
  `POST /payments/:id/refunded`). `use-module-events` clears the `/payments` GET cache on order events. Settings → Website has
  **Accept online payment** (`websiteConfig.onlinePayment`); the website shows it only once the server has the Safepay keys.
  Review fixes (same day): a POS partial cancel keeps the order's delivery fee in the new total (`lib/cancelRequest.ts`
  `partialCancelTotals`, tested), so Refunds due can't over-refund it; the POS cancel dialog for a paid-online order shows a
  Safepay note, fixes the refund method to `"safepay"` (`cancelRefundMethodFor`) and sends that; the inbox shows "Couldn't load
  refunds due" instead of an empty list when the query fails (`useWebsiteOrders().refundsError`); Order Monitor's Website Orders
  button carries a red "N refunds" badge beside the pending count; and `/orders` mutations clear the `/payments` GET cache
  (`MUTATION_DEPENDENCIES`), so a just-declined order's refund shows at once.

## Settings "Website" tab + other Step 4b bits (accepted 2026-09-30)
- **Tab:** `/settings/website` → `components/settings/WebsiteSettingsTab.tsx` (sidebar "Website Ordering"
  link + breadcrumb). It loads with `settingsService.getMySettings()` (`GET /settings/mine`, the caller's
  own branch row — the same row PUT writes). Before Step 4c the public `GET /settings` returned the FIRST
  row (Main) to everyone, and saving from it would have overwritten the branch's real config.
- **Config helpers:** `lib/websiteConfig.ts` — `parseWebsiteConfig` mirrors backend `readWebsiteConfig`
  exactly (legacy `deliveryCharges`/`prepTime`, numeric strings, defaults false/false/0/null/0/30);
  `buildWebsiteConfig(raw, form)` spreads the loaded JSON, drops the legacy keys
  (`deliveryCharges`, `prepTime`, `deliveryRadius`, `autoAccept`) and sets the 6 canonical keys. `PUT
  /settings` replaces `websiteConfig` whole, so always build from the loaded raw object.
- **General Settings reorganised (2026-10-11, owner):** `components/settings/GeneralSettingsTab.tsx` replaced the
  inline General card in `pages/Settings.tsx`. Section cards (2 columns on xl): Business profile, Billing & receipts,
  Opening hours, Operations (table management, online orders, attendance grace), Meal times, Payment methods; a
  sticky save bar shows "Unsaved changes" and offers Discard / Save. The old "Reset to Defaults" (hard-coded Main
  branch address, and it dropped `paymentMethods`) is gone. A failed load shows an error, never an editable empty
  form. Save sends the general fields plus `websiteConfig` = `withServiceHours(storedWebsiteConfig, hours,
  mealHours)` — the backend replaces the whole JSON, so every website key must be kept.
  Time fields use the app's `components/ui/time-picker.tsx` (not `<input type="time">`), which gained two
  optional props: `placeholder` (empty = "Not set") and `range` (times outside are disabled; tested in
  `time-picker.test.tsx`). Meal-time pickers get the opening hours as `range`, and Save refuses a meal outside
  them (`lib/mealTime.ts` `isWindowInside`, which handles past-midnight hours).
- **Opening hours (2026-10-11):** now in Settings → **General** (moved from the Website tab the same day; two `type="time"` inputs + Clear)
  saves `websiteConfig.hours {open, close}` ("HH:mm"; both or neither, not equal; a close earlier than the
  open means after midnight). `lib/websiteConfig.ts` `parseHours` mirrors the backend's (tested), and
  `buildWebsiteConfig` writes or deletes `hours`. The website shows these hours per branch and offers
  booking times only inside them.
- **Meal times (2026-10-11):** a "Meal times" section, now in Settings → **General**, lists the active meal types
  (`mealTypeService.getAll()`), each with From/To `type="time"` inputs + Clear (both or neither, not equal;
  blank = served all day). It saves `websiteConfig.mealHours {[mealTypeId]: {open, close}}`;
  `lib/websiteConfig.ts` `parseMealHours` mirrors the backend (tested); `withServiceHours` writes hours + meal
  times, and `buildWebsiteConfig` (Website tab) keeps whatever is stored. Entries of inactive meal types are kept. Saving invalidates the `["meal-times"]` query.
- **Meal times on POS / Waiter Panel / Self-Order (2026-10-11, owner: "hr jaga"):** pure `lib/mealTime.ts`
  (`isServedAt`, `servingLabel`, `pktMinuteNow`, `formatMealHours`; tested) + `hooks/useMealTimes.ts`
  (POS/Waiter: `/meal-types` + `/settings/mine`, key `["meal-times", outletId]`, 5 min; empty for Super
  Admin = no restriction). Self-Order reads `menu.mealTypes` from `/self-order/menu`. Each screen: meal chips
  under the categories, a dish outside its time is disabled with a **"Not available"** badge + its time (owner
  asked for that wording, not "Out of Stock"), and `addToCart`/`addToOrder` refuse it with a toast. Only
  `createSelfOrder` re-checks server-side; staff orders are not server-checked (offline sync / edits).
  Also fixed: Self-Order cart's X button called an undefined `removeCartItem` (a click threw).
- **Food Menu meal-type filter (2026-10-11):** `pages/items/FoodMenu.tsx` has an "All meal types" `<Select>`
  next to the category chips (filters on `item.mealTypeIds`), plus a "Meal Type" column after Category
  (outline badges; "—" when untagged). Changing either filter now resets to page 1.
- **Branch location (Step 10, 2026-10-06):** a "Branch location" section in the same tab feeds the
  public website's nearest-branch auto-select.
  - Fields: lat/lng inputs, "Paste a Google Maps link or coordinates" + Apply, "Use this device's
    location" (only while at the branch), Check on map, Clear.
  - `lib/websiteConfig.ts` `parseLocation` mirrors the backend. `parseMapsLink` reads, in order: a plain
    "lat, lng", a `!3d…!4d…` pin, an `@lat,lng` map centre, or a `q`/`query`/`ll`/`destination` parameter.
    Short `maps.app.goo.gl` links return `short_link`.
  - Save: both fields empty → location removed; one empty or invalid → error toast, nothing saved.
    `buildWebsiteConfig` writes `location` only when set.
- **Delivery live location (Step 11, 2026-10-07):** website orders can carry `deliveryLat`/`deliveryLng`
  (on `OrderRecord`, `PendingDeliveryOrder` and `AssignmentRecord.order`).
  - `lib/maps.ts` has `orderMapsUrl({lat,lng,address})` (the pin when valid, else an address search, else
    null) and `hasLivePoint`.
  - They drive "Open in Maps" + a "Live" badge in WebsiteOrdersInbox, the Delivery.tsx detail, RiderPortal
    ("Navigate to Live Pin") and the OrderStatusBoard detail. Use them for any new map link; don't
    hand-build Maps URLs.
- **Website pre-orders on Reservations + POS (Step 12b, 2026-10-08):** `Reservation` has optional
  `discount`/`deliveryFee`/`deliveryLat`/`deliveryLng`; `PreOrderItem` has `modifierIds`.
  - `Reservations.tsx` `preOrderLocked` = editing (`editId`) a `source === 'website'` booking that has
    items. Then the pre-order is read-only: every item handler (`handleAddPreOrderItem`,
    `handleDecreasePreOrderItem`, `handleUpdateItemQty`, `appendPreOrderItems`) returns early, the
    Dine In/Take Away/Delivery switcher is disabled, and "Total charged" shows the stored total. Reason:
    those handlers re-price at a flat 16% with no discount or delivery fee, which would silently change
    the server-priced money. Save sends the stored subtotal/tax/total unchanged.
  - The list shows "Total PKR {totalAmount}" (+ "incl. delivery PKR X") when `totalAmount > 0`, else the
    old "Food Total"; Delivery rows get an `orderMapsUrl` "Open in Maps" link and a `hasLivePoint` badge.
  - `POS.tsx` `loadReservationToPOSCart` keeps each line's `discount`, `modifiers`, `modifierIds`, `notes`
    and deal tags (`dealId`/`dealName`/`dealLineId`/`dealGroupId`/`dealRole`). It used to set
    `discount: 0` and drop them, so a deal pre-order was charged at full price. Live-tested on staging:
    a Duo-deal pickup loaded as 2,698 + 432 = 3,130, matching the website.
  - POS's reservations sheet lists only non-`pending` reservations for today, so a website booking must
    be accepted on Reservations before it can be loaded.
- **Website booking requests are hard to miss (2026-10-08).** The Reservations list opens on "Today",
  so a website booking for a later day sat unseen (one waited 2 days). Now:
  - A "New website requests (N)" card at the top of `Reservations.tsx` lists every `source === 'website'`
    + `pending` booking, for any date, with Accept / Decline / Details.
  - A sidebar + NavDrawer badge on Reservations comes from `hooks/usePendingWebsiteReservations.ts`
    (`GET /reservations?status=pending`, website only, permission `customers`).
  - `components/website/WebsiteReservationsWatcher.tsx`, mounted in `App.tsx` next to
    `WebsiteOrdersWatcher`, fires a toast + beep on `reservation:created` for the user's own branch, on
    any screen, and refreshes the badge (socket + 180 s poll). The page's own `onCreated` toast skips
    those, so it shows only once.
  - The beep is shared with website orders: `lib/alertBeep.ts` `playAlertBeep()`.
  - Live-checked on staging: the card listed 2 real requests, the badge went 2 → 3 on a new ZZTEST
    booking, and one toast appeared on the Customers page; the ZZTEST row was deleted.
- **Locked states:** everything is disabled for Super Admin (by role; the tab is hidden from them anyway
  since Step 4c) and after a failed load (the form would hold defaults like fee 0).
- **Receipts:** `PlacedOrderSlipData.deliveryFee?`; a "Delivery Fee" line (only when > 0) in both the
  print HTML and the preview, filled from `order.deliveryFee` by the POS reprint, OrderStatusBoard and
  Sales builders. Cart-built slips never have one.
- **Reservations:** the `source` union includes `'website'`; there is a Booking Source option and a
  "Website" badge (lucide `Globe`) in the table's customer cell.
- **Inbox Today cards:** "Accepted by {acceptedByName}" and "Paid · {method}" / "Unpaid".

## Per-branch settings (Step 4c, 2026-09-30)
- **Every read returns the logged-in user's own branch row.** `GET /settings` runs `optionalAuth` on the
  backend. Super Admin gets a chain view (the first row with the union of every branch's
  `paymentMethods`), or the header-picker branch's row when `X-Outlet-Id` is set.
- **`components/settings/SettingsSync.tsx`**, mounted in `App.tsx` inside `<BrowserRouter>`, pushes those
  settings into DataContext on login and whenever the user changes (branch users via `getMySettings`,
  Super Admin via `getSettings`). So the ~20 pages that only read `useData().settings` show the right
  branch. It is skipped on `/self-order`.
- **Super Admin = `user.role === "Super Admin"`, never `!user.outletId`:** `admin@ovenisto.com` is a Super
  Admin whose account is linked to DHA.
- **Super Admin never sees branch settings:**
  - Settings renders only the Warehouses tab and redirects any other settings path to
    `/settings/warehouses`;
  - `hideForSuperAdmin: true` on the "General Settings" and "Website Ordering" nav items, filtered in both
    AppSidebar and NavDrawer;
  - Attendance hides "Edit Timings".
  - The backend also 403s their PUT.
- **Query keys** for settings carry the outlet (`["settings", outletId ?? "all"]`,
  `["payroll-settings", …]`), because the react-query cache is persisted across logins.
- **SelfOrder** reads its table's branch settings with `selfOrderService.getOutletSettings(outletId)` — the
  public fetch helper, never `settingsService`/api.ts. Through api.ts, a stale staff token on the device
  would 401 and hard-redirect the customer to /login.
- **Pre-existing, not fixed:** AuthContext's `GET /auth/me` on app mount does exactly that redirect on the
  QR page when a stale staff session is left on the device.

## Website extras (2026-10-14, uncommitted)
- **Food Menu form → "Website" block:**
  - a "Show in New on the menu" switch (`isNew`);
  - "Order ahead on the website" (`advanceHours`, 1–720; empty = any time; POS orders are not affected).
  - The Food Menu list shows "New" and "Book Xh ahead" badges.
- **Settings → Website:**
  - A First-order discount switch + percent (1–90), stored in `websiteConfig.firstOrderDiscount`.
    `lib/websiteConfig.ts` `parseFirstOrderDiscount` mirrors the backend; the percent is kept when switched off.
  - `components/settings/ComingSoonSection.tsx` sits under the card: coming-soon dishes (chain-wide, with
    votes, a Show switch and delete) and customer dish suggestions.
  - The online payment text now says card only.
- **New page `/event-inquiries`** (`pages/EventInquiries.tsx`):
  - Permission `reservations`: Manager, Floor Manager, Admin / Super Admin.
  - Shows website event and catering requests with a New / Contacted / Closed filter and a status Select.
  - A 180 s poll keeps it fresh; there is no socket event for inquiries.
  - Service: `services/siteContent.service.ts` (`/api/site-content`).
- **Book-ahead hours apply to website reservations only (owner's rule, same day):** POS, Waiter Panel and
  Self-Order sell the dish like any other.
- Typecheck 21 errors (the old baseline), 93 tests.
- **Website tab redesign (2026-10-14, owner: "polish it"):**
  - It now matches the General tab: `Section` / `Field` / `ToggleRow` moved to `components/settings/SettingsParts.tsx`,
    shared by both tabs, plus the same skeleton and sticky save bar (unsaved-changes dot, Discard).
  - At the top, an "On the website" status strip: orders, bookings, card payment, first-order offer, map pin.
  - Four cards in a 2-column grid (xl): website ordering toggles · delivery & pickup fees · first-order offer (switch
    in the card header, with a live "Rs 2,000 order gets Rs X off" example) · branch location (lat/lng, paste a link,
    device location, and a map preview of the pin).
  - All edited values live in one `draft` state; it is compared with the last loaded/saved JSON to show unsaved
    changes. Save validation and `buildWebsiteConfig` are unchanged.
  - Coming soon sits below the save bar because it saves on its own.
  - Not browser-checked by Claude (staff login needed).
- **The other new staff screens, same day:**
  - **`EventInquiries`:** four clickable stat tiles that double as filters (New · Contacted · Next 7 days · Closed),
    plus a search over name, phone and occasion.
    - Each card has a calendar date block, an occasion icon, an "In N days / Today / Past" chip
      (`lib/eventInquiry.ts` `daysUntil` / `whenLabel`, tested), guests / venue / branch chips, a Call button and
      a New / Contacted / Closed segmented control.
  - **`ComingSoonSection`:** two shared `Section` cards. Dishes are ranked, each with a vote bar relative to the
    leader (`Progress`) and a Shown / Hidden switch; suggestions sit in a scrolling list with a count badge.
  - **Food Menu form "On the website" block:** it uses the shared `ToggleRow`, and book-ahead has quick picks
    (None · 6h · 12h · 24h · 48h) beside the hours box.
  - Also not browser-checked by Claude (login needed). Typecheck 21 (baseline), 95 tests.
- **Kitchen Posts page (2026-10-24, uncommitted):** `/kitchen-posts` (`pages/KitchenPosts.tsx`, permission
  `settings`, Settings group in the sidebar, visible to Super Admin too: posts are chain-wide). Inline form: title,
  text, up to 10 photos (direct `/api/upload/image`, thumbnails with Remove), a YouTube / Instagram link (the backend
  refuses other links), "Show on the website". Cards have Edit / Hide / Delete (AlertDialog). Service:
  `siteContent.service.ts` `kitchenPostService`. The website shows them at `/kitchen` and on Home.

## Theme, shared UI and responsive audit (2026-11-01, staff app)
Cream/terracotta theme, light and dark, applied to every page (commits on `develop`). Rules to keep:
- **Tokens only.** Colours are HSL triplets in `src/index.css`; a grep for `(text|bg|border)-(purple|amber|emerald|zinc|…)-NNN` in `src/pages` should stay at zero (the receipt paper in `OrderPlacedPrintModal` is the one deliberate exception: receipts print white).
  `--accent` is a pale tint, so **never use `text-accent`** (invisible); use `text-primary`. Status colours stay separate from the palette: light `--warning` is dark amber (`30 92% 30%`, white text), dark `--warning-foreground` is dark brown, so amber buttons use `text-warning-foreground`, never `text-black`. Light `--destructive` is `0 72% 46%`; dark stays the light red `0 84% 60%`.
- **The look lives in the shared primitives, not in pages:** `ui/card` (rounded-xl, layered shadow, `CardTitle` is `text-lg`), `ui/table` (tinted thead, small uppercase headers, `py-3.5` cells), `ui/page-header`, `ui/dialog` + `alert-dialog` (`w-[calc(100%-1.5rem)]`, `max-h-[calc(100dvh-1.5rem)]`, scrolls inside; a tall form used to run off a phone), `date-picker`/`time-picker` triggers (`text-sm`, same as inputs). Don't restyle these per page.
- **Small screens (2026-12-24, owner):**
  - A table on a phone (< 640px) turns each row into a card. `ui/table` does it for every page: `lib/stackTable.ts` (tested) names the cells, `index.css` lays them out. A column headed SN/#/No
    is hidden, the first real column is the title, "Actions" is the last line. `<Table stack={false}>` keeps the columns (My shift's week).
  - The side menu is a drawer below 1024px, tablets included (`use-mobile.tsx` and `ui/sidebar` must use the same width). The Dashboard's section list and Order Monitor's three columns fold there too.
  - Shared primitives take `max-sm:` classes or a CSS variable (`--card-p`), never a base `sm:` class: a page's own `p-4` replaces `p-6` but not `sm:p-6`, which once cut the top off every stat card.
  - Filter bars: two date pickers share the row, dropdowns go two to a row, stat cards two to a row with their icon hidden. New pages copy Sales.
- **Stat card pattern** (Users, Delivery): neutral `Card`, uppercase `text-xs` label, `text-3xl font-semibold tabular-nums` figure, muted icon tile; colour only where it means something (green for money in). No `font-black`/`font-extrabold` (bulk-replaced with `font-bold`/`font-semibold` on every page), no faded background icons.
- **Responsive audit traps:**
  - `AppLayout`'s `<main overflow-auto>` scrolls sideways by itself, so `documentElement.scrollWidth` hides overflow. Measure `main.scrollWidth - main.clientWidth`.
  - A table inside `<CardContent className="p-0">` needs `overflow-x-auto` on that card (the Delivery rider fleet table and three Attendance tables lacked it).
  - Hidden `Tabs` panels aren't rendered, so an audit must click each tab (a synthetic `pointerdown/mousedown/mouseup/click` sequence works in an iframe).
  - A contrast walker in a hidden iframe reports false 1.2–1.6:1 hits (sidebar, tables) right after toggling `.dark`; confirm in the real pane before "fixing".
  - The browser pane is ~430 px wide: judge phone layouts there, not desktop.
- **Dashboard sections load on demand (2026-11-01).** `Dashboard.tsx` no longer calls `reports/dashboard` (it took ~11 s and only supplied the branch name, now `useData().settings.restaurantName`). Each of the 18 report queries is `enabled: <visible flag> && activeSection === "<id>"`, so opening the page fires ~7 requests and a section fetches only when selected. A new section must gate its query the same way. For readable text use solid tokens (`text-muted-foreground`), never `opacity-*` or alpha like `/70`: that is what made Dashboard words look dim.

## CRM and loyalty points (built 2026-12-10/11, on `develop`, not yet on production)
- **Backend:** `modules/crm` (`/api/crm`: overview, a customer's notes, follow-ups, tags/consent, bookings; Super Admin / Admin / Manager) and
  `modules/loyalty` (`/api/loyalty`: branch settings, a customer's points). Website: `GET /website/my/rewards`, `redeemPoints` on quote and order.
- **Data:** `Settings.crmConfig`, `CustomerNote`, `CustomerFollowUp`, `Customer.tags/marketingConsent`, `LoyaltySettings/Member/Transaction`,
  `Order.loyaltyPointsRedeemed`, `Deal.tiers`.
- **Staff app:** `/crm` (permission `crm`: Admin, Manager), Settings → CRM, group + tier on Customers, points at POS and Waiter Panel,
  "Who can use it" on the deal form. **Website:** `/rewards` and points at checkout.
- **Customer groups** (New, VIP, Regular, At risk, Lost) are computed at read time from completed orders (`crm.helpers.ts`), never stored.
  Rules are per branch. Check order: Lost, At risk, New, VIP, Regular.
- **Points are off until a branch Admin switches them on.** Earned on a COMPLETED order (delivery fee excluded), one earn and one redeem per
  order. Spent in whole hundreds, never beside a line deal, taken before the order saves, returned on decline, payment expiry or full cancel.
  An order paid with points cannot have its items edited.
- **Tier = points earned in the last 12 months.** Don't display the stored `LoyaltyMember.tier`.
- **Website loyalty matches only a Firebase SMS-verified phone**, never a typed one, so nobody can use another customer's points.
- **Customer "Due" was removed from the UI** (no credit sales) and the Dashboard's Customer Analytics section moved into `/crm`.
- **Deploy:** `loyalty_transactions` gained a unique constraint, so production's first `db push` needs `PRISMA_ACCEPT_DATA_LOSS=true` once.
- Not built: WhatsApp campaigns (Phase 4). The older `Loyalty.tsx` page is still hidden and is not this feature.

---

## MCP Tools: code-review-graph

**When the `code-review-graph` MCP server is connected, prefer its tools over Grep/Glob/Read for
exploring the codebase**: it is faster and gives callers, dependents and test coverage. The server is
optional and often unavailable (it times out on cold start). When it isn't connected, use
Grep/Glob/Read directly; don't wait for it or retry it.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes` or `query_graph` instead of Grep
- **Understanding impact**: `get_impact_radius` instead of manually tracing imports
- **Code review**: `detect_changes` + `get_review_context` instead of reading entire files
- **Finding relationships**: `query_graph` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview` + `list_communities`

Fall back to Grep/Glob/Read **only** when the graph doesn't cover what you need.

### Key Tools

| Tool | Use when |
|------|----------|
| `detect_changes` | Reviewing code changes — gives risk-scored analysis |
| `get_review_context` | Need source snippets for review — token-efficient |
| `get_impact_radius` | Understanding blast radius of a change |
| `get_affected_flows` | Finding which execution paths are impacted |
| `query_graph` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes` | Finding functions/classes by name or keyword |
| `get_architecture_overview` | Understanding high-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes` for code review.
3. Use `get_affected_flows` to understand impact.
4. Use `query_graph` pattern="tests_for" to check coverage.

## Rider navigation + exact customer location (2026-10-24, uncommitted)
Owner: check the website gets the customer's exact location, and make the rider's "open in maps" show the route
from the rider's location to the customer.
- **Website:** `lib/geo.ts` `getBrowserPosition` used `maximumAge: 600000`, so "Use my current location" could
  return a fix up to 10 minutes old. With `highAccuracy` it now asks for a fresh fix (`maximumAge: 0`) and returns
  the browser's `accuracy` (metres). `LiveLocationField` shows "Accurate to about X m", or, above 100 m (a
  Wi-Fi/IP guess, typical on laptops), "Only accurate to about X … turn on GPS … press Update". Only `{lat, lng}`
  is sent to the server.
- **Rider app (Flutter):** "Navigate" never opened. The manifest's `<queries>` had only `tel`, so on Android 11+
  `canLaunchUrl` returned false for the Maps link and the rider got "Couldn't open maps". It also searched the
  typed address and ignored the pin. Now: `<queries>` has `VIEW` + `https`; `OrderInfo` reads
  `deliveryLat`/`deliveryLng` (the API already sent them); `lib/utils/maps_url.dart` `deliveryDirectionsUri`
  (tested) builds `google.com/maps/dir/?api=1&destination=<pin or address>&travelmode=driving` with no origin, so
  Maps starts from the phone's own location; `DeliveryActions.openNavigation(context, assignment)` calls
  `launchUrl` directly. Checked on a real Android phone: the link opens Google Maps with "Your location" → the
  pin and a Start button. Then tested end to end on the Pixel 7 (release-signed build with `--dart-define` API/SOCKET = staging, rider1, a ZZTEST website delivery order with a pin): Accept → Details → Navigate opened Google Maps "Your location" → the pin. Build note: on this machine Gradle fails with "Unable to establish loopback connection" unless `TMP`/`TEMP`/`java.io.tmpdir` point at a plain path (e.g. `C:gtmp`).
- **Web Rider Portal:** "Navigate to Live Pin" uses the new `lib/maps.ts` `orderDirectionsUrl` (directions, no
  origin; tested). The inbox, Delivery board and Order Monitor keep `orderMapsUrl` (a pin search).

## Production on Railway (2026-10-27)
Production staff app = Railway service **Ovenisto_Software** (`main`, Railpack, port 8080) at
`https://ovenistosoftware-production.up.railway.app`; the Vercel deploy above is retired. `VITE_API_URL` is the production
backend `/api` URL (build-time). Its origin must be in the production backend's `CORS_ORIGIN`. The production DB started
empty, so the first login lands on a chain with no branches: create them in Outlets (phone: 11 digits, `0300-1234567`).

## QA round 2026-10-28/30 (staff app side)
- **`utils/deliveryPayment.ts` `getDeliveryPaymentMode`:** `Pending` / `Unpaid` (a website order not yet paid) is `cod`, matching the backend's
  `computeOrderAmountToCollect`. Before, it fell through to `prepaid` and the Delivery board and assign dialog said "ONLINE PREPAID, 0 collection".
- **Kitchen Panel shows item notes** (`KitchenItemEntry.notes`, red "Note: …" under the dish). Receipts: write `•`, not `&bull;`, inside JS strings in JSX.
- **Dark theme `--destructive` is a light red** (`0 84% 60%` in `index.css`) because pages use `text-destructive` as text; don't lower its lightness.
- **Declining a website booking** (Reservations "New website requests" card) asks for an optional reason via `window.prompt` and sends
  `rejectionReason` with `status: cancelled`; the customer sees it. The card's note says the customer sees "Confirmed" or "Cancelled".
- **The service worker caches the build:** after a deploy, unregister it and delete `caches` before judging what is live.
- The QA recipe (staging flow, rider app on a phone, audits) is in the root guide's "QA round 2026-10-28/30" block.

## QA round 2026-10-31 (staff app side)
- **Every sidebar page needs a `breadcrumbConfig` entry in `AppHeader.tsx`**, or the header reads "Home > Page" (11 pages had none). The header's quick-action labels hide below `xl` and the user name below `lg`, because the header overflowed at ~800 px.
- **My Portal (`EmployeePortal.tsx`):** a day with no published shift reads "Not scheduled" (a default off day still reads "Day Off"); the leave list defaults to the whole year, not "until today", so booked leave shows.
- **Payroll:** a row paid through month end shows no "Next" period; "Next" starts the day after `latestPaidThrough`. Mark Paid pays with no confirmation step (left as is).
- **Validation messages say what is wrong** (Expenses, Stock Adjustments: "greater than 0"); General settings blocks a blank business name or currency before saving.
- **Production batch waste form** wraps (`flex-wrap`) so the Confirm button stays visible at ~800 px.
- **There is no Stock Take page** (`/stock/stock-take` is a 404; its breadcrumb entry is stale).
- Typecheck baseline is still 21 errors (`tsc -p tsconfig.app.json`), 101 tests.

## Gifts + Coming Soon photos (2026-11-02, uncommitted)
- **`components/website/GiftNote.tsx`** shows "Gift for NAME (phone) · Card: message" and renders nothing for an ordinary order. It sits on
  the Website Orders inbox card (under the buyer), the Order Monitor detail, the Delivery board detail and the Rider Portal card. The order's
  own name/phone are the BUYER's on the inbox/Order Monitor; the delivery screens' name/phone are already the recipient's (backend
  `deliveryContact`). `OrderRecord`, `PendingDeliveryOrder` and `AssignmentRecord.order` carry `giftRecipientName/Phone`/`giftMessage`.
- **Settings → Website → Coming soon (`ComingSoonSection.tsx`)**: each dish has a photo (dashed dropzone + preview with Replace/Remove on the
  add form; Replace/Add/Remove on each row) and a description (200 chars, renamed from "Short note"). Upload goes through
  `siteContentService.uploadImage` (`/api/upload/image`). Typecheck 21 (baseline), 103 tests.
- **Regional gift items need no code:** staff add them as ordinary menu items (e.g. a "Gifts" category) in Food Menu.

## Settings redesign (2026-12-14, staff app `develop`)
- Tabs have a live preview beside the form (`components/settings/SettingsPreviews.tsx`): website cart, printed receipt, CRM timeline. `lib/websitePreview.ts` copies the pricing rules of backend `website.pricing.ts`; keep them in step.
- Kitchen posts live at `/settings/website/posts`; `/kitchen-posts` redirects there and the sidebar item is gone. Super Admin reaches them from the Website content page. (This replaces any older mention of a `/kitchen-posts` sidebar page.)
- Settings → Warehouses is a stock flow tree with an inline form (`components/settings/WarehousesTab.tsx`, `lib/warehouseTree.ts`), no popup. The Active switch has no stock check; Delete does.

## Website content staff can edit (2026-12-14/15, develop; no schema change)
Staff app: Settings → Website → "Website content" (Admin edits; Super Admin too). Stored as one JSON row, `SiteContent` id `website`; backend `site-content/websiteContent.ts` (zod schema + `parseWebsiteContent`, which keeps good fields and drops bad ones), staff `GET|PUT /api/site-content/website`, public `GET /api/website/content`. A save replaces a whole top-level key, so the staff editor always sends the full object.
- Fields: logo/hero/social/WhatsApp (earlier), `announcement` (strip above the navbar, 80 letters, optional `/page` link, last day), `faqs` (Contact page, max 12; a row missing question or answer is dropped), `banners` (photo + heading + line for menu, reservation, about, contact, events, kitchen; `PageHero page="…"`), `home` (section order, hidden, per-section heading/line, 3 Events photos), `legal` (Privacy/Terms sections as plain text).
- **Empty always means "keep what the site ships with"**; an older backend that lacks a key just hides the feature.
- Website: `hooks/useSiteContent.ts` is the one reader; `lib/announcement.ts`, `lib/banner.ts`, `lib/homeSections.ts` and `hooks/useHomeText.ts` are the pure helpers. Home renders its sections from a map in `pages/Index.tsx` in staff's order; a section with nothing to show (no deals, no dishes) stays out either way.
- Links must start with `/` (no scheme, no `//`); photos must be https; Privacy/Terms text is rendered as plain text, never HTML.
- Not editable: the Events occasion list (tied to backend `EVENT_TYPES`, the inquiry form's validation).
- **Railway: the website service needs a manual Approve on every deploy** (Hobby plan, one workspace member, commits come from `MAwais08`). Backend and staff app deploy by themselves. Push backend first, then the frontends.
- **The content editor starts from the website's built-in content (2026-12-15).** `WebsiteContentEditor.tsx` `withBuiltInText` fills every empty box on load with what the site ships (hero text and its 3 stock photos, Home headings, banner headings, 5 FAQs, Privacy and Terms as plain text), so staff edit real text and a new photo is added to the 3 hero photos instead of replacing them. The copies live in `src/lib/websiteBuiltIn.ts`; keep them in step with the website (`pages/Index.tsx`, `ContactPage.tsx`, each `PageHero`, `LegalPages.tsx`). Saving writes that text into the `SiteContent` row, so a later change to the built-in text won't reach a branch that already saved.
- **A sticky save bar needs `<main>` to stop scrolling.** `AppLayout`'s `<main>` is `overflow-auto` but as tall as the page (the window scrolls), so `sticky bottom-0` binds to `<main>` and never moves. `pages/Settings.tsx` adds `overflow-visible` to `<main>` while mounted; do the same for any new page with a sticky bar.

## Deal limits, eligibility and deal view (2026-12-20; schema pushed to staging, not committed at time of writing)
- **Corporate and Loyalty members groups (2026-12-26):** `Deal.customerGroups` also takes `corporate` (`Customer.customerType === 'corporate'`, set only by Manager and above on the customer's Edit form; the API answers 403 to others) and `member` (has a `LoyaltyMember` row and the branch has points on). Matching any one picked group is enough; tiers are a second, separate condition. Both need a `customerId` (staff picked the customer, or an SMS-verified website sign-in): a typed phone is not proof (`buyerInGroups`). Deals made only for these groups are hidden from QR ordering and from website visitors who don't have them (`isRecordGroupDeal`).
- **Deal form:** channels, website, branches, groups, tiers and limits are one card, `DealLimitsCard` ("Restrictions, eligibility & channels"), built from `DealChip`. The edit form loads with its own uncached query (`deal-edit`): the persisted react-query cache used to fill it with old values, and saving wrote them back.
- **New `Deal` columns (additive):** `maxUses`, `maxUsesPerCustomer`, `usePeriod` (day | month | null = ever), `maxDiscount`, `customerGroups` (CRM segments), `availableWebsite`, `priority` (only picks among qualifying Minimum Spend deals), `excludedCategories` / `excludedItems` (whole-order deals). `minSpend` now applies to every format; a PERCENTAGE deal may use `flatDiscount` = Rs. off each item instead of a percentage.
- **One rule file:** backend `deals/deal.limits.ts` (`dealUseBlock`, `createOrderWithinDealLimits`, `assertDealUsesAfterWrite` with a row lock). Every new order path must pass the buyer (customer id / phone / website uid) to `revalidateDealLines` and `resolveOrderDiscount`; previews pass `preview: true` when the buyer may be unknown. A per-customer limit needs a phone (walk-ins are refused). Cancelled orders don't count.
- **Cart pricing of a percentage deal** goes through `itemDealDiscount` (staff `lib/deals.ts`; the website has the same rule in its `lib/deals.ts`). Keep them equal to the server's `revalidatePercentageLine`.
- **View:** Deals list → name or eye icon → page `/deals/view/:id` (`pages/DealView.tsx`, laid out like the PDF: basics, items, profit ring from `lib/dealEconomics.ts`, sales from `GET /api/reports/deal-insights`, timing, limits).
- Loyalty "reward" stays the CRM points system, not a deal type.

## UI house rules (2026-12-20, owner)
- **No raw browser controls:** use `components/ui/select`, `DatePicker`, `TimePicker`, `Switch`; never `<select>` or `type="date"`.
- **Every section added or edited gets micro interactions** (staggered rise-and-fade entrance, hover lift, press scale, animated rings/numbers), all behind `motion-safe:`. Reference: `pages/DealView.tsx` (`rise`, `delay`).

## Side menu folders (2026-12-21, client PDF)
- The menu lives in `Ovenisto_Frontend_Software/src/components/layout/navSections.ts` (not AppSidebar); AppSidebar and NavDrawer both render it as collapsible folders.
- **POS menu and Logout (2026-12-23):** POS has no app sidebar, so its toolbar opens the shared `NavDrawer` (pages + Logout), and the Open Register box has its own Logout. With items in the cart the menu stays shut with a message, because leaving POS drops an unsent cart. On phones the toolbar shows icons only and the side sheets stack their tiles two by two.
- New on-screen names (POS keeps its name): Tables, Live orders (Order Monitor), Cancellations, Event bookings, Kitchen screen, Delivery orders, Cash & shift closing (Cash Hub), Wastage & damage (Stock Adjustments), Staff records, HR & attendance, Users & access, My shift (My Portal). Routes and permissions did not change.
- A nav change must keep `__tests__/navSections.test.ts` passing: it fixes which permission each page needs.

## Account rules (2026-12-21, client PDF "Users and security")
- Rank: Super Admin > Admin > Manager > everyone else. A non-Super-Admin creates, gives or manages only roles below their own (so only a Super Admin makes an Admin).
- Nobody changes their own account through `/users/:id` (name and password are on Profile).
- Accounts are never deleted (no `DELETE /users/:id`). Suspend = `status: inactive`, which also drops open sockets and applies at once.
- Backend rule: `modules/users/user.access.ts`; staff mirror: `src/lib/userRank.ts`. Keep them in step.
- `lastLogin` is written only at sign-in, not on token refresh: never use it to judge whether an account is in use (that is `lastSeenAt`).
- **Account approval (owner's rule, 2026-12-22; differs from the client PDF):** the Super Admin owns the chain and a
  branch Admin owns their branch, so their changes apply at once (still rank-limited: an Admin can't make an Admin).
  A Manager's new account becomes an `AccountApproval` row (`account_approvals`, pushed to staging 2026-12-21). A new account is saved `status: 'pending'` and login refuses it;
  a rejected one becomes `'rejected'` and frees its employee record. Its email can be requested again (createUser reuses the rejected row). A branch Admin (own branch, roles below Admin) or the Super Admin approves, never their own request,
  and not for a new account without an employee record (except Super Admin / Admin / Customer Screen). Rules:
  backend `users/user.approval.ts` (tested), staff mirror `src/lib/accountApproval.ts`. A pending/rejected account's status
  changes only through its request (PUT gives 400); a second open request of the same type gives 409 (checked under a
  `FOR UPDATE` lock on the user row).
- **Activity log:** `ActivityLog` (`activity_logs`), written in the same transaction as each account change, plus sign-in,
  wrong password and refused sign-in. Endpoints: `GET /users/approvals` (Super Admin all, Admin/Manager own branch),
  `POST /users/approvals/:id/decide` (Super Admin; Admin own branch), `GET /users/activity` (Super Admin, Admin; branch-scoped). The staff
  Users page shows them as tabs (Accounts, Approvals, Activity) (`components/users/AccountApprovals.tsx`, `AccountActivity.tsx`); no
  separate pages or menu items.
- `GET /users/activity` also takes `from`/`to` (PKT dates) and `type` (`signins` | `problems` | `changes`), via pure `activityWhere` (tested). On desktop only the list under each tab scrolls. The tab groups rows by PKT day and folds repeats (`lib/accountActivity.ts`). A Manager has the `users` permission: Accounts (view only), Approvals and Add User Account, no Activity.
- The account transactions use `{ timeout: 20000 }`: the 5 s default hit P2028 over the public DB proxy.
- **Leaving a job suspends the login (2026-12-22):** terminate, deactivate and an edit to `inactive` all go through `endEmployment`
  (`employees/employee.controller.ts`): employee row, login and activity row change in one transaction, then sockets drop. It uses the
  same rank rules (`employmentEndError`), so an Admin can't end a peer's employment and nobody ends their own. A rehire does not
  switch the login back on (Users & access does). A pending account whose employee has left can't be approved.
- **Online now (2026-12-22, client voice note):** `GET /users/online` (Manager+, branch-scoped) returns the ids of staff whose app
  holds an open socket (`onlineUserIds` in `socket.ts`); nothing is stored. `AuthContext` opens the socket for every signed-in
  user so any page counts. Closed app or no internet = offline, even without a logout. Users & access polls it every 60 s.
- **Unused accounts (2026-12-22, client PDF):** an account with no signed-in request for 30 days is suspended (`users/user.unused.ts`).
  No timer: checked at sign-in and when `GET /users` loads. The clock is `User.lastSeenAt` (default now, so a deploy gives everyone a
  fresh 30 days); `authenticate` moves it at most once an hour. Anything that sets `status: 'active'` must also reset it. Super Admin
  is exempt. The staff login page shows the server's own reason (suspended, waiting for approval, unused).
- **Authenticator code (2026-12-22, client PDF):** Super Admin and Admin sign in with password, then a 6-digit app code. `POST /auth/login` answers
  `{ twoFactor: 'setup' | 'code', challenge }` instead of tokens for them; `POST /auth/login/verify` finishes it. No `user_two_factor` row = the next
  sign-in shows the QR. Rules in backend `auth/auth.twofactor.ts` (tested). Traps: `authenticate` accepts any JWT made with `JWT_SECRET`, so the challenge
  has its own derived secret; keep `/auth/login` in the verify path or staff `api.ts` treats a wrong code as an expired session; the stored secret is
  encrypted with a key from `JWT_SECRET`, so changing that needs the `user_two_factor` rows deleted. New phone: Profile (password + code). Lost phone and
  backup codes: a Super Admin presses Reset code on Users & access; a lone Super Admin needs the row deleted in the database. Test scripts can't get an
  Admin token with a password alone any more: use a ZZTEST account and compute the code. Never enrol the shared staging accounts in a test.
- **Staff alerts (2026-12-22, owner: "poore software ke alerts"):** the bell shows what needs a person now. Backend `modules/alerts`: `GET /api/alerts` works
  each alert out at read time from existing rows (no table, no timer, no writes). Who gets which kind is `ROLE_ALERTS` in `alert.rules.ts` (tested): only people
  who can act on it, own branch only; Super Admin gets money, returns, accounts, main-warehouse demands and Admins' leave, not daily branch noise. A new kind
  needs a source in `alert.service.ts`, the role list and an entry in staff `components/alerts/alertMeta.ts` (icon, page, the permission that page's route needs).
- **Discount alert (2026-12-22, owner):** Settings → General → Operations → "Discount alert (%)" (`Settings.discountAlertPercent`, per branch, null = off). `big_discount` goes to Super Admin,
  Admin and Manager when hand-typed discounts (the POS "Disc" box, lines without a `dealId`) are above that share of the whole bill (`handDiscount`, tested). Deals, promo codes and points
  never count. It is worked out at read time, so a changed limit also applies to the last 7 days of orders. The public settings read hides the limit.
- Staff side: one `AlertsWatcher` in `App.tsx` (so POS counts too) refreshes on socket events and every 120 s while the tab is visible, then shows one toast and one
  beep per refresh. New = an alert key this browser has not shown this user (`ovenisto_alerts_seen_<userId>`), never a timestamp. The first load after sign-in is
  silent. Website bookings keep the sound of `WebsiteReservationsWatcher`. `AlertsBell` sits in three headers: AppHeader, Dashboard, Order Monitor.
- **Branch Wi-Fi rule (2026-12-23, client):** staff can use the app only from the branch's own internet. Settings → Branch Wi-Fi (Admin own branch, Super Admin any;
  permission `branch-network`), table `BranchNetwork`, no row = off. One "branch computer" keeps a secret in its browser and reports its public address (on load, on
  `online`, every 4 minutes, signed out too), so no static IP is needed. Super Admin, Admin and Rider are exempt. Backend `modules/network` (rules tested).
  - **Away from the branch, staff can still sign in, but only for their own schedule and leave (owner, 2026-12-24).** The list is `openAnywhere` in
    `network.rules.ts` (tested); `authenticate` / `optionalAuth` answer everything else with **403 `code: 'OFF_BRANCH_NETWORK'`** (never 401, which would sign the person out), and
    `socketAuth` refuses the socket. So a new route is shut until it is added there. `req.user.offNetwork` marks such a request: a Manager then gets only their own leave, not the team's.
  - Staff app: `login` and `/auth/me` return `offNetwork`, kept on `user`. `hasPermission` is then true only for `my-portal` (menu, shortcuts, watchers); `ProtectedRoute` asks `roleCan` instead, so POS
    stays mounted under the `BranchNetworkGuard` cover and keeps its cart. My shift shows only Schedule and Leaves. The app reopens by itself within 15 s of being back. Offline orders stay pending.
  - A session keeps working for 5 minutes after its last request from the branch (per token, in memory). A new sign-in gets no grace. The rule is cached 15 s per branch.
  - **The caller's address is `X-Real-IP` (`callerAddress`), not `req.ip`:** on Railway `req.ip` is a proxy that changes between requests (seen on staging 2026-12-23), so a
    limiter keyed on `req.ip` counts loosely. The staff sign-in limiter uses `callerAddress` (2026-12-24); the website limiters still use `req.ip`.
- Not built: device registration, sign-in only during a shift, alerts by email or WhatsApp. The daily summary is skipped (owner, 2026-12-23).

## Dashboard "Compare Months" section (2026-12-22, owner)
- Built instead of the client PDF's separate "Business overview" page: `components/dashboard/PeriodComparison.tsx`, group Sales & Revenue, same `reports` gate as Net Profit.
- It calls `GET /reports/net-profit` twice (that endpoint now also returns `orders`), so its figures always equal the Net Profit section. Its query key starts with `net-profit`, which is how `refreshSalesSections` reaches it.
- "This month so far" is set against the SAME days of last month (1–22 Dec against 1–22 Nov), never the full month; "Last full month" compares whole months. Dates: pure `lib/comparePeriods.ts` (tested).
- Colour means good or bad, not up or down: lower expenses are green. Food cost is neutral because it follows sales.

## Passwords (owner, 2026-12-24)
- **Temporary password:** one an Admin sets (new account or edit) turns on `User.mustChangePassword`. Sign-in then answers `{ passwordStep, challenge }` with no tokens; `POST /auth/login/password` saves the
  person's own password and goes on (an Admin still gets the authenticator step). Customer Screen accounts keep the given one. A client that doesn't send `setPassword: true` (the rider app) gets a 403 telling
  the person to sign in once on the staff website.
- **Forgotten password:** `POST /auth/forgot` emails a 6-digit code, `/auth/forgot/reset` takes it. Same signed challenge as the website reset (no table). The answer never tells whether the email has an account.
- **Any password change ends every older session** (`passwordChangedAt` against the token's `iat`, checked in `authenticate`, `optionalAuth`, `socketAuth` and refresh). Profile's change returns new tokens for this device.
- At least 8 characters: backend `auth.password.ts`, staff mirror `lib/password.ts`.
- **Email goes through `utils/mail.ts`:** Resend's HTTPS API with `RESEND_API_KEY` + `MAIL_FROM`. Railway blocks SMTP below the Pro plan. Without them a hosted server answers 503. The website's reset uses it too.

## Net profit and break-even (2026-12-25)
Sales − GST − food cost − food loss − missing stock − cash short − expenses − salaries (Payroll, on the day paid). Rules: backend `reports/profit.rules.ts`. Break-even = the last 30 days, `?breakEven=1`.
`Expense.date` and `Purchase.date` are dates without a time: never filter them with the PKT-shifted `parseDateRange`. Cash short comes from Cash Hub settlements only, not the register closing.

## Recipe and add-on units (2026-12-26)
- `FoodRecipe.qtyPerUnit` is stored in the **ingredient's own unit** (the one it is priced and stocked in). `PUT /menu/items/:id/recipe` converts from `usageUnitId`, and only `GET /menu/items/:id`
  and `/recipe` turn it back for the form. Stock, POS, website and reports read the stored figure: never convert it again. Rules: backend `menu/recipe.units.ts`. A unit that doesn't convert is refused (400).
- `MenuItemModifier.qty` / `variantConfig[].qty` is what one portion of an add-on takes, also in the ingredient's unit; the form converts before saving. An order's `modifierIds[].qty` counts portions.
  Left at the default 1, one portion takes a whole KG.
- Self-order (QR) orders don't store `modifierIds`, so their add-ons take no stock yet.

## Order feedback (2026-12-26)
- A signed-in website customer rates their own **completed website order, once, for 7 days** (`POST /website/orders/:id/feedback`). Rules and limits: backend `feedback/feedback.rules.ts`.
  `OrderStatusView.feedback` = `{ open, given, points }`; that view is public by link, so it never carries what the customer wrote.
- **Free item for points (2026-12-26):** `LoyaltySettings.rewards` = `[{ id, menuItemId, variantId, points }]` per branch, set by the branch Admin in Settings → CRM ("Free items for points", max 12). An order sends only `rewardId` (staff `POST /orders`, website quote and order); `planReward` checks the balance and the server adds a normal line "<dish> (Free reward)" at Rs. 0, so stock, kitchen, receipt and food cost treat it like any dish. Its points go in `Order.loyaltyPointsRedeemed`, so cancel gives them back and the order's items can't be edited.
- **A free reward is the order's one discount** (`rewardBlock`): refused with a deal, promo code, points money or any manual/item discount, and no Minimum Spend deal or first-order offer is added. It needs at least one paid item. On POS and the Waiter Panel it is a cart line with `rewardId` (removed by itself when the customer changes or another discount is given); the website needs the SMS-verified phone. The Waiter Panel offers it the same way; QR ordering does not.
- **50 points for any rating** (`FEEDBACK_POINTS`), only where the branch has loyalty on. `LoyaltyTransaction.type = 'feedback'`; it counts for the tier (`EARNING` in `loyalty.service.ts`). Never tie points to stars or to Google reviews.
- **Complaint** = 1-2 stars, a dish marked "Not good", or a ticked problem. Status: new -> (awaiting_approval) -> resolved. A Manager's refund, free item or discount waits for the branch Admin;
  a refusal reopens it. Every action is its own `FeedbackAction` row: that is the log, never overwrite one.
- Staff page `/feedback` (permission `crm`), alert kind `complaint` (Admin, Manager). The money given is shown there and is **not** in Net Profit: a till refund already shows as cash short, a free item's food as food cost.
- Not built: dine-in and POS feedback, photos, video, voice notes, scratch card, lucky draw.

## Business overview page (2026-12-26)
- Staff page `/business-overview` (permission `reports`), one call: `GET /reports/overview?from&to&beforeFrom&beforeTo`. It is built on `loadProfit`, the Net Profit loader, so both always agree. **Every figure is without GST.**
- **GST in the Dashboard (owner, 2026-12-26):** a report that shows profit starts from `netSale(order)` = total − tax and takes food cost from `soldFoodCost` (channel, category, top items, deals and the deal page, staff, outlet,
  Net Profit, Business overview), so they all agree. Reports about money received keep GST: Payment Method, Order Timing, Cash Hub, the Sales page. Each section says which it is.
- Groupings: backend `reports/overview.rules.ts` (tested). The day starts at 6 AM. Self Order counts as dine in. Menu check = Kasavana and Smith: popular at 70% of an even share of plates, earns well at the average profit of a plate.
- A dish without a recipe has an unknown food cost, not 0: its profit shows as a dash and it stays out of the menu check.
- "Today" is set against the same weekday last week, "Last 7 days" against the 7 before (`lib/comparePeriods.ts`). Labour cost is the salary paid in those days.
- Left out on purpose: industry prices, effect of a price rise on sales (no data for either), stock forecast (needs a few months of real sales).

## Stock count and QR add-ons
- **Stock count (2026-12-26):** staff page `/stock/count` ("Stock count", permission `stock`); `GET/POST /stock/takes`, rules in `stock/stock.count.ts`. One POST = one finished count of ONE warehouse: only the ingredients sent change, each `WarehouseStock` is set to the count, `Ingredient.currentStock` moves by the difference, missing stock leaves `StockBatch` first to expire first. The difference is worked out against the stock at the moment of saving, under a row lock. Its value (purchase price) is the "missing stock" line of Net Profit. Warehouses per role are the same as Wastage & damage. The old start/complete pair, which overwrote the chain-wide stock, is gone. Half-typed counts stay in localStorage per warehouse.
- **QR orders carry `modifierIds` (2026-12-26)**, so their add-ons take stock like POS and website orders.

## Customer bill (2027-01-01)
- `OrderPlacedPrintModal`: logo on top = the website's logo (`/website/content`, set in Settings → Website → Website content by a branch Admin; built-in `public/logo.webp` when none). At the bottom the
  "Receipt message" (`receiptHeader`, never printed before), branch address, phone and site. Text is escaped (`escapeDeep`) before it becomes print HTML, and it prints once (no `onload` print).
- Keep it like the website's `components/orders/Bill.tsx`. **No FBR mark on a bill until the branch is really connected to FBR.**

## Tax tab and PRA number (2027-01-01)
- Settings → Tax (`components/settings/TaxTab.tsx`, `services/tax.service.ts`), only for Super Admin and Admin (module `tax-authority`, in no role's list on purpose).
- `OrderPlacedPrintModal` asks `POST /tax/bill/:orderNumber` when a bill is shown; that reports the bill first if it is paid. Print waits for the answer (5 s at most on the server). Not connected or no internet = the bill prints as before.

- **Super Admin may add and edit staff (owner, 2027-01-01):** Staff records adds to the branch chosen at the top; with "All Outlets" it asks for one first. The July 2026 rule that hid the button from them is gone.
