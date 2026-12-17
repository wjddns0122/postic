import { useEffect, useState, type FormEvent } from 'react'
import { erp } from '../client'
import { check, loadGoogleSheet } from '../api'
import { BeaconPicker, useBeacons } from '../beacons'
import { canEditPhoto, deleteNotice, deleteQuestion, formatMac, formatWon, photoUrl, roleAtLeast, sheetLinked, type GoogleSheetStatus } from '../model'
import { Badge, BTN_LINE, BTN_PRIMARY, BTN_QUIET, BTN_TEXT, Empty, ErrorBox, INPUT, Loading, MONO, PageHeader, Panel, TABLE, TableBox, Tabs, TD, TH, useAction, useLoad, useMe, type Tone } from '../ui'

type Status = 'active' | 'hidden' | 'archived'
type Product = {
  id: string
  name: string
  brand: string
  price: number
  color: string | null
  material: string | null
  category: string | null
  status: Status
  image_url: string | null
  garment_type: string
  photo: { front?: string } | null
  hanger: string
  mac: string | null
  major: number | null
  minor: number | null
  ledger_no: number | null
  purchased_on: string | null
  location: string | null
  measurements: string | null
  condition_grade: string | null
  selling_point: string | null
  flaws: string | null
  care: string | null
  supplier: string | null
  sales_channel: string | null
}
type Sku = { sku_id: string; product_id: string; size: string; on_hand: number; reorder_point: number; active: boolean; sort: number; low: boolean; cost: number | null }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  active: { label: '판매 중', tone: 'ok' },
  hidden: { label: '숨김', tone: 'caution' },
  archived: { label: '보관', tone: 'muted' },
}

const LEDGER_COLS = 'ledger_no, purchased_on, location, measurements, condition_grade, selling_point, flaws, care, supplier, sales_channel'

async function loadAll() {
  const [p, s, c, sheet] = await Promise.all([
    erp.from('products').select(`id, name, brand, price, color, material, category, status, image_url, garment_type, photo, hanger, mac, major, minor, ${LEDGER_COLS}`).order('sort'),
    erp.from('erp_stock_view').select('sku_id, product_id, size, on_hand, reorder_point, active, sort, low').order('sort'),
    erp.from('sku_costs').select('sku_id, cost'), // manager 이상만 행이 온다
    loadGoogleSheet().catch((): GoogleSheetStatus | null => null), // 직원(staff)은 볼 수 없다
  ])
  const costs = new Map((check(c) ?? []).map((r) => [r.sku_id, r.cost]))
  const skus = (check(s) ?? []).map((r) => ({ ...r, cost: costs.get(r.sku_id!) ?? null }) as Sku)
  return { products: (check(p) ?? []) as unknown as Product[], skus, sheet }
}

function SkuRow({ s, canEdit, busy, onSave }: { s: Sku; canEdit: boolean; busy: boolean; onSave: (v: { reorder: number; active: boolean; cost: number | null }) => void }) {
  const [reorder, setReorder] = useState(String(s.reorder_point))
  const [active, setActive] = useState(s.active)
  const [cost, setCost] = useState(s.cost == null ? '' : String(s.cost))
  const changed = reorder !== String(s.reorder_point) || active !== s.active || cost !== (s.cost == null ? '' : String(s.cost))
  return (
    <tr>
      <td className={`${TD} ${MONO} font-semibold`}>{s.size}</td>
      <td className={`${TD} ${MONO} text-right ${s.on_hand <= 0 ? 'text-critical-text' : ''}`}>{s.on_hand}</td>
      <td className={TD}>
        <input aria-label={`${s.size} 발주점`} type="number" min={0} value={reorder} disabled={!canEdit} onChange={(e) => setReorder(e.target.value)} className={`${INPUT} w-20 ${MONO} text-sm`} />
      </td>
      <td className={TD}>
        <input aria-label={`${s.size} 원가`} type="number" min={0} placeholder="원가" value={cost} disabled={!canEdit} onChange={(e) => setCost(e.target.value)} className={`${INPUT} w-28 ${MONO} text-sm`} />
      </td>
      <td className={TD}>
        <label className="inline-flex h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={active} disabled={!canEdit} onChange={(e) => setActive(e.target.checked)} />
          판매
        </label>
      </td>
      <td className={`${TD} text-right`}>
        {canEdit && (
          <button type="button" disabled={!changed || busy} onClick={() => onSave({ reorder: Number(reorder), active, cost: cost === '' ? null : Number(cost) })} className={BTN_LINE}>
            {busy ? '저장 중…' : '저장'}
          </button>
        )}
      </td>
    </tr>
  )
}

/** 시트 원장 칸 (시트에서만 고친다) */
const LEDGER_FIELDS: [keyof Product, string][] = [
  ['ledger_no', 'No.'],
  ['purchased_on', '매입일자'],
  ['location', '보관위치'],
  ['condition_grade', '상태등급'],
  ['measurements', '실측'],
  ['selling_point', '셀링포인트'],
  ['flaws', '하자'],
  ['care', 'Care'],
  ['supplier', '매입처'],
  ['sales_channel', '판매채널'],
]

/** 목록·상세 썸네일: ERP에서 편집한 누끼 사진이 있으면 그것, 없으면 상품 사진 */
const thumbOf = (p: Product) => photoUrl(p.photo?.front) ?? p.image_url

function Detail({ p, skus, canEdit, canEditTag, canPhoto, busy, run, onDeleted }: { p: Product; skus: Sku[]; canEdit: boolean; canEditTag: boolean; canPhoto: boolean; busy: string | null; run: (key: string, fn: () => Promise<unknown>) => Promise<boolean>; onDeleted: (notice: string) => void }) {
  const [form, setForm] = useState(p)
  const [size, setSize] = useState('')
  const beacons = useBeacons(canEditTag)
  const [tagNote, setTagNote] = useState<string | null>(null)
  useEffect(() => setForm(p), [p])
  const set = (k: keyof Product) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  const save = (e: FormEvent) => {
    e.preventDefault()
    run(`save:${p.id}`, async () =>
      check(
        await erp.rpc('erp_save_product', {
          p: { id: p.id, name: form.name, brand: form.brand, price: Number(form.price), color: form.color, material: form.material, category: form.category, status: form.status },
        }),
      ),
    )
  }

  return (
    <aside aria-label="선택한 상품" className="flex min-w-0 flex-[2_1_380px] flex-col border border-ink bg-surface">
      <div className="flex gap-4 border-b border-ink p-5">
        {thumbOf(p) ? <img src={thumbOf(p)!} alt="" className="h-32 w-24 shrink-0 bg-soft object-contain" /> : <div className="h-32 w-24 shrink-0 bg-soft" />}
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-sub">{p.brand}</span>
          <span className="text-xl font-extrabold tracking-[-0.02em]">{p.name}</span>
          <span className={`${MONO} text-xs text-sub`}>
            {p.id} · {p.hanger}
          </span>
          <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
        </div>
      </div>

      <form onSubmit={save} className="grid grid-cols-1 gap-3 border-b border-ink p-5 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
        <h2 className="m-0 text-[17px] font-extrabold sm:col-span-2">정보</h2>
        {(
          [
            ['name', '이름'],
            ['brand', '브랜드'],
            ['price', '판매가'],
            ['color', '색'],
            ['material', '소재'],
            ['category', '분류'],
          ] as const
        ).map(([k, label]) => (
          <div key={k} className="flex flex-col gap-1">
            <label htmlFor={`f-${k}`} className="text-xs font-medium text-sub">
              {label}
            </label>
            <input id={`f-${k}`} type={k === 'price' ? 'number' : 'text'} value={form[k] ?? ''} disabled={!canEdit} onChange={set(k)} className={`${INPUT} w-full min-w-0 ${k === 'price' ? MONO : ''}`} />
          </div>
        ))}
        <div className="flex flex-col gap-1">
          <label htmlFor="f-status" className="text-xs font-medium text-sub">
            판매 상태
          </label>
          <select id="f-status" value={form.status} disabled={!canEdit} onChange={set('status')} className={`${INPUT} w-full min-w-0`}>
            <option value="active">판매 중 (손님에게 보임)</option>
            <option value="hidden">숨김</option>
            <option value="archived">보관</option>
          </select>
        </div>
        {canEdit && (
          <div className="flex justify-end sm:col-span-2">
            <button type="submit" disabled={busy === `save:${p.id}`} className={BTN_PRIMARY}>
              {busy === `save:${p.id}` ? '저장 중…' : '정보 저장'}
            </button>
          </div>
        )}
      </form>

      {LEDGER_FIELDS.some(([k]) => p[k] != null && p[k] !== '') && (
        <div className="flex flex-col gap-3 border-b border-ink p-5">
          <h2 className="m-0 text-[17px] font-extrabold">원장</h2>
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-sm">
            {LEDGER_FIELDS.filter(([k]) => p[k] != null && p[k] !== '').map(([k, label]) => (
              <div key={k} className="contents">
                <dt className="text-xs text-sub">{label}</dt>
                <dd className={`m-0 normal-case ${k === 'ledger_no' || k === 'purchased_on' ? MONO : ''}`}>{String(p[k])}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="flex flex-col gap-3 border-b border-ink p-5">
        <h2 className="m-0 text-[17px] font-extrabold">사이즈 · 재고</h2>
        <TableBox>
          <table className={`${TABLE} min-w-[460px]`}>
            <thead>
              <tr>
                <th scope="col" className={TH}>사이즈</th>
                <th scope="col" className={`${TH} text-right`}>재고</th>
                <th scope="col" className={TH}>발주점</th>
                <th scope="col" className={TH}>원가</th>
                <th scope="col" className={TH}>판매</th>
                <th scope="col" className={TH}><span className="sr-only">저장</span></th>
              </tr>
            </thead>
            <tbody>
              {skus.map((s) => (
                <SkuRow
                  key={s.sku_id}
                  s={s}
                  canEdit={canEdit}
                  busy={busy === `sku:${s.sku_id}`}
                  onSave={(v) =>
                    run(`sku:${s.sku_id}`, async () =>
                      check(await erp.rpc('erp_save_sku', { p_product: p.id, p_size: s.size, p_cost: v.cost ?? undefined, p_reorder_point: v.reorder, p_active: v.active })),
                    )
                  }
                />
              ))}
            </tbody>
          </table>
        </TableBox>
        {skus.length === 0 && <p className="m-0 text-sm text-sub">사이즈가 없어요. 사이즈를 추가해야 재고를 관리할 수 있어요.</p>}
        <p className="m-0 text-xs text-sub">
          {canEditTag && !canEdit ? '사이즈·재고·원가는 구글시트에서 고쳐요.' : '재고 수량은 재고 메뉴에서 입고·실사로 바꿔요.'} 원가는 매니저 이상만 보여요.
        </p>
        {canEdit && (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (size.trim() && (await run(`addsku:${p.id}`, async () => check(await erp.rpc('erp_save_sku', { p_product: p.id, p_size: size.trim() }))))) setSize('')
            }}
            className="flex items-center gap-2"
          >
            <label htmlFor="new-size" className="text-xs text-sub">
              새 사이즈
            </label>
            <input id="new-size" value={size} maxLength={10} onChange={(e) => setSize(e.target.value)} placeholder="예: XXL" className={`${INPUT} w-24 ${MONO}`} />
            <button type="submit" className={BTN_QUIET} disabled={busy === `addsku:${p.id}`}>
              추가
            </button>
          </form>
        )}
      </div>

      <div className="flex flex-col gap-3 border-b border-ink p-5">
        <h2 className="m-0 text-[17px] font-extrabold">사진</h2>
        <p className="m-0 text-sm text-sub">
          {p.photo?.front ? '누끼·쇠 옷걸이 편집됨' : '아직 편집 안 됨 (상품 사진을 그대로 행거에 걸어요)'} · {p.garment_type === 'bottom' ? '하의' : '상의·원피스'}
        </p>
        {canPhoto && (
          <a href={`/photo.html?product=${encodeURIComponent(p.id)}`} className={`${BTN_QUIET} self-start no-underline`}>
            {p.photo?.front ? '사진 고치기' : '사진 편집'}
          </a>
        )}
      </div>

      <div className="flex flex-col gap-3 p-5">
        <h2 className="m-0 text-[17px] font-extrabold">비콘</h2>
        {p.mac ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm" title={formatMac(p.mac)}>비콘이 붙어 있어요.</span>
            {canEditTag && (
              <button type="button" onClick={() => { setTagNote(null); void run(`tag:${p.id}`, async () => check(await erp.rpc('erp_link_tag', { p_product: p.id, p_mac: null as unknown as string }))) }} className={BTN_TEXT}>
                떼기
              </button>
            )}
          </div>
        ) : (
          <p className="m-0 text-sm text-sub">붙은 비콘이 없어요.</p>
        )}
        {tagNote && <p role="status" className="m-0 text-sm text-ok-text">{tagNote}</p>}
        {canEditTag && (
          <BeaconPicker
            productId={p.id}
            beacons={beacons}
            busy={busy === `tag:${p.id}`}
            onAttach={async (mac, move, n) => {
              if (await run(`tag:${p.id}`, async () => check(await erp.rpc('erp_assign_tag', { p_product: p.id, p_mac: mac, p_move: move })))) setTagNote(`비콘 ${n}을(를) 붙였어요.`)
            }}
          />
        )}
      </div>

      {canEdit && (
        <div className="flex items-center justify-between gap-3 border-t border-ink p-5">
          <span className="text-xs text-sub">주문 기록이 없으면 완전히 지우고, 있으면 보관해요.</span>
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              if (!window.confirm(deleteQuestion(p.name))) return
              let mode: 'deleted' | 'archived' = 'deleted'
              const ok = await run(`delete:${p.id}`, async () => {
                const r = check(await erp.rpc('erp_delete_product', { p_product: p.id })) as { mode: 'deleted' | 'archived' }
                mode = r.mode
              })
              if (ok) onDeleted(deleteNotice(mode, p.name))
            }}
            className={`${BTN_LINE} border-critical-text text-critical-text`}
          >
            삭제
          </button>
        </div>
      )}
    </aside>
  )
}

export default function Products() {
  const me = useMe()
  const canEdit = roleAtLeast(me.role, 'manager')
  const [tab, setTab] = useState<'all' | Status>('all')
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const { data, error, setError, reload } = useLoad(loadAll, [], 10_000) // 시트에서 고친 값이 10초 안에 보이게
  const { busy, run } = useAction(reload, setError)

  const linked = sheetLinked(data?.sheet ?? null)
  const sheetUrl = data?.sheet?.connected ? data.sheet.url : null
  const products = data?.products ?? []
  const count = (s: Status) => products.filter((p) => p.status === s).length
  const list = products.filter((p) => (tab === 'all' || p.status === tab) && `${p.name} ${p.brand} ${p.id}`.toLowerCase().includes(q.trim().toLowerCase()))
  const current = products.find((p) => p.id === (selected ?? list[0]?.id))
  const skusOf = (id: string) => (data?.skus ?? []).filter((s) => s.product_id === id)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    let createdId: string | null = null
    const ok = await run('create', async () => {
      const p = check(await erp.rpc('erp_save_product', { p: { name: newName, price: Number(newPrice) } })) as unknown as Product
      createdId = p.id
    })
    if (ok && createdId) {
      setCreating(false)
      setNewName('')
      setNewPrice('')
      setTab('all')
      setSelected(createdId)
    }
  }

  return (
    <>
      <PageHeader
        title="상품"
        sub={
          linked
            ? `${products.length}개 · 구글시트와 연결돼 있어요. 여기서 고쳐도, 시트에서 고쳐도 10초 안에 서로 맞춰져요.`
            : `${products.length}개 · 새 상품은 '숨김'으로 만들어지고, 판매 중으로 바꾸면 손님에게 보여요.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {linked && sheetUrl && (
              <a href={sheetUrl} target="_blank" rel="noreferrer" className={`${BTN_QUIET} inline-flex items-center`}>
                시트 열기 ↗
              </a>
            )}
            {canEdit && (
              <button type="button" onClick={() => setCreating((v) => !v)} className={BTN_PRIMARY}>
                상품 등록
              </button>
            )}
          </div>
        }
      />
      <ErrorBox message={error} />
      {notice && <p role="status" className="m-0 text-sm text-ok-text">{notice}</p>}
      {creating && (
        <form onSubmit={create} className="flex flex-wrap items-end gap-3 border border-ink bg-surface p-5">
          <div className="flex flex-col gap-1">
            <label htmlFor="c-name" className="text-xs font-medium text-sub">
              이름
            </label>
            <input id="c-name" required value={newName} onChange={(e) => setNewName(e.target.value)} className={`${INPUT} w-64`} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="c-price" className="text-xs font-medium text-sub">
              판매가
            </label>
            <input id="c-price" required type="number" min={0} value={newPrice} onChange={(e) => setNewPrice(e.target.value)} className={`${INPUT} w-36 ${MONO}`} />
          </div>
          <button type="submit" disabled={busy === 'create'} className={BTN_PRIMARY}>
            {busy === 'create' ? '만드는 중…' : '만들기'}
          </button>
          <button type="button" onClick={() => setCreating(false)} className={BTN_TEXT}>
            닫기
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Tabs
          label="판매 상태"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'all', label: `전체 ${products.length}` },
            { value: 'active', label: `판매 중 ${count('active')}` },
            { value: 'hidden', label: `숨김 ${count('hidden')}` },
            { value: 'archived', label: `보관 ${count('archived')}` },
          ]}
        />
        <div className="flex items-center gap-2">
          <label htmlFor="p-q" className="text-xs text-sub">
            검색
          </label>
          <input id="p-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 브랜드, ID" className={`${INPUT} w-56`} />
        </div>
      </div>

      {!data && !error && <Loading />}
      {data && (
        <div className="flex flex-wrap items-start gap-6">
          <Panel className="min-w-0 flex-[3_1_520px]">
            {list.length === 0 && <Empty>조건에 맞는 상품이 없어요.</Empty>}
            {list.length > 0 && (
              <TableBox>
                <table className={`${TABLE} min-w-[620px]`}>
                  <thead>
                    <tr>
                      <th scope="col" className={TH}>상품</th>
                      <th scope="col" className={TH}>비콘</th>
                      <th scope="col" className={TH}>사이즈별 재고</th>
                      <th scope="col" className={`${TH} text-right`}>판매가</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => {
                      const sel = p.id === current?.id
                      const skus = skusOf(p.id)
                      return (
                        <tr key={p.id} className={sel ? 'bg-soft outline-2 -outline-offset-2 outline-ink' : ''}>
                          <td className={TD}>
                            <button type="button" onClick={() => setSelected(p.id)} className="flex items-center gap-3 text-left" aria-pressed={sel}>
                              {thumbOf(p) ? <img src={thumbOf(p)!} alt="" className="h-14 w-[42px] shrink-0 bg-soft object-contain" /> : <span className="h-14 w-[42px] shrink-0 bg-soft" />}
                              <span className="flex min-w-0 flex-col">
                                <span className="font-semibold">{p.name}</span>
                                <span className="text-xs text-sub">{p.brand}</span>
                                <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                              </span>
                            </button>
                          </td>
                          <td className={`${TD} text-xs`}>{p.mac ? '있음' : <span className="text-sub">없음</span>}</td>
                          <td className={TD}>
                            <div className={`flex flex-wrap gap-1 ${MONO} text-[13px]`}>
                              {skus.map((s) => (
                                <span key={s.sku_id} className={`border border-ink px-1.5 ${s.on_hand <= 0 ? 'font-semibold text-critical-text' : ''} ${s.active ? '' : 'line-through opacity-50'}`}>
                                  {s.size} {s.on_hand}
                                </span>
                              ))}
                              {skus.length === 0 && <span className="text-sub">—</span>}
                            </div>
                          </td>
                          <td className={`${TD} ${MONO} text-right`}>{formatWon(p.price)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </TableBox>
            )}
          </Panel>
          {current && <Detail key={current.id} p={current} skus={skusOf(current.id)} canEdit={canEdit} canEditTag={canEdit} canPhoto={canEditPhoto(me)} busy={busy} run={run} onDeleted={(msg) => { setNotice(msg); setSelected(null) }} />}
        </div>
      )}
      {!canEdit && <p className="m-0 text-xs text-sub">상품 정보 수정은 매니저 이상만 할 수 있어요.</p>}
    </>
  )
}
