/* UT 제안·합의 전체 목록 (PA1). 견적과 정식 제안의 현재 버전·상태를 모아 본다. 표시 부분은 실서비스 화면과 같이 쓴다 */
import { useState } from 'react'
import type { UtScreenProps } from '../contract'
import { mockEstimates, estimateKeys } from '../requests/estimate/mock'
import { approvalOf, docVersion, latest, stamp } from '../requests/estimate/model'
import { mockOpportunities } from '../opportunities/mock'
import { AgreementsList, type AgreementFilter, type AgreementRow, type AgreementTone } from '../../../features/zr-agreements/AgreementsList'

const STATUS: Record<string, { label: string; tone: AgreementTone }> = {
  agreed: { label: '합의', tone: 'success' }, held: { label: '보류', tone: 'warning' }, rejected: { label: '거절', tone: 'danger' },
  delivered: { label: '고객 전달', tone: 'neutral' }, approved: { label: '내부 승인', tone: 'success' }, pending: { label: '확인 대기', tone: 'warning' }, draft: { label: '작성 중', tone: 'brand' },
}
const RESULT: Record<string, string> = { 합의: 'agreed', 보류: 'held', 거절: 'rejected' }

type Target = { screen: 'requests'; requestId: string; itemId: string; tab: 'quote' } | { screen: 'opportunities'; opportunityId: string; tab: 'proposal' }

export function agreementRows({ snapshot }: Pick<UtScreenProps, 'snapshot'>) {
  const projectName = (id: string) => snapshot.projects.find((p) => p.id === id)?.name || id
  const targets: Record<string, Target> = {}
  const rows: AgreementRow[] = []
  for (const { requestId, itemId } of estimateKeys()) {
    const data = mockEstimates.load(snapshot, requestId, itemId)
    if (!data) continue
    const quote = latest(data.quotes)
    const record = data.agreement
    const approval = approvalOf(data, quote.version)
    const status = record ? RESULT[record.result] : data.deliveries.some((d) => d.quoteVersion === quote.version) ? 'delivered'
      : approval?.approvedAt ? 'approved' : approval ? 'pending' : 'draft'
    const updatedAt = [quote.savedAt, record?.at, approval?.approvedAt, approval?.requestedAt, data.deliveries[0]?.savedAt].filter((v): v is string => !!v).sort().pop()!
    const id = `${requestId}/${itemId}`
    targets[id] = { screen: 'requests', requestId, itemId, tab: 'quote' }
    rows.push({
      id, projectId: data.projectId, projectName: projectName(data.projectId),
      title: `견적 v${quote.version} · ${quote.title}`, sub: `${requestId} ${itemId} · 견적`,
      evidence: `산정 초안 v${quote.estimateVersion} 참조${record ? ` · 견적 v${docVersion(record.docId)} ${record.result}` : ''}`,
      evidenceNote: record ? `${stamp(record.at)} ${record.result} 기록` : approval ? `${stamp(approval.requestedAt)} 내부 확인 요청` : '고객에게 전달하지 않은 견적',
      status, statusLabel: STATUS[status].label, tone: STATUS[status].tone,
      amount: quote.amount != null ? `${quote.amount.toLocaleString('ko-KR')}원` : '확정 전', owner: quote.by, updated: stamp(updatedAt), updatedAt,
      keywords: `${requestId} ${itemId}`,
    })
  }
  for (const opportunity of mockOpportunities.list(snapshot)) {
    const proposal = mockOpportunities.proposals(snapshot, opportunity.id)[0]
    if (!proposal) continue
    targets[opportunity.id] = { screen: 'opportunities', opportunityId: opportunity.id, tab: 'proposal' }
    rows.push({
      id: opportunity.id, projectId: opportunity.projectId, projectName: projectName(opportunity.projectId),
      title: `정식 제안 v${proposal.version} · ${proposal.title}`, sub: `${opportunity.id} · 정식 제안`,
      evidence: `${opportunity.id} 채택${opportunity.linkedRequestId ? ` · ${opportunity.linkedRequestId}` : ''}`, evidenceNote: '고객에게 보내지 않은 내부 초안',
      status: 'draft', statusLabel: STATUS.draft.label, tone: STATUS.draft.tone,
      amount: '미산정', owner: proposal.by, updated: stamp(proposal.savedAt), updatedAt: proposal.savedAt, keywords: opportunity.id,
    })
  }
  return { rows: rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), targets }
}

export function UtAgreements({ snapshot, navigate }: UtScreenProps) {
  const [filter, setFilter] = useState<AgreementFilter>({ query: '', status: 'all', project: 'all' })
  const { rows, targets } = agreementRows({ snapshot })
  return <section className="ut-workspace" aria-label="제안·합의">
    <div className="ut-scroll"><div className="ut-page uto-page">
      <AgreementsList rows={rows} filter={filter} onFilter={(patch) => setFilter((f) => ({ ...f, ...patch }))}
        statuses={Object.entries(STATUS).map(([id, s]) => ({ id, label: s.label }))}
        desc="견적과 정식 제안의 현재 버전과 상태를 모아 봐요 · 고객 전달·합의·청구는 따로 기록해요 · 기준 12. 21. 11:20"
        onOpen={(row) => { const target = targets[row.id]; if (target) navigate({ ...target, from: 'agreements' }) }} />
    </div></div>
  </section>
}
