import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { erp } from '../client'
import { check } from '../api'
import { dayLabel, formatMac, gatewayName, HANGER_IDS, isOnline, pickTag, reachLabel, roleAtLeast, seoulDay, seoulStamp, shiftDay, shortMac, type NearbyTag, type TagPick } from '../model'
import { Badge, BTN_LINE, BTN_PRIMARY, BTN_QUIET, BTN_TEXT, Empty, ErrorBox, INPUT, Loading, MONO, PageHeader, Panel, TABLE, TableBox, Tabs, TD, TH, useAction, useLoad, useMe } from '../ui'

type TagRow = { key: string; product: string | null; mac: string | null; rssi: number | null; last_seen: string | null; simulated: boolean; online: boolean }

async function loadLive() {
  const [presence, products, settings, raw] = await Promise.all([
    erp.from('tag_presence').select('key, major, minor, rssi, last_seen, simulated'),
    erp.from('products').select('name, major, minor, mac').not('major', 'is', null),
    erp.from('settings').select('rssi_threshold, online_seconds').eq('id', 1).single(),
    erp.from('gateway_raw').select('received_at, body, count').eq('id', 1).single(),
  ])
  const s = check(settings) ?? { rssi_threshold: -100, online_seconds: 10 }
  const now = Date.now()
  const prods = check(products) ?? []
  const seen = check(presence) ?? []
  const rows: TagRow[] = seen.map((t) => {
    const p = prods.find((x) => x.major === t.major && x.minor === t.minor)
    return { key: t.key, product: p?.name ?? null, mac: p?.mac ?? null, rssi: t.rssi, last_seen: t.last_seen, simulated: t.simulated, online: isOnline(t.last_seen, now, s.online_seconds) }
  })
  // 연결은 됐는데 한 번도 수신되지 않은 태그
  for (const p of prods) {
    const key = `${p.major}-${p.minor}`
    if (p.mac && !rows.some((r) => r.key === key)) rows.push({ key, product: p.name, mac: p.mac, rssi: null, last_seen: null, simulated: false, online: false })
  }
  rows.sort((a, b) => Number(b.online) - Number(a.online) || a.key.localeCompare(b.key))
  const r = check(raw) ?? { received_at: null, body: null, count: 0 }
  return { rows, settings: s, gateway: { name: gatewayName(r.body), last: r.received_at, count: r.count, alive: isOnline(r.received_at, now, 30) } }
}

function Away({ threshold }: { threshold: number }) {
  const today = seoulDay()
  const [day, setDay] = useState(today)
  const [th, setTh] = useState(String(threshold))
  const thNum = Math.max(-100, Math.min(-30, Number(th) || threshold))
  const { data, error } = useLoad(async () => check(await erp.rpc('erp_tag_activity', { p_from: day, p_to: day, p_rssi_threshold: thNum })) ?? [], [day, thNum])

  return (
    <Panel title="자리 비움" meta="게이트가 살아 있던 분 중 태그가 안 잡히거나 약했던 시간">
      <div className="flex flex-wrap items-center gap-3 px-6 pb-4 text-[13px] text-sub">
        <button type="button" aria-label="이전 날" onClick={() => setDay(shiftDay(day, -1))} className={BTN_QUIET}>
          ◀
        </button>
        <span>{dayLabel(day, today)}</span>
        <button type="button" aria-label="다음 날" disabled={day >= today} onClick={() => setDay(shiftDay(day, 1))} className={BTN_QUIET}>
          ▶
        </button>
        <label htmlFor="th" className="ml-4">
          신호 기준 (dBm)
        </label>
        <input id="th" type="number" min={-100} max={-30} value={th} onChange={(e) => setTh(e.target.value)} className={`${INPUT} w-24 ${MONO} text-sm`} />
      </div>
      <ErrorBox message={error} />
      {!data && !error && (
        <div className="px-6 pb-5">
          <Loading />
        </div>
      )}
      {data && data.every((r) => r.gateway_minutes === 0) && <Empty>이날은 게이트 기록이 없어요. (분 단위 기록은 11월 16일부터 쌓여요)</Empty>}
      {data && data.some((r) => r.gateway_minutes > 0) && (
        <TableBox>
          <table className={`${TABLE} min-w-[640px]`}>
            <thead>
              <tr>
                <th scope="col" className={TH}>상품</th>
                <th scope="col" className={`${TH} text-right`}>게이트 가동</th>
                <th scope="col" className={`${TH} text-right`}>감지</th>
                <th scope="col" className={`${TH} text-right`}>자리 비움</th>
                <th scope="col" className={`${TH} text-right`}>횟수</th>
                <th scope="col" className={`${TH} text-right`}>평균 신호</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.product_id}>
                  <td className={TD}>{r.name}</td>
                  <td className={`${TD} ${MONO} text-right`}>{r.gateway_minutes}분</td>
                  <td className={`${TD} ${MONO} text-right`}>{r.seen_minutes}분</td>
                  <td className={`${TD} ${MONO} text-right font-semibold`}>{r.away_minutes}분</td>
                  <td className={`${TD} ${MONO} text-right`}>{r.away_count}회</td>
                  <td className={`${TD} ${MONO} text-right text-sub`}>{r.avg_rssi == null ? '—' : `${r.avg_rssi} dBm`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      )}
    </Panel>
  )
}

/* ---------- 지금 잡히는 태그: 옷에 안 붙은 새 태그도 바로 보인다 ---------- */
function Seen() {
  const [rows, setRows] = useState<NearbyTag[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const tick = async () => {
      try {
        const r = (check(await erp.rpc('erp_tag_nearby', { p_min_rssi: -100, p_seconds: 10 })) ?? []) as NearbyTag[]
        if (alive) { setRows(r); setError(null) }
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void tick()
    const id = setInterval(tick, 2000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  return (
    <Panel title="지금 잡히는 태그" meta={rows ? `${rows.length}개 · 최근 10초` : '최근 10초'}>
      <ErrorBox message={error} />
      {!rows && !error && <div className="px-6 pb-5"><Loading /></div>}
      {rows && rows.length === 0 && <Empty>게이트에 잡히는 태그가 없어요. 태그를 켜고 게이트 가까이 가져와 주세요.</Empty>}
      {rows && rows.length > 0 && (
        <TableBox>
          <table className={`${TABLE} min-w-[640px]`}>
            <thead>
              <tr>
                <th scope="col" className={TH}>MAC</th>
                <th scope="col" className={`${TH} text-right`}>신호</th>
                <th scope="col" className={TH}>거리</th>
                <th scope="col" className={TH}>옷</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mac}>
                  <td className={`${TD} ${MONO} text-[13px]`}>{formatMac(r.mac)}</td>
                  <td className={`${TD} ${MONO} text-right text-[13px]`}>{r.rssi} dBm</td>
                  <td className={`${TD} text-[13px]`}>{reachLabel(r.rssi)}</td>
                  <td className={TD}>{r.product_name ? `${r.product_name}${r.hanger ? ` · ${r.hanger}` : ''}` : <Badge tone="caution">아직 안 붙음</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableBox>
      )}
    </Panel>
  )
}

/* ---------- 태그 등록: 행거를 고르고, 옷마다 태그를 게이트에 대서 붙인다 ---------- */
type Hanger = (typeof HANGER_IDS)[number]
type RegProduct = { id: string; name: string; hanger: string; mac: string | null }
const RANGES = [
  { value: '-50', label: '바짝 (-50 dBm)' },
  { value: '-60', label: '가까이 (-60 dBm)' },
  { value: '-70', label: '조금 멀리 (-70 dBm)' },
]

function Register({ gatewayAlive, canEdit }: { gatewayAlive: boolean; canEdit: boolean }) {
  const [hanger, setHanger] = useState<Hanger>('HG-01')
  const [waiting, setWaiting] = useState<string | null>(null) // 태그를 기다리는 옷
  const [range, setRange] = useState('-60')
  const [pick, setPick] = useState<TagPick>({ kind: 'none' })
  const [skipMac, setSkipMac] = useState<string | null>(null) // 방금 붙인 태그는 다음 옷에서 무시
  const [done, setDone] = useState<string | null>(null)
  const { data, error, setError, reload } = useLoad(
    async () => (check(await erp.from('products').select('id, name, hanger, mac').neq('status', 'archived').order('sort')) ?? []) as RegProduct[],
    [],
  )
  const { busy, run } = useAction(reload, setError)

  useEffect(() => {
    if (!waiting) return
    let alive = true
    setPick({ kind: 'none' })
    const tick = async () => {
      try {
        const rows = (check(await erp.rpc('erp_tag_nearby', { p_min_rssi: Number(range), p_seconds: 5 })) ?? []) as NearbyTag[]
        if (alive) setPick(pickTag(rows.filter((r) => r.mac !== skipMac), waiting))
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void tick()
    const id = setInterval(tick, 1000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [waiting, range, skipMac, setError])

  const products = data ?? []
  const here = products.filter((p) => p.hanger === hanger)
  const others = products.filter((p) => p.hanger !== hanger)
  const count = (h: string) => products.filter((p) => p.hanger === h).length
  const tagged = here.filter((p) => p.mac).length

  const attach = async (p: RegProduct, mac: string, move: boolean) => {
    const ok = await run(`tag:${p.id}`, async () => check(await erp.rpc('erp_assign_tag', { p_product: p.id, p_mac: mac, p_hanger: hanger, p_move: move })))
    if (!ok) return
    setDone(`${p.name}에 태그 ${shortMac(mac)}를 붙였어요.`)
    setSkipMac(mac)
    const next = here.find((x) => x.id !== p.id && !x.mac)
    setWaiting(next ? next.id : null) // 다음 태그 없는 옷으로 이어서
  }

  return (
    <Panel title="태그 등록" meta={`${hanger} · 태그 있음 ${tagged}/${here.length}벌`}>
      <div className="flex flex-col gap-4 px-6 pb-5">
        <Tabs label="행거" value={hanger} options={HANGER_IDS.map((h) => ({ value: h, label: `${h} (${count(h)})` }))} onChange={(h) => { setHanger(h); setWaiting(null); setDone(null) }} />
        {!gatewayAlive && <p role="status" className="m-0 text-[13px] text-critical-text">게이트 신호가 끊겨 있어요. 게이트가 켜져 있어야 태그를 잡을 수 있어요.</p>}
        {!canEdit && <p className="m-0 text-[13px] text-sub">태그 등록은 매니저 이상만 할 수 있어요.</p>}
        {canEdit && (
          <div className="flex flex-wrap items-end gap-4 text-[13px] text-sub">
            <label className="flex flex-col gap-1">
              등록 거리
              <select value={range} onChange={(e) => setRange(e.target.value)} className={`${INPUT} text-sm`}>
                {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              이 행거로 옷 가져오기
              <select value="" disabled={busy !== null || others.length === 0} onChange={(e) => { const id = e.target.value; if (id) void run(`move:${id}`, async () => check(await erp.rpc('erp_save_product', { p: { id, hanger } }))) }} className={`${INPUT} w-72 text-sm`}>
                <option value="">{others.length ? '옷 고르기…' : '다른 행거에 옷이 없어요'}</option>
                {others.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.hanger}</option>)}
              </select>
            </label>
          </div>
        )}
        <ErrorBox message={error} />
        {done && <p role="status" className="m-0 text-sm text-ok-text">{done}</p>}
      </div>
      {!data && !error && <div className="px-6 pb-5"><Loading /></div>}
      {data && products.length === 0 && (
        <Empty>
          아직 등록된 옷이 없어요. <Link to="../products" relative="path" className="font-semibold text-ink underline">상품</Link>에서 옷을 먼저 등록하면 여기서 태그를 붙일 수 있어요.
        </Empty>
      )}
      {data && products.length > 0 && here.length === 0 && <Empty>{hanger}에 걸린 옷이 없어요. 위에서 옷을 가져오세요.</Empty>}
      {data && here.length > 0 && (
        <TableBox>
          <table className={`${TABLE} min-w-[640px]`}>
            <thead>
              <tr>
                <th scope="col" className={TH}>옷</th>
                <th scope="col" className={TH}>상품코드</th>
                <th scope="col" className={TH}>태그</th>
                <th scope="col" className={`${TH} text-right`}>등록</th>
              </tr>
            </thead>
            <tbody>
              {here.map((p) => (
                <RegRow key={p.id} p={p} canEdit={canEdit} active={waiting === p.id} pick={waiting === p.id ? pick : { kind: 'none' }} busy={busy !== null}
                  onStart={() => { setWaiting(p.id); setDone(null); setSkipMac(null) }} onCancel={() => setWaiting(null)}
                  onAttach={(mac, move) => attach(p, mac, move)}
                  onRemove={() => void run(`untag:${p.id}`, async () => check(await erp.rpc('erp_link_tag', { p_product: p.id, p_mac: null as unknown as string })))} />
              ))}
            </tbody>
          </table>
        </TableBox>
      )}
    </Panel>
  )
}

function RegRow({ p, canEdit, active, pick, busy, onStart, onCancel, onAttach, onRemove }: {
  p: RegProduct; canEdit: boolean; active: boolean; pick: TagPick; busy: boolean
  onStart: () => void; onCancel: () => void; onAttach: (mac: string, move: boolean) => void; onRemove: () => void
}) {
  return (
    <>
      <tr>
        <td className={TD}>{p.name}</td>
        <td className={`${TD} ${MONO} text-[13px]`}>{p.id}</td>
        <td className={`${TD} ${MONO} text-[13px]`}>{p.mac ? <span title={formatMac(p.mac)}>{shortMac(p.mac)}</span> : <span className="text-sub">없음</span>}</td>
        <td className={`${TD} text-right`}>
          {canEdit && !active && (
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={onStart} className={p.mac ? BTN_QUIET : BTN_PRIMARY}>{p.mac ? '태그 바꾸기' : '태그 등록'}</button>
              {p.mac && <button type="button" disabled={busy} onClick={onRemove} className={BTN_TEXT}>떼기</button>}
            </div>
          )}
          {active && <button type="button" onClick={onCancel} className={BTN_TEXT}>취소</button>}
        </td>
      </tr>
      {active && (
        <tr>
          <td colSpan={4} className={`${TD} bg-soft`}>
            <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 py-2">
              {pick.kind === 'none' && <span className="text-sm">태그를 게이트에 바짝 대 주세요. 잡히면 여기 바로 나와요…</span>}
              {pick.kind === 'new' && (
                <>
                  <span className="text-sm">
                    새 태그 <b className={MONO}>{shortMac(pick.mac)}</b> · {pick.rssi} dBm
                    {pick.crowded && <span className="ml-2 text-critical-text">⚠ 가까이 있는 태그가 여러 개예요. 붙일 태그 하나만 대 주세요.</span>}
                  </span>
                  <button type="button" disabled={busy || pick.crowded} onClick={() => onAttach(pick.mac, false)} className={BTN_PRIMARY}>이 태그 붙이기</button>
                </>
              )}
              {pick.kind === 'self' && <span className="text-sm">이 옷에 이미 붙어 있는 태그예요 ({shortMac(pick.mac)}).</span>}
              {pick.kind === 'other' && (
                <>
                  <span className="text-sm">
                    이 태그 <b className={MONO}>{shortMac(pick.mac)}</b>는 <b>{pick.productName}</b>{pick.hanger ? ` (${pick.hanger})` : ''}에 붙어 있어요.
                  </span>
                  <button type="button" disabled={busy || pick.crowded} onClick={() => onAttach(pick.mac, true)} className={BTN_LINE}>이 옷으로 옮기기</button>
                </>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export default function Tags() {
  const me = useMe()
  const { data, error } = useLoad(loadLive, [], 5_000)
  const online = data?.rows.filter((r) => r.online && !r.simulated).length ?? 0
  const tagged = data?.rows.filter((r) => r.mac).length ?? 0

  return (
    <>
      <PageHeader title="태그·게이트" sub="게이트가 1초마다 올리는 신호로 옷이 행거에 있는지 봅니다. 5초마다 갱신돼요." />
      <ErrorBox message={error} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <section aria-label="게이트" className="grid grid-cols-2 gap-px border border-ink bg-ink md:grid-cols-4">
            {[
              { label: '게이트', value: data.gateway.name ?? '—', note: data.gateway.alive ? '수신 중' : '끊김', tone: data.gateway.alive ? 'signal' : 'critical' },
              { label: '마지막 수신', value: data.gateway.last ? seoulStamp(data.gateway.last) : '—', note: `누적 ${data.gateway.count.toLocaleString('ko-KR')}회` },
              { label: '태그 감지', value: `${online}/${tagged}`, note: `유지 ${data.settings.online_seconds}초 기준` },
              { label: '신호 기준', value: `${data.settings.rssi_threshold} dBm`, note: '설정에서 바꿔요' },
            ].map((c) => (
              <div key={c.label} className="flex flex-col gap-1.5 bg-surface p-5">
                <span className="text-[13px] text-sub">{c.label}</span>
                <span className={`${MONO} text-xl font-semibold`}>{c.value}</span>
                {c.tone ? <Badge tone={c.tone as 'signal' | 'critical'}>{c.note}</Badge> : <span className="text-[13px] text-sub">{c.note}</span>}
              </div>
            ))}
          </section>

          {roleAtLeast(me.role, 'manager') && <Seen />}

          <Register gatewayAlive={data.gateway.alive} canEdit={roleAtLeast(me.role, 'manager')} />

          <Panel title="옷에 붙은 태그" meta={`${data.rows.length}개`}>
            {data.rows.length === 0 && <Empty>옷에 붙은 태그가 아직 없어요. 새 태그는 위 &lsquo;태그 등록&rsquo;에서 옷에 붙여요.</Empty>}
            {data.rows.length > 0 && (
              <TableBox>
                <table className={`${TABLE} min-w-[680px]`}>
                  <thead>
                    <tr>
                      <th scope="col" className={TH}>옷</th>
                      <th scope="col" className={TH}>태그</th>
                      <th scope="col" className={TH}>MAC</th>
                      <th scope="col" className={`${TH} text-right`}>신호</th>
                      <th scope="col" className={TH}>마지막 감지</th>
                      <th scope="col" className={TH}>상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.key} className={r.online ? '' : 'opacity-60'}>
                        <td className={TD}>{r.product ?? <span className="text-sub">연결 안 됨</span>}</td>
                        <td className={TD}>
                          <span className={`${MONO} border px-2 py-0.5 text-xs font-semibold ${r.online ? 'border-ink' : 'border-dashed border-faint text-faint'}`}>{r.key}</span>
                        </td>
                        <td className={`${TD} ${MONO} text-[13px]`}>{formatMac(r.mac)}</td>
                        <td className={`${TD} ${MONO} text-right text-[13px]`}>{r.rssi == null ? '—' : `${r.rssi} dBm`}</td>
                        <td className={`${TD} ${MONO} text-[13px] text-sub`}>{r.last_seen ? seoulStamp(r.last_seen) : '수신 기록 없음'}</td>
                        <td className={TD}>
                          {r.simulated ? <Badge tone="caution">시뮬레이션</Badge> : r.online ? <Badge tone="signal">감지됨</Badge> : <Badge tone="muted">감지 안 됨</Badge>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableBox>
            )}
          </Panel>

          {roleAtLeast(me.role, 'manager') ? <Away threshold={data.settings.rssi_threshold} /> : <p className="m-0 text-xs text-sub">자리 비움 분석은 매니저 이상만 볼 수 있어요.</p>}
        </>
      )}
    </>
  )
}
