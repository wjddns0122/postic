// 구글시트 "실시간 재고" 탭용 읽기 전용 피드 (tools/sheets/inventory-sync.gs가 1분마다 가져간다)
// 인증: x-feed-key 헤더 = FEED_KEY secret. secret이 없으면 열지 않는다 (기본값 없음)
// 배포: supabase functions deploy inventory-feed --no-verify-jwt --project-ref hnnsiqgiibqgiyskdxyj
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildFeed } from "../_shared/inventory.ts";
import { loadInventoryInput } from "../_shared/inventory-load.ts";

const KEY = Deno.env.get("FEED_KEY") ?? "";
const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

// 길이가 같으면 끝까지 비교해서 응답 시간으로 열쇠를 짐작하지 못하게 한다
function sameKey(given: string, expected: string) {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  if (KEY.length < 16) return json({ error: "not_configured" }, 503);
  if (!sameKey(req.headers.get("x-feed-key") ?? "", KEY)) return json({ error: "unauthorized" }, 401);

  try {
    return json(buildFeed(await loadInventoryInput(sb), new Date()));
  } catch {
    return json({ error: "query_failed" }, 500);
  }
});
