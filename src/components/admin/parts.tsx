import type { ChangeEvent, CSSProperties, ReactNode } from 'react'
import { isCode } from '../../ui'

import ringTrack from '../../assets/bs/ring-track-6c1a5.svg'
import sliderKnob from '../../assets/bs/slider-knob-380b5.svg'
import toggleOn from '../../assets/bs/toggle-on-f566a.svg'
import toggleOff from '../../assets/bs/toggle-off-4dda8.svg'
import iconCheck from '../../assets/bs/icon-check-b7603.svg'

/** Figma SVG를 원래 크기 그대로 배치 */
export function Img({ src, w, h = w, className = '', style }: { src: string; w: number; h?: number; className?: string; style?: CSSProperties }) {
  return <img src={src} alt="" width={w} height={h} className={`block max-w-none shrink-0 ${className}`} style={{ ...style, width: w, height: h }} />
}

export function ago(now: number, t: string | number) {
  const s = Math.max(0, Math.round((now - (typeof t === 'number' ? t : Date.parse(t))) / 1000))
  return s <= 1 ? '방금' : s < 60 ? `${s}초 전` : `${Math.round(s / 60)}분 전`
}

/** −70 dBm (Figma와 같은 마이너스 기호) */
export const dbm = (v: number) => `${String(v).replace('-', '−')} dBm`

/** 영문·숫자 코드는 Oswald, 한글이 섞이면 Pretendard 그대로 */
export const code = (v: unknown) => (isCode(v) ? 'font-display' : '')

/** CardHeader: 아이콘 칩 + 제목 + 메타(모바일에서는 숨김) */
export function CardHeader({ icon, title, meta }: { icon: string; title: string; meta?: ReactNode }) {
  return (
    <div className="flex w-full items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center bg-soft">
        <Img src={icon} w={18} />
      </span>
      <h2 className="t-section min-w-0 truncate">{title}</h2>
      <div className="flex-1" />
      {meta != null && <span className="t-meta hidden shrink-0 text-faint md:block">{meta}</span>}
    </div>
  )
}

function RingGauge({ ratio }: { ratio: number }) {
  const deg = Math.round(ratio * 360)
  // 같은 링을 흐리게 한 번(트랙), 비율만큼 원뿔 마스크로 잘라 한 번 더(12시 방향부터 시계방향)
  const mask = `conic-gradient(#000 ${deg}deg, transparent 0)`
  return (
    <div className="relative flex size-16 shrink-0 items-center justify-center">
      <Img src={ringTrack} w={64} className="absolute top-0 left-0 opacity-25" />
      <Img src={ringTrack} w={64} className="absolute top-0 left-0" style={{ maskImage: mask, WebkitMaskImage: mask }} />
      <span className="relative font-display text-[12px] leading-4 font-medium">{Math.round(ratio * 100)}%</span>
    </div>
  )
}

const SPARK = [12, 20, 16, 28, 22, 32, 26]

/** 장식용 막대 (Figma KPI Card sparkline). 실제 추이 데이터가 아니다 */
function Sparkline() {
  return (
    <div aria-hidden className="flex shrink-0 items-end gap-1">
      {SPARK.map((h, i) => (
        <span key={i} className={`w-1.5 ${i === SPARK.length - 1 ? 'bg-ink' : 'bg-soft'}`} style={{ height: h }} />
      ))}
    </div>
  )
}

/** KPI Card: ratio가 있으면 검은 카드 + 링 게이지, 없으면 흰 카드 + 아이콘 칩 + 스파크라인 */
export function KpiCard({ label, value, sub, icon, ratio }: { label: string; value: ReactNode; sub: ReactNode; icon?: string; ratio?: number }) {
  const hero = ratio !== undefined
  return (
    <div className={`flex w-60 shrink-0 flex-col gap-4 border border-ink p-5 md:w-auto ${hero ? 'bg-ink text-white' : 'bg-surface text-ink'}`}>
      <div className="flex w-full items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`t-body truncate ${hero ? '' : 'text-sub'}`}>{label}</span>
          <span className="truncate font-display text-[28px] leading-9 font-bold tracking-[-0.28px]">{value}</span>
        </div>
        {hero ? (
          <RingGauge ratio={ratio} />
        ) : (
          icon && (
            <span className="flex size-10 shrink-0 items-center justify-center bg-soft">
              <Img src={icon} w={20} />
            </span>
          )
        )}
      </div>
      <div className="flex w-full items-end gap-3">
        <span className={`t-meta min-w-0 flex-1 ${hero ? '' : 'text-faint'}`}>{sub}</span>
        {!hero && <Sparkline />}
      </div>
    </div>
  )
}

/** RSSI 막대 3단 (Figma SignalBars: 4px, 8/12/16) */
export function RssiBars({ rssi, off }: { rssi?: number; off?: boolean }) {
  const level = off || rssi === undefined ? 0 : rssi >= -65 ? 3 : rssi >= -78 ? 2 : 1
  return (
    <span aria-hidden className="flex shrink-0 items-end gap-1">
      {[8, 12, 16].map((h, i) => (
        <span key={h} className={`w-1 ${i < level ? 'bg-ink' : 'bg-line'}`} style={{ height: h }} />
      ))}
    </span>
  )
}

export function SliderRow({
  label,
  valueLabel,
  min,
  max,
  value,
  onChange,
}: {
  label: string
  valueLabel: string
  min: number
  max: number
  value: number
  onChange: (v: number) => void
}) {
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)))
  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex w-full items-center">
        <span className="t-body text-sub">{label}</span>
        <div className="flex-1" />
        <span className={`t-body-strong ${code(valueLabel)}`}>{valueLabel}</span>
      </div>
      <div className="relative flex h-5 w-full items-center">
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          aria-label={label}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(Number(e.target.value))}
          className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
        />
        <span className="h-1 shrink-0 bg-ink" style={{ width: `calc((100% - 20px) * ${ratio})` }} />
        <Img src={sliderKnob} w={20} className="rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink" />
        <span className="h-1 min-w-0 flex-1 bg-line" />
      </div>
    </div>
  )
}

export function Toggle({ on }: { on: boolean }) {
  return <Img src={on ? toggleOn : toggleOff} w={48} h={28} />
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3">
      <input type="checkbox" checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        className={`flex size-6 shrink-0 items-center justify-center border-2 border-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
          checked ? 'bg-ink' : 'bg-surface'
        }`}
      >
        {checked && <Img src={iconCheck} w={14} />}
      </span>
      <span className="t-body min-w-0">{label}</span>
    </label>
  )
}
