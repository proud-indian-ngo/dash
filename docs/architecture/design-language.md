# Design language

The dashboard uses the **product** language of `@proudindian/design` (pi-design), never the playful **brand** language of the website and print. They share only the logo, sky colour and fonts. "The brand" or "Proud Indian style" for a dashboard screen means the product language.

## Sources of truth

| What | Where |
|---|---|
| Product rules (colour, type, shape, density, components, tables) | pi-design brand guide appendices A1–A2 (`brand/Proud-Indian-Brand-Guidelines.pdf`, pages 29–31) |
| Which language a surface uses | pi-design `AGENTS.md` |
| Token mapping into shadcn | `packages/design-system/styles.css` (`:root`, `.dark`, `@theme inline`) |
| Status and Tag | `apps/web/src/components/shared/status-badge.tsx` |
| Tables | `apps/web/src/components/data-table/data-table-wrapper.tsx`, `.agents/skills/create-data-table/SKILL.md` |

Token and rule changes start in pi-design; the dashboard then bumps the tag and maps tokens in `styles.css`. Edits under `packages/design-system/components/**` stay class-level. The exception is the reui data-grid renderers, which carry behaviour fixes no wrapper can reach; the drag table's body cells follow their header rather than registering their own sortable, because dnd-kit keeps one draggable per column id.

## Never in the dashboard

- `.pi-*` classes (`pi-btn`, `pi-chip`, `pi-card`, `pi-sticker`, …), `@proudindian/design` React components, `PiRoot`.
- Imports of `@proudindian/design/css`, `/primitives.css`, `/styles.css` or `/shadcn.css`. Import only `theme.css` and `fonts.css`.
- Doodles, illustrations, polaroids, tape, tickets.
- Paper backgrounds (`bg-paper`, `bg-surface-paper`), ink offset shadows (`shadow-ink`), pill and 14–26px radii (`rounded-pill`, `rounded-14`).
- Bricolage Grotesque at 800; display type for anything except page titles, big numbers and dates.
- Marigold or the Donate colour. It is never a status.
- Hard-coded hex, brand utilities (`bg-sky`, `text-ink`) and Tailwind palette colours (`text-green-600`, `bg-amber-50`).
- Redrawn or restyled logos. Use the files in `@proudindian/design/logo/` as appendix A1 describes. After upgrading the package, rerun `scripts/sync-brand-assets.sh` to refresh the favicons, manifest icons and email logo.

## Tokens

- Colour: shadcn utilities (`bg-background`, `bg-card`, `text-muted-foreground`, `border`, `bg-primary`). They carry dark-mode values, so no `dark:` colour pairs.
- Status colour:
  - positive text and icons: `text-success-foreground`;
  - dots and bars: `bg-success`;
  - negative: `text-destructive`;
  - warning notice: `border-warning/30 bg-warning/10 text-warning-foreground` (`dark:bg-warning-foreground/10`).
- Charts: `--chart-*` tokens.
- Active nav item, tab or toggle: sky ink on sky wash (`bg-sidebar-accent text-sidebar-accent-foreground`). This is the only active state.
- Type: Geist (`font-sans`) at 13px (`text-sm`) for reading text. Page titles, big numbers and dates use `font-display font-semibold` (Bricolage 600). Amounts, dates, counts, IDs and emails in tables use Paper Mono (`font-mono`), applied by column `meta.kind`.
- Table header icons: a column that means a domain concept (Programme, Center, Vendor) sets `meta.icon` from `COLUMN_ICONS`, so the concept looks the same in every table.
- Radii: theme only (`rounded-md`, `rounded-lg`, `rounded-xl`). Hairline borders, no offset shadows.
- Sizes: buttons 32px. Inputs, selects and date pickers 36px, except the 32px table toolbar search. One-line table rows 36px.
- Touch: size targets with `pointer-coarse:`, not phone breakpoints, so tablets get them too. Controls reach at least 36px, most 40px.
- Scrollbars: native scrollers already get a themed bar, so containers need no scrollbar classes. Use `ScrollArea` only where a native bar can't do the job, such as a horizontal bar that must stay visible on macOS overlay scrollbars. Sideways scrollers (tab lists, view tabs) hide their bar and use `scroll-fade-x`.

## Status and labels

- `StatusBadge` for anything that can change; `Tag` for fixed labels.
- Colour never carries meaning alone.

## Copy

- Sentence case for actions ("Add member"), action dialog and page titles ("New reimbursement"), form and detail labels ("Expense date"), and status badges ("Interest pending").
- Names of things keep their case: sidebar items, column headers, page names ("Vendor Payments", "Created By"), and Kalakriti domain nouns (Edition, Competition, Category, Session, Division, Entry, Venue, Center, Student, Guardian, Liaison, Judge), so "Add Venue" and "Age Category".
- Submit and confirm buttons name the thing ("Submit reimbursement", "Save changes", "Delete team"), never a bare "Submit", "Save", "Create", "Delete" or "OK".
- The sign-in verb is "Log in".

## Dates

Use the formats in `apps/web/src/lib/date-formats.ts`, which match `en-IN` `Intl` output.

- Lists show minutes. Only audit and job detail sheets show seconds.
- `ISO_DATE` only for keys, URLs and input values.
- No ad-hoc format strings or bare `toLocaleString()`.
- Immich album names keep their original format so existing albums still match.

## Layout and navigation

Hide desktop-only content with CSS breakpoints from the first render. A viewport hook resolves too late to prevent a brief mobile layout shift.

### Page headers

Every app page starts with `PageHeader` (Kalakriti pages with `KalakritiPageHeader`):

- Title, with a `StatusBadge` or `Tag` beside it, then an optional muted line.
- List and form pages: a one-sentence `description` of the page's purpose. Detail pages: `meta`, short facts (team, date, requester, city) joined with dots.
- Actions on the right: at most one primary button (a list's "Add …" lives here, not in the table toolbar), one or two outline buttons, everything else in `PageHeaderMenu` with destructive actions last.
- A kicker is muted text ("Kalakriti · 2026"), never spaced capitals.

### Sidebar and phone navigation

- Phones have no sidebar; `MobileTabBar` replaces it. Anything fixed to the bottom on phones, toasts included, sits above `--mobile-tab-bar-height`. Form and import pages and records in edit mode hide the bar so their actions own the bottom edge.
- Notifications have one entry point, `NotificationBell`. Unread shows on the bell, not the avatar, and the account menu does not list notifications.
- Notification titles keep a leading emoji for WhatsApp and email; the inbox strips it.

### Settings

- Sections are listed once in `apps/web/src/lib/settings-sections.ts`, which feeds the nav, breadcrumbs and each section's `PageHeader`.
- Settings are `SettingsRow`s in a `SettingsCard` (label left, control right); a row holding a switch or checkbox is `inline`. Lists are `SettingsListItem`s in one framed card with an outline "Add …" button above and row actions in a `ResponsiveActionMenu`.
- A long form ends in `SaveBar`.
- Forms are one column, `max-w-md` to `max-w-xl`.

### Detail pages

- Say each fact once. Identifying facts (team, when, where, privacy) go in the header `meta`.
- Main column: working content in tabs, the list people act on first (an event's Volunteers). Counts go in tab labels only.
- Right column: one `Details` card of label and value, omitted when empty.
- Lists inside a page: one framed list (`divide-y rounded-lg border`) of about 44px rows, not a card per row. Row actions go in a `ResponsiveActionMenu`, not text buttons.
- Build from `@/components/shared/record-detail`. History entries read as actions ("Invoice submitted"), never the stored code.
- One filled button per page: the step that is actually waiting. An admin override of a later status is outline.

### Detail sheets

- Use `Sheet` from `@/components/shared/responsive-sheet` with `DetailSheetHeader`, following the page-header rules.
- Sheet actions match the record's row menu. None at the sheet bottom; section actions ("Add role") stay with their section.

### Agenda lists

Time-based lists that are not tables follow the events page: Upcoming and Past tabs, one framed list under muted date bands, and a fixed window with "Show next 30 days". On phones tags move to the second line and long names wrap.

### Dashboard and analytics

- Dashboard counts are the list pages' stat chips. The "Waiting for you" chip and the review panel share `countPendingReviews`, so they never disagree.
- Each analytics panel is a `ChartCard`. Rankings use `RankedBars`, not bar charts with wrapped labels or donuts.
- Panel grids set `*:min-w-0` so charts cannot widen the page on phones.

## Components

- Tables: `DataTableWrapper`. On phones, mark as `compact: "primary"` the facts a person scans for (who, when, how much); a status badge reads on its own, so it goes in that line. Leave out a missing fact with `useCompactTable` instead of showing a bare dash.
- Keep advanced filter editors and custom-range calendars out of the initial table bundle. Quick-filter chips, presets and row filtering stay eager.
- Cancel pending table-search URL writes when navigation leaves the page. Waiting for unmount is too late: the old table stays mounted while destination code loads, and its delayed write can interrupt navigation.
- Menus: `ResponsiveActionMenu` for row and page menus. Every item needs a Hugeicons icon; destructive items go last, after a divider. Permission checks and confirmations stay with the caller, not inside the menu.
- Undoable one-click actions: `deferAction` from `@/lib/deferred-actions`. Deletes: a confirmation dialog.
- Dialog widths: `sm:max-w-(--dialog-sm)` for confirms and one-field prompts, `--dialog-md` for most forms, `--dialog-lg` for long or two-column forms.
- Import dialogs from `@/components/shared/responsive-dialog` or `responsive-alert-dialog`; lint rejects the design-system ones. They become bottom drawers on phones. Only the file viewer and payee signature collection are full screen on phones instead, because a drawer swipe would fight their content (scrolling pages, the pen); each is a listed lint exception. Page-like dialogs opt out of the banded desktop style with `data-plain`.
- Date pickers open through `ResponsivePicker`, because a popover opened mid-form on a phone lands off-screen.
- An invalid field keeps its label neutral; its red outline and the message below carry the error.
- `FormActions`: Cancel then verb, right-aligned, except scan panels, which keep the action left (away from toasts, for repeated scans).
- Loading: a skeleton with the loaded page's layout, from `@/components/shared/page-skeleton`. Spinners only for actions in progress and inside dialogs.
- Empty and error states: `NotFoundState` and its variants (`RecordNotFound`, `ErrorState`), no illustrations. Outside the app layout, `StandalonePage` frames them.
- Tips: `TipStrip`, for something people would not discover. At most one per page, with a stable `id`.
- Sign-in screens use `AuthLayout`: a flat info-wash panel, no illustrations or animation.

## Motion and hover

- Overlays use the app curves (`--ease-out-expo`, `--ease-out-sheet`), never default `ease`. Menus, popovers, selects and comboboxes enter in 120ms (tooltips 100ms) and leave in 100ms; dialogs take 150ms; sheets and the sidebar 200ms.
- Route changes have no root crossfade, so frequent navigation does not wait for decorative motion or compete with another view transition.
- Use Tailwind v4 `hover:` (hover-capable devices only), not raw `:hover` CSS.
- The global `prefers-reduced-motion` rule in `styles.css` turns all motion off.
