// 재고 시트에 필요한 행을 service role 클라이언트로 읽는다 (inventory-feed, google-sheets가 같이 씀)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FeedInput } from "./inventory.ts";

export async function loadInventoryInput(sb: SupabaseClient): Promise<FeedInput> {
  const [products, skus, stock, presence, settings] = await Promise.all([
    sb.from("products").select("id, name, brand, price, hanger, zone, status, major, minor, sort").neq("status", "archived"),
    sb.from("skus").select("id, product_id, active"),
    sb.from("stock").select("sku_id, on_hand"),
    sb.from("tag_presence").select("key, rssi, last_seen, simulated"),
    sb.from("settings").select("rssi_threshold").eq("id", 1).maybeSingle(),
  ]);
  const failed = [products, skus, stock, presence, settings].find((r) => r.error);
  if (failed) {
    console.error("inventory query failed", failed.error);
    throw new Error("query_failed");
  }
  return {
    products: products.data ?? [],
    skus: skus.data ?? [],
    stock: stock.data ?? [],
    presence: presence.data ?? [],
    settings: { rssi_threshold: settings.data?.rssi_threshold ?? -100 },
  };
}
