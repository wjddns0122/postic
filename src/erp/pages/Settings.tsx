import { useEffect, useState, type FormEvent } from 'react'
import { erp } from '../client'
import { check, disconnectGoogle, loadGoogleSheet, startGoogleConnect } from '../api'
import { googleReturnMessage, googleSheetView } from '../model'
import { Badge, BTN_LINE, BTN_PRIMARY, BTN_TEXT, ErrorBox, INPUT, Loading, MONO, PageHeader, Panel, RequireRole, useAction, useLoad, useMe, type Tone } from '../ui'

function Body() {
  const { data, error, setError, reload } = useLoad(async () => check(await erp.from('settings').select('rssi_threshold, online_seconds, block_oversell').eq('id', 1).single()), [])
  const { busy, run } = useAction(reload, setError)
  const [rssi, setRssi] = useState('')
  const [online, setOnline] = useState('')
  const [block, setBlock] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!data) return
    setRssi(String(data.rssi_threshold))
    setOnline(String(data.online_seconds))
    setBlock(data.block_oversell)
  }, [data])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    const ok = await run('save', async () =>
      check(await erp.rpc('erp_update_settings', { p_rssi: Number(rssi), p_online: Number(online), p_block_oversell: block })),
    )
    setSaved(ok)
  }

  if (!data) return error ? <ErrorBox message={error} /> : <Loading />

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <ErrorBox message={error} />
      <Panel title="태그 인식">
        <div className="grid gap-6 px-6 pb-6 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="rssi" className="text-xs font-medium text-sub">
              신호 기준 (dBm, -100 ~ -30)
            </label>
            <input id="rssi" type="number" min={-100} max={-30} required value={rssi} onChange={(e) => setRssi(e.target.value)} className={`${INPUT} ${MONO}`} />
            <p className="m-0 text-xs text-sub">이보다 약한 신호는 "행거에 없음"으로 봐요. 높일수록(-60 등) 게이트 가까이 있어야 인식돼요.</p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="online" className="text-xs font-medium text-sub">
              인식 유지 시간 (초, 2 ~ 60)
            </label>
            <input id="online" type="number" min={2} max={60} required value={online} onChange={(e) => setOnline(e.target.value)} className={`${INPUT} ${MONO}`} />
            <p className="m-0 text-xs text-sub">마지막 수신 후 이 시간이 지나면 "감지 안 됨"으로 바뀌어요.</p>
          </div>
        </div>
      </Panel>
      <Panel title="판매">
        <label className="flex items-start gap-3 px-6 pb-6">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="mt-1.5" />
          <span className="flex flex-col gap-1">
            <span className="font-semibold">재고 0인 사이즈는 구매 막기</span>
            <span className="text-xs text-sub">
              켜면 품절 사이즈의 구매 주문이 막혀요. 지금 손님 화면은 이 안내 문구를 모르니, 손님 화면을 고친 뒤에 켜는 걸 권해요. 꺼져 있으면 재고가 음수가 될 수 있어요.
            </span>
          </span>
        </label>
      </Panel>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy === 'save'} className={BTN_PRIMARY}>
          {busy === 'save' ? '저장 중…' : '저장'}
        </button>
        {saved && <span role="status" className="text-sm text-sub">저장했어요. 손님 화면과 게이트 판단에 바로 반영돼요.</span>}
      </div>
    </form>
  )
}

const GOOGLE_TONE: Record<'ok' | 'warn' | 'bad' | 'idle', Tone> = { ok: 'ok', warn: 'caution', bad: 'critical', idle: 'muted' }
const GOOGLE_BADGE = { ok: '연결됨', warn: '확인 필요', bad: '끊김', idle: '연결 안 됨' }

/** 구글시트 연결: 대표만 연결·끊기, 매니저는 상태만 본다 */
function GooglePanel() {
  const me = useMe()
  const { data, error, setError, reload } = useLoad(loadGoogleSheet, [], 30_000)
  const { busy, run } = useAction(reload, setError)
  const [notice] = useState(() => googleReturnMessage(new URLSearchParams(window.location.search)))
  const [confirming, setConfirming] = useState(false)

  // 구글에서 돌아온 결과(?google=…)는 한 번만 보여 주고 주소에서 지운다
  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('google')) return
    for (const k of ['google', 'sheet', 'reason']) url.searchParams.delete(k)
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  if (!data) {
    return <Panel title="구글시트">{error ? <div className="px-6 pb-6"><ErrorBox message={error} /></div> : <div className="px-6 pb-6"><Loading /></div>}</Panel>
  }
  const v = googleSheetView(data, me.role, new Date())

  return (
    <Panel title={v.title} meta={<Badge tone={GOOGLE_TONE[v.tone]}>{GOOGLE_BADGE[v.tone]}</Badge>}>
      <div className="flex flex-col gap-3 px-6 pb-6">
        {notice && (
          <p role="status" className={`m-0 text-sm ${notice.tone === 'ok' ? 'text-ok-text' : 'text-critical-text'}`}>
            {notice.text}
          </p>
        )}
        <ErrorBox message={error} />
        <div className="flex flex-col gap-1 normal-case">
          {v.lines.map((line) => (
            <p key={line} className="m-0 text-sm text-sub">
              {line}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.connected && (
            <a href={data.url} target="_blank" rel="noreferrer" className={`${BTN_LINE} inline-flex items-center`}>
              시트 열기 ↗
            </a>
          )}
          {v.action && (
            <button type="button" disabled={busy !== null} onClick={() => run('connect', startGoogleConnect)} className={BTN_PRIMARY}>
              {busy === 'connect' ? '구글로 이동 중…' : v.action === 'connect' ? '구글 계정으로 연결' : '다시 연결'}
            </button>
          )}
          {v.canDisconnect &&
            (confirming ? (
              <>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run('disconnect', async () => { await disconnectGoogle(); setConfirming(false) })}
                  className={BTN_PRIMARY}
                >
                  {busy === 'disconnect' ? '끊는 중…' : '정말 끊기'}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={BTN_TEXT}>
                  취소
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className={BTN_LINE}>
                연결 끊기
              </button>
            ))}
        </div>
        {confirming && <p className="m-0 text-xs text-sub">끊으면 시트는 드라이브에 남고 더 이상 갱신되지 않아요.</p>}
        {v.ownerOnlyNote && <p className="m-0 text-xs text-sub">연결과 끊기는 대표만 할 수 있어요.</p>}
      </div>
    </Panel>
  )
}

export default function Settings() {
  return (
    <>
      <PageHeader title="설정" sub="매장 전체에 바로 적용돼요. 변경은 작업 기록에 남아요." />
      <RequireRole min="manager">
        <div className="flex flex-col gap-6">
          <Body />
          <GooglePanel />
        </div>
      </RequireRole>
    </>
  )
}
