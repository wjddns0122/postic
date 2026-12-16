// ERP "구글시트 연결": 사장님 구글 드라이브에 시트를 만들고 30초마다 재고·판매 내역을 다시 쓴다
// 설계: docs/superpowers/specs/2026-12-15-google-sheets-link-design.md
//   POST /start       ERP 로그인(owner)     → 구글 인증 URL
//   GET  /callback    state                  → 토큰 교환, 시트 만들기/다시 쓰기, ERP 설정으로 302
//   POST /sync        x-cron-key = CRON_KEY  → 두 탭 다시 쓰기 (pg_cron이 30초마다)
//   POST /disconnect  ERP 로그인(owner)     → 연결 삭제, 구글 토큰 취소
// 배포: supabase functions deploy google-sheets --no-verify-jwt --use-api --project-ref hnnsiqgiibqgiyskdxyj
// secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, CRON_KEY (+ 선택 GOOGLE_REDIRECT_URI)
import { createClient } from "npm:@supabase/supabase-js@2";
import { sameKey } from "../_shared/key.ts";
import {
  authUrl,
  callbackResult,
  hasDriveScope,
  hashState,
  newState,
  nextRefreshToken,
  RETURN_TO,
  returnUrl,
  safeReturnTo,
} from "../_shared/oauth.ts";
import { INVENTORY_TAB, newSpreadsheetBody, SALES_TAB, setupRequests } from "../_shared/sheet.ts";
import {
  batchUpdate,
  clientId,
  configured,
  createSpreadsheet,
  exchangeCode,
  GoogleError,
  idClaims,
  isTrashed,
  REDIRECT_URI,
  revoke,
} from "./google.ts";
import { ensureTabs, type Link, runSync } from "./sync.ts";

const SHEET_TITLE = "EGONHAUS 재고·판매";
const CRON_KEY = Deno.env.get("CRON_KEY") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  if (!(RETURN_TO as readonly string[]).includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

const json = (o: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });

/** ERP 로그인 JWT → user id. 실패하면 401 응답 */
async function userFrom(req: Request): Promise<string | Response> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "unauthorized" }, 401, corsFor(req));
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data.user) return json({ error: "unauthorized" }, 401, corsFor(req));
  return data.user.id;
}

const rpcFailure = (req: Request, message: string) =>
  message.includes("forbidden") ? json({ error: "forbidden" }, 403, corsFor(req)) : json({ error: "internal" }, 500, corsFor(req));

async function start(req: Request) {
  const user = await userFrom(req);
  if (user instanceof Response) return user;
  if (!configured()) return json({ error: "not_configured" }, 503, corsFor(req));
  const body = await req.json().catch(() => ({}));
  const state = newState();
  const { error } = await sb.rpc("gs_start", {
    p_user: user,
    p_state_hash: await hashState(state),
    p_return_to: safeReturnTo(body?.return_to),
  });
  if (error) return rpcFailure(req, error.message);
  return json({ url: authUrl({ clientId: clientId(), redirectUri: REDIRECT_URI, state }) }, 200, corsFor(req));
}

async function callback(req: Request) {
  const q = new URL(req.url).searchParams;
  let returnTo: string = RETURN_TO[0];
  const back = (params: Record<string, string>) =>
    new Response(null, { status: 302, headers: { Location: returnUrl(returnTo, params), "Cache-Control": "no-store" } });

  // state를 먼저 소모해서 돌아갈 곳을 안다 (구글에서 거부해도 같은 화면으로)
  const state = q.get("state") ?? "";
  if (!state) return back({ google: "error", reason: "bad_state" });
  const taken = await sb.rpc("gs_take_state", { p_state_hash: await hashState(state) });
  const row = Array.isArray(taken.data) ? (taken.data[0] as { user_id: string; return_to: string } | undefined) : undefined;
  if (taken.error || !row) return back({ google: "error", reason: "bad_state" });
  returnTo = safeReturnTo(row.return_to);

  if (q.get("error")) return back({ google: "error", reason: q.get("error") === "access_denied" ? "denied" : "google" });
  const code = q.get("code");
  if (!code) return back({ google: "error", reason: "google" });

  try {
    const tok = await exchangeCode(code);
    if (!hasDriveScope(tok.scope)) {
      await revoke(tok.refresh_token ?? tok.access_token); // 쓸 수 없는 권한은 남기지 않는다
      return back({ google: "error", reason: "scope" });
    }
    const who = idClaims(tok.id_token);
    if (!who.sub) return back({ google: "error", reason: "google" });
    const { data: oldData } = await sb.rpc("gs_get_link");
    const old = (oldData ?? null) as Link | null;
    const sameAccount = old !== null && old.google_sub === who.sub;
    const refresh = nextRefreshToken({ received: tok.refresh_token, sameAccount, stored: old?.refresh_token ?? null });
    if (!refresh) return back({ google: "error", reason: "no_refresh_token" });

    // 원래 시트가 새 토큰으로 열리고 휴지통에 없으면 그대로 쓴다. 못 열거나 휴지통이면 새로 만든다
    let sheet: { id: string; url: string; ids: { inventory: number; sales: number } } | null = null;
    let relayout = false; // 재고 탭을 새로 만들었으면 원장 배치를 다시 쓴다
    if (old) {
      try {
        if (!(await isTrashed(tok.access_token, old.spreadsheet_id))) {
          const t = await ensureTabs(tok.access_token, old.spreadsheet_id, { inventory: old.inventory_sheet_id, sales: old.sales_sheet_id });
          sheet = { id: old.spreadsheet_id, url: t.url, ids: t.ids };
          relayout = t.recreated.includes("inventory");
        }
      } catch (e) {
        if (!(e instanceof GoogleError) || (e.status !== 403 && e.status !== 404)) throw e;
      }
    }
    const reused = sheet !== null;
    if (!sheet) {
      const meta = await createSpreadsheet(tok.access_token, newSpreadsheetBody(SHEET_TITLE));
      const idOf = (title: string) => meta.sheets.find((s) => s.properties.title === title)!.properties.sheetId;
      const ids = { inventory: idOf(INVENTORY_TAB), sales: idOf(SALES_TAB) };
      await batchUpdate(tok.access_token, meta.spreadsheetId, setupRequests(ids));
      sheet = { id: meta.spreadsheetId, url: meta.spreadsheetUrl, ids };
    }

    // 다른 계정으로 바꾸면 옛 토큰을 취소한다. 같은 계정이면 방금 받은 권한까지 사라질 수 있어 두지 않는다
    if (old?.refresh_token && !sameAccount) await revoke(old.refresh_token);

    const { error } = await sb.rpc("gs_save_link", {
      p_user: row.user_id,
      p: {
        google_sub: who.sub,
        google_email: who.email,
        spreadsheet_id: sheet.id,
        spreadsheet_url: sheet.url,
        inventory_sheet_id: sheet.ids.inventory,
        sales_sheet_id: sheet.ids.sales,
        refresh_token: refresh,
      },
    });
    if (error) throw new Error(`gs_save_link: ${error.message}`);
    if (relayout) await sb.rpc("gs_set_layout", { p_layout: 1 });

    const first = await runSync(sb, { force: true }).catch((e) => {
      console.error("first sync failed", e instanceof Error ? e.message : String(e));
      return { error: "internal" };
    });
    return back(callbackResult(first, reused));
  } catch (e) {
    console.error("google-sheets callback failed", e instanceof Error ? e.message : String(e));
    return back({ google: "error", reason: "google" });
  }
}

async function sync(req: Request) {
  if (CRON_KEY.length < 16) return json({ error: "not_configured" }, 503);
  if (!sameKey(req.headers.get("x-cron-key") ?? "", CRON_KEY)) return json({ error: "unauthorized" }, 401);
  return json(await runSync(sb), 200);
}

async function disconnect(req: Request) {
  const user = await userFrom(req);
  if (user instanceof Response) return user;
  const { data: link } = await sb.rpc("gs_get_link");
  // owner 확인과 삭제가 먼저: owner가 아니면 구글 토큰도 건드리지 않는다
  const { error } = await sb.rpc("gs_disconnect", { p_user: user });
  if (error) return rpcFailure(req, error.message);
  const token = (link as Link | null)?.refresh_token;
  if (token) await revoke(token);
  return json({ ok: true }, 200, corsFor(req));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsFor(req) });
  const route = new URL(req.url).pathname.split("/").filter(Boolean).pop();
  try {
    if (route === "start" && req.method === "POST") return await start(req);
    if (route === "callback" && req.method === "GET") return await callback(req);
    if (route === "sync" && req.method === "POST") return await sync(req);
    if (route === "disconnect" && req.method === "POST") return await disconnect(req);
    return json({ error: "not_found" }, 404, corsFor(req));
  } catch (e) {
    console.error("google-sheets failed", e instanceof Error ? e.message : String(e));
    return json({ error: "internal" }, 500, corsFor(req));
  }
});
