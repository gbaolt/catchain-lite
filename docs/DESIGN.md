# DESIGN.md

UI design system, visual tokens, and workflow rules for CATchain-Lite (`apps/web`). Every rule here applies when designing in Paper or implementing UI in `apps/web`.

## 1. Design workflow (Paper-first)

Before implementing any large UI task (a new page, app shell, major section, or multi-step role workflow), design it in Paper through the Paper MCP first:

1. Sync the preset `b1ZhgOWyw` tokens into the Paper file.
2. Create artboards for desktop (`1440px`) and mobile (`390px`) views of the target screen or section.
3. Inspect the rendered artboards with `get_screenshot` and confirm hierarchy, spacing, states, and copy before writing React code.
4. Implement in `apps/web` matching the approved Paper artboard and the token names below.

Small bug fixes and single-component edits may go straight to code while following every rule in this file.

## 2. Base kit and libraries

- **shadcn/ui preset:** `b1ZhgOWyw` (`style: base-lyra`). Initialize with the `shadcn` skill using `--preset b1ZhgOWyw`.
- **Primitives:** `@base-ui/react` (Base UI, not Radix).
- **Icons:** `lucide-react`. Inside `Button`, pass `data-icon="inline-start"` or `data-icon="inline-end"` with no manual `size-*` class so the button variant sizes and spaces the icon.
- **Charts and data UI:** `uisdk` (and Bklit UI where needed) styled with the preset `--chart-1` to `--chart-5` tokens. Do not add Recharts.
- **No hand-rolled controls:** Build every button, form (`Field`), table, dialog, popover, menu, badge, empty state (`Empty`), and loading state (`Skeleton`) from shadcn components. When a primitive is missing, add it with the shadcn CLI first before writing feature markup.

## 3. Tokens from preset `b1ZhgOWyw`

Base color: `zinc`. Menu style: `menuColor: default-translucent`, `menuAccent: subtle`. Radius base: `--radius: 0.625rem`.

### Typography

- **Sans and headings:** `Geist` (`font-geist`), with `--font-heading: var(--font-sans)`.
- **Numeric alignment:** Apply `tabular-nums` to all tonnes CO2e, basis-point CI scores, reward/buffer splits, gas values, block numbers, timestamps, and serial ranges.
- **Cryptographic values:** Render wallet addresses, transaction hashes, and `bytes32` document SHA-256 digests in monospace (`font-mono`) with truncation and a copy action.

### Color tokens (OKLCH)

| Token | Light | Dark |
| --- | --- | --- |
| `--background` | `oklch(1 0 0)` | `oklch(0.141 0.005 285.823)` |
| `--foreground` | `oklch(0.141 0.005 285.823)` | `oklch(0.985 0 0)` |
| `--card` | `oklch(1 0 0)` | `oklch(0.21 0.006 285.885)` |
| `--card-foreground` | `oklch(0.141 0.005 285.823)` | `oklch(0.985 0 0)` |
| `--popover` | `oklch(1 0 0)` | `oklch(0.21 0.006 285.885)` |
| `--popover-foreground` | `oklch(0.141 0.005 285.823)` | `oklch(0.985 0 0)` |
| `--primary` | `oklch(0.21 0.006 285.885)` | `oklch(0.92 0.004 286.32)` |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.21 0.006 285.885)` |
| `--secondary` | `oklch(0.967 0.001 286.375)` | `oklch(0.274 0.006 286.033)` |
| `--secondary-foreground` | `oklch(0.21 0.006 285.885)` | `oklch(0.985 0 0)` |
| `--muted` | `oklch(0.967 0.001 286.375)` | `oklch(0.274 0.006 286.033)` |
| `--muted-foreground` | `oklch(0.552 0.016 285.938)` | `oklch(0.705 0.015 286.067)` |
| `--accent` | `oklch(0.967 0.001 286.375)` | `oklch(0.274 0.006 286.033)` |
| `--accent-foreground` | `oklch(0.21 0.006 285.885)` | `oklch(0.985 0 0)` |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` |
| `--border` | `oklch(0.92 0.004 286.32)` | `oklch(1 0 0 / 10%)` |
| `--input` | `oklch(0.92 0.004 286.32)` | `oklch(1 0 0 / 15%)` |
| `--ring` | `oklch(0.705 0.015 286.067)` | `oklch(0.552 0.016 285.938)` |
| `--chart-1` | `oklch(0.809 0.105 251.813)` | `oklch(0.809 0.105 251.813)` |
| `--chart-2` | `oklch(0.623 0.214 259.815)` | `oklch(0.623 0.214 259.815)` |
| `--chart-3` | `oklch(0.546 0.245 262.881)` | `oklch(0.546 0.245 262.881)` |
| `--chart-4` | `oklch(0.488 0.243 264.376)` | `oklch(0.488 0.243 264.376)` |
| `--chart-5` | `oklch(0.424 0.199 265.638)` | `oklch(0.424 0.199 265.638)` |
| `--sidebar` | `oklch(0.985 0 0)` | `oklch(0.21 0.006 285.885)` |
| `--sidebar-foreground` | `oklch(0.141 0.005 285.823)` | `oklch(0.985 0 0)` |
| `--sidebar-primary` | `oklch(0.21 0.006 285.885)` | `oklch(0.488 0.243 264.376)` |
| `--sidebar-primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.985 0 0)` |
| `--sidebar-accent` | `oklch(0.967 0.001 286.375)` | `oklch(0.274 0.006 286.033)` |
| `--sidebar-accent-foreground` | `oklch(0.21 0.006 285.885)` | `oklch(0.985 0 0)` |
| `--sidebar-border` | `oklch(0.92 0.004 286.32)` | `oklch(1 0 0 / 10%)` |
| `--sidebar-ring` | `oklch(0.705 0.015 286.067)` | `oklch(0.552 0.016 285.938)` |

## 4. Surfaces, layout, and spacing

- **Full-width data views:** List pages, tables, event timelines, and the public dashboard span the full content width with equal side padding. Do not cap list columns with `max-w-*`. Form pages (goal declaration, project registration, monitoring report, verification scoring) may cap at a comfortable reading width.
- **Three-tier radius hierarchy:** Modals and popovers (`Dialog`, `Popover`) use `rounded-lg`. Form inputs (`Input`, `Textarea`), button/toggle groups, and menus (`Select`, `DropdownMenu`) use `rounded-md`. Menu items inside menus use `rounded-sm`.
- **Tabs under page headers:** Omit the top border between a page header and its tabs so they read as one block; keep only the bottom border under the tab strip.
- **Forms use `Field`:** Use `FieldSet`, `FieldLegend`, `FieldGroup`, `Field`, `FieldLabel`, and `FieldDescription` for every form. Never use raw `<fieldset>`, `<legend>`, or `<label>`.
- **Empty and error states:** Use shadcn `Empty` centered inside its content region with an icon, a title, one sentence, and at most one action. A failed RPC or `getLogs` query renders its error state (with retry), never an empty-data state.
- **Truncating flex rows:** Any `Button` containing `<span className="truncate">` inside a flex row sets `min-w-0 shrink`, and every flex ancestor between it and the bounded container sets `min-w-0`.

## 5. Domain-specific UI rules

- **Role-scoped navigation:** Group actions by on-chain role (`Entity`: goals, projects, monitoring reports, retire, certify; `Certifier`: assigned queue, validate, verify; `Manager`: assign certifier, approve issuance, revoke, weights and affiliations; `Public`: registry totals, CI history, project timeline, browser SHA-256 verifier, NYC simulation). Read-only public pages must work without a connected wallet.
- **State badges:** Render each project state (`REGISTERED`, `ASSIGNED`, `VALIDATED`, `REJECTED`, `REPORTED`, `VERIFIED`, `ISSUED`, `REVOKED`) with an explicit text label, never color alone. Use `destructive` styling for `REJECTED` and `REVOKED`.
- **Credit separation:** Always display tradeable `reward` credits and non-transferable `buffer` credits in separate columns or rows, with `buffer` explicitly marked locked.
- **CI breakdown:** Show both the integer basis-point score (`0` to `10,000 bps`) and percentage equivalent (`0.00%` to `100.00%`), plus the 5 objective and 5 subjective criteria with their source (`on-chain` vs `certifier-attested`).
- **Document integrity check:** Hash uploaded PDFs locally in the browser with Web Crypto (`SHA-256`) and show one of three explicit states against the on-chain `bytes32` hash: match, mismatch, or no on-chain hash.
- **Wallet and transaction feedback:**
  - Wrong chain (`chainId` not `31337` or `11155111`): show an inline banner with a single-click switch action.
  - Pending transaction: show transaction hash and confirmation progress without wiping form state until confirmed.
  - Reverted transaction: surface the exact Vyper revert string (`'bad state'`, `'buffer locked'`, `'gap not covered'`, `'weights locked'`, etc.).

## 6. Loading, motion, and code style

- **Suspense boundaries:** Keep static headers, nav, and labels outside `<Suspense>`. Wrap only chain-driven data blocks in `<Suspense>` with `Skeleton` fallbacks sized to the loaded layout.
- **Popup animations:** Keep open and close animations on `Dialog`, `Popover`, `DropdownMenu`, and `Select`. Never add `animate-none!`.
- **JSX conditionals:** Use `cond && (...)` instead of `cond ? (...) : null`. For numeric conditions, use a ternary so `0` never renders.
- **URL state:** Manage in-page filter, tab, and sort query parameters with `nuqs` (`useQueryState` / `useQueryStates`), not raw `useSearchParams` mutations.
