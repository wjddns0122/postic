// 재고 시트 행을 만든다 (inventory-feed, google-sheets가 같이 씀). DB·Deno에 기대지 않는 순수 함수 (vitest로 테스트)

export type FeedProduct = {
  id: string
  name: string
  brand: string | null
  price: number
  hanger: string | null
  zone: string | null
  status: 'active' | 'hidden' | 'archived'
  major: number | null
  minor: number | null
  sort: number | null
}
export type FeedSku = { id: string; product_id: string; active: boolean }
export type FeedStock = { sku_id: string; on_hand: number }
export type FeedPresence = { key: string; rssi: number | null; last_seen: string; simulated: boolean }
export type FeedInput = {
  products: FeedProduct[]
  skus: FeedSku[]
  stock: FeedStock[]
  presence: FeedPresence[]
  settings: { rssi_threshold: number }
}
export type FeedRow = {
  id: string
  name: string
  brand: string | null
  location: string
  price: number
  on_hand: number | null
  status: '판매중' | '판매됨' | '숨김'
  presence: '●' | '○' | '–' | '?'
  last_seen: string | null
  seen_text: string
  alert: string
}
export type Feed = {
  generated_at: string
  gateway: { alive: boolean; last_seen: string | null; text: string }
  rows: FeedRow[]
}

const MIN = 60_000
const PRESENT_MS = 1 * MIN // 시트는 1분마다 갱신되니, 1분 안에 들렸으면 "매장에 있음"
const GATEWAY_DOWN_MS = 2 * MIN // 어떤 태그도 2분간 안 들리면 게이트웨이가 꺼진 것으로 본다
const AWAY_ALERT_MS = 30 * MIN // 판매 안 된 옷이 30분 넘게 안 들리면 알림

function ago(ms: number) {
  if (ms < MIN) return '방금'
  if (ms < 60 * MIN) return `${Math.floor(ms / MIN)}분 전`
  if (ms < 24 * 60 * MIN) return `${Math.floor(ms / (60 * MIN))}시간 전`
  return ''
}

function span(ms: number) {
  if (ms < 60 * MIN) return `${Math.floor(ms / MIN)}분째`
  if (ms < 24 * 60 * MIN) return `${Math.floor(ms / (60 * MIN))}시간째`
  return `${Math.floor(ms / (24 * 60 * MIN))}일째`
}

// 하루 넘은 기록은 한국 시간 "M/D HH:mm" (Edge Function은 UTC로 돈다)
function kst(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * MIN)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

function seenText(iso: string, now: Date) {
  const ms = now.getTime() - new Date(iso).getTime()
  return ago(ms) || kst(iso)
}

export function buildFeed(input: FeedInput, now: Date): Feed {
  const real = input.presence.filter((p) => !p.simulated)
  const byKey = new Map(real.map((p) => [p.key, p]))

  const latest = real.reduce<string | null>(
    (best, p) => (best === null || new Date(p.last_seen) > new Date(best) ? p.last_seen : best),
    null,
  )
  const alive = latest !== null && now.getTime() - new Date(latest).getTime() <= GATEWAY_DOWN_MS
  const gatewayText = alive
    ? '게이트웨이 정상'
    : latest
      ? `게이트웨이 끊김 · 마지막 신호 ${seenText(latest, now)}`
      : '게이트웨이 신호 없음'

  const onHand = new Map(input.stock.map((s) => [s.sku_id, s.on_hand]))
  const activeSkus = new Map<string, string[]>()
  for (const k of input.skus) {
    if (!k.active) continue
    activeSkus.set(k.product_id, [...(activeSkus.get(k.product_id) ?? []), k.id])
  }

  const products = input.products
    .filter((p) => p.status !== 'archived')
    .sort(
      (a, b) =>
        (a.hanger ?? '').localeCompare(b.hanger ?? '') ||
        (a.zone ?? '').localeCompare(b.zone ?? '') ||
        (a.sort ?? 0) - (b.sort ?? 0) ||
        a.id.localeCompare(b.id),
    )

  const rows = products.map((p): FeedRow => {
    const skus = activeSkus.get(p.id)
    const qty = skus ? skus.reduce((sum, id) => sum + (onHand.get(id) ?? 0), 0) : null
    const status: FeedRow['status'] = p.status === 'hidden' ? '숨김' : qty === 0 ? '판매됨' : '판매중'
    const base = {
      id: p.id,
      name: p.name,
      brand: p.brand,
      location: [p.hanger, p.zone].filter(Boolean).join(' · '),
      price: p.price,
      on_hand: qty,
      status,
    }

    if (p.major === null || p.minor === null) {
      return { ...base, presence: '–', last_seen: null, seen_text: '태그 없음', alert: '' }
    }

    const seen = byKey.get(`${p.major}-${p.minor}`)
    const last_seen = seen?.last_seen ?? null
    const seen_text = last_seen ? seenText(last_seen, now) : '감지 기록 없음'

    if (!alive) return { ...base, presence: '?', last_seen, seen_text, alert: '' }

    const awayMs = last_seen ? now.getTime() - new Date(last_seen).getTime() : Infinity
    const present = awayMs <= PRESENT_MS && (seen?.rssi ?? 0) >= input.settings.rssi_threshold

    let alert = ''
    if (status === '판매중' && !present) {
      if (!last_seen) alert = '⚠ 태그 신호가 한 번도 안 잡힘'
      else if (awayMs >= AWAY_ALERT_MS) alert = `⚠ 판매 안 됐는데 ${span(awayMs)} 안 보임`
    } else if (status === '판매됨' && present) {
      alert = '판매됐는데 태그가 매장에 있음 · 떼서 회수'
    }

    return { ...base, presence: present ? '●' : '○', last_seen, seen_text, alert }
  })

  return { generated_at: now.toISOString(), gateway: { alive, last_seen: latest, text: gatewayText }, rows }
}
