/* 새 디자인 제안·합의 전체 목록 (실서비스). 전체 목록 API가 없어 기존 API를 모아 그린다:
 * 워크스페이스 변경 요청 목록 → 산정이 있는 요청의 검토 버전별 견적 목록·합의 이력. 담당 PM은 프로젝트 목록에서 찾는다. 화면을 열 때 한 번만 읽고 주기 조회는 하지 않는다.
 * 정식 제안(제안 기회)은 서버가 없어 넣지 않는다 */
import { useCallback, useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import { ZrPage } from '../../layouts/ZrPage'
import { listProjects } from '../projects/api/projects'
import { listWorkspaceRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getAgreementHistory, listProposals, type HistoryEvent, type ProposalResponse } from '../agreements/api/estimateAgreement'
import { UtButton, UtState } from '../../demo/ut56/ui'
import { stamp } from '../../demo/ut56/requests/estimate/model'
import { quoteWon } from '../zr-request-analysis/QuoteLive'
import { patchLiveUi } from '../zr-request-analysis/liveUi'
import { AgreementsList, type AgreementFilter, type AgreementRow, type AgreementTone } from './AgreementsList'

const STATUS: Record<string, { label: string; tone: AgreementTone }> = {
  APPROVED: { label: '합의', tone: 'success' }, RENEGOTIATION_REQUESTED: { label: '재협의 요청', tone: 'warning' }, REJECTED: { label: '거절', tone: 'danger' },
  DELIVERED: { label: '고객 전달', tone: 'neutral' }, DRAFT: { label: '작성 중', tone: 'brand' },
}
export const AGREEMENT_STATUSES = Object.entries(STATUS).map(([id, s]) => ({ id, label: s.label }))

/** 병렬 호출 수를 묶어 한꺼번에 많은 요청을 보내지 않는다 */
async function pool<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const out: R[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await run(items[i]) } }))
  return out
}

/** 요청 하나의 최신 견적을 표 한 줄로 만든다. 상태는 고객 응답 → 전달 → 견적 상태 순으로 정한다 */
export const agreementRow = (request: ChangeRequestListItem, project: { name: string; pm: string | null }, proposals: ProposalResponse[], history: HistoryEvent[]): AgreementRow | null => {
  const proposal = [...proposals].sort((a, b) => b.versionNo - a.versionNo)[0]
  if (!proposal) return null
  const events = [...history].sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
  const response = events.find((h) => h.type === 'CUSTOMER_RESPONSE')
  const delivery = events.find((h) => h.type === 'DELIVERY')
  const status = response?.status && STATUS[response.status] ? response.status : delivery ? 'DELIVERED' : proposal.status === 'DELIVERED' ? 'DELIVERED' : 'DRAFT'
  const title = proposal.registrationDetails?.title?.trim() || request.aiTitle || request.title
  const last = events[0]
  const updatedAt = last && Date.parse(last.occurredAt) > Date.parse(proposal.createdAt) ? last.occurredAt : proposal.createdAt
  return {
    id: proposal.proposalVersionId, projectId: request.projectId, projectName: project.name,
    title: `견적 v${proposal.versionNo} · ${title}`, sub: `${request.crNumber} · 견적`,
    evidence: `${request.crNumber} ${request.aiTitle || request.title}`,
    evidenceNote: response ? `${stamp(response.occurredAt)} ${response.summary} 응답` : delivery ? `${stamp(delivery.occurredAt)} ${delivery.summary}에게 전달` : '고객에게 전달하지 않은 견적',
    status, statusLabel: STATUS[status].label, tone: STATUS[status].tone,
    amount: quoteWon(proposal.proposedAmount, proposal.currency), owner: project.pm ? `${project.pm} PM` : '담당 미지정',
    updated: stamp(updatedAt), updatedAt,
    keywords: `${request.crNumber} ${request.changeRequestId}`,
  }
}

type Load = { status: 'loading' } | { status: 'ready'; rows: AgreementRow[]; failed: string[]; at: string } | { status: 'error'; message: string }
type Meta = { requestId: string; projectId: string }

export function ZrAgreements({ onBack, onOpenRequest }: { onBack: () => void; onOpenRequest?: (projectId: string, requestId: string) => void }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [meta, setMeta] = useState<Record<string, Meta>>({})
  const [filter, setFilter] = useState<AgreementFilter>({ query: '', status: 'all', project: 'all' })
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setLoad({ status: 'loading' })
    const failed: string[] = []
    const links: Record<string, Meta> = {}
    void (async () => {
      const [projects, requests] = await Promise.all([listProjects(signal), listWorkspaceRequests({}, signal)])
      const byId = new Map(projects.map((p) => [p.projectId, p]))
      const targets = requests.filter(({ request: r }) => r.reviewVersionId && r.estimate !== null)
        .map(({ request: r, projectName }) => ({ r, info: { name: projectName || byId.get(r.projectId)?.projectName || '프로젝트', pm: byId.get(r.projectId)?.pmName ?? null } }))
      const rows = await pool(targets, 4, async ({ r, info }) => {
        try {
          const [proposals, history] = await Promise.all([listProposals(r.reviewVersionId!, signal), getAgreementHistory(r.reviewVersionId!, signal)])
          const row = agreementRow(r, info, proposals, history)
          if (row) links[row.id] = { requestId: r.changeRequestId, projectId: r.projectId }
          return row
        } catch { if (!signal.aborted) failed.push(`${info.name} ${r.crNumber}`); return null }
      })
      if (signal.aborted) return
      setMeta(links)
      setLoad({ status: 'ready', rows: rows.filter((row): row is AgreementRow => !!row).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), failed, at: stamp(new Date().toISOString()) })
    })().catch((error) => { if (!signal.aborted) setLoad({ status: 'error', message: errorMessage(error) }) })
    return () => controller.abort()
  }, [reload])

  const open = useCallback((row: AgreementRow) => {
    const link = meta[row.id]
    if (!link) return
    patchLiveUi((u) => ({ quoteIntent: { ...u.quoteIntent, [link.requestId]: row.id } }))
    if (onOpenRequest) onOpenRequest(link.projectId, link.requestId)
    else window.location.hash = `/ai-analysis?project=${encodeURIComponent(link.projectId)}&request=${encodeURIComponent(link.requestId)}`
  }, [meta, onOpenRequest])

  const rows = load.status === 'ready' ? load.rows : []
  return <ZrPage active="제안 합의" onBack={onBack} className="uto-live">
    <AgreementsList rows={rows} filter={filter} onFilter={(patch) => setFilter((f) => ({ ...f, ...patch }))} statuses={AGREEMENT_STATUSES}
      desc={`견적의 현재 버전과 상태를 모아 봐요 · 고객 전달·합의·청구는 따로 기록해요${load.status === 'ready' ? ` · 기준 ${load.at}` : ''}`}
      loading={load.status === 'loading'} onOpen={open}
      notice={<>
        {load.status === 'ready' && load.failed.length > 0 && <div className="ute-notice warning" role="status"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden /><div><strong>일부를 불러오지 못했어요</strong>
          <p>{load.failed.slice(0, 3).join(', ')}{load.failed.length > 3 ? ` 외 ${load.failed.length - 3}건` : ''} · 보이는 목록은 불러온 것만이에요.</p>
          <div className="ute-notice-actions"><UtButton variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>다시 불러오기</UtButton></div></div></div>}
        <p className="uto-live-note">정식 제안(제안 기회에서 만드는 제안)은 서버 준비 중이라 아직 이 목록에 없어요.</p>
      </>}
      error={load.status === 'error' ? <UtState kind="error" title="제안·합의를 불러오지 못했어요" description={load.message}
        action={<UtButton variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>다시 불러오기</UtButton>} /> : undefined} />
  </ZrPage>
}
