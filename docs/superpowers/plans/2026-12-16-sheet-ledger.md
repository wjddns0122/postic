# Sheet Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Google Sheet's "실시간 재고" tab the editable product and stock ledger (EGON ledger columns A–S plus stock), with edits reaching the DB within about 10 seconds. Sales still flow DB → sheet. ERP product and stock editing locks while a sheet is linked.

**Architecture:**
- **Pure planner** `_shared/ledger.ts`: sheet rows + snapshot + DB state → DB changes, sheet writes and alerts. Vitest covers it.
- **One transactional service-role RPC** `gs_apply_sheet`: applies the planned changes. It decides sale-vs-sheet stock conflicts under row locks.
- **Snapshot table** `private.google_sheet_rows`: holds the last agreed values.
- **ERP lock triggers**: reject staff edits (`auth.uid()` present) to sheet-owned data while a link is `ok`. Order flows and photo/tag edits stay open.
- **Cron**: 10 seconds.

**Tech Stack:** As before (Supabase Postgres + Vault + pg_cron/pg_net, Deno edge function, React/Vite ERP, Vitest, SQL tests via `scripts/sqltest.sh`).

**Spec:** `docs/superpowers/specs/2026-12-16-sheet-ledger-design.md` (builds on `2026-12-15-google-sheets-link-design.md`)

## Global Constraints

- **Sheet layout.** Inventory tab columns A–X in this exact order:
  - Owner columns: No., 매입일자, 보관위치, 브랜드, 카테고리, 상품명, 컬러, 표기사이즈, 실측, 상태등급, 셀링포인트, 하자, 소재, Care, 매입가, 판매가, 판매상태, 매입처, 판매채널, 재고
  - System columns: 상품코드, 매장, 마지막 감지, 알림
  - Row 1 is the status formula, row 2 the header, data from row 3.
- **One row = one SKU.** A–T are owner columns and U–X are system columns. Only U–X and rows 1–2 get warning-only protection. Q gets a dropdown: 판매중 / 판매완료 / 숨김 / 보관.
- **Status mapping.** `active` with stock > 0 shows 판매중; `active` with 0 shows 판매완료; `hidden` shows 숨김; `archived` drops the row. Accept these synonyms:
  - 판매완료: 판매됨, sold
  - 숨김: 보류, 준비중
  - 보관: 삭제
- **Number and date parsing.**
  - Money accepts `89,000`, `₩89,000` and `89000원`.
  - Stock must be an integer ≥ 0. Blank stock on a new row means 1.
  - Dates accept `2026-12-01`, `2026.12.01`, `2026/12/1` and sheet serial numbers.
  - Text fields are trimmed and cut at 500 characters.
- **New products.**
  - Product id `XX-XXXX`; SKU `<id>/<size>`, size `FREE` when blank.
  - `hanger 'HG-01'`, `zone 'A-01'`, `reorder_point 0`.
  - A missing price means `price 0` and `hidden`.
  - A new row needs 상품명; a row without it is ignored.
- **Stock changes.**
  - Sheet edits become `inventory_movements` with reason `adjust` and note `시트에서 수정`.
  - New stock is reason `receive` with note `시트에서 등록`.
  - If DB stock differs from the snapshot (a sale or return) and the sheet changed stock or status in the same cycle, the DB wins and the row gets alert `⚠ 방금 판매돼서 시트의 재고 수정은 반영하지 않았어요`.
- **Bad values.** A bad value is not applied, stays in the sheet, and gets a reason in column X.
- **ERP lock** applies while the link status is `ok`. The error code is `sheet_managed`, and the ERP message is `구글시트에서 관리 중이에요. 시트에서 고쳐 주세요.`

## Review Focus

1. **A sale and a sheet stock edit land in the same 10-second window.** The DB wins and the item does not become 판매중 again. Test: Task 2 SQL (`gs_apply_sheet` with a stale expected stock).
2. **The owner pastes 44 ledger rows at once,** some without a price or with odd 판매상태 text. All are created, the price-less ones as hidden, and the odd ones get an alert. Test: Task 1 planner.
3. **A row is deleted, or rows are sorted.** A deleted row is restored and sorting changes nothing. Test: Task 1 planner.
4. **The header row is edited.** Reading stops and nothing is applied. Test: Task 1 planner.
5. **ERP staff try to edit price or stock while the sheet is linked.** They get `sheet_managed`, but a cancel or refund still returns stock. Test: Task 2 SQL.

---

### Task 1: Ledger planner (`_shared/ledger.ts`)

**Files:** Create `supabase/functions/_shared/ledger.ts`, `supabase/functions/_shared/ledger.test.ts`.

**Interfaces (produces):**
```ts
export const LEDGER_HEADER: string[] // 24 titles A..X, exact order above
export type LedgerFields = { ledger_no: number|null; purchased_on: string|null; location: string|null; brand: string|null; category: string|null;
  name: string; color: string|null; size: string; measurements: string|null; condition_grade: string|null; selling_point: string|null;
  flaws: string|null; material: string|null; care: string|null; cost: number|null; price: number; status: 'active'|'hidden'|'archived';
  supplier: string|null; sales_channel: string|null; stock: number }
export type DbRow = { sku_id: string; product_id: string; fields: LedgerFields }          // current DB values
export type Snapshot = Record<string, LedgerFields>                                          // sku_id -> last agreed values
export type PlanInput = { header: string[]; rows: unknown[][]; snapshot: Snapshot; db: DbRow[] }
export type Plan = {
  headerOk: boolean
  updates: { sku_id: string; product_id: string; changes: Partial<LedgerFields>; expected_stock: number }[]
  creates: { row: number; fields: LedgerFields }[]                   // row = 0-based data row index
  alerts: Record<string, string>                                      // sku_id or `row:<n>` -> text
  writes: { sku_id: string; changes: Partial<LedgerFields> }[]        // DB-side changes to push into the sheet
  restore: string[]                                                    // sku_ids missing from the sheet
  rowOf: Record<string, number>                                        // sku_id -> data row index
}
export function planSync(input: PlanInput): Plan
export function toCells(f: LedgerFields): (string|number)[]           // A..T display values (status shown per mapping)
export function parseMoney(v: unknown): number | null | 'bad'
export function parseDate(v: unknown): string | null | 'bad'         // ISO yyyy-mm-dd
export function parseStatus(v: unknown): 'active'|'hidden'|'archived'|'sold'|null|'bad'
```

- [ ] **Step 1: Write the failing tests.**
  - Price edit becomes an update.
  - A new row with a name and no code becomes a create. A row without a name is ignored.
  - Rows missing from the sheet go into `restore`.
  - A duplicate code gets an alert on the lower row.
  - Each status value, the synonyms, and stock + status edited together.
  - Bad money or date gives an alert and no change for that field.
  - A 44-row paste becomes 44 creates; price-less rows are hidden.
  - Re-planning after a successful apply is empty (idempotent).
  - A changed header gives `headerOk false` and no changes.
  - A DB stock change since the snapshot gives a `writes` entry.
- [ ] **Step 2: Run the tests and watch them fail.** Then implement, and run until green.
- [ ] **Step 3: Commit.** Message: `feat(sheets): ledger planner`.

### Task 2: Migration `20261216100000_sheet_ledger.sql`

**Files:** Create the migration and `supabase/tests/erp_07_sheet_ledger.sql`.

**Produces:**
- New `products` columns from spec §8.
- `private.google_sheet_rows(sku_id text primary key references public.skus on delete cascade, values jsonb not null, synced_at timestamptz not null default now())`.
- `google_sheet_link.layout int not null default 1`.
- `public.gs_apply_sheet(p jsonb) returns jsonb`. Input is `{updates, creates}` as in the Plan. It returns `{created: [{row, product_id, sku_id}], conflicts: [sku_id], applied: [sku_id]}`. Stock changes use a locked stock row and compare with `expected_stock`.
- `public.gs_save_rows(p jsonb)`: replaces snapshot rows (`{sku_id: values}`) and deletes the rest.
- `public.gs_load_ledger() returns jsonb`: DB rows with every ledger field.
- `public.gs_set_layout(int)`.
- `erp_internal.sheet_managed() returns boolean`, plus BEFORE triggers that raise `sheet_managed` when `auth.uid() is not null and sheet_managed()`:
  - **products:** insert, and updates of the sheet columns.
  - **skus:** insert, and updates of size or active.
  - **sku_costs:** insert or update.
  - **inventory_movements:** insert with reason in (`receive`, `adjust`, `loss`, `opening`).
- The cron job is rescheduled to `'10 seconds'`.
- service_role-only grants, as in the previous migration.

- [ ] **Step 1: Write the SQL test.**
  - Create and update.
  - Stale `expected_stock` gives a conflict and no movement.
  - Status archived.
  - The snapshot round trip.
  - As staff with a link: `erp_save_product` price raises `sheet_managed`, an image update is allowed, `erp_receive_stock` raises, and a refund still inserts its `return` movement.
  - Without a link, staff edits work.
  - anon/authenticated cannot run `gs_*`.
- [ ] **Step 2: Dry run before the migration exists and watch it FAIL.** Write the migration. Dry run again: PASS. Run `erp_02`–`06` with the migration: PASS.
- [ ] **Step 3: Commit.** Do not apply it yet.

### Task 3: Sheet requests for the ledger tab

**Files:** Modify `_shared/sheet.ts` and its tests.

**Produces:**
- `ledgerLayoutRequests(sheetId, rows: (string|number)[][])` writes:
  - the header
  - all rows, with A–T from `toCells` and U–X system
  - the Q dropdown
  - protection on U–X and rows 1–2, after removing the old protected ranges by id
- `ledgerSyncRequests({sheetId, rowOf, writes, restore, system, codes, statusLine})` writes:
  - only the changed owner cells
  - codes for created rows
  - restored rows appended at the end
  - all system cells (V–X) and the status line

Prefer `updateCells` on exact ranges. The inventory-tab builder from the previous design is replaced; the sales tab stays.

- [ ] Tests first, then implement, then green, then commit.

### Task 4: Sync rewrite

**Files:** Modify `google-sheets/sync.ts` and `google.ts` (add `valuesGet(token, id, range)` and `getProtectedRanges`).

Flow per spec §8:
1. Read A2:X.
2. Load `gs_load_ledger` and the snapshot.
3. `planSync`.
4. `gs_apply_sheet`.
5. Write cells, including codes for created rows.
6. `gs_save_rows` with the new agreed values.
7. Write the sales tab.

When `layout < 2`: write the full layout from DB only, initialise the snapshot, and set layout to 2. Reconnect also re-runs the layout with layout set to 1.

- [ ] tsc and vitest green, then commit.

### Task 5: ERP

**Files:** `src/erp/model.ts` (`sheet_managed` message), `src/erp/api.ts`, `src/erp/pages/Products.tsx`, `src/erp/pages/Stock.tsx`, tests.

- When `loadGoogleSheet()` is connected with status ok:
  - The product form fields from the sheet are read-only, and the create product button is hidden.
  - SKU editing is hidden. Photo, tag and model controls stay.
  - Stock receive/count buttons are replaced by `시트에서 고치기 ↗`.
  - Both pages poll every 10 seconds.
- The product detail shows the new ledger fields read-only.

- [ ] Model tests first (`sheetLocked(status)`), then the UI, build, and commit.

### Task 6: Go live (user gates)

1. Apply the migration (db query + repair), deploy the function, and smoke test. The next sync converts the linked sheet to the new layout.
2. PR, merge, Vercel deploy.
3. The user tests: edit a price, paste 3 ledger rows, make a sale, delete a row, archive a row.
