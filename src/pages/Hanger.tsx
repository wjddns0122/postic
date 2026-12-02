import { useParams } from 'react-router-dom'
import { useLive } from '../live'
import { BackBar, Card, distanceLabel, Screen, SectionHeader, SignalBars, StatTile } from '../ui'
import { HangerIllustration, ProductRow } from '../components/hanger/HangerParts'

function Chip({ children }: { children: string }) {
  return <span className="t-meta shrink-0 bg-soft px-3 py-1 text-ink">{children}</span>
}

export default function Hanger() {
  const { id } = useParams()
  const { products, isOnline, seen, now } = useLive()
  const items = products.filter((p) => p.hanger === id)
  const on = items.filter(isOnline)
  const off = items.filter((p) => !isOnline(p))
  const best = on.map((p) => seen(p)!).sort((a, b) => b.rssiAvg - a.rssiAvg)[0]
  const lastSec = best ? Math.max(0, Math.round((now - best.seenAt) / 1000)) : null

  return (
    <Screen className="lg:gap-6">
      <BackBar title="앞에 걸린 옷" />

      <div className="flex w-full items-center gap-2">
        <Chip>{`게이트 ${best?.gateway ?? 'GW-01'}`}</Chip>
        <Chip>{`행거 ${id ?? ''}`}</Chip>
        <div className="flex-1" />
        <SignalBars rssi={best?.rssiAvg} />
      </div>

      <div className="flex w-full flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-4 lg:flex-1 lg:gap-6">
          <HangerIllustration items={items} isOnline={isOnline} />
          <div className="flex w-full items-start gap-3">
            <StatTile icon="hanger" value={`${on.length}/${items.length}벌`} label="인식됨" />
            <StatTile icon="radio" value={distanceLabel(best?.rssiAvg)} label="신호" />
            <StatTile icon="clock" value={lastSec === null ? '-' : lastSec <= 1 ? '방금' : `${lastSec}초 전`} label="갱신" />
          </div>
        </div>

        <section className="flex min-w-0 flex-col gap-4 lg:flex-1">
          <SectionHeader title="앞에 걸린 옷" meta={`${on.length}벌 인식`} />
          <Card className="flex w-full flex-col divide-y divide-line overflow-hidden">
            {on.map((p) => (
              <ProductRow key={p.id} p={p} online rssi={seen(p)?.rssiAvg} />
            ))}
            {on.length === 0 && <p className="t-body px-4 py-8 text-center text-faint">이 행거에서 감지된 상품이 없습니다</p>}
            {off.map((p) => (
              <ProductRow key={p.id} p={p} online={false} />
            ))}
          </Card>
        </section>
      </div>
    </Screen>
  )
}
