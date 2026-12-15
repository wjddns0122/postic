import { Wordmark } from '../ui'

// 구글 동의 화면에 거는 개인정보처리방침. 로그인 없이 보이고, 손님용 실시간 조회는 돌리지 않는다
const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: '처리하는 정보',
    body: [
      '구글 계정 이메일 주소, EGONHAUS가 만든 구글시트 파일 하나에 대한 접근 권한(drive.file).',
      '다른 드라이브 파일은 보거나 바꾸지 않습니다.',
    ],
  },
  { title: '쓰는 곳', body: ['매장 재고와 판매 내역을 그 시트에 기록하는 데만 씁니다.'] },
  {
    title: '보관과 삭제',
    body: [
      '연결 정보(접근 토큰)는 암호화해 보관하고, 연결을 끊으면 바로 삭제합니다.',
      '시트 파일은 사용자 드라이브에 남습니다.',
    ],
  },
  {
    title: '연결 끊기',
    body: ['ERP 설정 → 구글시트 → 연결 끊기, 또는 구글 계정 → 보안 → 서드 파티 앱에서 EGONHAUS 권한 삭제.'],
  },
]

const OPERATOR: [string, string][] = [
  ['상호', 'EGONHAUS'],
  ['대표자', '황민욱 외 1명'],
  ['사업자등록번호', '667-36-01723'],
  ['이메일', 'egonhaus0412@gmail.com'],
]

export default function Privacy() {
  return (
    <main className="min-h-dvh bg-bg px-5 py-8 font-sans text-ink md:px-10 md:py-12">
      <div className="mx-auto flex max-w-[720px] flex-col gap-8">
        <a href="/" className="self-start" aria-label="EGONHAUS 홈">
          <Wordmark />
        </a>
        <h1 className="t-title m-0">개인정보처리방침</h1>
        {SECTIONS.map((s) => (
          <section key={s.title} className="flex flex-col gap-2 border-t border-ink pt-4">
            <h2 className="t-section m-0">{s.title}</h2>
            {s.body.map((line) => (
              <p key={line} className="t-body m-0">
                {line}
              </p>
            ))}
          </section>
        ))}
        <section className="flex flex-col gap-2 border-t border-ink pt-4">
          <h2 className="t-section m-0">운영자</h2>
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
            {OPERATOR.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="t-meta text-sub">{k}</dt>
                <dd className={`t-body m-0 ${k === '사업자등록번호' ? 'font-display' : ''}`}>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <p className="t-meta m-0 border-t border-ink pt-4 text-sub">시행일 2026-12-15</p>
      </div>
    </main>
  )
}
