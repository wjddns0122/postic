// 비콘 고르기: 게이트가 지금 듣고 있는 비콘을 가까운 순으로 보여 주고, 하나 골라 옷에 붙인다.
// MAC 주소는 화면에 쓰지 않는다 ('비콘 1 · 바짝 (-14 dBm)'처럼 부른다).
import { useEffect, useState } from 'react'
import { erp } from './client'
import { check } from './api'
import { beaconChoices, crowdedNear, defaultBeacon, numberBeacons, type NearbyTag } from './model'
import { BTN_LINE, BTN_PRIMARY, INPUT } from './ui'

export type Beacons = { rows: NearbyTag[] | null; numbers: Record<string, number>; error: string | null }

/** 최근 10초 안에 게이트가 들은 비콘 (1.5초마다 갱신). 매니저 이상만 부를 수 있어 enabled로 막는다. */
export function useBeacons(enabled: boolean): Beacons {
  const [rows, setRows] = useState<NearbyTag[] | null>(null)
  const [numbers, setNumbers] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const tick = async () => {
      try {
        const r = (check(await erp.rpc('erp_tag_nearby', { p_min_rssi: -100, p_seconds: 10 })) ?? []) as NearbyTag[]
        if (!alive) return
        setRows(r)
        setNumbers((prev) => numberBeacons(prev, r))
        setError(null)
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void tick()
    const id = setInterval(tick, 1500)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [enabled])
  return { rows, numbers, error }
}

export function BeaconPicker({ productId, beacons, busy, onAttach }: {
  productId: string
  beacons: Beacons
  busy: boolean
  onAttach: (mac: string, move: boolean, n: number) => void
}) {
  const choices = beaconChoices(beacons.rows ?? [], productId, beacons.numbers)
  const [picked, setPicked] = useState<string | null>(null) // 직원이 직접 고른 비콘
  const chosenMac = picked && choices.some((c) => c.mac === picked) ? picked : defaultBeacon(choices)
  const chosen = choices.find((c) => c.mac === chosenMac) ?? null
  const id = `beacon-${productId}`

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={id} className="flex flex-col gap-1 text-[13px] text-sub">
          BLE 비콘
          <select id={id} value={chosen?.mac ?? ''} onChange={(e) => setPicked(e.target.value || null)} className={`${INPUT} w-80 text-sm`}>
            <option value="">{beacons.rows === null ? '비콘 찾는 중…' : choices.length ? '비콘 고르기…' : '잡히는 비콘이 없어요'}</option>
            {choices.map((c) => (
              <option key={c.mac} value={c.mac} disabled={c.kind === 'self'}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={busy || !chosen || chosen.kind === 'self'} onClick={() => chosen && onAttach(chosen.mac, chosen.kind === 'other', chosen.n)} className={chosen?.kind === 'other' ? BTN_LINE : BTN_PRIMARY}>
          {chosen?.kind === 'other' ? '이 옷으로 옮기기' : '이 비콘 붙이기'}
        </button>
      </div>
      <p className="m-0 text-[13px] text-sub">새 비콘은 켜서 게이트에 바짝 대면 맨 위에 &lsquo;바짝&rsquo;으로 떠요. 가까운 순서로 보여요.</p>
      {crowdedNear(choices) && <p role="status" className="m-0 text-[13px] text-critical-text">⚠ 게이트 가까이에 비콘이 여러 개 있어요. 붙일 비콘 하나만 대 주세요.</p>}
      {beacons.error && <p role="alert" className="m-0 text-[13px] text-critical-text">{beacons.error}</p>}
    </div>
  )
}
