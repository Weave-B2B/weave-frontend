/* 산정·견적 버전 기록과 두 버전 비교. 읽기 전용이고 되돌리기는 없다 (이전 내용이 필요하면 새 버전으로 저장한다) */
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Info, X } from 'lucide-react'
import { UtButton } from '../../ui'
import { docVersion, josa, stamp, totalHours, type EstimateCase, type EstimateVersion, type QuoteFields, type QuoteVersion } from './model'

export type VersionEntry = { version: number; label: string; badge?: { text: string; tone: string }; meta: string }
export type CompareRow = { label: string; changed: boolean; before?: string; after?: string; same?: string }
export type Comparison = { from: number; to: number; title: string; rows: CompareRow[]; savedAt: (version: number) => string }

type Props = {
  title: string; desc: string; entries: VersionEntry[]; note: { title: string; text: string }
  compare: (from: number, to: number) => Comparison; prefix: string; onClose: () => void
  /** 목록 대신 이 두 버전의 비교부터 연다 */
  initial?: [number, number]
}

export function VersionDrawer({ title, desc, entries, note, compare, prefix, onClose, initial }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [pair, setPair] = useState<[number, number] | null>(initial || null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose])
  useEffect(() => { panel.current?.focus() }, [pair])
  const result = pair && compare(pair[0], pair[1])
  const changedCount = result?.rows.filter((row) => row.changed).length || 0

  return <div className="ute-drawer-dim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div ref={panel} className="ute-drawer" role="dialog" aria-modal="true" aria-labelledby="ute-drawer-title" tabIndex={-1}>
      <header>
        <div>
          <h2 id="ute-drawer-title">{result ? result.title : title}</h2>
          <p>{result ? `${prefix}${result.from} (${stamp(result.savedAt(result.from))}) ↔ v${result.to} (${stamp(result.savedAt(result.to))}) · 바뀐 곳 ${changedCount}개 · 비교만 해요, 값은 바뀌지 않아요` : desc}</p>
        </div>
        <button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="ute-drawer-body">
        {result ? <>
          <UtButton variant="ghost" size="sm" className="ute-drawer-back" onClick={() => setPair(null)}><ChevronLeft size={16} strokeWidth={1.5} />{title}으로 돌아가기</UtButton>
          <ul className="ute-compare">{result.rows.map((row) => <li key={row.label}>
            <div className="ute-compare-head"><strong>{row.label}</strong><span className={`ut-badge ${row.changed ? 'warning' : 'neutral'}`}>{row.changed ? '바뀜' : '같음'}</span></div>
            {row.changed ? <><p className="before">v{result.from} · {row.before || '없음'}</p><p className="after">v{result.to} · {row.after || '없음'}</p></>
              : <p>{row.same}</p>}
          </li>)}</ul>
        </> : <>
          <ul className="ute-versions">{entries.map((entry, index) => <li key={entry.version}>
            <div>
              <strong>{entry.label}{entry.badge && <span className={`ut-badge ${entry.badge.tone}`}>{entry.badge.text}</span>}</strong>
              <p>{entry.meta}</p>
            </div>
            {entries[index + 1] && <button type="button" className="ute-text-button" onClick={() => setPair([entries[index + 1].version, entry.version])}>v{entries[index + 1].version}{josa(entries[index + 1].version, '과', '와')} 비교</button>}
          </li>)}</ul>
          <div className="ute-notice info"><Info size={20} strokeWidth={1.5} aria-hidden /><div><strong>{note.title}</strong><p>{note.text}</p></div></div>
        </>}
      </div>
      <footer><UtButton variant="secondary" onClick={onClose}>닫기</UtButton></footer>
    </div>
  </div>
}

const sameText = (text: string) => `${text} · 두 버전 같음`

/* 일정·의존성 — 작업 시간으로 계산한 순서만 보여 준다. 시작일이 없어 날짜는 만들지 않는다 */
const HOURS_PER_DAY = 6
export function ScheduleDrawer({ data, version, onClose }: { data: EstimateCase; version: EstimateVersion; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [onClose])
  const order = (id?: string) => version.work.findIndex((row) => row.id === id) + 1
  const total = totalHours(version.work)
  return <div className="ute-drawer-dim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div ref={panel} className="ute-drawer" role="dialog" aria-modal="true" aria-labelledby="ute-schedule-title" tabIndex={-1}>
      <header>
        <div><h2 id="ute-schedule-title">일정·의존성</h2><p>{data.itemId} 산정 초안 v{version.version} 기준 · 작업 시간으로 계산한 순서예요 · 실제 일정은 프로젝트 작업·일정 탭</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="ute-drawer-body">
        <ol className="ute-versions">{version.work.map((row, index) => <li key={row.id}><div>
          <strong>{index + 1}. {row.title}<span className={`ut-badge ${row.assumption ? 'warning' : 'success'}`}>{row.assumption ? '가정' : '조건 확인됨'}</span></strong>
          <p>{[row.role, row.hours === null ? '시간 미정' : `${row.hours}시간`, row.after ? `${order(row.after)}번 뒤` : '먼저 시작', row.note].join(' · ')}</p>
        </div></li>)}
          <li><div><strong>합계 {total}시간 · 약 {Math.ceil(total / HOURS_PER_DAY)}일 (하루 {HOURS_PER_DAY}시간 기준)</strong><p>시작일이 정해지지 않아 날짜는 표시하지 않아요</p></div></li>
        </ol>
        <div className="ute-notice info"><Info size={20} strokeWidth={1.5} aria-hidden /><div><strong>추정이에요</strong><p>가정이 있는 작업은 바뀔 수 있어요. 날짜·담당은 합의 뒤 실행 항목에서 정해요.</p></div></div>
      </div>
      <footer><UtButton variant="secondary" onClick={onClose}>닫기</UtButton></footer>
    </div>
  </div>
}

/* 산정 */
const workChanges = (before: EstimateVersion, after: EstimateVersion) => after.work.filter((row) => {
  const old = before.work.find((w) => w.id === row.id)
  return !old || old.note !== row.note || old.hours !== row.hours
})
export const estimateEntries = (data: EstimateCase): VersionEntry[] => [...data.estimates].reverse().map((estimate, index) => {
  const previous = data.estimates.find((e) => e.version === estimate.version - 1)
  const changes = previous ? workChanges(previous, estimate).map((row) => row.title) : []
  const reviews = data.quotes.filter((q) => q.estimateVersion === estimate.version).map((q) => `견적 v${q.version}`)
  return { version: estimate.version, label: `초안 v${estimate.version}`, badge: index === 0 ? { text: '현재', tone: 'brand' } : undefined,
    meta: [stamp(estimate.savedAt), estimate.by, previous ? (changes.length ? `${changes.join(', ')} 수정` : '바뀐 작업 없음') : `처음 저장 · ${data.itemId} 판단 v1에 연결`,
      ...(reviews.length ? [`${reviews.join('·')}${reviews.length > 1 ? '가' : '이'} 참조`] : [])].join(' · ') }
})
export const compareEstimates = (data: EstimateCase, from: number, to: number): Comparison => {
  const a = data.estimates.find((e) => e.version === from)!
  const b = data.estimates.find((e) => e.version === to)!
  const rows: CompareRow[] = b.work.map((row) => {
    const old = a.work.find((w) => w.id === row.id)
    const text = (w?: typeof row) => w ? `${w.note} · ${w.hours ?? '미정'}${w.hours === null ? '' : 'h'}` : ''
    return old && old.note === row.note && old.hours === row.hours ? { label: row.title, changed: false, same: sameText(`${row.hours ?? '미정'}${row.hours === null ? '' : 'h'}`) }
      : { label: row.title, changed: true, before: text(old), after: text(row) }
  })
  const totalSame = totalHours(a.work) === totalHours(b.work)
  rows.push(totalSame ? { label: '작업 시간 합계', changed: false, same: sameText(`${totalHours(b.work)}h`) }
    : { label: '작업 시간 합계', changed: true, before: `${totalHours(a.work)}h`, after: `${totalHours(b.work)}h` })
  rows.push({ label: '연결된 판단', changed: false, same: sameText(`${data.itemId} 판단 v1`) })
  return { from, to, title: '산정 버전 비교', rows, savedAt: (v) => data.estimates.find((e) => e.version === v)!.savedAt }
}

/* 견적 */
const QUOTE_LABEL: Record<keyof QuoteFields, string> = { title: '견적 제목', scope: '범위', conditions: '조건', exclusions: '제외 사항' }
const quoteChanges = (before: QuoteVersion, after: QuoteVersion) => (Object.keys(QUOTE_LABEL) as (keyof QuoteFields)[]).filter((id) => before[id] !== after[id])
export const quoteEntries = (data: EstimateCase): VersionEntry[] => {
  const recorded = data.agreement && docVersion(data.agreement.docId)
  return [...data.quotes].reverse().map((quote) => {
    const previous = data.quotes.find((q) => q.version === quote.version - 1)
    const changes = previous ? quoteChanges(previous, quote).map((id) => QUOTE_LABEL[id]) : []
    const agreed = recorded === quote.version && data.agreement
    return { version: quote.version, label: `견적 v${quote.version}`, badge: agreed ? { text: agreed.result, tone: agreed.result === '합의' ? 'success' : 'neutral' } : undefined,
      meta: [stamp(quote.savedAt), quote.by, previous ? (changes.length ? `${changes.join(', ')} 수정` : '바뀐 내용 없음') : '처음 저장', `산정 v${quote.estimateVersion} 참조`,
        ...data.deliveries.filter((d) => d.quoteVersion === quote.version).slice(0, 1).map((d) => `고객 전달 ${d.method} ${d.at}`),
        ...(agreed ? [`${agreed.result} 기록 ${stamp(agreed.at)}`] : [])].join(' · ') }
  })
}
export const compareQuotes = (data: EstimateCase, from: number, to: number): Comparison => {
  const a = data.quotes.find((q) => q.version === from)!
  const b = data.quotes.find((q) => q.version === to)!
  const rows: CompareRow[] = (Object.keys(QUOTE_LABEL) as (keyof QuoteFields)[]).map((id) => a[id] === b[id]
    ? { label: QUOTE_LABEL[id], changed: false, same: sameText(b[id] || '없음') } : { label: QUOTE_LABEL[id], changed: true, before: a[id], after: b[id] })
  rows.push(a.estimateVersion === b.estimateVersion ? { label: '참조 산정', changed: false, same: sameText(`${data.itemId} 산정 초안 v${b.estimateVersion}`) }
    : { label: '참조 산정', changed: true, before: `산정 초안 v${a.estimateVersion}`, after: `산정 초안 v${b.estimateVersion}` })
  const sent = (v: number) => data.deliveries.filter((d) => d.quoteVersion === v).length
  rows.push({ label: '고객 전달', changed: false, same: !sent(from) && !sent(to) ? '두 버전 모두 전달 기록 없음' : [from, to].map((v) => `v${v} ${sent(v) ? `전달 기록 ${sent(v)}건` : '전달 기록 없음'}`).join(' · ') })
  const recorded = data.agreement && docVersion(data.agreement.docId)
  rows.push({ label: '합의 기록', changed: false, same: recorded && [from, to].includes(recorded) ? `${data.agreement!.result} 결과는 v${recorded}에만 기록돼 있어요` : '두 버전 모두 합의 기록 없음' })
  return { from, to, title: '견적 버전 비교', rows, savedAt: (v) => data.quotes.find((q) => q.version === v)!.savedAt }
}
