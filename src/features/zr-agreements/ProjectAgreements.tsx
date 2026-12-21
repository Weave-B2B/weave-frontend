/* 프로젝트 상세 '제안·합의' 탭 (Figma 08-5-1 2107:17512). 프로젝트 단위 목록 API가 없어 기존 API를 모은다:
 * 이 프로젝트의 변경 요청 목록 → 산정이 있는 요청의 견적 버전 목록·합의 이력. 탭을 열 때 한 번만 읽는다.
 * 금액·VAT는 디자인대로 각 견적 원본(요청 분석의 견적 화면)에서 확인하게 하고, 여기서 작성하거나 보내지 않는다.
 * 기본 계약 문서는 문서·기준선 탭이 맡는다 (같은 문서를 두 곳에서 따로 관리하지 않는다). */
import { useEffect, useState } from 'react'
import { errorMessage } from '../../shared/api/client'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getAgreementHistory, listProposals, type HistoryEvent, type ProposalResponse } from '../agreements/api/estimateAgreement'
import { SectionHead, StateBox } from '../../demo/ut56/projects/ui'
import { stamp } from '../../demo/ut56/requests/estimate/model'
import { patchLiveUi } from '../zr-request-analysis/liveUi'
import { agreementRow } from './index'

type Row = { id: string; requestId: string; title: string; sub: string; version: string; status: string; note: string; request: string; latest: boolean }
type Load = { status: 'loading' } | { status: 'ready'; rows: Row[]; failed: string[] } | { status: 'error'; message: string }

/** 요청 하나의 견적 버전들을 줄로 만든다. 최신 버전은 합의 상태, 이전 버전은 '대체됨' */
export const projectAgreementRows = (r: ChangeRequestListItem, proposals: ProposalResponse[], history: HistoryEvent[]): Row[] => {
  const latest = agreementRow(r, { name: '', pm: null }, proposals, history)
  if (!latest) return []
  const sorted = [...proposals].sort((a, b) => b.versionNo - a.versionNo)
  const name = (p: ProposalResponse) => p.registrationDetails?.title?.trim() || r.aiTitle || r.title
  return sorted.map((p, index) => index === 0
    ? { id: p.proposalVersionId, requestId: r.changeRequestId, title: name(p), sub: `견적 · ${r.aiTitle || r.title}`, version: `v${p.versionNo}`, status: latest.statusLabel, note: latest.evidenceNote, request: r.crNumber, latest: true }
    : { id: p.proposalVersionId, requestId: r.changeRequestId, title: name(p), sub: `v${sorted[0].versionNo}로 대체된 이전 버전 · 조회만`, version: `v${p.versionNo}`, status: '대체됨', note: `v${sorted[0].versionNo} 작성 후 효력 없음`, request: r.crNumber, latest: false })
}

export function ProjectAgreements({ projectId, onOpenRequest, onDocs }: { projectId: string; onOpenRequest: (requestId: string) => void; onDocs: () => void }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const [at, setAt] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setLoad({ status: 'loading' })
    void (async () => {
      const requests = (await listChangeRequests(projectId, signal)).filter((r) => r.reviewVersionId && r.estimate !== null)
      const failed: string[] = []
      const rows: Row[] = []
      // 요청 수만큼 순서대로 4개씩 읽는다 (한꺼번에 많이 보내지 않음)
      for (let i = 0; i < requests.length; i += 4) {
        const part = await Promise.all(requests.slice(i, i + 4).map(async (r) => {
          try {
            const [proposals, history] = await Promise.all([listProposals(r.reviewVersionId!, signal), getAgreementHistory(r.reviewVersionId!, signal)])
            return projectAgreementRows(r, proposals, history)
          } catch { if (!signal.aborted) failed.push(r.crNumber); return [] }
        }))
        rows.push(...part.flat())
      }
      if (signal.aborted) return
      setAt(stamp(new Date().toISOString()))
      setLoad({ status: 'ready', rows, failed })
    })().catch((error) => { if (!signal.aborted) setLoad({ status: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [projectId, reload])

  const open = (row: Row) => { patchLiveUi((u) => ({ quoteIntent: { ...u.quoteIntent, [row.requestId]: row.id } })); onOpenRequest(row.requestId) }
  const rows = load.status === 'ready' ? load.rows : []
  return <section className="ut-section utp-section" aria-label="제안·합의 문서">
    <SectionHead title="제안·합의 문서" count={load.status === 'ready' ? rows.length : undefined}
      desc={`문서별 현재 버전과 합의 상태예요 · 금액과 VAT는 각 문서 원본에서 확인해요 · 여기서 작성하거나 보내지 않아요${at ? ` · 기준 ${at}` : ''}`} />
    {load.status === 'ready' && load.failed.length > 0 && <div className="utp-origin utp-origin-block" role="status"><span><strong>{load.failed.join(', ')} 견적을 불러오지 못했어요.</strong> 보이는 목록은 불러온 것만이에요.</span>
      <button type="button" className="utp-link" onClick={() => setReload((n) => n + 1)}>다시 불러오기</button></div>}
    <div className="ut-table-wrap"><div className="utp-table-scroll">
      {load.status === 'loading' ? <StateBox kind="loading" title="제안·합의 문서를 모으는 중이에요" />
        : load.status === 'error' ? <StateBox kind="error" title="제안·합의 문서를 불러오지 못했어요" desc={load.message} action="다시 불러오기" onAction={() => setReload((n) => n + 1)} />
        : !rows.length ? <StateBox kind="empty" title="아직 만든 견적이 없어요" desc="요청 분석에서 산정을 마친 뒤 견적을 만들면 여기에 모여요. 기본 계약은 문서·기준선 탭에서 봐요." action="문서·기준선 보기" onAction={onDocs} />
        : <table className="ut-table utp-table utp-agree">
          <thead><tr><th>문서</th><th>현재 버전</th><th>합의 상태</th><th>관련 요청</th><th>금액</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className="clickable" onClick={() => open(row)}>
            <td><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); open(row) }}>{row.title}</button><small>{row.sub}</small></td>
            <td className="nowrap">{row.version}</td>
            <td><span className="strong">{row.status}</span><small>{row.note}</small></td>
            <td className="nowrap">{row.request}</td>
            <td className="nowrap">견적 원본에서 확인</td>
          </tr>)}</tbody>
        </table>}
    </div></div>
  </section>
}
