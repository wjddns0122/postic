import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLive } from '../live'

import menuBg from '../assets/bs/menu-bg-05fc1.png'

/** 손님 화면 내비게이션 항목. Product는 고정 주소가 없어서 지금 인식된(없으면 첫) 상품으로 보낸다 */
function useNavItems() {
  const { products, online, orders } = useLive()
  const { pathname } = useLocation()
  const hanger = products[0]?.hanger ?? 'HG-01'
  const product = (online[0] ?? products[0])?.id
  const orderType = pathname.startsWith('/order/') ? orders.find((o) => o.id === pathname.slice('/order/'.length))?.type : undefined
  return [
    { label: 'Home', to: '/', active: pathname === '/' },
    { label: 'Hanger', to: `/hanger/${hanger}`, active: pathname.startsWith('/hanger/') },
    { label: 'Product', to: product ? `/p/${product}` : `/hanger/${hanger}`, active: pathname.startsWith('/p/') },
    { label: 'Pickup', to: '/pickup', active: pathname === '/pickup' || orderType === 'purchase' },
    { label: 'Fitting', to: '/fitting', active: pathname === '/fitting' || orderType === 'fitting' },
  ]
}

/**
 * 레일 항목 밑줄. 한 번에 하나만 보인다: 평소에는 현재 항목에 있고,
 * 다른 항목에 커서를 올리거나 키보드 포커스가 가면 그 항목으로 옮겨 간다 (목록 ul에 group/rail 필요).
 * 보이지 않을 때도 자리를 차지해서 줄 간격이 흔들리지 않는다
 */
const railLine = (on: boolean) =>
  `h-0.5 w-7 transition-colors duration-100 motion-reduce:transition-none ${
    on
      ? 'bg-ink group-has-[a:not([aria-current]):hover]/rail:bg-transparent group-has-[a:not([aria-current]):focus-visible]/rail:bg-transparent'
      : 'bg-transparent group-hover:bg-ink group-focus-visible:bg-ink'
  }`

/** 태블릿·데스크톱 왼쪽 내비게이션 (Figma Nav Rail) */
export function NavRail() {
  const items = useNavItems()
  return (
    <nav
      aria-label="주요 메뉴"
      className="sticky top-0 hidden shrink-0 flex-col items-start gap-9 self-start py-8 pr-4 pl-6 font-display uppercase md:flex md:w-[176px] lg:w-[220px] lg:pl-10"
    >
      <Link to="/" className="text-[26px] leading-[normal] font-bold text-ink lg:text-[32px]">
        Postic
      </Link>
      <ul className="group/rail flex flex-col items-start gap-0.5">
        {items.map((it) => (
          <li key={it.label}>
            <Link
              to={it.to}
              aria-current={it.active ? 'page' : undefined}
              className="group flex flex-col items-start gap-0.5 text-[20px] leading-[normal] font-bold text-ink lg:text-[26px]"
            >
              {it.label}
              <span className={railLine(it.active)} />
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-[12px] leading-[normal] text-sub">Zone A-01 / Support</p>
    </nav>
  )
}

const ADMIN_ITEMS = [
  { label: 'Dashboard', hash: '' },
  { label: 'Tags', hash: '#tags' },
  { label: 'Orders', hash: '#orders' },
  { label: 'Gateway', hash: '#gateway' },
  { label: 'Simulator', hash: '#simulator' },
]

/** 직원 대시보드 왼쪽 내비게이션 (Figma Admin Nav Rail). 같은 화면 안의 카드로 이동한다 */
export function AdminRail() {
  const { hash } = useLocation()
  const current = ADMIN_ITEMS.some((it) => it.hash === hash) ? hash : ''
  return (
    <nav
      aria-label="대시보드 메뉴"
      className="sticky top-0 hidden shrink-0 flex-col items-start gap-9 self-start py-8 pr-4 pl-6 font-display uppercase lg:flex lg:w-[176px] xl:w-[220px] xl:pl-10"
    >
      <a href="#top" className="text-[26px] leading-[normal] font-bold text-ink xl:text-[32px]">
        Postic
      </a>
      <ul className="group/rail flex flex-col items-start gap-0.5">
        {ADMIN_ITEMS.map((it) => (
          <li key={it.label}>
            <a
              href={it.hash || '#top'}
              aria-current={it.hash === current ? 'true' : undefined}
              className="group flex flex-col items-start gap-0.5 text-[20px] leading-[normal] font-bold text-ink xl:text-[26px]"
            >
              {it.label}
              <span className={railLine(it.hash === current)} />
            </a>
          </li>
        ))}
      </ul>
      <p className="text-[12px] leading-[normal] text-sub">Hongdae 3F / Zone A-01</p>
    </nav>
  )
}

/** 태블릿·데스크톱 하단 푸터 (Figma Footer) */
export function Footer({ note = 'Postic Hongdae 3F · Display zone A-01' }: { note?: string }) {
  return (
    <footer className="hidden w-full shrink-0 items-center justify-between gap-6 bg-black px-6 py-7 font-display text-[12px] leading-[normal] uppercase md:flex lg:px-10">
      <div className="flex flex-col items-start gap-1.5">
        <p className="text-white">Copyright © Postic. All rights reserved.</p>
        <p className="flex gap-5 text-faint">
          <span>Agreement</span>
          <span>Privacy policy</span>
          <span>Guide</span>
        </p>
      </div>
      <p className="text-white">{note}</p>
    </footer>
  )
}

/** 모바일 전체 화면 메뉴 (Figma 00 Menu) */
export function MenuOverlay({ onClose }: { onClose: () => void }) {
  const items = useNavItems()
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div role="dialog" aria-modal="true" aria-label="메뉴" className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-ink font-display text-white uppercase md:hidden">
      <img src={menuBg} alt="" className="pointer-events-none absolute inset-0 size-full object-cover" />
      <div className="pointer-events-none absolute inset-0 bg-black/50" />

      <div className="relative flex w-full items-center justify-between px-5 pt-7 pb-5">
        <span className="text-[32px] leading-[normal] font-bold">Postic</span>
        <button ref={closeRef} type="button" onClick={onClose} className="-m-3 p-3 text-[16px] leading-[normal] font-bold uppercase">
          Close
        </button>
      </div>

      <nav aria-label="주요 메뉴" className="relative pt-12 pl-5">
        <ul className="flex flex-col items-start gap-1.5">
          {items.map((it) => (
            <li key={it.label}>
              <Link
                to={it.to}
                onClick={onClose}
                aria-current={it.active ? 'page' : undefined}
                className="flex flex-col items-start gap-0.5 text-[44px] leading-[normal] font-bold"
              >
                {it.label}
                {it.active && <span className="h-[3px] w-9 bg-white" />}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-h-6 flex-1" />
      <p className="relative pb-6 pl-5 text-[14px] leading-[normal]">Zone A-01 / Support</p>

      <div className="relative flex w-full flex-col gap-2 bg-black px-5 pt-6 pb-8 text-[12px] leading-[normal]">
        <p>Copyright © Postic. All rights reserved.</p>
        <p className="flex gap-4 text-faint">
          <span>Agreement</span>
          <span>Privacy policy</span>
          <span>Guide</span>
        </p>
      </div>
    </div>
  )
}
