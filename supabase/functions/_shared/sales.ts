// 판매 내역 시트의 행과 순매출 요약을 만든다. DB·Deno에 기대지 않는 순수 함수 (vitest로 테스트)
// 순매출은 ERP erp_sales_daily와 같은 정의: 주문일(KST) 기준 취소 아닌 주문 합 − 환불 마감일(KST) 기준 환불 합

export type SaleOrder = {
  id: string
  type: 'purchase' | 'fitting'
  pickup_code: string
  product_id: string | null
  product_name: string | null
  size: string | null
  amount: number
  pay_method: string | null
  status: 'preparing' | 'ready' | 'done'
  outcome: 'completed' | 'cancelled' | 'refunded' | null
  created_at: string
  closed_at: string | null
  handled_by: string | null
}
export type SaleRow = {
  ordered_at: string
  pickup_code: string
  product_id: string
  product_name: string
  size: string
  amount: number
  pay_method: string
  state: '준비중' | '준비 완료' | '완료' | '취소' | '환불'
  staff: string
  closed_at: string
}
export type SalesSummary = { today: { net: number; count: number }; month: { net: number; count: number } }
export type Sales = { summary: SalesSummary; rows: SaleRow[] }

export const SALES_LIMIT = 2000
const KST_MS = 9 * 60 * 60 * 1000

// UTC 시각을 KST 벽시계 값으로 옮긴 Date (getUTC*로 읽는다)
const kstWall = (d: Date) => new Date(d.getTime() + KST_MS)
const pad = (n: number) => String(n).padStart(2, '0')

function kstText(iso: string | null): string {
  if (!iso) return ''
  const w = kstWall(new Date(iso))
  return `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())} ${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}`
}

/** now가 속한 KST 달의 1일 00:00 (UTC 시각) */
export function kstMonthStart(now: Date): Date {
  const w = kstWall(now)
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), 1) - KST_MS)
}

function kstDayStart(now: Date): Date {
  const w = kstWall(now)
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()) - KST_MS)
}

function state(o: SaleOrder): SaleRow['state'] {
  if (o.outcome === 'cancelled') return '취소'
  if (o.outcome === 'refunded') return '환불'
  if (o.outcome === 'completed') return '완료'
  return o.status === 'preparing' ? '준비중' : o.status === 'ready' ? '준비 완료' : '완료'
}

function total(orders: SaleOrder[], from: Date, to: Date) {
  const inRange = (iso: string | null) => iso !== null && new Date(iso) >= from && new Date(iso) < to
  let net = 0
  let count = 0
  for (const o of orders) {
    if (o.type !== 'purchase') continue
    if (o.outcome !== 'cancelled' && inRange(o.created_at)) {
      net += o.amount
      count += 1
    }
    if (o.outcome === 'refunded' && inRange(o.closed_at)) net -= o.amount
  }
  return { net, count }
}

export function buildSales(
  input: { recent: SaleOrder[]; month: SaleOrder[]; staff: Record<string, string> },
  now: Date,
): Sales {
  const day = kstDayStart(now)
  const month = kstMonthStart(now)
  const end = new Date(day.getTime() + 24 * 60 * 60 * 1000)

  const rows = input.recent
    .filter((o) => o.type === 'purchase')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, SALES_LIMIT)
    .map(
      (o): SaleRow => ({
        ordered_at: kstText(o.created_at),
        pickup_code: o.pickup_code,
        product_id: o.product_id ?? '',
        product_name: o.product_name ?? '',
        size: o.size ?? '',
        amount: o.amount,
        pay_method: o.pay_method ?? '',
        state: state(o),
        staff: (o.handled_by && input.staff[o.handled_by]) || '',
        closed_at: kstText(o.closed_at),
      }),
    )

  return {
    summary: { today: total(input.month, day, end), month: total(input.month, month, end) },
    rows,
  }
}
