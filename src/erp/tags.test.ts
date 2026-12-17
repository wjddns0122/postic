import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { beaconChoices, canEditPhoto, crowdedNear, defaultBeacon, HANGER_IDS, numberBeacons, photoUrl, reachLabel, type NearbyTag } from './model'

const t = (mac: string, rssi: number, product: { id: string; name: string; hanger: string } | null = null): NearbyTag => ({
  mac, rssi, seen_at: '2026-12-17T09:00:00Z', product_id: product?.id ?? null, product_name: product?.name ?? null, hanger: product?.hanger ?? null,
})

describe('numberBeacons', () => {
  it('numbers beacons in the order they first show up, closest first', () => {
    expect(numberBeacons({}, [t('AAAAAAAAAA01', -70), t('AAAAAAAAAA02', -20)])).toEqual({ AAAAAAAAAA02: 1, AAAAAAAAAA01: 2 })
  })
  it('keeps a number when the signal moves, and adds the next one for a new beacon', () => {
    const first = { AAAAAAAAAA02: 1, AAAAAAAAAA01: 2 }
    expect(numberBeacons(first, [t('AAAAAAAAAA01', -10), t('AAAAAAAAAA03', -40), t('AAAAAAAAAA02', -90)])).toEqual({ AAAAAAAAAA02: 1, AAAAAAAAAA01: 2, AAAAAAAAAA03: 3 })
  })
  it('returns the same object when nothing is new (no extra re-render)', () => {
    const first = { AAAAAAAAAA01: 1 }
    expect(numberBeacons(first, [t('AAAAAAAAAA01', -50)])).toBe(first)
  })
})

describe('beaconChoices', () => {
  const nums = { '789F380FF5AF': 1, '001901A2B35D': 2, '001901A2B360': 3 }
  it('lists beacons closest first with a plain label (no MAC)', () => {
    const c = beaconChoices([t('001901A2B35D', -64), t('789F380FF5AF', -14)], 'AB-0001', nums)
    expect(c.map((x) => x.label)).toEqual(['비콘 1 · 바짝 (-14 dBm)', '비콘 2 · 조금 멀리 (-64 dBm)'])
    expect(c.map((x) => x.kind)).toEqual(['new', 'new'])
  })
  it('says which garment a beacon is already on', () => {
    const c = beaconChoices([t('789F380FF5AF', -40, { id: 'CD-0002', name: '울 코트', hanger: 'HG-02' }), t('001901A2B35D', -45, { id: 'AB-0001', name: '자켓', hanger: 'HG-01' })], 'AB-0001', nums)
    expect(c[0]).toMatchObject({ kind: 'other', label: '비콘 1 · 바짝 (-40 dBm) · 울 코트에 붙어 있음' })
    expect(c[1]).toMatchObject({ kind: 'self', label: '비콘 2 · 바짝 (-45 dBm) · 이 옷에 붙어 있음' })
  })
})

describe('defaultBeacon', () => {
  const nums = { '789F380FF5AF': 1, '001901A2B35D': 2, '001901A2B360': 3 }
  it('picks the closest new beacon when it is near the gateway', () => {
    expect(defaultBeacon(beaconChoices([t('001901A2B35D', -64), t('789F380FF5AF', -14)], 'AB-0001', nums))).toBe('789F380FF5AF')
  })
  it('skips beacons that are already on a garment', () => {
    expect(defaultBeacon(beaconChoices([t('789F380FF5AF', -14, { id: 'CD-0002', name: '울 코트', hanger: 'HG-02' }), t('001901A2B35D', -55)], 'AB-0001', nums))).toBe('001901A2B35D')
  })
  it('picks nothing when every new beacon is far (one lying around must not be attached by accident)', () => {
    expect(defaultBeacon(beaconChoices([t('001901A2B35D', -64)], 'AB-0001', nums))).toBeNull()
    expect(defaultBeacon([])).toBeNull()
  })
})

describe('crowdedNear', () => {
  const nums = { '789F380FF5AF': 1, '001901A2B35D': 2 }
  it('warns when two beacons are about as close to the gateway', () => {
    expect(crowdedNear(beaconChoices([t('789F380FF5AF', -42), t('001901A2B35D', -45)], 'X', nums))).toBe(true)
  })
  it('is quiet when one is clearly closer or the other is far', () => {
    expect(crowdedNear(beaconChoices([t('789F380FF5AF', -14), t('001901A2B35D', -64)], 'X', nums))).toBe(false)
    expect(crowdedNear(beaconChoices([t('001901A2B35D', -62), t('789F380FF5AF', -66)], 'X', nums))).toBe(false)
  })
})

describe('hangers', () => {
  it('has four hangers', () => {
    expect(HANGER_IDS).toEqual(['HG-01', 'HG-02', 'HG-03', 'HG-04'])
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

describe('photoUrl', () => {
  it('builds the public storage address of an edited photo', () => {
    expect(photoUrl('AB-0001/17-front.webp', 'https://x.supabase.co')).toBe('https://x.supabase.co/storage/v1/object/public/garments/AB-0001/17-front.webp')
    expect(photoUrl(null, 'https://x.supabase.co')).toBeNull()
  })
})

describe('photo modules shared with the customer page', () => {
  it('keeps public/egon copies identical to src/photo (customer page loads them without a build)', () => {
    for (const f of ['garment.js', 'hang3d.js']) {
      expect(readFileSync(`public/egon/${f}`, 'utf8'), f).toBe(readFileSync(`src/photo/${f}`, 'utf8'))
    }
  })
})

describe('canEditPhoto', () => {
  it('lets managers and up edit photos, and staff only when the owner turned it on', () => {
    expect(canEditPhoto({ role: 'manager' })).toBe(true)
    expect(canEditPhoto({ role: 'owner' })).toBe(true)
    expect(canEditPhoto({ role: 'staff' })).toBe(false)
    expect(canEditPhoto({ role: 'staff', can_photo: true })).toBe(true)
  })
})
