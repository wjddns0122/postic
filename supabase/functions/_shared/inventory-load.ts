// 재고 시트에 필요한 행을 service role 클라이언트로 읽는다 (inventory-feed, google-sheets가 같이 씀)
// 1000행이 넘어도 빠짐없이 읽는다: 빠진 재고 행은 "판매됨"·"태그 회수" 같은 거짓 알림이 된다
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FeedInput } from "./inventory.ts";
import { pages } from "./pages.ts";

const MAX = 100_000;

export async function loadInventoryInput(sb: SupabaseClient): Promise<FeedInput> {
  try {
    const [products, skus, stock, presence, settings] = await Promise.all([
      pages((a, b) => sb.from("products").select("id, name, brand, price, hanger, zone, status, major, minor, sort").neq("status", "archived").order("id").range(a, b), MAX),
      pages((a, b) => sb.from("skus").select("id, product_id, active").order("id").range(a, b), MAX),
      pages((a, b) => sb.from("stock").select("sku_id, on_hand").order("sku_id").range(a, b), MAX),
      pages((a, b) => sb.from("tag_presence").select("key, rssi, last_seen, simulated").order("key").range(a, b), MAX),
      sb.from("settings").select("rssi_threshold").eq("id", 1).maybeSingle(),
    ]);
    if (settings.error) throw new Error("query_failed");
    return {
      products: products as FeedInput["products"],
      skus: skus as FeedInput["skus"],
      stock: stock as FeedInput["stock"],
      presence: presence as FeedInput["presence"],
      settings: { rssi_threshold: settings.data?.rssi_threshold ?? -100 },
    };
  } catch (e) {
    console.error("inventory query failed", e instanceof Error ? e.message : String(e));
    throw new Error("query_failed");
  }
}
