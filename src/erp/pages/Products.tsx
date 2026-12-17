import { useEffect, useState, type FormEvent } from 'react'
import { erp } from '../client'
import { check, loadGoogleSheet } from '../api'
import { BeaconPicker, useBeacons } from '../beacons'
import { canEditPhoto, deleteNotice, deleteQuestion, formatMac, formatWon, HANGER_IDS, photoUrl, roleAtLeast, sheetLinked, type GoogleSheetStatus } from '../model'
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
  photo: { front?: string; full?: string; cut?: string } | null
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

/** 상품 입력칸: 구글시트 원장과 같은 칸을 ERP 등록·수정에서 모두 다룬다 (사이즈·재고·매입가는 사이즈 칸에서) */
type FieldKind = 'text' | 'number' | 'date' | 'long' | 'status' | 'hanger' | 'url'
type FieldGroup = '기본' | '원장' | '사진'
const PRODUCT_FIELDS: { key: keyof Product; label: string; kind: FieldKind; group: FieldGroup; required?: boolean }[] = [
  { key: 'name', label: '상품명', kind: 'text', group: '기본', required: true },
  { key: 'brand', label: '브랜드', kind: 'text', group: '기본' },
  { key: 'category', label: '카테고리', kind: 'text', group: '기본' },
  { key: 'color', label: '컬러', kind: 'text', group: '기본' },
  { key: 'material', label: '소재', kind: 'text', group: '기본' },
  { key: 'price', label: '판매가', kind: 'number', group: '기본', required: true },
  { key: 'status', label: '판매상태', kind: 'status', group: '기본' },
  { key: 'hanger', label: '행거', kind: 'hanger', group: '기본' },
  { key: 'ledger_no', label: 'No.', kind: 'number', group: '원장' },
  { key: 'purchased_on', label: '매입일자', kind: 'date', group: '원장' },
  { key: 'location', label: '보관위치', kind: 'text', group: '원장' },
  { key: 'condition_grade', label: '상태등급', kind: 'text', group: '원장' },
  { key: 'measurements', label: '실측', kind: 'long', group: '원장' },
  { key: 'selling_point', label: '셀링포인트', kind: 'long', group: '원장' },
  { key: 'flaws', label: '하자', kind: 'long', group: '원장' },
  { key: 'care', label: 'Care', kind: 'text', group: '원장' },
  { key: 'supplier', label: '매입처', kind: 'text', group: '원장' },
  { key: 'sales_channel', label: '판매채널', kind: 'text', group: '원장' },
  { key: 'image_url', label: '상품 사진 주소 (사진 편집을 안 했을 때 쓰는 사진)', kind: 'url', group: '사진' },
]
type FormValues = Record<string, string>
const toForm = (p: Partial<Product>): FormValues => Object.fromEntries(PRODUCT_FIELDS.map((f) => [f.key, p[f.key] == null ? '' : String(p[f.key])]))
/** 저장할 값: 빈칸은 ''(지우기), 판매가는 숫자 */
const toPayload = (v: FormValues) => Object.fromEntries(PRODUCT_FIELDS.map((f) => [f.key, f.key === 'price' ? Number((v.price ?? '').trim() || 0) : (v[f.key] ?? '').trim()]))

function ProductFields({ v, onChange, disabled, idp }: { v: FormValues; onChange: (k: string, value: string) => void; disabled: boolean; idp: string }) {
  return (
    <>
      {(['기본', '원장', '사진'] as const).map((g) => (
        <div key={g} role="group" aria-label={g} className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
          <h3 className="m-0 text-[13px] font-bold sm:col-span-2">{g === '원장' ? '원장 (시트와 같은 칸)' : g}</h3>
          {PRODUCT_FIELDS.filter((f) => f.group === g).map((f) => {
            const id = `${idp}-${f.key}`, val = v[f.key] ?? '', change = (e: { target: { value: string } }) => onChange(f.key, e.target.value)
            const cls = `${INPUT} w-full min-w-0 ${f.kind === 'number' || f.kind === 'date' ? MONO : ''}`
            return (
              <div key={f.key} className={`flex flex-col gap-1 ${f.kind === 'long' || f.kind === 'url' ? 'sm:col-span-2' : ''}`}>
                <label htmlFor={id} className="text-xs font-medium text-sub">
                  {f.label}
                  {f.required ? ' *' : ''}
                </label>
                {f.kind === 'status' ? (
                  <select id={id} value={val} disabled={disabled} onChange={change} className={cls}>
                    <option value="active">판매 중 (손님에게 보임)</option>
                    <option value="hidden">숨김</option>
                    <option value="archived">보관</option>
                  </select>
                ) : f.kind === 'hanger' ? (
                  <select id={id} value={val} disabled={disabled} onChange={change} className={cls}>
                    {[...new Set([...HANGER_IDS, ...(val ? [val] : [])])].map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                ) : f.kind === 'long' ? (
                  <textarea id={id} rows={2} value={val} disabled={disabled} onChange={change} className={`${cls} h-auto py-2`} />
                ) : (
                  <input id={id} type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : f.kind === 'url' ? 'url' : 'text'} min={f.kind === 'number' ? 0 : undefined}
                    required={f.required} value={val} disabled={disabled} onChange={change} className={cls} />
                )}
              </div>
            )
          })}
        </div>
      ))}
    </>
  )
}

/** 목록·상세 썸네일: ERP에서 편집한 누끼 사진이 있으면 그것, 없으면 상품 사진 */
const thumbOf = (p: Product) => photoUrl(p.photo?.full ?? p.photo?.cut) ?? p.image_url   // 3D용 앞판(목 구멍)은 쓰지 않는다

function Detail({ p, skus, canEdit, canEditTag, canPhoto, busy, run, onDeleted }: { p: Product; skus: Sku[]; canEdit: boolean; canEditTag: boolean; canPhoto: boolean; busy: string | null; run: (key: string, fn: () => Promise<unknown>) => Promise<boolean>; onDeleted: (notice: string) => void }) {
  const [form, setForm] = useState(() => toForm(p))
  const [size, setSize] = useState('')
  const beacons = useBeacons(canEditTag)
  const [tagNote, setTagNote] = useState<string | null>(null)
  useEffect(() => setForm(toForm(p)), [p])

  const save = (e: FormEvent) => {
    e.preventDefault()
    run(`save:${p.id}`, async () =>
      check(
        await erp.rpc('erp_save_product', {
          p: { id: p.id, ...toPayload(form) },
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
        <ProductFields v={form} onChange={(k, value) => setForm((f) => ({ ...f, [k]: value }))} disabled={!canEdit} idp="f" />
        {canEdit && (
          <div className="flex justify-end sm:col-span-2">
            <button type="submit" disabled={busy === `save:${p.id}`} className={BTN_PRIMARY}>
              {busy === `save:${p.id}` ? '저장 중…' : '정보 저장'}
            </button>
          </div>
        )}
      </form>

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
  const blank = () => toForm({ status: 'active', hanger: 'HG-01' })
  const [newForm, setNewForm] = useState<FormValues>(blank)
  const [newSize, setNewSize] = useState('FREE')
  const [newQty, setNewQty] = useState('1')
  const [newCost, setNewCost] = useState('')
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
      const p = check(await erp.rpc('erp_save_product', { p: toPayload(newForm) })) as unknown as Product
      createdId = p.id
      if (newSize.trim()) {   // 표기사이즈 + 재고 + 매입가: 시트의 표기사이즈·재고·매입가 칸과 같다
        const sku = check(await erp.rpc('erp_save_sku', { p_product: p.id, p_size: newSize.trim(), p_cost: newCost.trim() ? Number(newCost) : undefined })) as unknown as { id: string }
        const qty = Number(newQty)
        if (qty > 0) check(await erp.rpc('erp_receive_stock', { p_sku: sku.id, p_qty: qty, p_note: '상품 등록' }))
      }
    })
    if (ok && createdId) {
      setCreating(false)
      setNewForm(blank())
      setNewSize('FREE')
      setNewQty('1')
      setNewCost('')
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
            : `${products.length}개 · 판매상태가 '판매 중'인 옷만 손님에게 보여요.`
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
        <form onSubmit={create} className="grid grid-cols-1 gap-4 border border-ink bg-surface p-5 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
          <h2 className="m-0 text-[17px] font-extrabold sm:col-span-2">상품 등록</h2>
          <ProductFields v={newForm} onChange={(k, value) => setNewForm((f) => ({ ...f, [k]: value }))} disabled={false} idp="c" />
          <div role="group" aria-label="사이즈·재고" className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
            <h3 className="m-0 text-[13px] font-bold sm:col-span-3">사이즈 · 재고 · 매입가</h3>
            <div className="flex flex-col gap-1">
              <label htmlFor="c-size" className="text-xs font-medium text-sub">표기사이즈</label>
              <input id="c-size" value={newSize} maxLength={10} onChange={(e) => setNewSize(e.target.value)} className={`${INPUT} ${MONO}`} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="c-qty" className="text-xs font-medium text-sub">재고 (벌)</label>
              <input id="c-qty" type="number" min={0} value={newQty} onChange={(e) => setNewQty(e.target.value)} className={`${INPUT} ${MONO}`} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="c-cost" className="text-xs font-medium text-sub">매입가 (원)</label>
              <input id="c-cost" type="number" min={0} value={newCost} onChange={(e) => setNewCost(e.target.value)} className={`${INPUT} ${MONO}`} />
            </div>
            <p className="m-0 text-xs text-sub sm:col-span-3">재고가 0이면 손님 화면에 &lsquo;판매 완료&rsquo;로 보여요. 사이즈를 더 넣으려면 만든 뒤 상품의 사이즈 칸에서 추가해요.</p>
          </div>
          <div className="flex items-center justify-end gap-3 sm:col-span-2">
            <button type="button" onClick={() => setCreating(false)} className={BTN_TEXT}>
              닫기
            </button>
            <button type="submit" disabled={busy === 'create'} className={BTN_PRIMARY}>
              {busy === 'create' ? '만드는 중…' : '만들기'}
            </button>
          </div>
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
