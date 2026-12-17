import { describe, expect, it } from 'vitest'
import { HANGER_IDS, pickTag, reachLabel, shortMac, type NearbyTag } from './model'

const t = (mac: string, rssi: number, product: { id: string; name: string; hanger: string } | null = null): NearbyTag => ({
  mac, rssi, seen_at: '2026-12-17T09:00:00Z', product_id: product?.id ?? null, product_name: product?.name ?? null, hanger: product?.hanger ?? null,
})

describe('pickTag', () => {
  it('waits when nothing is close', () => {
    expect(pickTag([], 'AB-0001')).toEqual({ kind: 'none' })
  })
  it('offers the strongest new tag', () => {
    expect(pickTag([t('001901A2B360', -66), t('001901A2B35D', -42)], 'AB-0001')).toEqual({ kind: 'new', mac: '001901A2B35D', rssi: -42, crowded: false })
  })
  it('warns when two tags are about as close (hold only one)', () => {
    expect(pickTag([t('001901A2B35D', -42), t('001901A2B360', -45)], 'AB-0001')).toMatchObject({ kind: 'new', crowded: true })
  })
  it('recognises the tag already on this garment', () => {
    expect(pickTag([t('789F380FF5AF', -40, { id: 'AB-0001', name: '자켓', hanger: 'HG-01' })], 'AB-0001')).toEqual({ kind: 'self', mac: '789F380FF5AF', rssi: -40 })
  })
  it('names the garment a closer tag belongs to', () => {
    expect(pickTag([t('789F380FF5AF', -40, { id: 'CD-0002', name: '코트', hanger: 'HG-02' })], 'AB-0001')).toEqual({
      kind: 'other', mac: '789F380FF5AF', rssi: -40, productId: 'CD-0002', productName: '코트', hanger: 'HG-02', crowded: false,
    })
  })
})

describe('hangers and MAC display', () => {
  it('has four hangers', () => {
    expect(HANGER_IDS).toEqual(['HG-01', 'HG-02', 'HG-03', 'HG-04'])
  })
  it('shows the last four MAC digits for quick matching', () => {
    expect(shortMac('001901A2B35D')).toBe('…B3:5D')
    expect(shortMac(null)).toBe('없음')
  })
})

describe('deleteNotice', () => {
  it('says what happened to the garment', async () => {
    const { deleteNotice } = await import('./model')
    expect(deleteNotice('deleted', '트러커 자켓')).toBe('트러커 자켓을(를) ERP와 시트에서 지웠어요.')
    expect(deleteNotice('archived', '트러커 자켓')).toBe('트러커 자켓은(는) 주문 기록이 있어서 보관(숨김)으로 바꿨어요. 시트에서도 빠져요.')
  })
  it('asks before deleting', async () => {
    const { deleteQuestion } = await import('./model')
    expect(deleteQuestion('트러커 자켓')).toContain('정말 삭제할까요?')
  })
})

describe('reachLabel', () => {
  it('names the closest registration range the signal fits', () => {
    expect(reachLabel(-13)).toBe('바짝')
    expect(reachLabel(-50)).toBe('바짝')
    expect(reachLabel(-55)).toBe('가까이')
    expect(reachLabel(-60)).toBe('가까이')
    expect(reachLabel(-63)).toBe('조금 멀리')
    expect(reachLabel(-70)).toBe('조금 멀리')
    expect(reachLabel(-80)).toBe('멀리')
  })
})
