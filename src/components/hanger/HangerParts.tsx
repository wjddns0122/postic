import { useState } from 'react'
import { Link } from 'react-router-dom'
import { sizeList, won, type Product } from '../../lib'
import { distanceLabel, Thumb } from '../../ui'

import iconTag from '../../assets/bs/icon-tag-61695.svg'
import iconTagMuted from '../../assets/figma/icon-tag-muted-ef0e9.svg'
import iconChevR16 from '../../assets/bs/icon-chev-r-16-0306c.svg'
import decoA from '../../assets/bs/deco-220-53eed.svg'
import decoB from '../../assets/bs/deco-160-8a558.svg'

function Img({ src, size, className = '' }: { src: string; size: number; className?: string }) {
  return <img src={src} alt="" width={size} height={size} className={`block shrink-0 ${className}`} style={{ width: size, height: size }} />
}

/** 태그 ID 칩 (online: 회색 채움, offline: 흰 바탕에 흐린 글자) */
export function TagChip({ id, online }: { id: string; online: boolean }) {
  return (
    <span className={`flex shrink-0 items-center gap-1 px-2 py-1 ${online ? 'bg-soft' : 'bg-surface'}`}>
      <Img src={online ? iconTag : iconTagMuted} size={12} />
      <span className={`t-meta font-display whitespace-nowrap ${online ? 'text-ink' : 'text-faint'}`}>{id}</span>
    </span>
  )
}

const stock = (p: Product) => Object.values(p.sizes).reduce((a, b) => a + b, 0)

/** 옷 한 벌: 배경을 뺀 컷아웃(/products/<id>-cut.png)이 봉에 걸린 모습. 컷아웃이 없으면 썸네일로 대신한다 */
function RackGarment({ p, on }: { p: Product; on: boolean }) {
  const [noCut, setNoCut] = useState(false)
  return (
    <Link
      to={`/p/${p.id}`}
      aria-label={`${p.name} 보기`}
      className={`relative flex h-full min-w-0 flex-1 flex-col items-center transition-opacity duration-300 active:opacity-80 ${on ? '' : 'opacity-45'}`}
    >
      {/* 옷걸이 고리: 세 벌 모두 같은 고리로 봉을 감싼다 (사진의 고리는 잘라냄) */}
      <svg width="18" height="26" viewBox="0 0 18 26" fill="none" className="shrink-0" aria-hidden>
        <path d="M9 26V17C9 14.5 14 14 14 9.5C14 5.5 11.5 3 9 3C6.5 3 4.5 5 4.5 7.5" stroke="#111111" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {noCut ? (
        <span className="-mt-px flex size-[104px] max-w-full shrink-0 items-center justify-center rounded-full bg-ink/10">
          <Thumb p={p} className="size-20 border-[3px] border-white" />
        </span>
      ) : (
        <img
          src={`/products/${p.id}-cut.png`}
          alt={p.name}
          onError={() => setNoCut(true)}
          className="-mt-px min-h-0 w-auto max-w-[125%] flex-1 object-contain object-top"
        />
      )}
      <span className={`t-meta mt-2 shrink-0 px-2 py-1 whitespace-nowrap ${on ? 'bg-soft text-ink' : 'bg-surface text-faint'}`}>
        {on ? `${stock(p)}벌` : '감지 안 됨'}
      </span>
    </Link>
  )
}

/** 행거 일러스트: 납작한 봉에 실제 옷 사진이 걸려 있고, 감지 안 된 옷은 흐리게 */
export function HangerIllustration({ items, isOnline }: { items: Product[]; isOnline: (p: Product) => boolean }) {
  const onCount = items.filter(isOnline).length
  return (
    <div className="relative w-full overflow-hidden border border-ink bg-surface">
      <img src={decoA} alt="" width={220} height={220} className="pointer-events-none absolute top-[-121px] left-[-61px] size-[220px] max-w-none" />
      <img src={decoB} alt="" width={160} height={160} className="pointer-events-none absolute top-[-61px] right-[-49px] size-[160px] max-w-none" />

      <div className="relative px-4 pt-6 pb-4">
        {/* 봉 → 옷(고리가 봉 앞을 감쌈) 순서로 겹친다 */}
        <span className="absolute inset-x-4 top-[30px] h-1.5 bg-line" />
        <div className="relative flex h-[250px] items-start justify-center gap-3 md:h-[340px]">
          {items.map((p) => (
            <RackGarment key={p.id} p={p} on={isOnline(p)} />
          ))}
        </div>
      </div>

      <div className="relative flex items-center border-t border-ink px-4 py-3">
        <span className="t-meta text-sub">옷을 눌러 사이즈를 확인하세요</span>
        <div className="flex-1" />
        <span className="t-meta text-sub">
          <b className="t-body-strong text-ink">{onCount}벌</b> 감지됨
        </span>
      </div>
    </div>
  )
}

function MiniChip({ size, available }: { size: string; available: boolean }) {
  return (
    <span className={`t-meta flex shrink-0 items-center justify-center border border-ink bg-surface px-2 py-1 font-display ${available ? 'text-sub' : 'text-faint'}`}>
      {size}
    </span>
  )
}

/** 상품 행: 썸네일 · 이름 · 가격+태그 · 사이즈 칩 · 거리 */
export function ProductRow({ p, online, rssi }: { p: Product; online: boolean; rssi?: number }) {
  const dist = online ? distanceLabel(rssi) : '감지 안 됨'
  const distTone = !online ? 'text-faint' : dist === '바로 앞' ? 'text-ink' : 'text-sub'
  return (
    <Link to={`/p/${p.id}`} className="flex w-full items-center px-4 py-3">
      <div className={`flex min-w-0 flex-1 items-center gap-3 ${online ? '' : 'opacity-45'}`}>
        <Thumb p={p} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="t-body-strong w-full truncate text-ink">{p.name}</span>
          <div className="flex items-center gap-2">
            <span className="t-body shrink-0 text-sub">{won(p.price)}</span>
            <TagChip id={p.id} online={online} />
          </div>
          <div className="flex flex-wrap items-start gap-1">
            {sizeList(p).map(([sz, n]) => (
              <MiniChip key={sz} size={sz} available={n > 0} />
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <span className={`t-meta whitespace-nowrap ${distTone}`}>{dist}</span>
          <Img src={iconChevR16} size={16} />
        </div>
      </div>
    </Link>
  )
}
