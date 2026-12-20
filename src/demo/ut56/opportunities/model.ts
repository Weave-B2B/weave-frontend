/* 제안 기회 — 화면이 쓰는 모양과 데이터 접근 약속. 모의 구현은 mock.ts, 실제 API는 같은 약속으로 바꿔 끼운다 */
import type { UtAction, UtRoute, UtSnapshot } from '../contract'

export type OpportunityStatus = 'new' | 'reviewing' | 'adopted' | 'held' | 'rejected'
export const STATUS_LABEL: Record<OpportunityStatus, string> = { new: '새 후보', reviewing: '검토 중', adopted: '채택', held: '보류', rejected: '기각' }
export const STATUS_TONE: Record<OpportunityStatus, 'warning' | 'brand' | 'success' | 'neutral'> = { new: 'warning', reviewing: 'brand', adopted: 'success', held: 'neutral', rejected: 'neutral' }
export const STATUS_ORDER: OpportunityStatus[] = ['new', 'reviewing', 'adopted', 'held', 'rejected']
/** 담당자가 고르는 검토 결과. 보류·기각은 이유를 남겨야 저장할 수 있다 */
export type Decision = 'adopted' | 'held' | 'rejected'
export const DECISIONS: { id: Decision; description: string }[] = [
  { id: 'adopted', description: '제안을 준비할 후보로 남겨요. 제안·견적은 따로 만들어요.' },
  { id: 'held', description: '지금 결정하지 않아요. 이유를 남겨요.' },
  { id: 'rejected', description: '이 후보를 더 보지 않아요. 이유를 남겨요.' },
]
export const NEEDS_REASON: Decision[] = ['held', 'rejected']
export const isDecided = (status: OpportunityStatus): status is Decision => DECISIONS.some((d) => d.id === status)

export type Evidence = { kind: 'original' | 'judgment' | 'document'; title: string; description: string; badge: string; meta: string; action: string; target: UtRoute }
export type Relation = { badge: string; title: string; description: string; action?: { label: string; target: UtRoute } }
export type OpportunityEvent = { at: string; label: string }

export type Opportunity = {
  id: string
  title: string
  origin: 'ai' | 'pm'
  projectId: string
  customer: string
  status: OpportunityStatus
  owner?: string
  updatedAt: string
  updatedNote?: string
  evidenceSummary: string
  evidenceNote: string
  discovery: string
  analysisNote: string
  evidence: Evidence[]
  relations: Relation[]
  checks: string[]
  history: OpportunityEvent[]
  /** 고객이 실제로 요청했다고 확인한 출처. 없으면 요청으로 연결할 수 없다 */
  customerInterest?: { source: string; at: string }
  suggestedRequestTitle?: string
  linkedRequestId?: string
}

export type SaveResult = { ok: true } | { ok: false; reason: 'failed' | 'duplicate' }
export type RegisterInput = { title: string; projectId: string; evidence: string; relatedRequestId?: string }
export type RegisterResult = { ok: true; opportunityId: string } | { ok: false; reason: 'failed' | 'not-allowed' }
export type LinkResult = { ok: true; requestId: string } | { ok: false; reason: 'failed' | 'not-allowed' }
type Context = { snapshot: UtSnapshot; dispatch: (action: UtAction) => void }

/** 채택한 기회에서 시작하는 내부 제안 초안. 저장해도 고객에게 보내지 않고 기회 상태는 그대로 둔다 */
export type ProposalFields = { title: string; value: string; scope: string }
export const PROPOSAL_FIELDS: { id: keyof ProposalFields; label: string }[] = [
  { id: 'title', label: '제안 제목' }, { id: 'value', label: '고객에게 줄 가치' }, { id: 'scope', label: '제안 범위' },
]
export type ProposalVersion = ProposalFields & { version: number; savedAt: string; by: string; changed: (keyof ProposalFields)[] }
/** 버전 번호를 한국어 수로 읽을 때의 조사. v1이 · v2가 */
export const josa = (n: number, consonant: string, vowel: string) => [2, 4, 5, 9].includes(n % 10) ? vowel : consonant
export const canPropose = (opportunity: Opportunity) => opportunity.status === 'adopted'
export const proposalReady = (fields: ProposalFields) => PROPOSAL_FIELDS.every((field) => !!fields[field.id].trim())
export const changedFields = (before: ProposalFields | undefined, after: ProposalFields) => before ? PROPOSAL_FIELDS.filter((field) => before[field.id].trim() !== after[field.id].trim()).map((field) => field.id) : []

export type OpportunityRepository = {
  list: (snapshot: UtSnapshot) => Opportunity[]
  review: (input: { opportunityId: string; status: Decision; reason?: string }, context: Context) => Promise<SaveResult>
  /** 고객이 요청한 내용만 요청으로 등록한다. 계약·산정·견적·청구는 바꾸지 않고 고객에게 아무것도 보내지 않는다 */
  linkRequest: (input: { opportunityId: string; title: string }, context: Context) => Promise<LinkResult>
  /** PM이 직접 찾은 후보를 새 후보로만 등록한다. 요청·견적·청구는 만들지 않는다 */
  register: (input: RegisterInput, context: Context) => Promise<RegisterResult>
  /** 최신 버전이 앞에 온다 */
  proposals: (snapshot: UtSnapshot, opportunityId: string) => ProposalVersion[]
  /** 저장할 때마다 새 버전을 만든다. 이전 버전은 남기고 기회 상태는 바꾸지 않는다 */
  saveProposal: (input: { opportunityId: string; fields: ProposalFields }, context: Context) => Promise<SaveResult>
}

/** 12. 21. 11:05 */
export const stamp = (iso: string) => {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${kst.getUTCMonth() + 1}. ${kst.getUTCDate()}. ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}

export const canLink = (opportunity: Opportunity) => opportunity.status === 'adopted' && !!opportunity.customerInterest && !opportunity.linkedRequestId

export const filterOpportunities = (rows: Opportunity[], query: string, status: OpportunityStatus | 'all', project: string) => {
  const q = query.trim().toLowerCase()
  return rows.filter((row) => (status === 'all' || row.status === status) && (project === 'all' || row.projectId === project)
    && (!q || row.title.toLowerCase().includes(q) || row.id.toLowerCase().includes(q) || row.evidenceSummary.toLowerCase().includes(q)))
}
