import { describe, expect, it } from 'vitest'
import {
  LEDGER_HEADER,
  rowsDiff,
  ownerCells,
  type DbRow,
  type LedgerFields,
  parseDate,
  parseHanger,
  parseMoney,
  parseStatus,
  planSync,
  restoreNote,
  toCells,
} from './ledger.ts'

function fields(over: Partial<LedgerFields> = {}): LedgerFields {
  return {
    ledger_no: 1, purchased_on: '2026-12-01', location: '행거 A-1', brand: 'Levis', category: '자켓', name: '트러커 자켓',
    color: '블루', size: 'M', measurements: '어깨 48', condition_grade: 'A', selling_point: '70s', flaws: null,
    material: '데님', care: null, cost: 30000, price: 89000, status: 'active', supplier: '도매', sales_channel: null, stock: 1, hanger: 'HG-01',
    ...over,
  }
}
const db = (sku: string, over: Partial<LedgerFields> = {}): DbRow => ({ sku_id: sku, product_id: sku.split('/')[0], fields: fields(over) })
/** 시트 한 줄: A..T 는 toCells, U 는 코드, V..X 는 시스템 칸 */
const row = (f: LedgerFields, code: string): unknown[] => [...toCells(f), code, '●', '방금', '']

let n = 0
const newId = () => `NW-${String(++n).padStart(4, '0')}`

const plan = (rows: unknown[][], snapshot: Record<string, LedgerFields>, dbRows: DbRow[], archived: string[] = []) =>
  planSync({ header: LEDGER_HEADER, rows, snapshot, db: dbRows, archived }, newId)

describe('parsers', () => {
  it('reads money written the usual ways', () => {
    expect(parseMoney('89,000')).toBe(89000)
    expect(parseMoney('₩89,000')).toBe(89000)
    expect(parseMoney('89000원')).toBe(89000)
    expect(parseMoney(89000)).toBe(89000)
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('팔만원')).toBe('bad')
    expect(parseMoney(-1)).toBe('bad')
  })

  it('reads dates written the usual ways and sheet serials', () => {
    expect(parseDate('2026-12-01')).toBe('2026-12-01')
    expect(parseDate('2026.12.01')).toBe('2026-12-01')
    expect(parseDate('2026/12/1')).toBe('2026-12-01')
    expect(parseDate(46357)).toBe('2026-12-01')
    expect(parseDate('')).toBeNull()
    expect(parseDate('어제')).toBe('bad')
    expect(parseDate('2026-13-01')).toBe('bad')
  })

  it('reads sale states and their synonyms', () => {
    expect(parseStatus('판매중')).toBe('active')
    for (const s of ['판매완료', '판매됨', 'sold', 'SOLD']) expect(parseStatus(s)).toBe('sold')
    for (const s of ['숨김', '보류', '준비중']) expect(parseStatus(s)).toBe('hidden')
    for (const s of ['보관', '삭제']) expect(parseStatus(s)).toBe('archived')
    expect(parseStatus('')).toBeNull()
    expect(parseStatus('몰라')).toBe('bad')
  })

  it('shows sale state from status and stock', () => {
    expect(toCells(fields())[16]).toBe('판매중')
    expect(toCells(fields({ stock: 0 }))[16]).toBe('판매완료')
    expect(toCells(fields({ status: 'hidden' }))[16]).toBe('숨김')
    expect(toCells(fields()).length).toBe(21) // A..U (U = 행거)
    expect(LEDGER_HEADER.length).toBe(25)
  })
})

describe('planSync: sheet edits', () => {
  it('turns a price edit into an update', () => {
    const p = plan([row(fields({ price: 99000 }), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates).toEqual([{ sku_id: 'AB-0001/M', product_id: 'AB-0001', changes: { price: 99000 }, expected_stock: 1 }])
    expect(p.creates).toEqual([])
    expect(p.writes).toEqual([])
  })

  it('creates a new product from a row with a name and no code', () => {
    n = 0
    const p = plan([row(fields({ name: '울 코트', price: 120000, stock: 1 }), '')], {}, [])
    expect(p.creates).toHaveLength(1)
    expect(p.creates[0]).toMatchObject({ row: 0, sku_id: 'NW-0001/M', product_id: 'NW-0001' })
    expect(p.creates[0].fields).toMatchObject({ name: '울 코트', price: 120000, status: 'active', stock: 1 })
  })

  it('ignores a new row without a name', () => {
    const p = plan([row(fields({ name: '' as unknown as string }), ''), ['', '', '', '']], {}, [])
    expect(p.creates).toEqual([])
    expect(p.alerts).toEqual({})
  })

  it('creates price-less rows as hidden with a hint, and defaults stock and size', () => {
    n = 0
    const cells = toCells(fields({ price: 0 }))
    cells[15] = '' // 판매가 없음
    cells[19] = '' // 재고 없음
    cells[7] = '' // 사이즈 없음
    cells[16] = ''
    const p = plan([[...cells, '']], {}, [])
    expect(p.creates[0].fields).toMatchObject({ price: 0, status: 'hidden', stock: 1, size: 'FREE' })
    expect(p.creates[0].sku_id).toBe('NW-0001/FREE')
    expect(p.alerts['row:0']).toBe('판매가를 적으면 판매중이 돼요')
  })

  it('creates every row of a pasted 44-row ledger', () => {
    const rows = Array.from({ length: 44 }, (_, i) => {
      const cells = toCells(fields({ ledger_no: i + 1, name: `옷 ${i + 1}` }))
      if (i % 4 === 0) cells[15] = ''
      return [...cells.slice(0, 19)] // 원장은 A..S 19칸만 붙여 넣는다
    })
    const p = plan(rows, {}, [])
    expect(p.creates).toHaveLength(44)
    expect(p.creates.filter((c) => c.fields.status === 'hidden')).toHaveLength(11)
    expect(new Set(p.creates.map((c) => c.sku_id)).size).toBe(44)
  })

  it('creates a row whose code we issued but the DB does not have yet (retry)', () => {
    const p = plan([row(fields(), 'NW-0042/M')], {}, [])
    expect(p.creates).toMatchObject([{ row: 0, sku_id: 'NW-0042/M', product_id: 'NW-0042' }])
  })

  it('does not recreate an archived product and asks to remove its row', () => {
    const p = plan([row(fields(), 'AB-0001/M')], {}, [], ['AB-0001/M'])
    expect(p.creates).toEqual([])
    expect(p.remove).toEqual([0])
  })

  it('flags a code that is not ours', () => {
    const p = plan([row(fields(), '모르는값')], {}, [])
    expect(p.creates).toEqual([])
    expect(p.alerts['row:0']).toBe('⚠ 모르는 상품코드예요. 비워 두면 새 상품으로 등록돼요')
  })

  it('restores rows deleted from the sheet', () => {
    const p = plan([row(fields(), 'AB-0001/M')], { 'AB-0001/M': fields(), 'AB-0002/M': fields() }, [db('AB-0001/M'), db('AB-0002/M')])
    expect(p.restore).toEqual(['AB-0002/M'])
    expect(p.rowOf).toEqual({ 'AB-0001/M': 0 })
  })

  it('does not care about row order', () => {
    const snap = { 'AB-0001/M': fields(), 'AB-0002/M': fields({ name: 'B' }) }
    const p = plan([row(fields({ name: 'B' }), 'AB-0002/M'), row(fields(), 'AB-0001/M')], snap, [db('AB-0001/M'), db('AB-0002/M', { name: 'B' })])
    expect(p.updates).toEqual([])
    expect(p.restore).toEqual([])
    expect(p.rowOf).toEqual({ 'AB-0002/M': 0, 'AB-0001/M': 1 })
  })

  it('uses the upper row when a code appears twice', () => {
    const p = plan([row(fields({ price: 1000 }), 'AB-0001/M'), row(fields({ price: 2000 }), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates[0].changes).toEqual({ price: 1000 })
    expect(p.alerts['row:1']).toBe('⚠ 상품코드가 겹쳐요. 위 줄만 반영해요')
  })

  it('keeps bad values out and says why', () => {
    const cells = toCells(fields())
    cells[15] = '팔만원'
    cells[1] = '어제'
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates).toEqual([])
    expect(p.alerts['AB-0001/M']).toBe('⚠ 매입일자는 2026-12-01처럼 적어 주세요 · 판매가는 숫자로 적어 주세요')
  })

  it('maps each sale state edit', () => {
    const snap = { 'AB-0001/M': fields() }
    const edit = (q: string, stock = 1) => {
      const cells = toCells(fields({ stock }))
      cells[16] = q
      return plan([[...cells, 'AB-0001/M']], snap, [db('AB-0001/M')]).updates[0]?.changes
    }
    expect(edit('판매완료')).toEqual({ stock: 0 })
    expect(edit('숨김')).toEqual({ status: 'hidden' })
    expect(edit('보관')).toEqual({ status: 'archived' })
    expect(edit('판매중')).toBeUndefined()
    const soldSnap = { 'AB-0001/M': fields({ stock: 0 }) }
    const back = toCells(fields({ stock: 0 }))
    back[16] = '판매중'
    expect(plan([[...back, 'AB-0001/M']], soldSnap, [db('AB-0001/M', { stock: 0 })]).updates[0].changes).toEqual({ stock: 1 })
  })

  it('lets the stock number win when stock and state change together', () => {
    const cells = toCells(fields())
    cells[16] = '판매완료'
    cells[19] = 3
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates[0].changes).toEqual({ stock: 3 })
  })

  it('applies the same edit only once (idempotent after apply)', () => {
    const edited = fields({ price: 99000 })
    const p = plan([row(edited, 'AB-0001/M')], { 'AB-0001/M': edited }, [db('AB-0001/M', { price: 99000 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([])
  })

  it('stops when the header row was changed', () => {
    const header = [...LEDGER_HEADER]
    header[3] = '브랜드명'
    const p = planSync({ header, rows: [row(fields({ price: 1 }), 'AB-0001/M')], snapshot: { 'AB-0001/M': fields() }, db: [db('AB-0001/M')], archived: [] }, newId)
    expect(p.headerOk).toBe(false)
    expect(p.updates).toEqual([])
    expect(p.restore).toEqual([])
  })
})

describe('planSync: DB-side changes and conflicts', () => {
  it('pushes a sale (stock 1 -> 0) into the sheet', () => {
    const p = plan([row(fields(), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { stock: 0 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { stock: 0 } }])
  })

  it('lets the DB win when a sale and a sheet stock edit cross', () => {
    const cells = toCells(fields())
    cells[19] = 2
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M', { stock: 0 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { stock: 0 } }])
    expect(p.alerts['AB-0001/M']).toBe('⚠ 방금 판매돼서 시트의 재고 수정은 반영하지 않았어요')
  })

  it('still applies other edits on that row during a stock conflict', () => {
    const cells = toCells(fields({ price: 95000 }))
    cells[19] = 2
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M', { stock: 0 })])
    expect(p.updates[0].changes).toEqual({ price: 95000 })
  })

  it('brings the sheet to the DB when there is no snapshot yet', () => {
    const p = plan([row(fields({ price: 1 }), 'AB-0001/M')], {}, [db('AB-0001/M')])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { price: 89000 } }])
  })

  it('treats a sheet value already equal to the DB as agreement (no update, no conflict)', () => {
    const cells = toCells(fields({ price: 99000, stock: 3 }))
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M', { price: 99000, stock: 3 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([])
    expect(p.alerts).toEqual({})
  })
})

describe('planSync: two-way editing (ERP edits too)', () => {
  it('pushes an ERP edit of a product field into the sheet', () => {
    const p = plan([row(fields(), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { name: '데님 트러커', price: 79000 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { name: '데님 트러커', price: 79000 } }])
    expect(p.alerts).toEqual({})
  })

  it('pushes an ERP status change (hide) into the sheet', () => {
    const p = plan([row(fields(), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { status: 'hidden' })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { status: 'hidden' } }])
  })

  it('lets the ERP win when both sides changed the same cell, and says so on the row', () => {
    const p = plan([row(fields({ price: 95000 }), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { price: 79000 })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { price: 79000 } }])
    expect(p.alerts['AB-0001/M']).toBe('⚠ ERP에서 방금 바뀌어서 시트의 판매가 수정은 반영하지 않았어요')
  })

  it('still merges different cells edited on each side', () => {
    const p = plan([row(fields({ price: 95000 }), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { name: '데님 트러커' })])
    expect(p.updates[0].changes).toEqual({ price: 95000 })
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { name: '데님 트러커' } }])
    expect(p.alerts).toEqual({})
  })

  it('lets the ERP status win over a crossing sheet state edit', () => {
    const cells = toCells(fields())
    cells[16] = '숨김'
    const p = plan([[...cells, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M', { status: 'archived' })])
    expect(p.updates).toEqual([])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { status: 'archived' } }])
    expect(p.alerts['AB-0001/M']).toBe('⚠ ERP에서 방금 바뀌어서 시트의 판매상태 수정은 반영하지 않았어요')
  })
})

describe('ownerCells', () => {
  it('turns DB-side changes into cell writes, state and stock together', () => {
    const cur = new Map([['AB-0001/M', fields({ stock: 0, flaws: null })]])
    const cells = ownerCells([{ sku_id: 'AB-0001/M', changes: { stock: 0, flaws: null } }], { 'AB-0001/M': 4 }, cur)
    expect(cells).toEqual([
      { row: 4, col: 11, value: null },
      { row: 4, col: 16, value: '판매완료' },
      { row: 4, col: 19, value: 0 },
    ])
  })

  it('skips rows it cannot place', () => {
    expect(ownerCells([{ sku_id: 'ZZ-0001/M', changes: { price: 1 } }], {}, new Map())).toEqual([])
  })
})

describe('restoreNote', () => {
  it('says a row was brought back only when the sheet once had it', () => {
    expect(restoreNote({ 'AB-0001/M': fields() }, 'AB-0001/M')).toBe('지운 줄을 되살렸어요. 없애려면 판매상태를 보관으로 바꿔 주세요')
  })
  it('adds an ERP-made product quietly (it was never in the sheet)', () => {
    expect(restoreNote({}, 'NW-0001/FREE')).toBe('')
  })
})

describe('hanger column (U)', () => {
  it('sits right after stock, before the system columns', () => {
    expect(LEDGER_HEADER.length).toBe(25)
    expect(LEDGER_HEADER[19]).toBe('재고')
    expect(LEDGER_HEADER[20]).toBe('행거')
    expect(LEDGER_HEADER[21]).toBe('상품코드')
    expect(toCells(fields({ hanger: 'HG-03' }))[20]).toBe('HG-03')
  })
  it('reads hangers written loosely', () => {
    for (const v of ['HG-03', 'hg-3', 'HG3', '3', '03', 3, '행거 3', '행거3']) expect(parseHanger(v)).toBe('HG-03')
    expect(parseHanger('')).toBeNull()
    expect(parseHanger('A-1')).toBe('bad')
    expect(parseHanger(0)).toBe('bad')
  })
  it('moves a garment to another hanger from the sheet', () => {
    const p = plan([row(fields({ hanger: 'HG-02' }), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates[0].changes).toEqual({ hanger: 'HG-02' })
  })
  it('pushes an ERP hanger change (tag registration) into the sheet', () => {
    const p = plan([row(fields(), 'AB-0001/M')], { 'AB-0001/M': fields() }, [db('AB-0001/M', { hanger: 'HG-04' })])
    expect(p.writes).toEqual([{ sku_id: 'AB-0001/M', changes: { hanger: 'HG-04' } }])
  })
  it('leaves the hanger alone when the cell is emptied, and flags a wrong value', () => {
    const blank = toCells(fields()); blank[20] = ''
    expect(plan([[...blank, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M')]).updates).toEqual([])
    const bad = toCells(fields()); bad[20] = 'A-1'
    const p = plan([[...bad, 'AB-0001/M']], { 'AB-0001/M': fields() }, [db('AB-0001/M')])
    expect(p.updates).toEqual([])
    expect(p.alerts['AB-0001/M']).toContain('행거는 HG-01~HG-04처럼 적어 주세요')
  })
  it('puts new rows on HG-01 unless a hanger is given', () => {
    const a = toCells(fields()); a[20] = ''
    const b = toCells(fields()); b[20] = '2'
    const p = plan([[...a, ''], [...b, '']], {}, [])
    expect(p.creates.map((c) => c.fields.hanger)).toEqual(['HG-01', 'HG-02'])
  })
})

describe('rowsDiff (which cell made the sync think rows moved)', () => {
  const expected = { name: ['자켓', '코트', ''], code: ['AB-0001/M', '', ''] }
  it('is null when names and codes read again are the same', () => {
    expect(rowsDiff(expected, [['자켓'], ['코트']], [['AB-0001/M']])).toBeNull()
  })
  it('names the first differing cell by sheet position (data starts at row 3)', () => {
    expect(rowsDiff(expected, [['자켓'], ['코트 ']], [['AB-0001/M'], ['XX']])).toBe('V4')
    expect(rowsDiff(expected, [['자켓'], ['니트']], [['AB-0001/M']])).toBe('F4')
  })
  it('reports rows that appeared below the ones read first', () => {
    expect(rowsDiff(expected, [['자켓'], ['코트'], [''], ['새 옷']], [['AB-0001/M']])).toBe('grew:F6')
  })
})
