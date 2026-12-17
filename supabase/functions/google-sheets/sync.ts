// 연결된 구글시트를 맞춘다 (설계: docs/superpowers/specs/2026-12-16-sheet-ledger-design.md)
//   실시간 재고 탭 = 상품·재고 원장 (사장님 수정 -> DB, 판매로 바뀐 재고 -> 시트)
//   판매 내역 탭   = 보기 전용 (통째로 다시 쓴다)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildFeed, type FeedRow } from "../_shared/inventory.ts";
import { loadInventoryInput } from "../_shared/inventory-load.ts";
import { COL, type DbRow, type LedgerFields, ownerCells, planSync, restoreNote, toCells } from "../_shared/ledger.ts";

/** 재고 탭 배치 버전. 3 = 원장 + U열 행거 (2026-12-17). 올리면 다음 동기화가 DB 기준으로 탭을 다시 쓴다 */
const LAYOUT = 3;
import { pages } from "../_shared/pages.ts";
import { buildSales, kstMonthStart, SALES_LIMIT, type SaleOrder } from "../_shared/sales.ts";
import {
  addTabRequest,
  INVENTORY_TAB,
  inventoryStatus,
  kstStamp,
  ledgerAppendRequest,
  ledgerCellRequests,
  ledgerDeleteRowsRequests,
  ledgerLayoutRequests,
  ledgerSystemRequest,
  LEDGER_WIDTH,
  SALES_TAB,
  salesTabRequests,
  setupRequests,
  statusLineRequest,
} from "../_shared/sheet.ts";
import { batchUpdate, getSpreadsheet, GoogleError, isTrashed, protectedRangeIds, refreshAccess, valuesByFilter } from "./google.ts";

export type Link = {
  google_sub: string;
  spreadsheet_id: string;
  spreadsheet_url: string;
  inventory_sheet_id: number;
  sales_sheet_id: number;
  inventory_rows: number;
  sales_rows: number;
  status: "ok" | "needs_reconnect";
  layout: number;
  last_trash_check_at: string | null;
  refresh_token: string | null;
};
type Ids = { inventory: number; sales: number };
type LedgerRow = DbRow & { major: number | null; minor: number | null };
type Ledger = { rows: LedgerRow[]; archived: string[]; snapshot: Record<string, LedgerFields> };

const TRASH_CHECK_MS = 10 * 60_000;
const ORDER_COLS =
  "id, type, pickup_code, product_id, size, amount, pay_method, status, outcome, created_at, closed_at, handled_by, products(name)";

/** 지워진 탭을 다시 만들고 지금 쓸 sheetId를 돌려준다. 재고 탭을 새로 만들면 배치를 다시 쓴다(layout 1). 시트를 못 열면 GoogleError */
export async function ensureTabs(token: string, spreadsheetId: string, ids: Ids) {
  const meta = await getSpreadsheet(token, spreadsheetId);
  const present = new Set(meta.sheets.map((s) => s.properties.sheetId));
  const titles = new Set(meta.sheets.map((s) => s.properties.title));
  const missing = (["inventory", "sales"] as const).filter((k) => !present.has(ids[k]));
  if (missing.length === 0) return { ids, recreated: [] as string[], url: meta.spreadsheetUrl };

  const title = (k: "inventory" | "sales") => {
    const t = k === "inventory" ? INVENTORY_TAB : SALES_TAB;
    return titles.has(t) ? `${t} (EGONHAUS)` : t; // 같은 이름 탭이 사장님 것이면 겹치지 않게
  };
  const res = await batchUpdate(token, spreadsheetId, missing.map((k) => addTabRequest(title(k))));
  const next = { ...ids };
  missing.forEach((k, i) => {
    next[k] = res.replies?.[i]?.addSheet?.properties.sheetId ?? next[k];
  });
  // 판매 탭만 통째로 경고 보호. 재고 탭 보호는 원장 배치가 건다
  if (missing.includes("sales")) await batchUpdate(token, spreadsheetId, setupRequests(next).slice(1));
  return { ids: next, recreated: missing as string[], url: meta.spreadsheetUrl };
}

async function loadSales(sb: SupabaseClient, now: Date) {
  const since = `"${kstMonthStart(now).toISOString()}"`;
  const toOrder = (r: any): SaleOrder => ({ ...r, product_name: r.products?.name ?? null });
  const [recent, month, staff] = await Promise.all([
    pages<any>(
      (a, b) => sb.from("orders").select(ORDER_COLS).eq("type", "purchase").order("created_at", { ascending: false }).order("id").range(a, b),
      SALES_LIMIT,
    ),
    pages<any>(
      (a, b) =>
        sb.from("orders").select(ORDER_COLS).eq("type", "purchase")
          .or(`created_at.gte.${since},closed_at.gte.${since}`).order("created_at").order("id").range(a, b),
      100_000,
    ),
    sb.from("staff_members").select("user_id, display_name"),
  ]);
  if (staff.error) throw new Error("query_failed");
  return {
    recent: recent.map(toOrder),
    month: month.map(toOrder),
    staff: Object.fromEntries((staff.data ?? []).map((s) => [s.user_id, s.display_name ?? ""])),
  };
}

async function rpc<T>(sb: SupabaseClient, name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}

/** 새 상품 ID: ERP와 같은 규칙 XX-XXXX (16진 대문자) */
function newProductId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${hex.slice(0, 2)}-${hex.slice(2, 6)}`;
}

const keyOf = (r: { product_id: string }) => r.product_id;

/** 매장·마지막 감지·알림 칸 값 */
function systemCells(feed: Map<string, FeedRow>, productId: string | undefined, alert: string): (string | number)[] {
  const f = productId ? feed.get(productId) : undefined;
  const alerts = [alert, f?.alert ?? ""].filter(Boolean).join(" · ");
  if (!f) return productId ? ["–", "태그 없음", alerts] : ["", "", alerts];
  return [f.presence, f.seen_text, alerts];
}

/** 시트에서 이름(F)·코드(U) 열만 다시 읽어 줄이 밀리지 않았는지 확인 */
async function sameRows(token: string, id: string, sheetId: number, expected: { name: string[]; code: string[] }) {
  const [names, codes] = await valuesByFilter(token, id, [
    { sheetId, startRowIndex: 2, startColumnIndex: 5, endColumnIndex: 6 },
    { sheetId, startRowIndex: 2, startColumnIndex: COL.code, endColumnIndex: COL.code + 1 },
  ]);
  const norm = (rows: unknown[][], n: number) => {
    const out = Array.from({ length: n }, (_, i) => String(rows[i]?.[0] ?? "").trim());
    return rows.length <= n ? out : null; // 줄이 늘었다
  };
  const a = norm(names, expected.name.length);
  const b = norm(codes, expected.code.length);
  return a !== null && b !== null && a.every((v, i) => v === expected.name[i]) && b.every((v, i) => v === expected.code[i]);
}

export async function runSync(sb: SupabaseClient, opts: { force?: boolean } = {}): Promise<{ skipped?: string; ok?: true; error?: string }> {
  if (!opts.force) {
    if (!(await rpc<boolean>(sb, "gs_begin_sync"))) return { skipped: "busy_or_none" };
  }
  const link = await rpc<Link | null>(sb, "gs_get_link");
  if (!link || !link.refresh_token) return { skipped: "busy_or_none" };
  const l = link;
  const finish = async (p: Record<string, unknown>) => {
    const { error } = await sb.rpc("gs_finish_sync", { p });
    if (error) console.error("gs_finish_sync failed", error.message);
  };

  const now = new Date();
  try {
    const token = await refreshAccess(l.refresh_token!);
    const patch: Record<string, unknown> = {};

    if (!l.last_trash_check_at || now.getTime() - Date.parse(l.last_trash_check_at) >= TRASH_CHECK_MS) {
      if (await isTrashed(token, l.spreadsheet_id)) {
        await finish({ status: "needs_reconnect", error: "trashed" });
        return { error: "trashed" };
      }
      patch.last_trash_check_at = now.toISOString();
    }

    let ids: Ids = { inventory: l.inventory_sheet_id, sales: l.sales_sheet_id };
    let layout = l.layout;
    const fixed = await ensureTabs(token, l.spreadsheet_id, ids);
    if (fixed.recreated.length) {
      ids = fixed.ids;
      patch.inventory_sheet_id = ids.inventory;
      patch.sales_sheet_id = ids.sales;
      if (fixed.recreated.includes("inventory")) layout = 1;
    }
    const salesPrev = fixed.recreated.includes("sales") ? 0 : l.sales_rows;

    const [inventory, salesInput, ledger] = await Promise.all([
      loadInventoryInput(sb),
      loadSales(sb, now),
      rpc<Ledger>(sb, "gs_load_ledger"),
    ]);
    const feedAll = buildFeed(inventory, now);
    const feed = new Map(feedAll.rows.map((r) => [r.id, r]));
    const stamp = kstStamp(now);
    const sales = salesTabRequests({ sheetId: ids.sales, sales: buildSales(salesInput, now), now, prev: salesPrev });
    const dbRows: DbRow[] = ledger.rows.map(({ sku_id, product_id, fields }) => ({ sku_id, product_id, fields }));
    const fullRow = (r: LedgerRow, alert = "") => [...toCells(r.fields), r.sku_id, ...systemCells(feed, keyOf(r), alert)];

    // ── 처음(또는 탭을 새로 만든 뒤): 원장 배치로 통째로 쓰고 스냅샷을 DB 값으로 시작
    if (layout < LAYOUT) {
      const old = await protectedRangeIds(token, l.spreadsheet_id, ids.inventory);
      const requests = [
        ...ledgerLayoutRequests({
          sheetId: ids.inventory,
          rows: ledger.rows.map((r) => fullRow(r)),
          statusLine: inventoryStatus(feedAll, stamp),
          now,
          prevRows: l.inventory_rows, // 옛 배치가 쓴 만큼만 지운다
          oldProtectedIds: old,
        }),
        ...sales.requests,
      ];
      await batchUpdate(token, l.spreadsheet_id, requests);
      await rpc(sb, "gs_save_rows", { p: Object.fromEntries(ledger.rows.map((r) => [r.sku_id, r.fields])) });
      await rpc(sb, "gs_set_layout", { p_layout: LAYOUT });
      await finish({ ...patch, last_synced_at: now.toISOString(), inventory_rows: ledger.rows.length + 2, sales_rows: sales.count, error: null });
      return { ok: true };
    }

    // ── 평소: 시트를 읽어 할 일 계산
    const [values] = await valuesByFilter(token, l.spreadsheet_id, [{ sheetId: ids.inventory, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: LEDGER_WIDTH }]);
    const header = values[0] ?? [];
    const rows = values.slice(1);
    const plan = planSync({ header, rows, snapshot: ledger.snapshot, db: dbRows, archived: ledger.archived }, newProductId);

    if (!plan.headerOk) {
      await batchUpdate(token, l.spreadsheet_id, [
        statusLineRequest({ sheetId: ids.inventory, text: `⚠ 2행 제목이 바뀌었어요. 원래대로 되돌려 주세요 (${LEDGER_HINT}) · ${stamp}`, now, warn: true }),
        ...sales.requests,
      ]);
      await finish({ ...patch, last_synced_at: now.toISOString(), sales_rows: sales.count, error: "header" });
      return { ok: true };
    }

    const expected = {
      name: rows.map((r) => String(r[5] ?? "").trim()),
      code: rows.map((r) => String(r[COL.code] ?? "").trim()),
    };

    // 새 상품 코드를 먼저 시트에 쓴다: 반영이 중간에 실패해도 다음 차례에 같은 코드로 다시 만들어 중복이 안 생긴다
    if (plan.creates.length) {
      if (!(await sameRows(token, l.spreadsheet_id, ids.inventory, expected))) {
        await finish({ ...patch, sales_rows: l.sales_rows, error: "rows_moved" });
        return { ok: true };
      }
      await batchUpdate(token, l.spreadsheet_id, ledgerCellRequests({
        sheetId: ids.inventory,
        cells: plan.creates.map((c) => ({ row: c.row, col: COL.code, value: c.sku_id })),
      }));
      for (const c of plan.creates) expected.code[c.row] = c.sku_id;
    }

    const applied = plan.updates.length || plan.creates.length
      ? await rpc<{ conflicts: string[]; errors: Record<string, string> }>(sb, "gs_apply_sheet", {
        p: { updates: plan.updates, creates: plan.creates },
      })
      : { conflicts: [], errors: {} };

    const after = plan.updates.length || plan.creates.length ? await rpc<Ledger>(sb, "gs_load_ledger") : ledger;
    const current = new Map(after.rows.map((r) => [r.sku_id, r.fields]));
    const productOf = new Map(after.rows.map((r) => [r.sku_id, r.product_id]));

    // 알림 모으기: 계획 단계 + DB 반영 결과(엇갈림·오류)
    const alerts: Record<string, string> = { ...plan.alerts };
    const add = (k: string, t: string) => (alerts[k] = alerts[k] ? `${alerts[k]} · ${t}` : t);
    for (const s of applied.conflicts) add(s, "⚠ 방금 판매돼서 시트의 재고 수정은 반영하지 않았어요");
    for (const [k, msg] of Object.entries(applied.errors)) add(k, `⚠ 반영하지 못했어요 (${msg.includes("unique") ? "같은 사이즈가 이미 있어요" : "값을 확인해 주세요"})`);

    // 시트에 쓸 것: DB에서 바뀐 칸(엇갈림 포함), 시스템 칸, 되살린 줄, 보관된 줄 지우기, 상태 줄
    const writes = [...plan.writes, ...applied.conflicts.map((s) => ({ sku_id: s, changes: { stock: current.get(s)?.stock ?? 0 } }))];
    const skuAt = new Map<number, string>([
      ...Object.entries(plan.rowOf).map(([s, r]) => [r, s] as [number, string]),
      ...plan.creates.map((c) => [c.row, c.sku_id] as [number, string]),
    ]);
    const removed = new Set(plan.remove);
    const system = rows.map((_, i) => {
      if (removed.has(i)) return ["", "", ""];
      const sku = skuAt.get(i);
      return systemCells(feed, sku ? productOf.get(sku) : undefined, (sku && alerts[sku]) || alerts[`row:${i}`] || "");
    });
    const restored = plan.restore
      .map((s) => after.rows.find((r) => r.sku_id === s))
      .filter((r): r is LedgerRow => Boolean(r))
      .map((r) => fullRow(r, restoreNote(ledger.snapshot, r.sku_id))); // ERP에서 새로 만든 상품은 알림 없이 붙는다
    const alertCount = system.filter((s) => s[2]).length + plan.restore.filter((s) => restoreNote(ledger.snapshot, s)).length;

    if (!(await sameRows(token, l.spreadsheet_id, ids.inventory, expected))) {
      // 사장님이 막 줄을 넣거나 옮겼다: DB는 반영됐고, 시트는 다음 차례에 맞춘다(스냅샷은 그대로)
      await batchUpdate(token, l.spreadsheet_id, sales.requests);
      await finish({ ...patch, last_synced_at: now.toISOString(), sales_rows: sales.count, error: "rows_moved" });
      return { ok: true };
    }

    await batchUpdate(token, l.spreadsheet_id, [
      ...ledgerCellRequests({ sheetId: ids.inventory, cells: ownerCells(writes, plan.rowOf, current) }),
      ...(rows.length ? [ledgerSystemRequest({ sheetId: ids.inventory, system })] : []),
      ...(restored.length ? [ledgerAppendRequest({ sheetId: ids.inventory, startRow: rows.length, rows: restored })] : []),
      statusLineRequest({
        sheetId: ids.inventory,
        text: inventoryStatus(feedAll, stamp) + (alertCount ? ` · 시트 확인 ${alertCount}줄` : ""),
        now,
        warn: !feedAll.gateway.alive || alertCount > 0,
      }),
      ...ledgerDeleteRowsRequests({ sheetId: ids.inventory, rows: plan.remove }),
      ...sales.requests,
    ]);

    // 시트와 DB가 이제 같은 값 -> 스냅샷
    await rpc(sb, "gs_save_rows", { p: Object.fromEntries(after.rows.map((r) => [r.sku_id, r.fields])) });
    await finish({
      ...patch,
      last_synced_at: now.toISOString(),
      inventory_rows: rows.length + restored.length - plan.remove.length + 2,
      sales_rows: sales.count,
      error: null,
    });
    return { ok: true };
  } catch (e) {
    const reason = e instanceof GoogleError ? e.reason : "internal";
    console.error("google-sheets sync failed", e instanceof Error ? e.message : String(e));
    // 권한 취소·시트 삭제는 다시 연결해야 하고, 나머지는 다음 차례에 다시 시도한다
    const lost = reason === "invalid_grant" || reason === "not_found";
    await finish(lost ? { status: "needs_reconnect", error: reason } : { error: reason });
    return { error: reason };
  }
}

const LEDGER_HINT = "No., 매입일자 … 판매채널, 재고, 행거, 상품코드, 매장, 마지막 감지, 알림";
