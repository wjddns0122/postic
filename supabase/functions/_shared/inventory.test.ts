import { describe, expect, it } from 'vitest'
import { buildFeed, type FeedInput } from './inventory.ts'

const NOW = new Date('2026-12-15T10:00:00Z') // KST 19:00
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const SEC = 1000
const MIN = 60 * SEC

function input(over: Partial<FeedInput> = {}): FeedInput {
  return {
    products: [
      { id: 'A', name: '자켓', brand: 'X', price: 89000, hanger: 'HG-01', zone: 'A-01', status: 'active', major: 1, minor: 101, sort: 1 },
    ],
    skus: [{ id: 'A/M', product_id: 'A', active: true }],
    stock: [{ sku_id: 'A/M', on_hand: 1 }],
    presence: [{ key: '1-101', rssi: -50, last_seen: ago(5 * SEC), simulated: false }],
    settings: { rssi_threshold: -100 },
    ...over,
  }
}

describe('buildFeed', () => {
  it('shows an item seen a few seconds ago as present and on sale', () => {
    const feed = buildFeed(input(), NOW)
    expect(feed.gateway.alive).toBe(true)
    expect(feed.rows).toHaveLength(1)
    expect(feed.rows[0]).toMatchObject({
      id: 'A', location: 'HG-01 · A-01', price: 89000, on_hand: 1,
      status: '판매중', presence: '●', seen_text: '방금', alert: '',
    })
  })

  it('leaves out archived products and marks hidden ones', () => {
    const feed = buildFeed(input({
      products: [
        { id: 'A', name: '자켓', brand: null, price: 1, hanger: null, zone: null, status: 'archived', major: null, minor: null, sort: 1 },
        { id: 'B', name: '셔츠', brand: null, price: 1, hanger: null, zone: null, status: 'hidden', major: null, minor: null, sort: 2 },
      ],
      skus: [], stock: [],
    }), NOW)
    expect(feed.rows.map((r) => [r.id, r.status])).toEqual([['B', '숨김']])
  })

  it('sums stock over active SKUs only and calls zero stock sold', () => {
    const feed = buildFeed(input({
      skus: [
        { id: 'A/M', product_id: 'A', active: true },
        { id: 'A/L', product_id: 'A', active: false },
      ],
      stock: [{ sku_id: 'A/M', on_hand: 0 }, { sku_id: 'A/L', on_hand: 3 }],
    }), NOW)
    expect(feed.rows[0].on_hand).toBe(0)
    expect(feed.rows[0].status).toBe('판매됨')
  })

  it('shows an item not heard for 5 minutes as absent without an alert yet', () => {
    const feed = buildFeed(input({
      products: [
        ...input().products,
        { id: 'B', name: '셔츠', brand: null, price: 1, hanger: 'HG-01', zone: null, status: 'active', major: 1, minor: 102, sort: 2 },
      ],
      skus: [{ id: 'A/M', product_id: 'A', active: true }, { id: 'B/F', product_id: 'B', active: true }],
      stock: [{ sku_id: 'A/M', on_hand: 1 }, { sku_id: 'B/F', on_hand: 1 }],
      presence: [
        { key: '1-101', rssi: -50, last_seen: ago(5 * SEC), simulated: false },
        { key: '1-102', rssi: -50, last_seen: ago(5 * MIN), simulated: false },
      ],
    }), NOW)
    const b = feed.rows.find((r) => r.id === 'B')!
    expect(b.presence).toBe('○')
    expect(b.seen_text).toBe('5분 전')
    expect(b.alert).toBe('')
  })

  it('alerts on an unsold item missing for 30 minutes while the gateway is alive', () => {
    const feed = buildFeed(input({
      products: [
        ...input().products,
        { id: 'B', name: '셔츠', brand: null, price: 1, hanger: 'HG-01', zone: null, status: 'active', major: 1, minor: 102, sort: 2 },
      ],
      skus: [{ id: 'A/M', product_id: 'A', active: true }, { id: 'B/F', product_id: 'B', active: true }],
      stock: [{ sku_id: 'A/M', on_hand: 1 }, { sku_id: 'B/F', on_hand: 1 }],
      presence: [
        { key: '1-101', rssi: -50, last_seen: ago(5 * SEC), simulated: false },
        { key: '1-102', rssi: -50, last_seen: ago(3 * 60 * MIN), simulated: false },
      ],
    }), NOW)
    const b = feed.rows.find((r) => r.id === 'B')!
    expect(b.seen_text).toBe('3시간 전')
    expect(b.alert).toBe('⚠ 판매 안 됐는데 3시간째 안 보임')
  })

  it('alerts on an unsold tagged item that was never heard', () => {
    const feed = buildFeed(input({
      products: [
        ...input().products,
        { id: 'B', name: '셔츠', brand: null, price: 1, hanger: null, zone: null, status: 'active', major: 1, minor: 102, sort: 2 },
      ],
      skus: [{ id: 'A/M', product_id: 'A', active: true }, { id: 'B/F', product_id: 'B', active: true }],
      stock: [{ sku_id: 'A/M', on_hand: 1 }, { sku_id: 'B/F', on_hand: 1 }],
    }), NOW)
    const b = feed.rows.find((r) => r.id === 'B')!
    expect(b.presence).toBe('○')
    expect(b.seen_text).toBe('감지 기록 없음')
    expect(b.alert).toBe('⚠ 태그 신호가 한 번도 안 잡힘')
  })

  it('treats a weak signal below the RSSI threshold as absent', () => {
    const feed = buildFeed(input({
      presence: [{ key: '1-101', rssi: -95, last_seen: ago(5 * SEC), simulated: false }],
      settings: { rssi_threshold: -80 },
    }), NOW)
    expect(feed.rows[0].presence).toBe('○')
  })

  it('marks every tag unknown and skips item alerts when the gateway is silent', () => {
    const feed = buildFeed(input({
      presence: [{ key: '1-101', rssi: -50, last_seen: ago(3 * 60 * MIN), simulated: false }],
    }), NOW)
    expect(feed.gateway.alive).toBe(false)
    expect(feed.gateway.text).toBe('게이트웨이 끊김 · 마지막 신호 3시간 전')
    expect(feed.rows[0].presence).toBe('?')
    expect(feed.rows[0].alert).toBe('')
  })

  it('ignores simulator presence rows', () => {
    const feed = buildFeed(input({
      presence: [{ key: '1-101', rssi: -50, last_seen: ago(5 * SEC), simulated: true }],
    }), NOW)
    expect(feed.gateway.alive).toBe(false)
    expect(feed.gateway.text).toBe('게이트웨이 신호 없음')
    expect(feed.rows[0].seen_text).toBe('감지 기록 없음')
  })

  it('shows a dash for products without a tag', () => {
    const feed = buildFeed(input({
      products: [{ ...input().products[0], major: null, minor: null }],
    }), NOW)
    expect(feed.rows[0]).toMatchObject({ presence: '–', seen_text: '태그 없음', alert: '' })
  })

  it('asks to collect the tag when a sold item is still heard in the store', () => {
    const feed = buildFeed(input({ stock: [{ sku_id: 'A/M', on_hand: 0 }] }), NOW)
    expect(feed.rows[0].alert).toBe('판매됐는데 태그가 매장에 있음 · 떼서 회수')
  })

  it('writes old sightings as a KST date', () => {
    const feed = buildFeed(input({
      presence: [
        { key: '1-101', rssi: -50, last_seen: '2026-12-13T01:05:00Z', simulated: false },
        { key: '9-9', rssi: -50, last_seen: ago(5 * SEC), simulated: false },
      ],
    }), NOW)
    expect(feed.rows[0].seen_text).toBe('12/13 10:05')
  })

  it('orders rows by hanger, zone, then sort', () => {
    const p = input().products[0]
    const feed = buildFeed(input({
      products: [
        { ...p, id: 'C', hanger: 'HG-02', zone: 'A-01', sort: 1, major: null, minor: null },
        { ...p, id: 'B', hanger: 'HG-01', zone: 'A-02', sort: 1, major: null, minor: null },
        { ...p, id: 'A', hanger: 'HG-01', zone: 'A-01', sort: 2, major: null, minor: null },
        { ...p, id: 'D', hanger: 'HG-01', zone: 'A-01', sort: 1, major: null, minor: null },
      ],
      skus: [], stock: [],
    }), NOW)
    expect(feed.rows.map((r) => r.id)).toEqual(['D', 'A', 'B', 'C'])
  })
})
