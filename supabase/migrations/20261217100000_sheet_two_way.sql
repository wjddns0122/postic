-- 구글시트 ↔ ERP 양방향 (2026-12-17)
-- 시트가 연결돼 있어도 직원이 ERP에서 상품·SKU·원가·재고를 고칠 수 있게 잠금 트리거를 없앤다.
-- 동기화(google-sheets 함수)가 칸마다 스냅샷과 비교해 시트에서 바뀐 칸은 DB로, DB(ERP)에서 바뀐 칸은 시트로 옮긴다.
-- 같은 칸을 양쪽에서 같이 고치면 ERP가 이기고 시트 그 줄 알림에 적는다. 판매·반품 재고는 지금처럼 DB가 이긴다.
-- erp_internal.sheet_managed()는 연결 상태 확인용으로 남긴다.

drop trigger if exists guard_sheet on public.products;
drop trigger if exists guard_sheet on public.skus;
drop trigger if exists guard_sheet on public.sku_costs;
drop trigger if exists guard_sheet on public.inventory_movements;
drop function if exists erp_internal.guard_sheet();
