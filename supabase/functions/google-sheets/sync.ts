// 연결된 구글시트의 두 탭(실시간 재고, 판매 내역)을 다시 쓴다
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildFeed } from "../_shared/inventory.ts";
import { loadInventoryInput } from "../_shared/inventory-load.ts";
import { buildSales, kstMonthStart, SALES_LIMIT, type SaleOrder } from "../_shared/sales.ts";
import { addTabRequest, INVENTORY_TAB, SALES_TAB, setupRequests, syncRequests } from "../_shared/sheet.ts";
import { batchUpdate, getSpreadsheet, GoogleError, isTrashed, refreshAccess } from "./google.ts";

export type Link = {
  google_sub: string;
  spreadsheet_id: string;
  spreadsheet_url: string;
  inventory_sheet_id: number;
  sales_sheet_id: number;
  inventory_rows: number;
  sales_rows: number;
  status: "ok" | "needs_reconnect";
  last_trash_check_at: string | null;
  refresh_token: string | null;
};
type Ids = { inventory: number; sales: number };

const TRASH_CHECK_MS = 10 * 60_000;
const PAGE = 1000; // Supabase API가 한 번에 돌려주는 최대 행 수
const ORDER_COLS =
  "id, type, pickup_code, product_id, size, amount, pay_method, status, outcome, created_at, closed_at, handled_by, products(name)";

/** 지워진 탭을 다시 만들고(경고 보호 포함) 지금 쓸 sheetId를 돌려준다. 시트를 못 열면 GoogleError */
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
  const protect = setupRequests(next).filter((_, i) => missing.includes(i === 0 ? "inventory" : "sales"));
  await batchUpdate(token, spreadsheetId, protect);
  return { ids: next, recreated: missing as string[], url: meta.spreadsheetUrl };
}

async function pages(fetchPage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>, max: number) {
  const out: unknown[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await fetchPage(from, Math.min(from + PAGE, max) - 1);
    if (error) throw new Error("query_failed");
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function loadSales(sb: SupabaseClient, now: Date) {
  const since = `"${kstMonthStart(now).toISOString()}"`;
  const toOrder = (r: any): SaleOrder => ({ ...r, product_name: r.products?.name ?? null });
  const [recent, month, staff] = await Promise.all([
    pages(
      (a, b) => sb.from("orders").select(ORDER_COLS).eq("type", "purchase").order("created_at", { ascending: false }).range(a, b),
      SALES_LIMIT,
    ),
    pages(
      (a, b) =>
        sb.from("orders").select(ORDER_COLS).eq("type", "purchase")
          .or(`created_at.gte.${since},closed_at.gte.${since}`).order("created_at").range(a, b),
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

export async function runSync(sb: SupabaseClient, opts: { force?: boolean } = {}): Promise<{ skipped?: string; ok?: true; error?: string }> {
  if (!opts.force) {
    const { data, error } = await sb.rpc("gs_begin_sync");
    if (error) throw new Error(`gs_begin_sync: ${error.message}`);
    if (!data) return { skipped: "busy_or_none" };
  }
  const { data: link, error } = await sb.rpc("gs_get_link");
  if (error) throw new Error(`gs_get_link: ${error.message}`);
  if (!link || !(link as Link).refresh_token) return { skipped: "busy_or_none" };
  const l = link as Link;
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

    const [inventory, salesInput] = await Promise.all([loadInventoryInput(sb), loadSales(sb, now)]);
    const feed = buildFeed(inventory, now);
    const sales = buildSales(salesInput, now);
    let ids: Ids = { inventory: l.inventory_sheet_id, sales: l.sales_sheet_id };
    let prev = { inventory: l.inventory_rows, sales: l.sales_rows };
    let built = syncRequests({ ids, feed, sales, now, prev });

    try {
      await batchUpdate(token, l.spreadsheet_id, built.requests);
    } catch (e) {
      // 사장님이 탭을 지웠으면 400(없는 sheetId). 탭을 다시 만들고 한 번만 다시 쓴다
      if (!(e instanceof GoogleError) || e.status !== 400) throw e;
      const fixed = await ensureTabs(token, l.spreadsheet_id, ids);
      if (fixed.recreated.length === 0) throw e;
      ids = fixed.ids;
      prev = {
        inventory: fixed.recreated.includes("inventory") ? 0 : prev.inventory,
        sales: fixed.recreated.includes("sales") ? 0 : prev.sales,
      };
      built = syncRequests({ ids, feed, sales, now, prev });
      await batchUpdate(token, l.spreadsheet_id, built.requests);
      patch.inventory_sheet_id = ids.inventory;
      patch.sales_sheet_id = ids.sales;
    }

    await finish({
      ...patch,
      last_synced_at: now.toISOString(),
      inventory_rows: built.counts.inventory,
      sales_rows: built.counts.sales,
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
