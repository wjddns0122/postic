import { describe, expect, it } from 'vitest'
import { buildSales, kstMonthStart, SALES_LIMIT, type SaleOrder } from './sales.ts'

const NOW = new Date('2026-12-15T10:00:00Z') // KST 12/15 19:00

let seq = 0
function order(over: Partial<SaleOrder> = {}): SaleOrder {
  seq += 1
  return {
    id: `o${seq}`,
    type: 'purchase',
    pickup_code: `B-${seq}`,
    product_id: 'A7-32F1',
    product_name: '3버튼 테일러드 자켓',
    size: 'M',
    amount: 10000,
    pay_method: '카드',
    status: 'preparing',
    outcome: null,
    created_at: '2026-12-15T05:00:00Z',
    closed_at: null,
    handled_by: null,
    ...over,
  }
}

const sales = (recent: SaleOrder[], month: SaleOrder[] = [], staff: Record<string, string> = {}) =>
  buildSales({ recent, month, staff }, NOW)

describe('buildSales rows', () => {
  it('maps state labels, outcome over status', () => {
    const rows = sales([
      order({ status: 'preparing' }),
      order({ status: 'ready' }),
      order({ status: 'done' }),
      order({ status: 'done', outcome: 'completed' }),
      order({ status: 'preparing', outcome: 'cancelled' }),
      order({ status: 'done', outcome: 'refunded' }),
    ]).rows
    expect(rows.map((r) => r.state)).toEqual(['준비중', '준비 완료', '완료', '완료', '취소', '환불'])
  })

  it('formats KST times', () => {
    const [row] = sales([order({ created_at: '2026-12-14T15:30:00Z', closed_at: null })]).rows
    expect(row.ordered_at).toBe('2026-12-15 00:30')
    expect(row.closed_at).toBe('')
    const [closed] = sales([order({ closed_at: '2026-12-15T09:05:00Z' })]).rows
    expect(closed.closed_at).toBe('2026-12-15 18:05')
  })

  it('drops fittings and sorts newest first', () => {
    const rows = sales([
      order({ pickup_code: 'old', created_at: '2026-12-10T01:00:00Z' }),
      order({ pickup_code: 'fit', type: 'fitting', created_at: '2026-12-15T09:00:00Z' }),
      order({ pickup_code: 'new', created_at: '2026-12-15T08:00:00Z' }),
    ]).rows
    expect(rows.map((r) => r.pickup_code)).toEqual(['new', 'old'])
  })

  it('caps rows at SALES_LIMIT', () => {
    const many = Array.from({ length: SALES_LIMIT + 1 }, () => order())
    expect(sales(many).rows).toHaveLength(2000)
  })

  it('renders missing text as empty and keeps amounts as numbers', () => {
    const [row] = sales([order({ product_id: null, product_name: null, size: null, pay_method: null, amount: 89000 })]).rows
    expect(row).toMatchObject({ product_id: '', product_name: '', size: '', pay_method: '', amount: 89000 })
  })

  it('looks up the staff name', () => {
    const rows = sales(
      [order({ handled_by: 'u1' }), order({ handled_by: 'u2' }), order({ handled_by: null })],
      [],
      { u1: '민욱' },
    ).rows
    expect(rows.map((r) => r.staff)).toEqual(['민욱', '', ''])
  })
})

describe('buildSales summary', () => {
  it('today net excludes cancelled', () => {
    const month = [
      order({ amount: 10000, outcome: 'completed', status: 'done' }),
      order({ amount: 5000, outcome: 'cancelled' }),
      order({ amount: 3000 }),
    ]
    expect(sales([], month).summary.today).toEqual({ net: 13000, count: 2 })
  })

  it('refund lowers the day it closed', () => {
    const month = [
      order({ amount: 20000, outcome: 'refunded', created_at: '2026-11-30T05:00:00Z', closed_at: '2026-12-15T01:00:00Z' }),
    ]
    const { today, month: m } = sales([], month).summary
    expect(today).toEqual({ net: -20000, count: 0 })
    expect(m).toEqual({ net: -20000, count: 0 })
  })

  it('counts a same-day refund as sold then refunded', () => {
    const month = [order({ amount: 7000, outcome: 'refunded', closed_at: '2026-12-15T06:00:00Z' })]
    expect(sales([], month).summary.today).toEqual({ net: 0, count: 1 })
  })

  it('uses the KST day edge', () => {
    const month = [
      order({ amount: 1000, created_at: '2026-12-14T14:59:00Z' }), // 12/14 23:59 KST
      order({ amount: 2000, created_at: '2026-12-14T15:00:00Z' }), // 12/15 00:00 KST
    ]
    const { today, month: m } = sales([], month).summary
    expect(today).toEqual({ net: 2000, count: 1 })
    expect(m).toEqual({ net: 3000, count: 2 })
  })

  it('ignores fittings and last month in the month total', () => {
    const month = [
      order({ amount: 4000, type: 'fitting' }),
      order({ amount: 6000, created_at: '2026-11-30T14:59:00Z' }), // 11/30 23:59 KST
      order({ amount: 8000, created_at: '2026-11-30T15:00:00Z' }), // 12/01 00:00 KST
    ]
    expect(sales([], month).summary.month).toEqual({ net: 8000, count: 1 })
  })
})

describe('kstMonthStart', () => {
  it('returns 00:00 KST on the 1st as a UTC instant', () => {
    expect(kstMonthStart(new Date('2026-12-01T14:00:00Z')).toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(kstMonthStart(new Date('2026-11-30T15:00:00Z')).toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(kstMonthStart(new Date('2027-01-01T00:00:00Z')).toISOString()).toBe('2026-12-31T15:00:00.000Z')
  })
})
