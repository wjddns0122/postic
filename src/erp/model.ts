// ERP 화면용 순수 함수 (데이터 → 화면 값). 서버 호출은 api.ts

export type Role = 'owner' | 'manager' | 'staff'
export type OrderType = 'purchase' | 'fitting'
export type OrderStatus = 'preparing' | 'ready' | 'done'
export type OrderAction = 'ready' | 'complete' | 'cancel' | 'refund'

const SEOUL = 'Asia/Seoul'
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

/** 서울 기준 날짜 'YYYY-MM-DD' */
export function seoulDay(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SEOUL, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 서울의 하루를 UTC 시각 범위로 (orders.created_at 조회용) */
export function dayRange(day: string): { from: string; to: string } {
  const from = new Date(`${day}T00:00:00+09:00`)
  const to = new Date(`${shiftDay(day, 1)}T00:00:00+09:00`)
  return { from: from.toISOString(), to: to.toISOString() }
}

export function dayLabel(day: string, today: string): string {
  const [, m, d] = day.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]
  return `${m}월 ${d}일 ${weekday}요일${day === today ? ' · 오늘' : ''}`
}

const parts = (iso: string) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: SEOUL,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  )

/** '16:31' (서울 시각) */
export const seoulTime = (iso: string) => {
  const p = parts(iso)
  return `${p.hour}:${p.minute}`
}

/** '11-16 17:31' (서울 시각) */
export const seoulStamp = (iso: string) => {
  const p = parts(iso)
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`
}

export const formatWon = (n: number) => n.toLocaleString('ko-KR')

/** +4 / −1 (빼기는 U+2212) */
export const formatDelta = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`)

export function headline({ orders, pending, isToday }: { orders: number; pending: number; isToday: boolean }): string {
  if (pending > 0) return `처리할 주문이 ${pending}건 있어요`
  if (orders === 0) return isToday ? '아직 주문이 없어요' : '이날은 주문이 없었어요'
  return isToday ? `오늘 주문 ${orders}건을 모두 처리했어요` : `이날 주문 ${orders}건`
}

/** 주문의 다음 단계 버튼 (완료면 없음) */
export function nextOrderAction(o: { type: OrderType; status: OrderStatus }): { action: OrderAction; label: string } | null {
  if (o.status === 'preparing') return { action: 'ready', label: o.type === 'purchase' ? '픽업 준비 완료' : '피팅룸 준비 완료' }
  if (o.status === 'ready') return { action: 'complete', label: o.type === 'purchase' ? '전달 완료' : '피팅 종료' }
  return null
}

export type RankRow = {
  product_id: string
  name: string
  units: number
  revenue: number
  fittings: number
  /** 1등 매출 대비 막대 길이 % */
  barPct: number
  /** 전체 매출 중 비중 % (반올림) */
  sharePct: number
}

/** 상품별 매출 + 피팅 요청 → 매출순. 매출도 피팅도 없는 상품은 뺀다 */
export function rankProducts(
  sales: { product_id: string; name: string; units: number; revenue: number }[],
  funnel: { product_id: string; name: string; fitting_requests: number }[],
): RankRow[] {
  const rows = new Map<string, RankRow>()
  const row = (id: string, name: string) => {
    let r = rows.get(id)
    if (!r) rows.set(id, (r = { product_id: id, name, units: 0, revenue: 0, fittings: 0, barPct: 0, sharePct: 0 }))
    return r
  }
  for (const s of sales) Object.assign(row(s.product_id, s.name), { units: s.units, revenue: s.revenue })
  for (const f of funnel) if (f.fitting_requests > 0) row(f.product_id, f.name).fittings = f.fitting_requests

  const list = [...rows.values()].sort((a, b) => b.revenue - a.revenue || b.fittings - a.fittings)
  const top = list[0]?.revenue ?? 0
  const total = list.reduce((sum, r) => sum + r.revenue, 0)
  for (const r of list) {
    r.barPct = top ? (r.revenue / top) * 100 : 0
    r.sharePct = total ? Math.round((r.revenue / total) * 100) : 0
  }
  return list
}

const RANK: Record<Role, number> = { owner: 3, manager: 2, staff: 1 }
export const roleAtLeast = (role: Role, min: Role) => RANK[role] >= RANK[min]

type OrderLike = { type?: OrderType; status: OrderStatus; outcome: 'completed' | 'cancelled' | 'refunded' | null }

/** 주문 탭: 진행 중(open) / 완료(done) / 취소·환불(closed) */
export function orderTab(o: OrderLike): 'open' | 'done' | 'closed' {
  if (o.outcome === 'cancelled' || o.outcome === 'refunded') return 'closed'
  return o.status === 'done' ? 'done' : 'open'
}

/** 취소: manager 이상, 건네기 전(done 아님) */
export const canCancel = (o: OrderLike, role: Role) => roleAtLeast(role, 'manager') && o.status !== 'done' && o.outcome == null

/** 환불: manager 이상, 수령 완료된 구매 */
export const canRefund = (o: OrderLike, role: Role) =>
  roleAtLeast(role, 'manager') && o.type === 'purchase' && o.status === 'done' && (o.outcome ?? 'completed') === 'completed'

export const formatMac = (mac: string | null) => (mac ? mac.match(/.{2}/g)!.join(':') : '—')

export function isOnline(lastSeen: string | null, now: number, onlineSeconds: number) {
  return lastSeen != null && now - new Date(lastSeen).getTime() <= onlineSeconds * 1000
}

/** G1 업로드 본문의 gw(MAC) 끝 4자리로 게이트 이름 */
export function gatewayName(body: string | null): string | null {
  try {
    const gw = body ? (JSON.parse(body) as { gw?: string }).gw : undefined
    return gw ? `G1-${gw.slice(-4).toUpperCase()}` : null
  } catch {
    return null
  }
}

/** 오늘로 끝나는 n일 범위 */
export const rangeDays = (n: number, today: string) => ({ from: shiftDay(today, -(n - 1)), to: today })

const REASONS: Record<string, string> = {
  opening: 'ERP 도입 시점 재고',
  receive: '입고',
  sale: '판매',
  return: '반품',
  adjust: '재고 조정',
  loss: '분실',
}

export const reasonLabel = (reason: string) => REASONS[reason] ?? reason

const ERRORS: Record<string, string> = {
  not_staff: '직원 계정이 아니에요. 매장 owner에게 등록을 요청하세요.',
  forbidden: '이 작업은 권한이 더 높은 직원만 할 수 있어요.',
  not_found: '대상을 찾을 수 없어요. 새로고침해 주세요.',
  invalid_input: '지금 상태에서는 할 수 없는 작업이에요.',
  out_of_stock: '재고가 없어요.',
  rate_limited: '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.',
  user_not_found: '그 이메일로 만든 계정이 없어요. 먼저 Supabase에서 계정을 만들어 주세요.',
  last_owner: '마지막 owner는 내리거나 끌 수 없어요.',
  tag_in_use: '다른 상품이 쓰고 있는 태그예요.',
  invalid_product: '판매 중이 아닌 상품이에요.',
}

export const errorMessage = (code: string) => ERRORS[code] ?? '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.'

// ── 구글시트 연결 (설정 화면) ──

export type GoogleSheetStatus =
  | { connected: false }
  | {
      connected: true
      email: string
      url: string
      status: 'ok' | 'needs_reconnect'
      last_synced_at: string | null
      last_error: string | null
      last_error_at: string | null
    }

export type GoogleSheetView = {
  tone: 'ok' | 'warn' | 'bad' | 'idle'
  title: string
  lines: string[]
  action: 'connect' | 'reconnect' | null
  canDisconnect: boolean
  ownerOnlyNote: boolean
}

const STALE_MS = 5 * 60_000 // 30초마다 갱신하니 5분 넘게 멈추면 알린다

const GOOGLE_ERRORS: Record<string, string> = {
  rate: '구글 요청 한도',
  server: '구글 서버 오류',
  internal: '내부 오류',
  other: '구글 오류',
  invalid_grant: '구글 권한 취소',
  not_found: '시트 없음',
  trashed: '시트가 휴지통에 있음',
  header: '시트 2행 제목이 바뀜',
  rows_moved: '시트 줄을 옮기는 중이라 다음 차례에 맞춤',
}

function sinceText(iso: string, now: Date) {
  const s = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}초 전`
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  return `${Math.floor(s / 86400)}일 전`
}

export function googleSheetView(s: GoogleSheetStatus, role: Role, now: Date): GoogleSheetView {
  const owner = role === 'owner'
  if (!s.connected) {
    return {
      tone: 'idle',
      title: '구글시트',
      lines: ['재고와 판매 내역을 내 구글시트에서 실시간으로 봐요.', 'EGONHAUS가 만든 시트 파일 하나만 다뤄요. 다른 파일은 못 봐요.'],
      action: owner ? 'connect' : null,
      canDisconnect: false,
      ownerOnlyNote: !owner,
    }
  }
  const account = `계정 ${s.email}`
  if (s.status === 'needs_reconnect') {
    return {
      tone: 'bad',
      title: '구글시트 · 연결이 끊겼어요',
      lines: [account, '구글에서 권한을 취소했거나 시트가 삭제됐어요. 시트 숫자가 멈춰 있어요.'],
      action: owner ? 'reconnect' : null,
      canDisconnect: owner,
      ownerOnlyNote: !owner,
    }
  }
  const lines = [account]
  let tone: GoogleSheetView['tone'] = 'ok'
  if (!s.last_synced_at) {
    tone = 'warn'
    lines.push('아직 갱신되지 않았어요')
  } else if (now.getTime() - new Date(s.last_synced_at).getTime() > STALE_MS) {
    tone = 'warn'
    lines.push(`갱신이 멈췄어요 · 마지막 갱신 ${sinceText(s.last_synced_at, now)}`)
  } else {
    lines.push(`마지막 갱신 ${sinceText(s.last_synced_at, now)}`)
  }
  if (tone === 'warn' && s.last_error) lines.push(`마지막 오류: ${googleErrorText(s.last_error)}`)
  return { tone, title: '구글시트 · 연결됨', lines, action: null, canDisconnect: owner, ownerOnlyNote: !owner }
}

const GOOGLE_RETURN: Record<string, string> = {
  denied: '구글에서 허용하지 않아 연결하지 않았어요.',
  bad_state: '연결 시간이 지났어요. 다시 눌러 주세요.',
  scope: '구글 화면에서 "Google Drive 파일" 권한에 체크해야 연결돼요. 다시 연결하면서 체크해 주세요.',
  no_refresh_token: '구글이 연결 권한을 주지 않았어요. 구글 계정 → 서드 파티 앱에서 EGONHAUS를 지우고 다시 연결해 주세요.',
}

/** 구글 연결 후 ERP 설정으로 돌아왔을 때의 안내 (?google=ok&sheet=new 등) */
export function googleReturnMessage(q: URLSearchParams): { tone: 'ok' | 'bad'; text: string } | null {
  const g = q.get('google')
  if (g === 'ok') {
    return { tone: 'ok', text: q.get('sheet') === 'reused' ? '다시 연결했어요. 원래 시트를 계속 써요.' : '연결했어요. 새 시트를 만들었어요.' }
  }
  if (g === 'error') {
    return { tone: 'bad', text: GOOGLE_RETURN[q.get('reason') ?? ''] ?? '구글 연결 중 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' }
  }
  return null
}

/** 구글시트가 정상 연결돼 있나. 연결돼 있어도 ERP에서 고칠 수 있다 (양방향: 10초 안에 서로 맞춰진다) */
export function sheetLinked(s: GoogleSheetStatus | null): boolean {
  return s !== null && s.connected && s.status === 'ok'
}

/* ---------- 태그 등록 (태그·게이트 화면) ---------- */
export const HANGER_IDS = ['HG-01', 'HG-02', 'HG-03', 'HG-04'] as const

/** erp_tag_nearby 한 줄: 게이트 가까이 잡힌 태그 (등록된 태그면 어느 옷인지) */
export type NearbyTag = { mac: string; rssi: number; seen_at: string; product_id: string | null; product_name: string | null; hanger: string | null }

/** 이 신호가 들어오는 가장 가까운 거리 단계 */
export function reachLabel(rssi: number): string {
  if (rssi >= -50) return '바짝'
  if (rssi >= -60) return '가까이'
  if (rssi >= -70) return '조금 멀리'
  return '멀리'
}

/* ---------- 비콘 고르기: MAC 대신 '비콘 1 · 바짝' 같은 이름으로 ---------- */
/** 이 화면에서 처음 잡힌 순서대로 번호를 붙인다. 신호가 흔들려도 번호는 그대로다. */
export function numberBeacons(prev: Record<string, number>, rows: NearbyTag[]): Record<string, number> {
  const fresh = [...rows].sort((a, b) => b.rssi - a.rssi).filter((r) => !(r.mac in prev))
  if (fresh.length === 0) return prev
  const next = { ...prev }
  let n = Math.max(0, ...Object.values(prev))
  for (const r of fresh) if (!(r.mac in next)) next[r.mac] = ++n
  return next
}

export type BeaconChoice = { mac: string; n: number; rssi: number; kind: 'new' | 'self' | 'other'; productName: string | null; label: string }

/** 드롭다운에 넣을 비콘 목록 (가까운 순) */
export function beaconChoices(rows: NearbyTag[], productId: string, numbers: Record<string, number>): BeaconChoice[] {
  return [...rows]
    .sort((a, b) => b.rssi - a.rssi)
    .map((r) => {
      const kind = !r.product_id ? 'new' : r.product_id === productId ? 'self' : 'other'
      const n = numbers[r.mac] ?? 0
      const where = kind === 'self' ? ' · 이 옷에 붙어 있음' : kind === 'other' ? ` · ${r.product_name ?? r.product_id}에 붙어 있음` : ''
      return { mac: r.mac, n, rssi: r.rssi, kind, productName: r.product_name, label: `비콘 ${n} · ${reachLabel(r.rssi)} (${r.rssi} dBm)${where}` }
    })
}

/** 미리 골라 둘 비콘: 게이트 가까이(-60 dBm 이상)에 있는 새 비콘 중 가장 가까운 것. 멀리 놓인 비콘은 고르지 않는다. */
export function defaultBeacon(choices: BeaconChoice[]): string | null {
  return choices.find((c) => c.kind === 'new' && c.rssi >= -60)?.mac ?? null
}

/** 게이트 가까이에 비콘이 둘 이상 비슷하게 잡히면 어느 쪽인지 헷갈린다 */
export function crowdedNear(choices: BeaconChoice[]): boolean {
  const [a, b] = choices
  return !!a && !!b && b.rssi >= -60 && a.rssi - b.rssi < 6
}

/* ---------- 옷 삭제 ---------- */
export const deleteQuestion = (name: string) =>
  `'${name}'을(를) 정말 삭제할까요?\n\n주문 기록이 없으면 ERP와 구글시트에서 완전히 지워져요(되돌릴 수 없어요).\n주문 기록이 있으면 판매 기록을 지키려고 보관(숨김)으로 바뀌어요.`
export const deleteNotice = (mode: 'deleted' | 'archived', name: string) =>
  mode === 'deleted' ? `${name}을(를) ERP와 시트에서 지웠어요.` : `${name}은(는) 주문 기록이 있어서 보관(숨김)으로 바꿨어요. 시트에서도 빠져요.`

/* ---------- 옷 사진 (ERP 사진 편집이 Supabase 저장소 garments 버킷에 올린 파일) ---------- */
export const photoUrl = (path: string | null | undefined, base: string = import.meta.env.VITE_SUPABASE_URL ?? '') =>
  path ? `${base}/storage/v1/object/public/garments/${path.split('/').map(encodeURIComponent).join('/')}` : null

/** 옷 사진 편집·저장: 매니저 이상은 늘, 직원은 owner가 '사진 편집'을 켜 준 경우 */
export const canEditPhoto = (me: { role: Role; can_photo?: boolean }) => roleAtLeast(me.role, 'manager') || !!me.can_photo

/** 구글시트 동기화 오류 문구. 'rows_moved:F7'처럼 칸 위치가 붙으면 그 칸을 알려 준다 */
export function googleErrorText(code: string) {
  const [key, at] = code.split(':')
  if (key === 'rows_moved' && at) return `시트 ${at.replace('grew:', '')} 칸이 읽는 사이에 달라져서 반영을 미뤘어요`
  return GOOGLE_ERRORS[code] ?? code
}
