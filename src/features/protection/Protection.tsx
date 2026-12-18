import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { OrchestrationView } from '../ai-workspace/api/workflow'
import type { Source } from '../documents/baselineDocsModel'

const types: Record<string, string> = {
  PERSON: '이름', EMAIL: '이메일', PHONE: '전화번호', ADDRESS: '주소', PRIVATE: '비공개 정보',
  ORGANIZATION: '기관', UNIT_PRICE: '단가', AMOUNT: '금액', OMITTED: '제외 구간',
}
const status = { MASKED: '마스킹 완료', HELD: '전송 보류', CLEAR: '치환 없음', OFF: '보호 꺼짐', UNKNOWN: '기록 없음' }
type Mark = [number, number, string]
export type Example = { digest: string; marks: Mark[] }
export type Report = { queryStatus?: keyof typeof status; status: keyof typeof status; counts?: Record<string, number>; examples?: Example[] }
type Pair = { original: string; masked: string }

export async function compare(text: string, examples: Example[]): Promise<Pair | null> {
  const original = text.replace(/\r\n?/g, '\n').normalize('NFC')
  if (!original || !globalThis.crypto?.subtle) return null
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original))
  const hex = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')
  const marks = examples.find(x => x.digest === hex)?.marks
  if (!marks?.length) return null
  const chars = Array.from(original)
  let pos = 0, masked = ''
  for (const [a, b, kind] of marks) {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < pos || b <= a || b > chars.length ||
        !Object.prototype.hasOwnProperty.call(types, kind)) return null
    masked += chars.slice(pos, a).join('') + '[' + types[kind] + ']'
    pos = b
  }
  return { original, masked: masked + chars.slice(pos).join('') }
}

export function Result({ title, report, texts }: { title: string; report?: Report; texts: string[] }) {
  const [pairs, setPairs] = useState<Pair[]>([])
  const [showRaw, setRaw] = useState(false)
  const [selected, select] = useState(0)
  const key = report?.status ?? 'UNKNOWN'
  const counts = Object.entries(report?.counts ?? {}).filter(([k,n]) => Object.prototype.hasOwnProperty.call(types,k) && n > 0)
  const input = JSON.stringify(texts)
  const examples = JSON.stringify(report?.examples ?? [])
  useEffect(() => {
    let active = true
    setPairs([]); setRaw(false); select(0)
    if (key === 'MASKED') {
      const samples: Example[] = JSON.parse(examples)
      Promise.all((JSON.parse(input) as string[]).map(t => compare(t, samples)))
        .then(rows => { if (active) setPairs(rows.filter((x): x is Pair => !!x)) }).catch(() => {})
    }
    return () => { active = false }
  }, [input, examples, key])
  const pair = pairs[selected]
  return <div className="wv-protect-row">
    <div className="wv-protect-line"><strong>{title}</strong><span className="wv-protect-badge" data-state={key}>{status[key] ?? status.UNKNOWN}</span></div>
    {report?.queryStatus && <div className="wv-protect-line"><small>검색어 임베딩</small><span className="wv-protect-badge" data-state={report.queryStatus}>{status[report.queryStatus]}</span></div>}
    {key === 'MASKED' && <>
      <div className="wv-protect-count">{counts.map(([k,n]) => <span key={k}>{types[k]} <b>{n}</b></span>)}
        {!!counts.length && <strong>총 {counts.reduce((s,[,n]) => s+n,0)}건</strong>}</div>
      {pair ? <>
        <div className="wv-protect-line">
          {pairs.length > 1 ? <select aria-label="비교할 구간" value={selected} onChange={e => { select(Number(e.target.value)); setRaw(false) }}>
            {pairs.map((_,i) => <option key={i} value={i}>구간 {i+1}</option>)}</select> : <small>일치한 원문 구간</small>}
          <button className="wv-protect-switch" type="button" role="switch" aria-checked={!showRaw} onClick={() => setRaw(!showRaw)}>
            <i aria-hidden="true" /> 마스킹 보기</button>
        </div>
        <div className="wv-protect-text">{showRaw ? pair.original : pair.masked.split(/(\[[^\]\n]{1,10}\])/g).map((s,i) =>
          i%2 && Object.values(types).includes(s.slice(1,-1)) ? <mark key={i}>{s}</mark> : s)}</div>
      </> : <small>이 화면에서 일치하는 원문을 확인할 수 없어 통계만 표시합니다.</small>}
    </>}
  </div>
}

export function AnalysisProtection({ view, original = '' }: { view?: OrchestrationView | null; original?: string }) {
  if (!view || !Object.values(view.agentStates ?? {}).some(x => !x.stale && (x.currentResultId || x.masking))) return null
  const texts = [...new Set([original, ...(view.items ?? []).map(x => x.text),
    ...(view.latestScopeAnalysis?.assessments ?? []).flatMap(x => (x.evidence ?? []).map(e => e.quote))].filter(Boolean))]
  const states = Object.values(view.agentStates).filter(s => !s.stale).map(s => s.masking?.status)
  const overall = states.includes('HELD') ? 'HELD' : states.includes('MASKED') ? 'MASKED' : null
  return <details className="wv-protect" key={view.runId}>
    <summary><ShieldCheck size={17}/> AI 분석 보호 기록
      {overall && <span className="wv-protect-badge" data-state={overall}>{overall === 'HELD' ? '보류 단계 있음' : '마스킹 내역 있음'}</span>}</summary>
    {['요청 분석','계약 범위 검토','공수·금액 산정'].map((label,i) => {
      const stage = view.agentStates['agent'+(i+1)]
      return (stage?.currentResultId || stage?.masking) && !stage.stale ? <Result key={stage.currentResultId ?? label} title={label} report={stage.masking} texts={texts}/> : null
    })}
    <small>저장된 결과 기준 · 같은 단계에서 동일한 텍스트는 한 번 집계합니다. 보기 전환은 외부 전송 설정을 바꾸지 않습니다.</small>
  </details>
}

export function DocumentProtection({ source, doc, version }: { source: Source; doc: string; version: string }) {
  const [rows,setRows] = useState<Awaited<ReturnType<Source['review']['chunks']>>>()
  const [error,setError] = useState(false)
  const [index,setIndex] = useState(0)
  const [open,setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    setError(false); setIndex(0); setRows(undefined)
    source.review.chunks(doc,version).then(r => { if (active) setRows(r) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [open,source,doc,version])
  const list = Array.from(rows?.values() ?? [])
  const row = list[index]
  const sample = row?.masking
  const counts: Record<string,number> = {}
  for (const [,,type] of sample?.marks ?? []) counts[type] = (counts[type] ?? 0)+1
  const report: Report | undefined = sample?.status === 'OFF' ? { status:'OFF' } : sample?.digest && sample.marks ?
    { status: sample.marks.length ? 'MASKED' : 'CLEAR', counts, examples:[{ digest:sample.digest,marks:sample.marks }] } : undefined
  return <details className="wv-protect" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary><ShieldCheck size={16}/> 임베딩 보호 기록</summary>
    {open && (error ? <small>조회할 수 없습니다. 권한과 연결을 확인해 주세요.</small> : !rows ? <small>불러오는 중…</small>
      : !row ? <small>저장된 구간이 없습니다.</small> : <>
        <select aria-label="문서 구간" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {list.map((r,i) => <option key={i} value={i}>구간 {i+1}{r.page ? ' · '+r.page+'쪽' : ''}{r.masking?.marks?.length ? ' · 마스킹' : ''}</option>)}
        </select>
        <Result key={index} title="색인 입력" texts={[(row.heading ?? '')+'\n'+row.text]} report={report}/>
        <small>제목과 추출문 기준입니다. PDF 이미지 및 등록 판단은 포함하지 않습니다.</small>
      </>)}
  </details>
}
