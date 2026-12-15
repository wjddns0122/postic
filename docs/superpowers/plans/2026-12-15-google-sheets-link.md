# Google Sheets Link + EGONHAUS Branding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An ERP "구글시트 연결" button connects the owner's Google account. POSTIC then keeps two tabs in a new sheet updated every 30 seconds: "실시간 재고" and "판매 내역". In the same change, the visible branding moves from POSTIC to EGONHAUS on egonhaus.kr.

**Architecture:**
- **Pure TypeScript under `supabase/functions/_shared/`.** Inventory rules, sales rows, Sheets API request bodies and OAuth helpers live here. Vitest tests them and Deno imports them.
- **One edge function, `google-sheets`.** It serves `/start`, `/callback`, `/sync` and `/disconnect`.
- **Data in Postgres.** Link state goes in `private.*` tables. The refresh token goes in Vault and is reached through service-role-only `public.gs_*` RPCs. `pg_cron` and `pg_net` call `/sync` every 30 seconds.
- **ERP.** The settings page gets a panel that reads `erp_google_sheet_status()`.

**Tech Stack:** Supabase (Postgres 17, Vault, pg_cron, pg_net, Deno edge functions), Google OAuth 2.0 + Sheets API v4 + Drive API v3 (plain `fetch`), React 19 + Vite + Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-google-sheets-link-design.md`

## Global Constraints

- The repo is public. No secret values in the repo, chat, logs or tool output. Secrets go through `--env-file` temp files, `chmod 600` and deleted after use.
- OAuth scopes are exactly `https://www.googleapis.com/auth/drive.file openid email`. Use `access_type=offline` and `prompt=consent`.
- Redirect URI: `https://egonhaus.kr/oauth/google/callback`. Read it from env `GOOGLE_REDIRECT_URI`, defaulting to that value. It must be byte-identical in the auth URL and in the token exchange.
- `return_to` allow-list: `https://egonhaus.kr`, `https://postic-three.vercel.app`, `http://localhost:5173`. Anything else becomes `https://egonhaus.kr`.
- Show every time in the sheet in KST. Sales times are `YYYY-MM-DD HH:mm`.
- Inventory rules are the current `rows.ts` behaviour, unchanged.
- Net revenue follows `erp_sales_daily`: sum of non-cancelled purchases by KST created day, minus refunds by KST `closed_at` day. Count = non-cancelled purchases by created day.
- The sales tab holds `type = 'purchase'` orders only, newest first, at most 2,000 rows.
- Sync runs every 30 seconds. Skip a run if the previous one started under 2 minutes ago and has not finished. The ERP warns when `last_synced_at` is more than 5 minutes old. The Drive trash check runs at most once every 10 minutes.
- Only an owner can connect or disconnect. Manager and above can see the status.
- Visible brand text is `EGONHAUS`. Repo, function, DB and comment names stay POSTIC. UI follows `DESIGN.md`: Oswald Bold text wordmark, square corners, 1px ink rules.
- Deploy edge functions with `supabase functions deploy <name> --no-verify-jwt --use-api --project-ref hnnsiqgiibqgiyskdxyj`.
- Production deploys only after the user approves that phase.
  - Vercel deploys go from a clean `git archive origin/main` export with a `.env` holding only the `VITE_` lines.
  - Then confirm that the prod `assets/index-*.js` hash matches a local build.
- Operator info for `/privacy`, copied verbatim:
  - 상호 EGONHAUS
  - 대표자 황민욱 외 1명
  - 사업자등록번호 667-36-01723
  - 이메일 egonhaus0412@gmail.com

## Review Focus

1. **Google sends no `refresh_token` when the same account reconnects.** Keep the stored token. Never overwrite it with null. Test: Task 4, `nextRefreshToken`.
2. **The sheet gets shorter** (products archived, fewer orders). Rows left over from the last write must be blanked, not left stale. Test: Task 5, `syncRequests` pads to the previous count.
3. **KST day and month edges.** An order at 23:59 KST belongs to that day. A refund closed today for last month's order lowers today and this month, not last month. Test: Task 3.
4. **Two cron ticks overlap.** The second one skips. Test: Task 6 SQL, `gs_begin_sync` lease.
5. **The callback is replayed** (browser refresh, or the back button after a successful connect). The second use fails with `bad_state`, and the existing link is untouched. Test: Task 6 SQL, `gs_take_state` twice.

---

### Task 1: EGONHAUS branding, `/privacy` page, OAuth callback rewrite (deploy phase 1)

**Files:**
- Modify: `index.html:12`, `src/ui.tsx:39,74`, `src/erp/ErpShell.tsx:24,62`, `src/pages/Admin.tsx:171`, `src/pages/Product.tsx:14-15`, `src/main.tsx`, `vercel.json`
- Create: `src/pages/Privacy.tsx`, `scripts/check-brand.mjs`

**Interfaces:**
- Produces: route `/privacy`, which is public and rendered outside `LiveProvider`. Produces rewrite `/oauth/google/callback` → `https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/google-sheets/callback`.

- [ ] **Step 1: Write the failing check `scripts/check-brand.mjs`.** It exits 1 and lists the offenders when any of these hold:
  - a case-sensitive `POSTIC` appears in `index.html`, or in a non-comment line of `src/**/*.{ts,tsx}` outside `src/types/`
  - `vercel.json` rewrites do not start with the callback rewrite above, followed by `/(.*)` → `/index.html`
  - `src/main.tsx` has no `/privacy` route
- [ ] **Step 2: Run it.** Run `node scripts/check-brand.mjs`. Expected: FAIL listing 8 POSTIC lines, the missing rewrite and the missing route.
- [ ] **Step 3: Make the changes.**
  - Text and title:
    - `<title>EGONHAUS</title>`
    - Both wordmarks become `EGONHAUS`.
    - `STORE_LABEL = 'EGONHAUS'`
    - The Admin subtitle becomes `직원 대시보드 · EGONHAUS`.
    - `METHODS = ['카드', '카카오페이', '토스페이']` and `GLYPH = { 카드: 'C', 카카오페이: '카', 토스페이: '토' }`.
  - `vercel.json`: put the callback rewrite before the SPA catch-all.
  - `src/main.tsx`: add `<Route path="/privacy" element={<Privacy />} />` to the top-level `Routes`, before `path="*"`.
  - `Privacy.tsx`: a static page in DESIGN.md style with the EGONHAUS wordmark and these sections, in this copy:
    - **처리하는 정보:** 구글 계정 이메일 주소, EGONHAUS가 만든 구글시트 파일 하나에 대한 접근 권한(drive.file). 다른 드라이브 파일은 보거나 바꾸지 않습니다.
    - **쓰는 곳:** 매장 재고와 판매 내역을 그 시트에 기록하는 데만 씁니다.
    - **보관과 삭제:** 연결 정보(접근 토큰)는 암호화해 보관하고, 연결을 끊으면 바로 삭제합니다. 시트 파일은 사용자 드라이브에 남습니다.
    - **연결 끊기:** ERP 설정 → 구글시트 → 연결 끊기, 또는 구글 계정 → 보안 → 서드 파티 앱에서 EGONHAUS 권한 삭제.
    - **운영자:** the operator info from Global Constraints. 시행일 2026-12-15.
- [ ] **Step 4: Verify.** Run `node scripts/check-brand.mjs && npx vitest run && npm run build`. Expected: the check prints `brand ok`, 41 tests pass, and the build succeeds.
- [ ] **Step 5: Commit.** Message: `feat(brand): EGONHAUS wordmark, /privacy page, Google callback rewrite`.
- [ ] **Step 6: Deploy phase 1. Stop and get the user's OK first.**
  - Ask the user to approve pushing the branch, opening a PR and merging it to main.
  - Then deploy from clean `origin/main` using the memory procedure.
  - Verify: `curl -s https://egonhaus.kr/privacy` returns 200, and the HTML title is EGONHAUS.

### Task 2: Shared inventory module

**Files:**
- Move: `supabase/functions/inventory-feed/rows.ts` → `supabase/functions/_shared/inventory.ts`, and `rows.test.ts` → `_shared/inventory.test.ts`
- Create: `supabase/functions/_shared/inventory-load.ts`
- Modify: `supabase/functions/inventory-feed/index.ts`

**Interfaces:**
- Produces: `buildFeed(input: FeedInput, now: Date): Feed` and the types `Feed`, `FeedRow`, `FeedInput`, all unchanged.
- Produces: `loadInventoryInput(sb: SupabaseClient): Promise<FeedInput>`. It holds the five queries now inline in `inventory-feed/index.ts` and throws `Error('query_failed')` on any query error.

- [ ] **Step 1: Move the files with `git mv`.** Fix the test import to `./inventory.ts`.
- [ ] **Step 2: Run the tests.** Run `npx vitest run supabase/functions/_shared`. Expected: 13 pass.
- [ ] **Step 3: Extract `loadInventoryInput`.** `inventory-feed/index.ts` imports it and `buildFeed` from `../_shared/`. On error it returns a 500 `query_failed`, as today.
- [ ] **Step 4: Verify.** Run `npx vitest run && npm run build`. Expected: green.
- [ ] **Step 5: Commit.** Message: `refactor(functions): share inventory rules and loader`.

### Task 3: Sales rows and summary (`_shared/sales.ts`)

**Files:**
- Create: `supabase/functions/_shared/sales.ts`, `supabase/functions/_shared/sales.test.ts`

**Interfaces:**
```ts
export type SaleOrder = {
  id: string; type: 'purchase' | 'fitting'; pickup_code: string
  product_id: string | null; product_name: string | null; size: string | null
  amount: number; pay_method: string | null
  status: 'preparing' | 'ready' | 'done'; outcome: 'completed' | 'cancelled' | 'refunded' | null
  created_at: string; closed_at: string | null; handled_by: string | null
}
export type SaleRow = {
  ordered_at: string; pickup_code: string; product_id: string; product_name: string; size: string
  amount: number; pay_method: string; state: '준비중' | '준비 완료' | '완료' | '취소' | '환불'
  staff: string; closed_at: string
}
export type SalesSummary = { today: { net: number; count: number }; month: { net: number; count: number } }
export type Sales = { summary: SalesSummary; rows: SaleRow[] }
export const SALES_LIMIT = 2000
export function kstMonthStart(now: Date): Date // UTC instant of 00:00 KST on the 1st of now's KST month
export function buildSales(input: { recent: SaleOrder[]; month: SaleOrder[]; staff: Record<string, string> }, now: Date): Sales
```
`recent` holds the newest purchases, up to `SALES_LIMIT`, and becomes the rows. `month` holds every purchase with `created_at >= kstMonthStart(now)` or `closed_at >= kstMonthStart(now)`, and becomes the summary. Null text fields render as `''`. A `handled_by` that is not in `staff` renders as `''`.

- [ ] **Step 1: Write the failing tests.** `now = 2026-12-15T10:00:00Z` (19:00 KST).
  - `maps state labels`: `preparing`→`준비중`, `ready`→`준비 완료`, `done`→`완료`, outcome `completed`→`완료`, `cancelled`→`취소`, `refunded`→`환불`. Outcome wins over status.
  - `formats KST times`: `created_at '2026-12-14T15:30:00Z'` gives `ordered_at '2026-12-15 00:30'`. `closed_at` null gives `''`.
  - `drops fittings and sorts newest first`
  - `caps rows at SALES_LIMIT`: 2,001 purchases give 2,000 rows.
  - `today net excludes cancelled`: today has completed 10,000, cancelled 5,000 and preparing 3,000, so `{ net: 13000, count: 2 }`.
  - `refund lowers the day it closed`: an order created `2026-11-30T05:00:00Z` for 20,000 and refunded `2026-12-15T01:00:00Z`.
    - Today: `net = -20000`, `count = 0`.
    - Month: `net = -20000`.
  - `day edge`: `created_at '2026-12-14T14:59:00Z'` (23:59 KST on the 14th) is not today. `'2026-12-14T15:00:00Z'` is today.
  - `kstMonthStart(new Date('2026-12-01T14:00:00Z'))` gives `2026-11-30T15:00:00.000Z`.
  - `staff name lookup`: a known `handled_by` gives its name. Unknown or null gives `''`.
- [ ] **Step 2: Run `npx vitest run supabase/functions/_shared/sales.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `sales.ts`.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sheets): sales rows and net revenue summary`.

### Task 4: OAuth helpers (`_shared/oauth.ts`)

**Files:**
- Create: `supabase/functions/_shared/oauth.ts`, `supabase/functions/_shared/oauth.test.ts`

**Interfaces:**
```ts
export const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email'
export const RETURN_TO = ['https://egonhaus.kr', 'https://postic-three.vercel.app', 'http://localhost:5173'] as const
export function safeReturnTo(raw: string | null | undefined): string
export function newState(): string                    // 32 random bytes, base64url
export function hashState(state: string): Promise<string> // SHA-256 hex
export function authUrl(p: { clientId: string; redirectUri: string; state: string }): string
export function nextRefreshToken(p: { received?: string; sameAccount: boolean; stored: string | null }): string | null
export function returnUrl(returnTo: string, q: Record<string, string>): string // `${returnTo}/erp/settings?…`
```

- [ ] **Step 1: Write the failing tests.**
  - `safeReturnTo`:
    - Each allowed origin is returned as-is.
    - `https://egonhaus.kr/` with a trailing slash gives `https://egonhaus.kr`.
    - `https://evil.example`, `javascript:alert(1)`, `''` and `null` give `https://egonhaus.kr`.
  - `authUrl`:
    - The host is `accounts.google.com/o/oauth2/v2/auth`.
    - The params are `response_type=code`, `scope=SCOPES`, `access_type=offline`, `prompt=consent`, and the given `client_id`, `redirect_uri` and `state`.
  - `newState`: 43 characters, matches `/^[A-Za-z0-9_-]+$/`, and two calls differ.
  - `hashState('abc')` gives `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`.
  - `nextRefreshToken`:
    - `received` set: returns `received`.
    - `received` missing and `sameAccount`: returns `stored`.
    - `received` missing and not `sameAccount`: returns `null`.
  - `returnUrl('https://egonhaus.kr', { google: 'ok', sheet: 'new' })` gives `https://egonhaus.kr/erp/settings?google=ok&sheet=new`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement with Web Crypto** (`crypto.getRandomValues`, `crypto.subtle.digest`). It runs under both Deno and Node 24.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sheets): OAuth state, return-to and auth URL helpers`.

### Task 5: Sheets API request builders (`_shared/sheet.ts`)

**Files:**
- Create: `supabase/functions/_shared/sheet.ts`, `supabase/functions/_shared/sheet.test.ts`

**Interfaces:**
- Consumes: `Feed` (Task 2) and `Sales` (Task 3).
```ts
export const INVENTORY_TAB = '실시간 재고'
export const SALES_TAB = '판매 내역'
export const INVENTORY_HEADER = ['No.', '상품코드', '상품명', '브랜드', '위치', '가격', '재고', '상태', '매장', '마지막 감지', '알림']
export const SALES_HEADER = ['주문 시각', '픽업 코드', '상품코드', '상품명', '사이즈', '금액', '결제수단', '상태', '처리 직원', '마감 시각']
export function newSpreadsheetBody(title: string): object        // POST /v4/spreadsheets: two tabs, frozenRowCount 2
export function setupRequests(ids: { inventory: number; sales: number }): object[] // addProtectedRange warningOnly per tab
export function addTabRequest(title: string): object             // re-create a deleted tab
export function inventoryStatus(feed: Feed, stamp: string): string
export function salesStatus(s: Sales, stamp: string): string
export function syncRequests(p: {
  ids: { inventory: number; sales: number }; feed: Feed; sales: Sales; now: Date
  prev: { inventory: number; sales: number }
}): { requests: object[]; counts: { inventory: number; sales: number } }
```
`syncRequests` returns one `updateCells` request per tab, starting at row 0 and covering `max(2 + data rows, prev)` rows, with `fields: 'userEnteredValue,userEnteredFormat.backgroundColor'`. Rows past the new data are written as empty cells. `counts` are the new `2 + data rows`.
- Inventory: row 0 is the status line, row 1 is the header, then data. Rows whose `alert` is non-empty get background `#FDECEA`.
- Sales: the price and amount cells use numbers, not strings.
- `stamp` is KST `M/D HH:mm:ss` from `now`.

- [ ] **Step 1: Write the failing tests.**
  - `inventoryStatus` with gateway alive, 2 on sale, 1 present and 1 alert gives `마지막 갱신 12/15 19:00:00 · 게이트웨이 정상 · 판매중 2벌 · 매장 감지 1벌 · 확인 필요 1건`. With no alerts the `· 확인 필요` part is absent.
  - `salesStatus` gives `마지막 갱신 12/15 19:00:00 · 오늘 순매출 ₩13,000 (2건) · 이번 달 순매출 ₩413,000 (9건)`.
  - `syncRequests` with 3 inventory rows and `prev.inventory = 9`: the inventory request covers 9 rows, rows 5–8 are empty, and `counts.inventory = 5`.
  - With `prev = 0` it covers exactly `2 + n` rows.
  - Alert rows have the background colour and other rows do not.
  - The header rows equal the exported headers.
  - Sales `amount` cells are `numberValue`.
  - `newSpreadsheetBody('EGONHAUS 재고·판매')` has two sheets titled `INVENTORY_TAB` and `SALES_TAB`, both with `frozenRowCount: 2`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(sheets): Sheets API request builders`.

### Task 6: Migration: link tables, Vault-backed RPCs, status RPC, cron

**Files:**
- Create: `supabase/migrations/20261215100000_google_sheets_link.sql`, `supabase/tests/erp_06_google_sheets.sql`
- Modify: `src/types/database.ts` (regenerated)

**Interfaces (SQL):**
- `create extension if not exists pg_cron;` and `create extension if not exists pg_net with schema extensions;`
- Table `private.google_sheet_link`. Columns:
  - `id int primary key default 1 check (id = 1)`
  - `google_sub text not null`, `google_email text not null`
  - `spreadsheet_id text not null`, `spreadsheet_url text not null`
  - `inventory_sheet_id int not null`, `sales_sheet_id int not null`
  - `refresh_secret_id uuid not null`
  - `connected_by uuid not null`, `connected_at timestamptz not null default now()`
  - `status text not null default 'ok' check (status in ('ok','needs_reconnect'))`
  - `inventory_rows int not null default 0`, `sales_rows int not null default 0`
  - `sync_started_at timestamptz`, `last_synced_at timestamptz`
  - `last_error text`, `last_error_at timestamptz`, `last_trash_check_at timestamptz`
- Table `private.google_oauth_state`. Columns:
  - `state_hash text primary key`, `user_id uuid not null`, `return_to text not null`
  - `expires_at timestamptz not null`, `used_at timestamptz`
- Service-role-only functions. Each has `revoke all … from public, anon, authenticated` and `grant execute … to service_role`.
  - `public.gs_start(p_user uuid, p_state_hash text, p_return_to text) returns void`: raises `forbidden` unless `p_user` is an active owner. Inserts the state with `expires_at = now() + interval '10 minutes'`.
  - `public.gs_take_state(p_state_hash text) returns table (user_id uuid, return_to text)`: marks the state used. Raises `bad_state` if it is missing, used or expired.
  - `public.gs_get_link() returns jsonb`: the link row plus `refresh_token`, taken from `vault.decrypted_secrets`. Returns `null` when no link exists.
  - `public.gs_save_link(p_user uuid, p jsonb) returns void`:
    - Upserts row 1 with `status 'ok'`, clears the errors, and sets `refresh_token` in Vault.
    - Uses `vault.update_secret` when a secret exists, otherwise `vault.create_secret(token, 'google_refresh_token')`.
    - Writes an `audit_log` row: `actor = p_user`, `actor_kind 'staff'`, `action 'google_sheets_connect'`, `entity 'google_sheet_link'`, and `after` holding `google_email` and `spreadsheet_id`, never the token.
  - `public.gs_begin_sync() returns boolean`: sets `sync_started_at = now()` only if a link exists with `status = 'ok'` and `sync_started_at` is null or older than 2 minutes. Returns whether it did.
  - `public.gs_finish_sync(p jsonb) returns void`: clears `sync_started_at`. Applies any of these keys present in `p`:
    - `status`, `last_synced_at`, `inventory_rows`, `sales_rows`, `last_trash_check_at`
    - `error`: sets `last_error` and `last_error_at = now()`
  - `public.gs_disconnect(p_user uuid) returns void`: raises `forbidden` unless the user is an owner. Deletes the Vault secret and the link row, and writes an audit row with `action 'google_sheets_disconnect'`.
- `public.erp_google_sheet_status() returns jsonb`: security definer, `perform erp_internal.require_role('manager')`. Execute is granted to `authenticated` only.
  - Returns `{ "connected": false }`, or `{ connected: true, email, url, status, last_synced_at, last_error, last_error_at }`.
- Cron job `google-sheets-sync` on `'30 seconds'`:
  - `net.http_post(url := 'https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/google-sheets/sync', headers := jsonb_build_object('content-type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name = 'google_sheets_cron_key')), body := '{}'::jsonb, timeout_milliseconds := 25000)`
  - Guard with `cron.unschedule` if it already exists.

- [ ] **Step 1: Write `supabase/tests/erp_06_google_sheets.sql`.** It uses `_helpers.sql`, with an owner, a manager, a staff user and a non-staff user.
  - `erp_google_sheet_status()` gives `{"connected": false}` for owner and manager.
  - Staff gets the `forbidden` error. Anon gets `permission denied`.
  - Anon and authenticated get `permission denied` on every `gs_*` function.
  - As admin: `gs_start(staff, …)` raises `forbidden`. `gs_start(owner, 'h1', 'https://egonhaus.kr')`, then `gs_take_state('h1')` returns the owner and return_to. A second `gs_take_state('h1')` raises `bad_state`.
  - An expired state raises `bad_state`. Build it by updating `expires_at` to the past.
  - `gs_save_link` then `gs_get_link()` gives `refresh_token = 'tok-1'`. The status RPC JSON has no `refresh_token` or `refresh_secret_id` key.
  - Saving again with `'tok-2'` keeps a single Vault secret with name `google_refresh_token`, and its value is `tok-2`.
  - `gs_begin_sync()` returns true and then false. After `gs_finish_sync('{}')` it returns true again. With `sync_started_at` set to `now() - interval '3 minutes'` it returns true.
  - `gs_disconnect(owner)` removes the link and the secret, and the audit rows for connect and disconnect exist.
- [ ] **Step 2: Dry run before the migration exists.** Run `scripts/sqltest.sh supabase/tests/erp_06_google_sheets.sql`. Expected: FAIL, function does not exist.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Dry run with the migration** (it rolls back). Run `scripts/sqltest.sh supabase/tests/erp_06_google_sheets.sql supabase/migrations/20261215100000_google_sheets_link.sql`. Expected: `PASS`. Also rerun `erp_05_security.sql` together with the migration. Expected: `PASS`.
- [ ] **Step 5: Commit.** Message: `feat(db): Google Sheets link state, Vault token, status RPC, 30s cron`. The migration is not applied yet.

### Task 7: Edge function `google-sheets`

**Files:**
- Create: `supabase/functions/google-sheets/index.ts`, `supabase/functions/google-sheets/google.ts`, `supabase/functions/google-sheets/sync.ts`

**Interfaces:**
- Consumes: Tasks 2–6.
- `google.ts`. Each call throws `GoogleError { status: number; reason: 'invalid_grant' | 'not_found' | 'rate' | 'server' | 'other' }`:
  - `exchangeCode(code): Promise<{ refresh_token?: string; access_token: string; id_token: string }>`
  - `refreshAccess(refreshToken): Promise<string>`
  - `idClaims(idToken): { sub: string; email: string }`: decode the payload only, since the token came straight from Google over TLS.
  - `createSpreadsheet(token, body)` returns `{ spreadsheetId, spreadsheetUrl, sheets }`.
  - `getSpreadsheet(token, id)` uses `fields=spreadsheetUrl,sheets.properties`.
  - `batchUpdate(token, id, requests)`
  - `isTrashed(token, id)`: Drive `files/{id}?fields=trashed`.
  - `revoke(token)`
- `sync.ts`: `runSync(sb, opts?: { force?: boolean }): Promise<{ skipped?: string; ok?: true }>`. Steps:
  1. Unless `force`, call `gs_begin_sync`. If it returns false, return `skipped: 'busy_or_none'`.
  2. Call `gs_get_link`, then `refreshAccess`.
  3. Run the trash check at most once every 10 minutes. Trashed means `needs_reconnect`.
  4. Load data: `loadInventoryInput`, then recent and month orders with product names and staff names.
  5. Build with `buildSales` and `syncRequests`.
  6. Write with `batchUpdate`. A `400` saying a sheet id is missing triggers `addTabRequest` and a retry once.
  7. Call `gs_finish_sync` with the counts and `last_synced_at`.
  - Errors: `invalid_grant` and `not_found` set `status 'needs_reconnect'`. Any other error goes to `error` only.
- `index.ts`. CORS for the three allowed origins on `/start` and `/disconnect`. Routing goes by the last path segment.
  - `POST /start`: verify `Authorization: Bearer` via `sb.auth.getUser(jwt)`, then `newState`, `gs_start` and `authUrl`. Returns `{ url }`. A non-owner gets 403 `{ error: 'forbidden' }`.
  - `GET /callback`:
    - `?error=access_denied` redirects to `returnUrl(…, { google: 'error', reason: 'denied' })`.
    - Otherwise call `gs_take_state` and `exchangeCode`, then compare `sub` with the stored link.
    - Get the refresh token from `nextRefreshToken`. `null` means reason `no_refresh_token`.
    - Reuse the stored sheet if `getSpreadsheet` succeeds with the new token, and re-add any missing tab. Otherwise create it with `newSpreadsheetBody('EGONHAUS 재고·판매')` and `setupRequests`.
    - Revoke the old token only if the account differs.
    - Call `gs_save_link`, then `runSync(sb, { force: true })`.
    - Redirect with `{ google: 'ok', sheet: 'reused' | 'new' }`.
    - Any failure redirects with `google=error`, and `reason` is one of `bad_state | no_refresh_token | google`.
  - `POST /sync`: constant-time check of `x-cron-key` against `CRON_KEY`. A missing secret gives 503, a wrong key 401. Then `runSync`.
  - `POST /disconnect`: owner JWT, then `gs_get_link`, then `revoke` (best effort), then `gs_disconnect`. Returns `{ ok: true }`.

- [ ] **Step 1: Write the three files.** The pure logic is already tested. Keep these files to I/O and routing.
- [ ] **Step 2: Type-check with `npx tsc --noEmit -p supabase/functions/tsconfig.json`.** Create that tsconfig with `allowImportingTsExtensions`, `noEmit`, `lib: ["ES2022", "DOM"]` and a `declare const Deno: any` shim, and a path mapping for `npm:@supabase/supabase-js@2` to `@supabase/supabase-js`. Expected: no errors.
- [ ] **Step 3: Commit.** Message: `feat(functions): google-sheets OAuth, sync and disconnect`.

### Task 8: ERP "구글시트" panel

**Files:**
- Modify: `src/erp/model.ts`, `src/erp/api.ts`, `src/erp/pages/Settings.tsx`
- Create: `src/erp/google.test.ts`

**Interfaces:**
```ts
// model.ts
export type GoogleSheetStatus =
  | { connected: false }
  | { connected: true; email: string; url: string; status: 'ok' | 'needs_reconnect'
      last_synced_at: string | null; last_error: string | null; last_error_at: string | null }
export type GoogleSheetView = { tone: 'ok' | 'warn' | 'bad' | 'idle'; title: string; lines: string[]
  action: 'connect' | 'reconnect' | null; canDisconnect: boolean; ownerOnlyNote: boolean }
export function googleSheetView(s: GoogleSheetStatus, role: Role, now: Date): GoogleSheetView
export function googleReturnMessage(q: URLSearchParams): { tone: 'ok' | 'bad'; text: string } | null
// api.ts
export async function loadGoogleSheet(): Promise<GoogleSheetStatus>   // rpc erp_google_sheet_status
export async function startGoogleConnect(): Promise<void>               // functions.invoke('google-sheets/start', { body: { return_to: location.origin } }) then location.assign(url)
export async function disconnectGoogle(): Promise<void>                  // functions.invoke('google-sheets/disconnect')
```

- [ ] **Step 1: Write the failing tests** in `src/erp/google.test.ts`. `now = 2026-12-15T10:00:00Z`.
  - `googleSheetView`, not connected:
    - Owner: `tone 'idle'`, `title '구글시트'`, `action 'connect'`, `ownerOnlyNote false`.
    - Manager: `action null`, `ownerOnlyNote true`.
  - `googleSheetView`, connected and `ok`, synced 12 seconds ago:
    - `tone 'ok'`, `title '구글시트 · 연결됨'`
    - `lines` includes the email and `마지막 갱신 12초 전`
    - Owner: `canDisconnect true`.
  - `googleSheetView`, `ok` but synced 6 minutes ago with `last_error 'rate'`:
    - `tone 'warn'`
    - `lines` includes `갱신이 멈췄어요 · 마지막 갱신 6분 전`
  - `googleSheetView`, `needs_reconnect`:
    - `tone 'bad'`, `title '구글시트 · 연결이 끊겼어요'`
    - Owner: `action 'reconnect'`.
  - `googleReturnMessage`:

    | Query | Result |
    |---|---|
    | `google=ok&sheet=new` | `{ tone: 'ok', text: '연결했어요. 새 시트를 만들었어요.' }` |
    | `google=ok&sheet=reused` | `'다시 연결했어요. 원래 시트를 계속 써요.'` |
    | `google=error&reason=denied` | `{ tone: 'bad', text: '구글에서 허용하지 않아 연결하지 않았어요.' }` |
    | `reason=bad_state` | `'연결 시간이 지났어요. 다시 눌러 주세요.'` |
    | `reason=no_refresh_token` | `'구글이 연결 권한을 주지 않았어요. 구글 계정 → 서드 파티 앱에서 EGONHAUS를 지우고 다시 연결해 주세요.'` |
    | any other reason | `'구글 연결 중 문제가 생겼어요. 잠시 뒤 다시 해 주세요.'` |
    | no `google` param | `null` |

- [ ] **Step 2: Run `npx vitest run src/erp/google.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement the model helpers and API functions.**
- [ ] **Step 4: Add `GooglePanel` to `Settings.tsx`.**
  - Render it as a sibling of the settings `<form>`, not inside it, using `Panel`, `Badge`, `BTN_PRIMARY` and `BTN_LINE`.
  - It shows `googleReturnMessage` once, then strips `google`, `sheet` and `reason` from the URL with `history.replaceState`.
  - The disconnect confirmation is an inline second click (`연결 끊기` → `정말 끊기`), not `window.confirm`.
- [ ] **Step 5: Verify.** Run `npx vitest run && npm run build`. Expected: green.
- [ ] **Step 6: Commit.** Message: `feat(erp): Google Sheets settings panel`.

### Task 9: Go live (deploy phases 2–4). Stop at each gate for the user.

- [ ] **Step 1: Phase 2 gate.** Ask the user to approve applying the migration, deploying `google-sheets` and redeploying `inventory-feed` on the live project. After the OK:
  - Run `supabase migration list --linked`. If remote history does not list the local versions, apply with `supabase db query --linked -f supabase/migrations/20261215100000_google_sheets_link.sql`, then run `supabase migration repair --linked --status applied 20261215100000`.
  - Rerun `scripts/sqltest.sh` for `erp_01` through `erp_06` against the applied schema. Expected: all PASS.
  - Regenerate the types with `supabase gen types typescript --linked > src/types/database.ts`, then build.
  - Generate `CRON_KEY` with `openssl rand -hex 24` into `.env`. Set it as a Supabase secret, and create the Vault secret `google_sheets_cron_key` through a temp SQL file. Neither value is printed.
  - Deploy both functions.
  - Smoke test:
    - `POST /sync` with no key gives 401.
    - With the key and no link it gives 200 `{"skipped":"busy_or_none"}`.
    - `POST /start` with no JWT gives 401.
    - The `inventory-feed` 200 response is unchanged.
- [ ] **Step 2: Google console (the user does this).**
  - The user follows spec §9 steps 1–3 with app name EGONHAUS, adds the test account as a test user, and puts `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=` in `postic/.env`.
  - Set both secrets through a `--env-file` temp file.
- [ ] **Step 3: Phase 3 gate (the ERP panel).**
  - Ask the user to approve pushing the branch, opening the PR and merging it.
  - Deploy from clean `origin/main` and check the bundle hash.
- [ ] **Step 4: Phase 4, live test.** The user clicks through consent. Walk spec §10 "실연동":
  1. Connect. The sheet exists with 2 tabs.
  2. Place one sale through the existing flow. Within 30 seconds the sales tab shows it, and today's net matches ERP "오늘".
  3. If the gateway is on, carry one tag out, then check `○`.
  4. Revoke in the Google account. The ERP shows `연결이 끊겼어요`.
  5. Reconnect: `sheet=reused` or `sheet=new`, as the spec describes.
  6. Disconnect.
- [ ] **Step 5: Publish.** The user sets the OAuth app to Production. Update memory `postic-deploy-setup` with the new functions and secrets.
