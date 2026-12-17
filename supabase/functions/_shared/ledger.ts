// 구글시트 "실시간 재고" 탭 = 상품·재고 원장. 시트 줄 + 지난번 맞춘 값(스냅샷) + DB 값을 비교해
// DB에 반영할 수정·새 상품, 시트에 다시 쓸 칸, 줄별 알림을 계산한다. 순수 함수 (vitest로 테스트)
// 설계: docs/superpowers/specs/2026-12-16-sheet-ledger-design.md

/** A..X. A~S는 에곤 원장과 같은 순서라 원장을 3행 A열에 그대로 붙여 넣을 수 있다 */
export const LEDGER_HEADER = [
  'No.', '매입일자', '보관위치', '브랜드', '카테고리', '상품명', '컬러', '표기사이즈', '실측', '상태등급', '셀링포인트',
  '하자', '소재', 'Care', '매입가', '판매가', '판매상태', '매입처', '판매채널', '재고', '행거', '상품코드', '매장', '마지막 감지', '알림',
]
export const COL = { status: 16, stock: 19, hanger: 20, code: 21, presence: 22, seen: 23, alert: 24 } as const
/** 사장님이 고치는 칸 A..U (U = 행거) */
export const EDIT_WIDTH = 21

export type LedgerFields = {
  ledger_no: number | null
  purchased_on: string | null // yyyy-mm-dd
  location: string | null
  brand: string | null
  category: string | null
  name: string
  color: string | null
  size: string
  measurements: string | null
  condition_grade: string | null
  selling_point: string | null
  flaws: string | null
  material: string | null
  care: string | null
  cost: number | null
  price: number
  status: 'active' | 'hidden' | 'archived'
  supplier: string | null
  sales_channel: string | null
  stock: number
  hanger: string // HG-01 .. (손님 화면 행거)
}
export type DbRow = { sku_id: string; product_id: string; fields: LedgerFields }
export type Snapshot = Record<string, LedgerFields>
export type PlanInput = { header: unknown[]; rows: unknown[][]; snapshot: Snapshot; db: DbRow[]; archived: string[] }
export type Plan = {
  headerOk: boolean
  updates: { sku_id: string; product_id: string; changes: Partial<LedgerFields>; expected_stock: number }[]
  creates: { row: number; sku_id: string; product_id: string; fields: LedgerFields }[]
  alerts: Record<string, string> // sku_id 또는 `row:<n>` -> 문구
  writes: { sku_id: string; changes: Partial<LedgerFields> }[] // DB에서 바뀐 값 -> 시트
  restore: string[] // 시트에서 사라진 sku_id -> 맨 아래에 다시 붙인다
  remove: number[] // 보관된 상품의 줄 (데이터 행 번호) -> 시트에서 지운다
  rowOf: Record<string, number> // sku_id -> 데이터 행 번호(0부터, 3행이 0)
}

type Kind = 'int' | 'date' | 'text' | 'money' | 'name' | 'size' | 'price' | 'hanger'
/** A..U 중 판매상태(Q)·재고(T)를 뺀 칸 */
const SIMPLE: { col: number; key: Exclude<keyof LedgerFields, 'status' | 'stock'>; kind: Kind; bad: string }[] = [
  { col: 0, key: 'ledger_no', kind: 'int', bad: 'No.는 숫자로 적어 주세요' },
  { col: 1, key: 'purchased_on', kind: 'date', bad: '매입일자는 2026-12-01처럼 적어 주세요' },
  { col: 2, key: 'location', kind: 'text', bad: '' },
  { col: 3, key: 'brand', kind: 'text', bad: '' },
  { col: 4, key: 'category', kind: 'text', bad: '' },
  { col: 5, key: 'name', kind: 'name', bad: '상품명을 적어 주세요' },
  { col: 6, key: 'color', kind: 'text', bad: '' },
  { col: 7, key: 'size', kind: 'size', bad: '' },
  { col: 8, key: 'measurements', kind: 'text', bad: '' },
  { col: 9, key: 'condition_grade', kind: 'text', bad: '' },
  { col: 10, key: 'selling_point', kind: 'text', bad: '' },
  { col: 11, key: 'flaws', kind: 'text', bad: '' },
  { col: 12, key: 'material', kind: 'text', bad: '' },
  { col: 13, key: 'care', kind: 'text', bad: '' },
  { col: 14, key: 'cost', kind: 'money', bad: '매입가는 숫자로 적어 주세요' },
  { col: 15, key: 'price', kind: 'price', bad: '판매가는 숫자로 적어 주세요' },
  { col: 17, key: 'supplier', kind: 'text', bad: '' },
  { col: 18, key: 'sales_channel', kind: 'text', bad: '' },
  { col: 20, key: 'hanger', kind: 'hanger', bad: '행거는 HG-01~HG-04처럼 적어 주세요' },
]
/** 상품 전체에 걸린 값 (같은 상품의 여러 사이즈 줄에 똑같이 보인다) */
const SKU_LEVEL = new Set<keyof LedgerFields>(['size', 'cost', 'stock'])

const CODE_RE = /^[A-Z0-9]{2}-[A-Z0-9]{4}\/.+$/
const SERIAL_EPOCH = Date.UTC(1899, 11, 30)
const DAY = 86_400_000

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === ''

export function parseMoney(v: unknown): number | null | 'bad' {
  if (blank(v)) return null
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : 'bad'
  const s = String(v).replace(/[\s,₩원]/g, '')
  return /^\d+$/.test(s) ? Number(s) : 'bad'
}

function parseInteger(v: unknown): number | null | 'bad' {
  const n = parseMoney(v)
  return typeof n === 'number' && typeof v === 'number' && !Number.isInteger(v) ? 'bad' : n
}

export function parseDate(v: unknown): string | null | 'bad' {
  if (blank(v)) return null
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 1) return 'bad'
    return new Date(SERIAL_EPOCH + Math.floor(v) * DAY).toISOString().slice(0, 10)
  }
  const m = String(v).trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?$/)
  if (!m) return 'bad'
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return 'bad'
  return t.toISOString().slice(0, 10)
}

const STATUS_WORDS: Record<string, 'active' | 'sold' | 'hidden' | 'archived'> = {
  판매중: 'active', 판매가능: 'active',
  판매완료: 'sold', 판매됨: 'sold', sold: 'sold',
  숨김: 'hidden', 보류: 'hidden', 준비중: 'hidden',
  보관: 'archived', 삭제: 'archived',
}
/** 행거: HG-03 · hg-3 · HG3 · 3 · 03 · 행거 3 -> 'HG-03'. 비면 null(그대로 둠) */
export function parseHanger(v: unknown): string | null | 'bad' {
  if (blank(v)) return null
  const m = String(v).trim().replace(/\s+/g, '').replace(/^행거/, '').match(/^(?:HG)?-?(\d{1,2})$/i)
  const n = m ? Number(m[1]) : NaN
  return Number.isInteger(n) && n >= 1 && n <= 99 ? `HG-${String(n).padStart(2, '0')}` : 'bad'
}

export function parseStatus(v: unknown): 'active' | 'sold' | 'hidden' | 'archived' | null | 'bad' {
  if (blank(v)) return null
  return STATUS_WORDS[String(v).trim().replace(/\s+/g, '').toLowerCase()] ?? 'bad'
}

const text = (v: unknown) => (blank(v) ? null : String(v).trim().slice(0, 500))

function parseCell(kind: Kind, v: unknown): unknown {
  switch (kind) {
    case 'int':
      return parseInteger(v)
    case 'date':
      return parseDate(v)
    case 'money':
      return parseMoney(v)
    case 'price': {
      const n = parseMoney(v)
      return n === null ? 'missing' : n
    }
    case 'name':
      return text(v) ?? 'missing'
    case 'size':
      return text(v) ?? 'FREE'
    case 'hanger':
      return parseHanger(v)
    default:
      return text(v)
  }
}

/** 상태+재고 -> 시트에 보이는 판매상태 종류 */
const shown = (f: Pick<LedgerFields, 'status' | 'stock'>) =>
  f.status === 'hidden' ? 'hidden' : f.status === 'archived' ? 'archived' : f.stock > 0 ? 'active' : 'sold'
const SHOWN_TEXT = { active: '판매중', sold: '판매완료', hidden: '숨김', archived: '보관' } as const

const toSerial = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - SERIAL_EPOCH) / DAY)

/** A..U 표시 값. 날짜는 시트 날짜 값(숫자) */
export function toCells(f: LedgerFields): (string | number)[] {
  const out: (string | number)[] = Array(EDIT_WIDTH).fill('')
  for (const c of SIMPLE) {
    const v = f[c.key]
    out[c.col] = v === null ? '' : c.kind === 'date' ? toSerial(String(v)) : (v as string | number)
  }
  out[COL.status] = SHOWN_TEXT[shown(f)]
  out[COL.stock] = f.stock
  return out
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null)

export function planSync(input: PlanInput, newId: () => string): Plan {
  const plan: Plan = { headerOk: true, updates: [], creates: [], alerts: {}, writes: [], restore: [], remove: [], rowOf: {} }
  plan.headerOk = LEDGER_HEADER.every((h, i) => String(input.header[i] ?? '').trim() === h)
  if (!plan.headerOk) return plan

  const dbBy = new Map(input.db.map((r) => [r.sku_id, r]))
  const archived = new Set(input.archived)
  const usedProducts = new Set([...input.db.map((r) => r.product_id), ...input.archived.map((s) => s.split('/')[0])])
  const seen = new Set<string>()
  const touched = new Map<string, Set<string>>() // product_id -> 이번에 바뀐 상품 단위 칸

  const freshId = () => {
    let id = newId()
    while (usedProducts.has(id)) id = newId()
    usedProducts.add(id)
    return id
  }

  input.rows.forEach((cells, i) => {
    const cell = (c: number) => cells[c]
    const code = String(cell(COL.code) ?? '').trim()
    const parsed = Object.fromEntries(SIMPLE.map((c) => [c.key, parseCell(c.kind, cell(c.col))])) as Record<string, unknown>
    const statusIn = parseStatus(cell(COL.status))
    const stockIn = parseInteger(cell(COL.stock))
    // 칸 순서대로 이유를 모은다. 이름·판매가가 비면 기존 줄에서만 오류(새 줄은 무시·숨김 처리)
    const errsFor = (existing: boolean) => {
      const out = SIMPLE.filter((c) => parsed[c.key] === 'bad' || (existing && parsed[c.key] === 'missing')).map((c) =>
        parsed[c.key] === 'missing' ? (c.key === 'price' ? '판매가를 적어 주세요' : '상품명을 적어 주세요') : c.bad,
      )
      if (statusIn === 'bad') out.push('판매상태는 판매중·판매완료·숨김·보관 중에서 골라 주세요')
      if (stockIn === 'bad') out.push('재고는 0 이상의 숫자로 적어 주세요')
      return out
    }

    // ── 새 줄 (상품코드 없음, 또는 우리가 낸 코드인데 DB에 아직 없음)
    const known = code !== '' && (dbBy.has(code) || archived.has(code))
    if (!known) {
      if (code !== '' && !CODE_RE.test(code)) {
        plan.alerts[`row:${i}`] = '⚠ 모르는 상품코드예요. 비워 두면 새 상품으로 등록돼요'
        return
      }
      if (code !== '' && seen.has(code)) {
        plan.alerts[`row:${i}`] = '⚠ 상품코드가 겹쳐요. 위 줄만 반영해요'
        return
      }
      if (parsed.name === 'missing') return // 아직 쓰는 중인 줄
      if (statusIn === 'archived') {
        plan.alerts[`row:${i}`] = '보관 상태로는 등록하지 않아요'
        return
      }
      const noPrice = parsed.price === 'missing' || parsed.price === 'bad'
      const sold = statusIn === 'sold'
      const f = {} as LedgerFields
      for (const c of SIMPLE) {
        const v = parsed[c.key]
        ;(f as Record<string, unknown>)[c.key] = v === 'bad' || v === 'missing' ? (c.key === 'price' ? 0 : null) : v
      }
      f.hanger = f.hanger ?? 'HG-01' // 행거 칸이 비었거나 틀리면 HG-01
      f.status = noPrice || statusIn === 'hidden' ? 'hidden' : 'active'
      f.stock = typeof stockIn === 'number' ? stockIn : sold ? 0 : 1
      const productId = code ? code.split('/')[0] : freshId()
      const skuId = code || `${productId}/${f.size}`
      if (code) {
        seen.add(code)
        usedProducts.add(productId)
      }
      plan.creates.push({ row: i, sku_id: skuId, product_id: productId, fields: f })
      const errs = errsFor(false)
      const notes = errs.length ? [`⚠ ${errs.join(' · ')}`] : []
      if (noPrice) notes.push('판매가를 적으면 판매중이 돼요')
      if (notes.length) plan.alerts[`row:${i}`] = notes.join(' · ')
      return
    }

    if (seen.has(code)) {
      plan.alerts[`row:${i}`] = '⚠ 상품코드가 겹쳐요. 위 줄만 반영해요'
      return
    }
    seen.add(code)
    if (archived.has(code)) {
      plan.remove.push(i)
      return
    }

    const d = dbBy.get(code)!
    plan.rowOf[code] = i
    const snap = input.snapshot[code]
    const s = snap ?? d.fields
    const changes: Partial<LedgerFields> = {}
    const writes: Partial<LedgerFields> = {}
    const notes: string[] = []
    const errs = errsFor(true)
    const crossed: string[] = [] // 시트와 ERP가 같은 칸을 같이 고침 -> ERP가 이긴다

    for (const c of SIMPLE) {
      const v = parsed[c.key]
      if (v === 'bad' || v === 'missing') continue
      if (c.kind === 'hanger' && v === null) continue // 행거 칸을 비우면 그대로 둔다
      if (!snap) {
        if (!same(v, d.fields[c.key])) (writes as Record<string, unknown>)[c.key] = d.fields[c.key]
        continue
      }
      if (same(v, d.fields[c.key])) continue // 시트와 DB가 이미 같으면 할 일 없음
      const sheetMoved = !same(v, s[c.key])
      const dbMoved = !same(d.fields[c.key], s[c.key])
      if (sheetMoved && !dbMoved) (changes as Record<string, unknown>)[c.key] = v
      else {
        ;(writes as Record<string, unknown>)[c.key] = d.fields[c.key]
        if (sheetMoved) crossed.push(LEDGER_HEADER[c.col])
      }
    }

    // 판매상태·재고
    const statusOk = statusIn !== 'bad' && statusIn !== null
    const stockOk = typeof stockIn === 'number'
    if (!snap) {
      if ((statusOk && statusIn !== shown(d.fields)) || (stockOk && stockIn !== d.fields.stock)) {
        writes.stock = d.fields.stock
        writes.status = d.fields.status
      }
    } else {
      let status = s.status
      let stock = s.stock
      if (statusOk && statusIn !== shown(s)) {
        if (statusIn === 'active') {
          status = 'active'
          if (stock === 0) stock = 1
        } else if (statusIn === 'sold') {
          status = 'active'
          stock = 0
        } else status = statusIn as 'hidden' | 'archived'
      }
      if (stockOk && stockIn !== s.stock) stock = stockIn as number
      const dbMoved = d.fields.stock !== s.stock
      const statusCrossed = status !== s.status && d.fields.status !== s.status && status !== d.fields.status
      if (statusCrossed) {
        writes.status = d.fields.status
        crossed.push(LEDGER_HEADER[COL.status])
      } else if (status !== s.status && status !== d.fields.status) changes.status = status
      if (stock === d.fields.stock) {
        // 시트가 이미 DB와 같은 재고 (앞 차례에 반영됨) -> 할 일 없음
      } else if (dbMoved) {
        writes.stock = d.fields.stock
        if (stock !== s.stock) notes.push('⚠ 방금 판매돼서 시트의 재고 수정은 반영하지 않았어요')
      } else if (stock !== s.stock) changes.stock = stock
      if (!changes.status && status !== d.fields.status && d.fields.status !== s.status) writes.status = d.fields.status
    }
    if (crossed.length) notes.unshift(`⚠ ERP에서 방금 바뀌어서 시트의 ${crossed.join('·')} 수정은 반영하지 않았어요`)

    // 같은 상품의 다른 줄이 이번에 이미 바꾼 상품 단위 칸은 위 줄을 따른다
    const done = touched.get(d.product_id) ?? new Set<string>()
    for (const k of Object.keys(changes) as (keyof LedgerFields)[]) {
      if (SKU_LEVEL.has(k)) continue
      if (done.has(k)) {
        delete changes[k]
        notes.push('⚠ 같은 상품의 위 줄 수정을 따라요')
      } else done.add(k)
    }
    touched.set(d.product_id, done)

    const all = [...(errs.length ? [`⚠ ${errs.join(' · ')}`] : []), ...notes]
    if (all.length) plan.alerts[code] = all.join(' · ')
    if (Object.keys(changes).length) plan.updates.push({ sku_id: code, product_id: d.product_id, changes, expected_stock: s.stock })
    if (Object.keys(writes).length) plan.writes.push({ sku_id: code, changes: writes })
  })

  plan.restore = input.db.filter((r) => !(r.sku_id in plan.rowOf)).map((r) => r.sku_id)
  return plan
}

/** 필드 -> A..T 열 번호 */
export const FIELD_COL: Record<keyof LedgerFields, number> = {
  ledger_no: 0, purchased_on: 1, location: 2, brand: 3, category: 4, name: 5, color: 6, size: 7, measurements: 8,
  condition_grade: 9, selling_point: 10, flaws: 11, material: 12, care: 13, cost: 14, price: 15, status: 16,
  supplier: 17, sales_channel: 18, stock: 19, hanger: 20,
}

/** DB에서 바뀐 값을 시트 칸 쓰기로. 재고·상태가 바뀌면 판매상태(Q)와 재고(T)를 같이 쓴다 */
export function ownerCells(
  writes: Plan['writes'],
  rowOf: Record<string, number>,
  current: Map<string, LedgerFields>,
): { row: number; col: number; value: string | number | null }[] {
  const out: { row: number; col: number; value: string | number | null }[] = []
  for (const w of writes) {
    const row = rowOf[w.sku_id]
    const f = current.get(w.sku_id)
    if (row === undefined || !f) continue
    const cells = toCells(f)
    const cols = new Set(Object.keys(w.changes).map((k) => FIELD_COL[k as keyof LedgerFields]))
    if ('stock' in w.changes || 'status' in w.changes) {
      cols.add(COL.status)
      cols.add(COL.stock)
    }
    for (const col of [...cols].sort((a, b) => a - b)) out.push({ row, col, value: cells[col] === '' ? null : cells[col] })
  }
  return out
}

/** 시트에 없는 DB 줄을 맨 아래에 붙일 때의 알림. 시트에 있던 줄(스냅샷 있음)이면 지운 줄, 아니면 ERP에서 새로 만든 상품 */
export function restoreNote(snapshot: Snapshot, sku: string): string {
  return snapshot[sku] ? '지운 줄을 되살렸어요. 없애려면 판매상태를 보관으로 바꿔 주세요' : ''
}

/**
 * 동기화 중 시트를 다시 읽었을 때 처음과 다른 첫 칸 (없으면 null).
 * names = F열, codes = V열(상품코드)을 3행부터 다시 읽은 값. 'F7'·'V12'처럼 시트 위치로, 줄이 늘었으면 'grew:F9'.
 */
export function rowsDiff(expected: { name: string[]; code: string[] }, names: unknown[][], codes: unknown[][]): string | null {
  const col = (letter: string, got: unknown[][], want: string[]) => {
    for (let i = 0; i < got.length; i++) {
      const v = String(got[i]?.[0] ?? '').trim();
      if (i >= want.length) { if (v !== '') return `grew:${letter}${i + 3}`; continue; }
      if (v !== want[i]) return `${letter}${i + 3}`;
    }
    for (let i = got.length; i < want.length; i++) if (want[i] !== '') return `${letter}${i + 3}`;
    return null;
  };
  return col('F', names, expected.name) ?? col('V', codes, expected.code);
}
