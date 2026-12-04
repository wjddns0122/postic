import { useCallback, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { STATUS_LABEL, won, type Order, type Product } from './lib'
import { useLive } from './live'
import { Footer, MenuOverlay, NavRail } from './components/SiteNav'

import thumbBlack from './assets/bs/thumb-72-a-1e62d.svg'
import thumbBeige from './assets/bs/thumb-72-b-c5542.svg'
import thumbWhite from './assets/bs/thumb-72-c-111c4.svg'
import iconHanger from './assets/bs/icon-hanger-2b78c.svg'
import iconHanger22 from './assets/bs/icon-hanger-22-b8963.svg'
import iconHanger18 from './assets/bs/icon-hanger-18-b6e0f.svg'
import iconChevR16 from './assets/bs/icon-chev-r-16-0306c.svg'
import iconChevL from './assets/bs/icon-chev-l-9be6d.svg'
import iconDoor from './assets/bs/icon-door-722b3.svg'
import iconDoorWhite from './assets/bs/icon-door-white-a71bb.svg'
import iconDoorCaution from './assets/bs/icon-door-14-caution-5c771.svg'
import iconBag from './assets/bs/icon-bag-43f0d.svg'
import iconBag22 from './assets/bs/icon-bag-22-a36e2.svg'
import iconBagCaution from './assets/figma/icon-bag-caution-07d75.svg'
import iconBagOk from './assets/bs/icon-bag-14-ok-4661a.svg'
import iconBagMuted from './assets/bs/icon-bag-muted-22270.svg'
import iconBagDone from './assets/figma/icon-bag-done-0ed2f.svg'
import iconDoorOk from './assets/figma/icon-door-ok-9a6ae.svg'
import iconDoorDone from './assets/figma/icon-door-done-c0e66.svg'
import iconClock from './assets/bs/icon-clock-d4ddc.svg'
import iconRadio from './assets/bs/icon-radio-b696c.svg'
import iconPin from './assets/bs/icon-pin-1c7bb.svg'
import pulseOk from './assets/bs/pulse-ok-37519.svg'
import pulseLive from './assets/bs/pulse-live-c0300.svg'
import dotCaution from './assets/bs/dot-sim-28076.svg'
import decoA from './assets/bs/deco-a-377f4.svg'
import decoB from './assets/bs/deco-b-4ed99.svg'
import decoDarkA from './assets/bs/deco-dark-a-6b5c8.svg'
import decoDarkB from './assets/bs/deco-dark-b-cc247.svg'

export const icons = { iconChevR16, iconBagMuted, iconHanger }

export const STORE_LABEL = 'POSTIC 홍대점 3F · 디스플레이 존 A-01'
export const FITTING_ROOM = 'FR-03'
export const FITTING_SPOT = '3F · 디스플레이 존 A-01'
export const PICKUP_DESK = '1F 픽업 데스크 · 입구 좌측'

function Img({ src, size, className = '' }: { src: string; size: number; className?: string }) {
  return <img src={src} alt="" width={size} height={size} className={`block shrink-0 ${className}`} style={{ width: size, height: size }} />
}

/** 영문·숫자 코드(HG-01, FR-03, B-41…)는 Oswald로 쓴다. 한글이 섞이면 Pretendard 그대로 */
export const isCode = (v: unknown): v is string => typeof v === 'string' && /^[\x21-\x7e·→−—][\x20-\x7e·→−—]*$/.test(v)
const codeFont = (v: unknown) => (isCode(v) ? 'font-display' : '')

/**
 * 손님 화면 공통 래퍼.
 * 모바일: 20px 패딩 한 칼럼 / 태블릿 이상: 왼쪽 내비게이션 + 본문(최대 1200px) + 검은 푸터
 * 화면이 넓으면 본문은 내비게이션 오른쪽 남는 공간의 가운데에 둔다
 */
export function Screen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg uppercase">
      <div className="flex w-full flex-1 items-stretch">
        <NavRail />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={`mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-4 px-5 pt-8 pb-10 md:px-6 md:pt-6 md:pb-8 lg:px-10 ${className}`}>{children}</div>
        </div>
      </div>
      <Footer />
    </div>
  )
}

export function Wordmark() {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-display text-[20px] leading-[28px] font-bold tracking-[-0.1px]">POSTIC</span>
      <span className="h-[3px] w-full bg-ink" />
    </div>
  )
}

/** 모바일: 워드마크 + MENU + 실시간 / 태블릿 이상: 워드마크·메뉴는 왼쪽 내비게이션이 맡는다 */
export function TopBar() {
  const { anySimulated } = useLive()
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  return (
    <header className="flex w-full flex-col gap-2 pt-2 pb-3">
      <div className="flex w-full items-center gap-2">
        <div className="md:hidden">
          <Wordmark />
        </div>
        <div className="flex-1" />
        {anySimulated && <SimBadge />}
        <button
          type="button"
          onClick={() => setMenu(true)}
          aria-haspopup="dialog"
          aria-expanded={menu}
          className="-my-3 px-1 py-3 font-display text-[14px] leading-[normal] font-bold text-ink uppercase md:hidden"
        >
          Menu
        </button>
        <LivePill />
      </div>
      <div className="flex items-center gap-1">
        <Img src={iconPin} size={14} />
        <span className="t-meta text-sub">{STORE_LABEL}</span>
      </div>
      {menu && <MenuOverlay onClose={closeMenu} />}
    </header>
  )
}

export function BackBar({ title, to }: { title: string; to?: string }) {
  const nav = useNavigate()
  const { anySimulated } = useLive()
  return (
    <header className="flex w-full items-center gap-3 pt-2 pb-3">
      <button
        onClick={() => (to ? nav(to) : nav(-1))}
        aria-label="뒤로"
        className="flex size-11 shrink-0 items-center justify-center rounded-full border border-ink bg-surface"
      >
        <Img src={iconChevL} size={20} />
      </button>
      <h1 className="t-section min-w-0 flex-1 truncate">{title}</h1>
      {anySimulated && <SimBadge />}
      <LivePill />
    </header>
  )
}

export function LivePill() {
  return (
    <span className="flex shrink-0 items-center gap-1 border border-ink bg-surface px-2 py-1">
      <Img src={pulseLive} size={12} className="pulse-dot" />
      <span className="t-meta text-sub">실시간</span>
    </span>
  )
}

export function SimBadge() {
  return (
    <span className="flex shrink-0 items-center gap-2 bg-caution-soft px-3 py-1">
      <Img src={dotCaution} size={8} />
      <span className="t-meta text-caution-text">시뮬레이션</span>
    </span>
  )
}

export function OnlinePill({ count, label = '인식됨' }: { count: number; label?: string }) {
  const on = count > 0
  return (
    <span className="flex shrink-0 items-center gap-2 bg-soft px-4 py-2">
      {on ? <Img src={pulseOk} size={16} className="pulse-dot" /> : <span className="m-1 size-2 rounded-full bg-faint" />}
      <span className={`t-body-strong ${on ? 'text-ink' : 'text-sub'}`}>{on ? `${label} · ${count}벌` : '감지 안 됨'}</span>
    </span>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  loading?: boolean
}

export function Button({ variant = 'primary', loading, disabled, className = '', children, ...rest }: ButtonProps) {
  const off = disabled || loading
  const tone = disabled
    ? 'bg-soft text-faint'
    : variant === 'primary'
      ? 'bg-ink text-white'
      : variant === 'secondary'
        ? 'bg-soft text-ink'
        : 'bg-transparent text-sub'
  return (
    <button
      {...rest}
      disabled={off}
      className={`flex h-[52px] items-center justify-center gap-2 px-4 t-body-strong uppercase transition-opacity active:opacity-80 ${tone} ${className}`}
    >
      {loading && <span className="spin size-4 rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  )
}

export function SectionHeader({ title, meta }: { title: string; meta?: ReactNode }) {
  return (
    <div className="flex w-full items-center">
      <h2 className="t-section">{title}</h2>
      <div className="flex-1" />
      {meta && <span className={`t-meta text-faint ${codeFont(meta)}`}>{meta}</span>}
    </div>
  )
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`border border-ink bg-surface ${className}`}>
      {children}
    </div>
  )
}

const TONE: Record<string, string> = { 블랙: thumbBlack, 베이지: thumbBeige, 화이트: thumbWhite }
/** 상품 스튜디오 컷(scripts/compose.swift) 배경과 같은 세로 그라데이션: 사진 좌우 여백이 이어져 보이게 */
export const STUDIO_BG = 'bg-[linear-gradient(#f6f6f4,#eae9e6)]'
// 플레이스홀더 SVG(72px)의 바탕색·glow 값. 박스가 72px보다 크면 바탕색으로 나머지를 채운다
const TONE_BG: Record<string, { bg: string; glow: string }> = {
  블랙: { bg: '#2A2C31', glow: 'rgba(255,255,255,0.084)' },
  베이지: { bg: '#EADFCB', glow: 'rgba(255,255,255,0.21)' },
  화이트: { bg: '#FAFAF8', glow: 'rgba(17,17,17,0.03)' },
}
const DISC_MASK = 'radial-gradient(circle 36px at center, #000 35.5px, transparent 36px)'

/**
 * ProductThumb: 사진이 있으면 사진, 없으면 Figma 색상 톤 플레이스홀더.
 * 플레이스홀더는 바탕색을 박스 전체에 깔고, 원판·아이콘만 SVG에서 원본 크기 그대로 잘라 가운데에 둔다.
 * fit="hero"는 넓은 히어로용: 사진은 옷 전체가 보이게 contain, 플레이스홀더는 왼쪽 위 glow를 더한다.
 */
export function Thumb({
  p,
  className = 'size-[72px]',
  dim,
  fit = 'none',
}: {
  p: Product
  className?: string
  dim?: boolean
  fit?: 'none' | 'hero'
}) {
  const src = TONE[p.color ?? ''] ?? thumbBlack
  const tone = TONE_BG[p.color ?? ''] ?? TONE_BG['블랙']
  return (
    <div
      className={`relative shrink-0 overflow-hidden ${dim ? 'opacity-40 grayscale' : ''} ${className}`}
      style={!p.image_url ? { background: tone.bg } : undefined}
    >
      {p.image_url ? (
        // 히어로에선 옷 전체가 보이게: 상품 사진 배경색(#F3F3F1)으로 채우고 contain
        <img
          src={p.image_url}
          alt={p.name}
          className={`size-full ${fit === 'hero' ? `${STUDIO_BG} object-contain` : 'object-cover'}`}
        />
      ) : (
        <>
          {fit === 'hero' && <span className="absolute top-[-60px] left-[-24px] size-[168px] rounded-full" style={{ background: tone.glow }} />}
          <img
            src={src}
            alt={p.name}
            className="absolute inset-0 block size-full max-w-none object-none"
            style={{ maskImage: DISC_MASK, WebkitMaskImage: DISC_MASK }}
          />
        </>
      )}
    </div>
  )
}

type StatIcon = 'door' | 'bag' | 'clock' | 'hanger' | 'radio'
const STAT_ICON: Record<StatIcon, string> = { door: iconDoor, bag: iconBag, clock: iconClock, hanger: iconHanger18, radio: iconRadio }

/** to가 있으면 링크, onClick이 있으면 버튼, 둘 다 없으면 정보 타일 */
export function StatTile({
  icon,
  value,
  label,
  to,
  onClick,
}: {
  icon: StatIcon
  value: string
  label: string
  to?: string
  onClick?: () => void
}) {
  const cls = 'flex min-w-0 flex-1 flex-col items-start gap-3 border border-ink bg-surface p-3 text-left uppercase'
  const body = (
    <>
      <span className="flex size-8 items-center justify-center bg-soft">
        <Img src={STAT_ICON[icon]} size={18} />
      </span>
      <div className="flex w-full min-w-0 flex-col gap-1">
        <span className={`t-body-strong truncate ${codeFont(value)}`}>{value}</span>
        <span className="t-meta truncate text-sub">{label}</span>
      </div>
    </>
  )
  if (to) return <Link to={to} className={`${cls} active:opacity-80`}>{body}</Link>
  if (onClick) return <button onClick={onClick} className={`${cls} active:opacity-80`}>{body}</button>
  return <div className={cls}>{body}</div>
}

const PROMO = {
  hanger: { bg: 'bg-soft', chip: 'border border-ink bg-surface', icon: iconHanger22, deco: [decoA, decoB], title: 'text-ink', sub: 'text-sub' },
  fitting: { bg: 'bg-ink', chip: 'bg-ink', icon: iconDoorWhite, deco: [decoDarkA, decoDarkB], title: 'text-white', sub: 'text-faint' },
  pickup: { bg: 'border border-ink bg-surface', chip: 'border border-ink bg-surface', icon: iconBag22, deco: [decoA, decoB], title: 'text-ink', sub: 'text-sub' },
}

/** big: 장소 화면 히어로용(타이틀 28px, 높이 자동), badge: 오른쪽 위 상태 */
export function PromoCard({
  kind,
  title,
  sub,
  caption,
  badge,
  big,
  className = '',
}: {
  kind: keyof typeof PROMO
  title: string
  sub: string
  caption?: string
  badge?: ReactNode
  big?: boolean
  className?: string
}) {
  const s = PROMO[kind]
  return (
    <div
      className={`relative flex shrink-0 flex-col items-start justify-between overflow-hidden p-5 ${big ? 'min-h-[176px] gap-6 md:p-8' : 'h-[144px]'} ${s.bg} ${className}`}
    >
      <img src={s.deco[0]} alt="" className="pointer-events-none absolute top-[-50px] left-[150px] size-[150px] max-w-none" />
      <img src={s.deco[1]} alt="" className="pointer-events-none absolute top-[70px] left-[210px] size-[84px] max-w-none" />
      <div className="relative flex w-full items-center">
        <span className={`flex size-10 items-center justify-center ${s.chip}`}>
          <Img src={s.icon} size={22} />
        </span>
        <div className="flex-1" />
        {badge}
      </div>
      <div className="relative flex flex-col gap-1">
        {caption && <span className={`t-meta ${s.sub}`}>{caption}</span>}
        <span className={`${big ? 't-title' : 't-section'} ${s.title}`}>{title}</span>
        <span className={`t-meta ${s.sub}`}>{sub}</span>
      </div>
    </div>
  )
}

/** 진행 중 주문 카드 (홈·피팅룸·픽업 데스크) */
export function OrderCard({ order, product }: { order: Order; product: Product }) {
  return (
    <Link to={`/order/${order.id}`}>
      <Card className="flex items-center gap-4 p-4">
        <Thumb p={product} className="size-[72px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="t-meta text-sub">{order.type === 'purchase' ? '픽업 번호' : '피팅 번호'}</span>
            <StatusBadge type={order.type} status={order.status} label={STATUS_LABEL[order.type][order.status]} />
          </div>
          <span className="font-display text-[28px] leading-[36px] font-bold">{order.pickup_code}</span>
          <span className="t-meta truncate text-sub">
            {product.name}
            {order.size ? ` · ${order.size}` : ''}
            {order.amount ? ` · ${won(order.amount)}` : ''}
          </span>
        </div>
        <Img src={iconChevR16} size={16} />
      </Card>
    </Link>
  )
}

export function HangerCard({ id, items, onCount }: { id: string; items: Product[]; onCount: number }) {
  return (
    <Link to={`/hanger/${id}`} className="flex w-full items-center gap-3 border border-ink bg-surface p-4">
      <span className="flex size-12 shrink-0 items-center justify-center bg-soft">
        <Img src={iconHanger} size={28} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-section font-display">{id}</span>
        <span className={`t-meta ${onCount > 0 ? 'text-ink' : 'text-faint'}`}>{onCount > 0 ? `${onCount}벌 감지` : '감지 안 됨'}</span>
      </div>
      <div className="flex gap-1">
        {items.map((p) => (
          <Thumb key={p.id} p={p} className="size-9" />
        ))}
      </div>
      <Img src={iconChevR16} size={16} />
    </Link>
  )
}

/** StatusBadge: 한 단어 상태. 준비 중만 호박색 채움, 준비 완료는 회색 채움에 초록 아이콘, 완료는 흐리게 */
export function StatusBadge({ type, status, label }: { type: Order['type']; status: Order['status']; label: string }) {
  const tone =
    status === 'preparing'
      ? 'bg-caution-soft text-caution-text'
      : status === 'ready'
        ? 'bg-soft text-ink'
        : 'bg-soft text-sub'
  const icon =
    type === 'purchase'
      ? status === 'preparing'
        ? iconBagCaution
        : status === 'ready'
          ? iconBagOk
          : iconBagDone
      : status === 'preparing'
        ? iconDoorCaution
        : status === 'ready'
          ? iconDoorOk
          : iconDoorDone
  return (
    <span className={`flex shrink-0 items-center gap-1 px-2 py-1 ${tone}`}>
      {icon && <Img src={icon} size={14} />}
      <span className="t-meta">{label}</span>
    </span>
  )
}

export function InfoRow({ label, value, divider = true }: { label: string; value: ReactNode; divider?: boolean }) {
  return (
    <div className={`flex h-10 w-full items-center gap-3 ${divider ? 'border-b border-ink' : ''}`}>
      <span className="t-body shrink-0 text-sub">{label}</span>
      <div className="flex-1" />
      <span className={`t-body-strong min-w-0 truncate text-right ${codeFont(value)}`}>{value}</span>
    </div>
  )
}

/** 기존 호출부 호환용 */
export const Row = ({ k, v }: { k: string; v: ReactNode }) => <InfoRow label={k} value={v} />

/** Figma SignalBars: 4px 막대 3개(8·12·16px), 켜진 막대는 검정 */
export function SignalBars({ rssi }: { rssi?: number }) {
  const level = rssi === undefined ? 0 : rssi >= -65 ? 3 : rssi >= -78 ? 2 : 1
  return (
    <span className="inline-flex shrink-0 items-end gap-1" aria-label={`신호 ${level}/3`}>
      {[8, 12, 16].map((h, i) => (
        <span key={h} className={`w-1 ${i < level ? 'bg-ink' : 'bg-line'}`} style={{ height: h }} />
      ))}
    </span>
  )
}

export function distanceLabel(rssi?: number) {
  if (rssi === undefined) return '감지 안 됨'
  return rssi >= -65 ? '바로 앞' : '근처'
}

export function AdminLink() {
  return (
    <div className="mt-6 text-center">
      <Link to="/admin" className="t-meta text-faint underline">
        직원용 대시보드
      </Link>
    </div>
  )
}
