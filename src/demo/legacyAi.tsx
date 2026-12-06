/* Figma "⭐ Projects (확인용)" ai-analysis — 분석 화면 4단계와 AI 패널(오버레이) */
import { useEffect, useState, type FormEvent } from 'react'
import { Slot } from '../components/Slot'
import { won } from '../shared/lib/format'
import { type ChangeRequest, type Project } from '../shared/types/domain'

export type AiStep = 'ready' | 'analyzing' | 'result' | 'impact'
const sampleText = '구매한 고객이 상품에 별점과 텍스트 리뷰를 남길 수 있도록 추가해 주세요.\n관리자가 부적절한 리뷰를 숨길 수 있으면 좋겠어요.\n기존 상품 상세 화면과 같은 스타일로 맞춰 주세요.'

function Composer({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => { event.preventDefault(); if (text.trim()) { onSend(text.trim()); setText('') } }
  return <form className="wv-composer" onSubmit={submit}>
    <textarea aria-label="AI에게 요청" placeholder="[AI명]에게 질문하거나 작업을 요청하세요" value={text} rows={1} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event) }} />
    <div><button type="button" className="wv-composer-attach" aria-label="파일 첨부"><Slot size={14} /></button><button type="submit" className="wv-composer-send"><Slot size={14} />요청</button></div>
  </form>
}

function Greeting({ name }: { name: string }) {
  return <div className="wv-greeting"><h2>반가워요, {name}</h2><small>설명</small></div>
}

function Messages({ messages }: { messages: string[] }) {
  if (!messages.length) return null
  return <ul className="wv-messages" aria-live="polite">{messages.map((message, index) => <li key={index}>{message}</li>)}</ul>
}

/* ───────── 분석 화면 ───────── */
export function AiAnalysis({ project, request, userName, initialStep = 'ready', onChangeBaseline }: { project: Project; request: ChangeRequest; userName: string; initialStep?: AiStep; onChangeBaseline: () => void }) {
  const [step, setStep] = useState<AiStep>(initialStep)
  const [progress, setProgress] = useState(0)
  const [messages, setMessages] = useState<string[]>([])
  const [decision, setDecision] = useState<'저장' | '보류' | null>(null)
  useEffect(() => {
    if (step !== 'analyzing') return
    setProgress(0)
    const timers = [1, 2, 3].map((value) => window.setTimeout(() => setProgress(value), value * 900))
    const done = window.setTimeout(() => setStep('result'), 3600)
    return () => { timers.forEach(window.clearTimeout); window.clearTimeout(done) }
  }, [step])
  const send = (text: string) => setMessages((current) => [...current, text])
  const docsLabel = project.docs.filter((doc) => doc.role === '기준 적용').map((doc) => `${doc.type} ${doc.version.toLowerCase()}`).join(', ') || '계약서 v1.0, 기능명세서 v1.0'

  return <main className="wv-ai-page">
    <div className="wv-ai-crumb"><strong>{project.name}</strong><span>기준선 v{project.baselineNo}.0</span></div>
    {step === 'impact' ? <ImpactView /> : <div className="wv-ai-layout">
      <div className="wv-ai-content">
        {step === 'result' ? <ResultView request={request} decision={decision} onDecision={setDecision} /> : <RequestView request={request} />}
      </div>
      <aside className={`wv-ai-panel${step === 'ready' ? ' with-history' : ''}`} aria-label="AI 도우미">
        {step === 'ready' && <nav className="wv-history" aria-label="기록">
          <ul>{Array.from({ length: 11 }, (_, index) => index === 1
            ? <li key={index} className="current"><strong>10. 29 요청 원문 분석</strong><small>총 N개의 항목, 영향 산정</small></li>
            : <li key={index}><strong>기록</strong><small>설명</small></li>)}</ul>
          <label className="wv-check"><input type="checkbox" />보관함</label>
        </nav>}
        <div className="wv-ai-panel-main">
          <Greeting name={userName} />
          <div className="wv-ai-center">
            <span className="wv-orb" aria-hidden="true" />
            {step === 'ready' && <><strong>기준선 v1을 기준으로 요청을 분석할까요?</strong><small>{docsLabel}</small><div className="wv-ai-buttons"><button type="button" className="wv-gray" onClick={onChangeBaseline}>기준선 변경</button><button type="button" className="wv-black" onClick={() => setStep('analyzing')}>분석</button></div></>}
            {step === 'analyzing' && <><strong>원문에서 근거를 찾고 있어요</strong><small>이 화면을 나가도 분석은 계속 진행 돼요.</small>
              <ol className="wv-ai-progress" aria-live="polite">
                <li className={progress >= 1 ? 'done' : ''}>요청 항목 추출 {progress >= 1 ? '완료' : '중'}  {progress >= 1 && <b>3개</b>}</li>
                <li className={progress >= 2 ? 'done' : progress >= 1 ? 'active' : ''}>기준선 문서 확인 {progress >= 2 ? '완료' : '중'}  {progress >= 2 && <b>2개</b>}</li>
                <li className={progress >= 2 ? 'active' : ''}>조항별 근거 비교 {progress >= 3 ? '완료' : '중'}</li>
              </ol></>}
            {step === 'result' && <><strong>분석 결과를 기반으로 영향 산정을 시작할까요?</strong><small>이 화면을 나가도 분석은 계속 진행 돼요.</small><div className="wv-ai-buttons"><button type="button" className="wv-gray" onClick={onChangeBaseline}>기준선 변경</button><button type="button" className="wv-black" onClick={() => setStep('impact')}>분석</button></div></>}
          </div>
          <Messages messages={messages} />
          <Composer onSend={send} />
        </div>
      </aside>
    </div>}
  </main>
}

function RequestView({ request }: { request: ChangeRequest }) {
  return <section className="wv-ai-card wv-request-detail">
    <h2>요청 내용 <span aria-hidden="true">*</span></h2>
    <p className="wv-quote">{request.title.startsWith('원문') || request.title.length < 20 ? sampleText : request.title}</p>
    <dl>
      <div><dt>채널</dt><dd>{request.channel}</dd></div>
      <div><dt>요청자</dt><dd>{request.owner === '김서윤' ? '이하늘' : request.owner} <small>고객사 PM</small></dd></div>
      <div><dt>접수일</dt><dd>2026. 10. 28</dd></div>
      <div className="gap"><dt>첨부</dt><dd><small>고객요청_1028.eml　124 KB</small></dd></div>
    </dl>
  </section>
}

function ResultView({ request, decision, onDecision }: { request: ChangeRequest; decision: string | null; onDecision: (value: '저장' | '보류') => void }) {
  const items = [['미검토', '별점·텍스트 리뷰', '범위 안'], ['검토 완료', '관리자 리뷰 숨김', '범위 안'], ['검토 완료', '기존 스타일 적용', '판단 보류']]
  const [open, setOpen] = useState(false)
  return <>
    <section className="wv-ai-card wv-proposal">
      <h2>AI 제안</h2>
      <p>기능명세서에서 리뷰·평점 기능을 제외하고 있어요.<br />별도 범위와 비용 협의가 필요한 요청으로 제안합니다.</p>
      {/* Figma 주석(빨간 글씨): 원문에 대한 종합적 제안을 하는 역할이 될 수 있습니다. */}
      <div className="wv-select-line"><span>오류 / 검토 필요 / 내용 없음 / 확정</span><small>{decision ? `${decision}됨` : '선택됨'}</small></div>
      <div className="wv-proposal-actions"><button type="button" className={`wv-black${decision === '저장' ? ' on' : ''}`} onClick={() => onDecision('저장')}>저장</button><button type="button" className="wv-outline" onClick={() => onDecision('보류')}>보류</button><button type="button" className="wv-outline wide">✎ 근거 추가</button></div>
    </section>
    <div className="wv-ai-split">
      <section className="wv-ai-card"><h2>요청 항목 {items.length}</h2>
        <ul className="wv-item-list">{items.map(([state, title, scope], index) => <li key={title} className={index === 0 ? 'current' : ''}><small>{state}</small><strong>{title}</strong><small>{scope}</small></li>)}</ul>
        <button type="button" className="wv-text wv-center" onClick={() => setOpen((value) => !value)} aria-expanded={open}>원문 보기</button>
        {open && <p className="wv-quote small">{sampleText}</p>}
      </section>
      <section className="wv-ai-card"><h2>계약 근거</h2>
        <div className="wv-evidence"><small>기능명세서 v1.0　8p　상세 위치</small><strong>상품 리뷰 및 평점 기능은 본 구축 범위에서 제외한다.</strong><small>기준선 v1.0　6p　내용</small></div>
        <h3>관련 계약 조항</h3><small className="wv-muted">기능명세서 v1.0　8p　상세 위치</small><p>범위 외 기능 추가 시 일정 및 비용을 별도 협의한다.</p>
        <h3>고객 요청 원문</h3><p>“ {request.title.length > 20 ? request.title : '구매한 고객이 상품 별점과 텍스트 리뷰를 남길 수 있도록 추가해 주세요.'} ”</p>
      </section>
    </div>
  </>
}

type Effort = { label: string; md: number; rate: number }
export function useEffort() {
  return useState<Effort[]>([{ label: '기획·디자인', md: 2, rate: 500000 }, { label: '백엔드 개발', md: 4, rate: 500000 }, { label: '프론트엔드 개발', md: 2, rate: 500000 }])
}
export function summary(rows: Effort[], reserve = 0) {
  const md = rows.reduce((sum, row) => sum + row.md, 0)
  const cost = rows.reduce((sum, row) => sum + row.md * row.rate, 0)
  const supply = cost + reserve
  const vat = Math.round(supply * 0.1)
  return { md, cost, reserve, supply, vat, total: supply + vat }
}

function ImpactView() {
  const [rows, setRows] = useEffort()
  const result = summary(rows)
  const set = (index: number, key: 'md' | 'rate', value: string) => setRows((current) => current.map((row, position) => position === index ? { ...row, [key]: Math.max(0, Number(value) || 0) } : row))
  return <div className="wv-impact-layout">
    <section className="wv-ai-card wv-effort">
      <h2>추가 작업 공수(영향) <small>단위: MD (Man-Day, 1인 1일)　단가와 공수는 직접 수정할 수 있어요.</small></h2>
      <EffortTable rows={rows} onChange={set} />
    </section>
    <SummaryCard result={result} />
  </div>
}

export function EffortTable({ rows, onChange }: { rows: Effort[]; onChange?: (index: number, key: 'md' | 'rate', value: string) => void }) {
  return <table className="wv-effort-table"><thead><tr><th>내용</th><th>공수 <small>MD</small></th><th>단가 <small>원</small></th><th>금액 <small>원</small></th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={row.label}><td>{row.label}</td>
      <td>{onChange ? <input aria-label={`${row.label} 공수`} type="number" min="0" step="0.5" value={row.md} onChange={(event) => onChange(index, 'md', event.target.value)} /> : row.md.toFixed(1)}</td>
      <td>{onChange ? <input aria-label={`${row.label} 단가`} type="number" min="0" step="10000" value={row.rate} onChange={(event) => onChange(index, 'rate', event.target.value)} /> : won(row.rate)}</td>
      <td>{won(row.md * row.rate)}</td></tr>)}</tbody></table>
}

export function SummaryCard({ result, flat = false }: { result: ReturnType<typeof summary>; flat?: boolean }) {
  return <section className={`wv-ai-card wv-summary${flat ? ' flat' : ''}`}><h2>요약</h2>
    <dl><div><dt>추가 공수</dt><dd>{result.md.toFixed(1)} MD</dd></div><div><dt>추가 개발비</dt><dd>₩{won(result.cost)}</dd></div><div><dt>예비</dt><dd>₩{won(result.reserve)}</dd></div><div><dt>예상 공급가액</dt><dd>₩{won(result.supply)}</dd></div><div><dt>부가세</dt><dd>₩{won(result.vat)}</dd></div><div className="total"><dt>총액</dt><dd>₩{won(result.total)}</dd></div></dl>
  </section>
}

/* ───────── AI 패널 오버레이(보고 있던 화면 위에 열림) ───────── */
export type DrawerMode = 'home' | 'items' | 'summary'
export function AiDrawer({ mode, userName, onClose, onAnalyze }: { mode: DrawerMode; userName: string; onClose: () => void; onAnalyze: (step: AiStep) => void }) {
  const [messages, setMessages] = useState<string[]>([])
  const [saved, setSaved] = useState<Record<string, string>>({})
  const [rows] = useEffort()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const items = [
    { title: 'R 1. 별점 리뷰 작성', scope: '범위 밖', lines: ['명세서 4.2의 제외 조항 확인', '리뷰 작성과 별점 저장 기능의 추가 개발 필요'] },
    { title: 'R 2. 관리자 리뷰 숨김', scope: '범위 밖', lines: ['명세서 4.2의 제외 조항 확인', '리뷰 작성과 별점 저장 기능의 추가 개발 필요'] },
    { title: 'R 3. 기존 스타일 적용', scope: '판단 보류', lines: ['-', '-'] },
  ]
  return <div className="wv-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <aside className="wv-drawer" role="dialog" aria-modal="true" aria-label="AI 도우미">
      <button type="button" className="wv-drawer-close" aria-label="AI 패널 닫기" onClick={onClose}>×</button>
      {mode === 'home' && <><Greeting name={userName} /><div className="wv-ai-center"><span className="wv-orb" aria-hidden="true" /><strong>무엇을 도와드릴까요?</strong><small>이 화면을 나가도 분석은 계속 진행 돼요.</small></div><Messages messages={messages} /></>}
      {mode === 'items' && <div className="wv-drawer-items">{items.map((item) => <section key={item.title}>
        <header><h3>{item.title}</h3><span>{saved[item.title] || item.scope}</span></header>
        <p>{item.lines.map((line, index) => <span key={index}>{line}</span>)}</p>
        <div className="wv-proposal-actions"><button type="button" className="wv-black" onClick={() => setSaved((current) => ({ ...current, [item.title]: '저장됨' }))}>저장</button><button type="button" className="wv-outline" onClick={() => setSaved((current) => ({ ...current, [item.title]: '보류' }))}>보류</button><button type="button" className="wv-outline wide">✎ 근거 추가</button></div>
        <button type="button" className="wv-text wv-center" onClick={() => onAnalyze('result')}>자세히 보기</button>
      </section>)}</div>}
      {mode === 'summary' && <div className="wv-drawer-summary"><SummaryCard result={summary(rows)} flat /><h3>추가 작업 공수(영향) <small>단위: MD (Man-Day, 1인 1일)</small></h3><EffortTable rows={rows} /></div>}
      {mode !== 'summary' && <Composer onSend={(text) => { if (mode === 'home') onAnalyze('ready'); else setMessages((current) => [...current, text]) }} />}
    </aside>
  </div>
}
