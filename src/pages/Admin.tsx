import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  forgetStaffPin,
  IBEACON_UUID,
  INGEST_URL,
  staffLogin,
  staffPin,
  staffSetStatus,
  staffUpdateSettings,
  supabase,
  type Order,
} from '../lib'
import { useLive } from '../live'
import { Button, Card, InfoRow, LivePill, SimBadge, Wordmark } from '../ui'
import { AdminRail, Footer } from '../components/SiteNav'
import { CardHeader, Checkbox, Img, KpiCard, SliderRow, Toggle, ago, dbm } from '../components/admin/parts'
import { OrderCard, OrderTable, TagCard, TagTable, type OrderView, type TagView } from '../components/admin/tables'

import dotOk from '../assets/bs/dot-ok-2b7e7.svg'
import iconBell from '../assets/bs/icon-bell-20-ink-854dd.svg'
import iconBag20 from '../assets/bs/icon-bag-20-29083.svg'
import iconRadio20 from '../assets/bs/icon-radio-20-70118.svg'
import iconTag from '../assets/bs/icon-tag-18-dc381.svg'
import iconBag from '../assets/bs/icon-bag-43f0d.svg'
import iconRadio from '../assets/bs/icon-radio-b696c.svg'
import iconCopy from '../assets/bs/icon-copy-1363d.svg'
import iconRefresh from '../assets/bs/icon-refresh-57055.svg'

type Raw = { received_at: string | null; body: string | null; count: number }
const NEXT: Record<Order['status'], Order['status'] | null> = { preparing: 'ready', ready: 'done', done: null }
/** 직원 화면용 짧은 상태 이름 (Figma 기준) */
const SHORT: Record<Order['type'], Record<Order['status'], string>> = {
  purchase: { preparing: '준비 중', ready: '픽업 대기', done: '완료' },
  fitting: { preparing: '준비 중', ready: '준비 완료', done: '완료' },
}
const GATEWAY = 'G1-6F84'

export default function Admin() {
  const { products, orders, settings, seen, isOnline, online, now, mergeOrder, applySettings } = useLive()
  const [raw, setRaw] = useState<Raw | null>(null)
  const [sim, setSim] = useState(false)
  const [simOff, setSimOff] = useState<Set<string>>(new Set())
  const simOffRef = useRef(simOff)
  simOffRef.current = simOff
  const [staff, setStaff] = useState<'checking' | 'in' | 'out'>(staffPin() ? 'checking' : 'out')

  // 저장된 직원 PIN이 아직 유효한지 확인
  useEffect(() => {
    if (staff === 'checking') staffLogin(staffPin()).then((ok) => setStaff(ok ? 'in' : 'out'))
  }, [staff])

  // 게이트웨이 원본(2초 조회)과 모든 주문 변경(Broadcast staff:orders)
  useEffect(() => {
    const loadRaw = () =>
      supabase.from('gateway_raw').select('*').eq('id', 1).single().then(({ data }) => data && setRaw(data))
    loadRaw()
    const t = setInterval(() => document.visibilityState === 'visible' && loadRaw(), 2000)
    const ch = supabase
      .channel('staff:orders')
      .on('broadcast', { event: 'order' }, ({ payload }) => mergeOrder(payload as Order))
      .subscribe()
    return () => {
      clearInterval(t)
      supabase.removeChannel(ch)
    }
  }, [])

  // 시뮬레이터: G1과 같은 JSON-LONG 형식으로 1초마다 수신 함수에 POST
  useEffect(() => {
    if (!sim) return
    const t = setInterval(() => {
      const body = [
        { type: 'Gateway', mac: 'SIMULATOR' },
        ...products
          .filter((p) => !simOffRef.current.has(p.id))
          .map((p) => ({
            type: 'iBeacon',
            mac: `SIM${p.major}${p.minor}`,
            ibeaconUuid: IBEACON_UUID,
            ibeaconMajor: p.major,
            ibeaconMinor: p.minor,
            rssi: Math.round(-52 - Math.random() * 18),
            gateway: 'SIM-GW',
            simulated: true,
          })),
      ]
      fetch(INGEST_URL, { method: 'POST', body: JSON.stringify(body) })
    }, 1000)
    return () => clearInterval(t)
  }, [sim, products])

  // 쓰기는 직원 PIN을 확인하는 서버 함수로만. PIN이 바뀌었으면 다시 PIN 화면으로
  const onStaffError = (error: { message: string } | null) => {
    if (error?.message === 'invalid_pin') {
      forgetStaffPin()
      setStaff('out')
    } else if (error) alert('저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    return !error
  }
  const setThreshold = (v: number) =>
    staffUpdateSettings({ rssi_threshold: v }).then(({ data, error }) => onStaffError(error) && applySettings(data))
  const setOnlineSec = (v: number) =>
    staffUpdateSettings({ online_seconds: v }).then(({ data, error }) => onStaffError(error) && applySettings(data))
  const advance = (o: Order) => {
    const next = NEXT[o.status]
    if (next) staffSetStatus(o.id, next).then(({ data, error }) => onStaffError(error) && mergeOrder(data))
  }
  const toggleSimTag = (id: string) => {
    const n = new Set(simOff)
    n.has(id) ? n.delete(id) : n.add(id)
    setSimOff(n)
  }

  // KPI
  const offline = products.filter((p) => !isOnline(p))
  const all = products.length > 0 && online.length === products.length
  const pending = orders.filter((o) => o.status !== 'done').length
  const preparing = orders.filter((o) => o.status === 'preparing').length
  const ready = orders.filter((o) => o.status === 'ready').length
  const purchases = orders.filter((o) => o.type === 'purchase').length
  const rawCount = (raw?.count ?? 0).toLocaleString('ko-KR')
  const rawAgo = raw?.received_at ? ago(now, raw.received_at) : null
  const gwLive = !!raw?.received_at && now - Date.parse(raw.received_at) <= settings.online_seconds * 1000

  const tagSub =
    products.length === 0
      ? '등록된 태그 없음'
      : all
        ? `게이트 ${GATEWAY}`
        : `오프라인 ${offline.length} · ${offline
            .slice(0, 2)
            .map((p) => p.id)
            .join(', ')}${offline.length > 2 ? ` 외 ${offline.length - 2}` : ''}`
  const pendingSub = pending ? [preparing && `준비 중 ${preparing}`, ready && `픽업 대기 ${ready}`].filter(Boolean).join(' · ') : '대기 없음'

  const tagRows: TagView[] = products.map((p) => {
    const s = seen(p)
    return { p, on: isOnline(p), rssi: s?.rssiAvg, last: s ? ago(now, s.seenAt) : undefined, simulated: s?.simulated }
  })
  const orderRows: OrderView[] = orders.map((o) => {
    const next = NEXT[o.status]
    return {
      o,
      p: products.find((x) => x.id === o.product_id),
      label: SHORT[o.type][o.status],
      nextLabel: next ? SHORT[o.type][next] : null,
      onNext: () => advance(o),
    }
  })

  let rawPretty = raw?.body ?? ''
  try {
    rawPretty = JSON.stringify(JSON.parse(rawPretty), null, 2)
  } catch {
    /* binary or not json */
  }

  if (staff !== 'in') return <StaffGate checking={staff === 'checking'} onIn={() => setStaff('in')} />

  return (
    <div className="flex min-h-dvh flex-col bg-bg uppercase">
      <div className="flex w-full flex-1 items-stretch">
        <AdminRail />
        {/* 화면이 넓으면 헤더와 본문을 내비게이션 오른쪽 남는 공간의 가운데에 둔다 */}
        <div className="mx-auto flex min-w-0 max-w-[1400px] flex-1 flex-col">
          <header className="flex w-full items-center gap-3 border-b border-ink px-4 py-4 md:px-6 lg:h-[60px] lg:border lg:px-10 lg:py-0">
            <div className="shrink-0 lg:hidden">
              <Wordmark />
            </div>
            <p className="t-body hidden min-w-0 truncate text-sub md:block">직원 대시보드 · POSTIC 홍대점 3F</p>
            <div className="flex-1" />
            {sim && <SimBadge />}
            <LivePill />
            <span className="hidden shrink-0 items-center gap-2 bg-soft px-3 py-1 md:flex">
              {gwLive ? <Img src={dotOk} w={8} /> : <span className="size-2 rounded-full bg-faint" />}
              <span className={`t-meta whitespace-nowrap ${gwLive ? 'text-ink' : 'text-sub'}`}>{gwLive ? `게이트 ${GATEWAY} 수신 중` : '게이트 수신 없음'}</span>
            </span>
          </header>

          <main className="flex w-full flex-1 flex-col gap-6 px-4 pt-6 pb-10 md:px-6 lg:px-10">
            {sim && (
              <div className="flex w-full items-center gap-3 bg-caution-soft p-4">
                <SimBadge />
                <p className="t-body min-w-0 flex-1 text-caution-text">시뮬레이터가 켜져 있어요. “SIM” 표시가 있는 태그는 실제 비콘 신호가 아닙니다.</p>
              </div>
            )}

            {/* KPI: 모바일은 가로 스크롤, 태블릿부터 4열 */}
            <div className="no-scrollbar -mx-4 flex items-stretch gap-3 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0 xl:gap-6">
              <KpiCard label="태그 온라인" value={`${online.length}/${products.length}`} sub={tagSub} ratio={products.length ? online.length / products.length : 0} />
              <KpiCard label="처리 대기 주문" value={pending} sub={pendingSub} icon={iconBell} />
              <KpiCard label="오늘 주문" value={orders.length} sub={`구매 ${purchases} · 피팅 ${orders.length - purchases}`} icon={iconBag20} />
              <KpiCard label="게이트 수신 횟수" value={rawCount} sub={rawAgo ? `${rawAgo} 수신` : '수신 없음'} icon={iconRadio20} />
            </div>

            <Card id="tags" className="flex w-full scroll-mt-4 flex-col gap-4 overflow-clip p-4 md:p-6">
              <CardHeader icon={iconTag} title="태그 상태" meta={`온라인 ${online.length}/${products.length} · 1초 주기`} />
              <div className="hidden md:block">
                <TagTable rows={tagRows} />
              </div>
              <div className="flex flex-col gap-3 md:hidden">
                {tagRows.map((r) => (
                  <TagCard key={r.p.id} {...r} />
                ))}
              </div>
            </Card>

            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[880fr_456fr]">
              <div className="flex min-w-0 flex-col gap-6">
                <Card id="orders" className="flex w-full scroll-mt-4 flex-col gap-4 overflow-clip p-4 md:p-6">
                  <CardHeader icon={iconBag} title="주문 · 피팅 요청" meta={`오늘 ${orders.length}건`} />
                  {orders.length === 0 ? (
                    <p className="t-body py-6 text-center text-faint">아직 요청이 없습니다</p>
                  ) : (
                    <>
                      <div className="hidden md:block">
                        <OrderTable rows={orderRows} />
                      </div>
                      <div className="flex flex-col gap-3 md:hidden">
                        {orderRows.map((r) => (
                          <OrderCard key={r.o.id} {...r} />
                        ))}
                      </div>
                    </>
                  )}
                </Card>

                <Card id="gateway" className="flex w-full scroll-mt-4 flex-col gap-4 overflow-clip p-4 md:p-6">
                  <CardHeader icon={iconRadio} title="G1 설정값" meta="Minew G1 · Wi-Fi → 핫스팟" />
                  <div className="flex w-full flex-col gap-3 py-3 md:flex-row md:items-center md:px-4">
                    {/* 게이트에 그대로 옮겨 적는 주소라 대문자로 바꾸지 않는다 */}
                    <p className="t-body min-w-0 flex-1 font-display break-all normal-case">{INGEST_URL}</p>
                    <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(INGEST_URL)} className="w-full shrink-0 md:h-9! md:w-24">
                      URL 복사
                    </Button>
                  </div>
                  <div className="flex w-full flex-col">
                    <InfoRow label="G1 웹 설정" value="192.168.99.1 → Service → HTTP URL" />
                    <InfoRow label="전송 방식" value="HTTPS POST · JSON-PREPARSED" />
                    <InfoRow label="전송 주기" value="1초" />
                    <InfoRow label="게이트" value={`g1-e-grapes · ${GATEWAY}`} />
                    <InfoRow label="비콘 UUID" value={<span className="font-display text-xs md:text-[15px]">{IBEACON_UUID}</span>} divider={false} />
                  </div>
                </Card>

                <Card className="flex w-full flex-col gap-4 overflow-clip p-4 md:p-6">
                  <CardHeader icon={iconCopy} title="마지막 게이트 원본 데이터" meta={rawAgo ? `수신 ${rawCount}회 · ${rawAgo}` : '수신 없음'} />
                  <pre className="max-h-64 w-full overflow-auto bg-ink p-4 font-display text-[12px] leading-4 font-medium whitespace-pre text-soft normal-case">{rawPretty || '아직 수신 없음'}</pre>
                </Card>
              </div>

              <div className="grid min-w-0 grid-cols-1 items-start gap-6 md:grid-cols-2 xl:grid-cols-1">
                <Card className="flex w-full flex-col gap-4 overflow-clip p-4 md:p-6">
                  <CardHeader icon={iconRadio} title="인식 기준" />
                  <SliderRow
                    label="RSSI 임계값"
                    valueLabel={dbm(settings.rssi_threshold)}
                    min={-100}
                    max={-40}
                    value={settings.rssi_threshold}
                    onChange={setThreshold}
                  />
                  <SliderRow
                    label="온라인 유지 시간"
                    valueLabel={`${settings.online_seconds}초`}
                    min={2}
                    max={60}
                    value={settings.online_seconds}
                    onChange={setOnlineSec}
                  />
                  <p className="t-meta text-faint">마지막 수신이 유지 시간 이내이고, RSSI 이동평균이 임계값 이상이면 “인식됨”으로 판정해요.</p>
                </Card>

                <Card id="simulator" className="flex w-full scroll-mt-4 flex-col gap-4 overflow-clip p-4 md:p-6">
                  <CardHeader icon={iconRefresh} title="시뮬레이터" />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={sim}
                    onClick={() => setSim(!sim)}
                    className="flex w-full items-center px-4 py-3 text-left uppercase"
                  >
                    <span className="t-body-strong">{sim ? '시뮬레이터 켜짐' : '시뮬레이터 꺼짐'}</span>
                    <div className="flex-1" />
                    <Toggle on={sim} />
                  </button>
                  <p className="t-meta text-sub">장비 장애 시 사용해요. 켜면 손님·직원 화면 모두에 “시뮬레이션” 배지가 표시돼요.</p>
                  {products.map((p) => (
                    <Checkbox key={p.id} checked={!simOff.has(p.id)} onChange={() => toggleSimTag(p.id)} label={`${p.id} · ${p.name}`} />
                  ))}
                </Card>
              </div>
            </div>

            <Link to="/" className="t-meta self-center text-faint underline underline-offset-2">
              손님 화면 →
            </Link>
          </main>
        </div>
      </div>
      <Footer note="Postic Hongdae 3F · Staff dashboard" />
    </div>
  )
}

/** 직원 PIN 입력: 맞으면 이 브라우저에 저장해서 다음부터는 바로 들어온다 */
function StaffGate({ checking, onIn }: { checking: boolean; onIn: () => void }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const ok = await staffLogin(pin.trim())
    setBusy(false)
    if (ok) onIn()
    else setWrong(true)
  }
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-5 uppercase">
      <Card className="flex w-full max-w-[400px] flex-col gap-5 p-6">
        <div className="flex flex-col gap-1">
          <span className="t-heading">직원 대시보드</span>
          <span className="t-body text-sub">{checking ? '직원 PIN 확인 중…' : '직원 PIN을 입력해 주세요'}</span>
        </div>
        {!checking && (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <input
              value={pin}
              onChange={(e) => {
                setPin(e.target.value)
                setWrong(false)
              }}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              placeholder="PIN"
              aria-label="직원 PIN"
              className={`t-heading h-[52px] border bg-surface px-4 font-display tracking-[0.3em] outline-none focus:border-2 focus:px-[15px] ${
                wrong ? 'border-critical' : 'border-ink'
              }`}
            />
            {wrong && <span className="t-meta text-critical-text">PIN이 맞지 않아요</span>}
            <Button type="submit" loading={busy} disabled={!pin.trim()}>
              확인
            </Button>
          </form>
        )}
        <Link to="/" className="t-meta text-center text-faint underline underline-offset-2">
          손님 화면으로
        </Link>
      </Card>
    </div>
  )
}
