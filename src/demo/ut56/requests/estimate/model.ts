/* 산정 → 견적 검토 → 견적 초안 — 화면이 쓰는 모양과 데이터 접근 약속. 모의 구현은 mock.ts, 실제 API는 같은 약속으로 바꿔 끼운다 */
import type { UtAction, UtAgreementRecord, UtAgreementResult, UtRoute, UtSnapshot } from '../../contract'

export type EstimateTab = 'estimate' | 'review' | 'quote'
export const ESTIMATE_TABS: Record<EstimateTab, string> = { estimate: '산정', review: '견적 검토', quote: '견적 초안' }
export const isEstimateTab = (tab?: string): tab is EstimateTab => !!tab && tab in ESTIMATE_TABS
export const estimateCrumb = (route: UtRoute) => isEstimateTab(route.tab) && route.requestId && route.itemId ? `${route.requestId} · ${route.itemId} ${ESTIMATE_TABS[route.tab]}` : undefined

export type Link = { label: string; target: UtRoute }
export type Target = { id: string; title: string; badge: string; tone: 'success' | 'neutral'; reason?: string; included: boolean }
export type BasisRow = { label: string; value: string; link?: Link }
export type Condition = { label: string; value: string; source: string }
/** after: 먼저 끝나야 하는 작업 */
export type WorkRow = { id: string; title: string; note: string; role: string; hours: number | null; assumption: boolean; after?: string }
export type EstimateVersion = { version: number; savedAt: string; by: string; work: WorkRow[] }
export type QuoteFields = { title: string; scope: string; conditions: string; exclusions: string }
export type QuoteVersion = QuoteFields & { version: number; savedAt: string; by: string; estimateVersion: number; amount?: number }
/** 고객 전달 전 내부 확인. 요청한 버전에만 걸리고, 견적을 고치면 새 버전에서 다시 요청한다 */
export type QuoteApproval = { quoteVersion: number; requestedAt: string; requestedBy: string; approver: string; memo?: string; approvedAt?: string; reason?: string }
export const UT_APPROVER = '박도윤 팀장'
export type Evidence = { id: string; label: string; quote: string }
/** 이미 고객에게 전달한 사실만 남긴다. Ziper는 보내지 않고, 합의도 아니다 */
export type DeliveryMethod = '메일' | '회의·통화' | '기타'
export const DELIVERY_METHODS: { id: DeliveryMethod; description: string }[] = [
  { id: '메일', description: '회사 메일로 견적 문서를 보냈어요' },
  { id: '회의·통화', description: '회의나 통화에서 견적 내용을 설명했어요' },
  { id: '기타', description: '메신저 등 다른 방법' },
]
export type DeliveryInput<M extends string = DeliveryMethod> = { quoteVersion: number; method: M; to: string; at: string; note?: string }
export type Delivery = DeliveryInput & { savedAt: string; by: string }
export type ExecutionStatus = '담당 지정 대기' | '연동 업무 연결 대기' | '연결됨'

export type EstimateCase = {
  requestId: string
  itemId: string
  itemTitle: string
  projectId: string
  requestTitle: string
  targets: Target[]
  basisSummary: string
  basis: BasisRow[]
  conditions: Condition[]
  estimates: EstimateVersion[]
  review: { startedAt: string; savedAt?: string }
  quotes: QuoteVersion[]
  /** 고객 응답이 가리키는 견적 버전. 합의 결과는 이 버전에 기록한다 */
  agreementVersion: number
  evidence: Evidence[]
  agreement?: UtAgreementRecord
  execution?: ExecutionStatus
  deliveries: Delivery[]
  approvals: QuoteApproval[]
}

/** conflict: 다른 곳에서 먼저 저장한 버전이 있어 저장하지 않았다 */
export type SaveResult = { ok: true } | { ok: false; conflict?: boolean }
export type Ctx = { snapshot: UtSnapshot; dispatch: (action: UtAction) => void }
export type EstimateRepository = {
  load: (snapshot: UtSnapshot, requestId: string, itemId: string) => EstimateCase | null
  saveEstimate: (input: { requestId: string; itemId: string; work: WorkRow[]; baseVersion?: number }, ctx: Ctx) => Promise<SaveResult>
  saveReview: (input: { requestId: string; itemId: string }, ctx: Ctx) => Promise<SaveResult>
  saveQuote: (input: { requestId: string; itemId: string; fields: QuoteFields }, ctx: Ctx) => Promise<SaveResult>
  recordDelivery: (input: { requestId: string; itemId: string } & DeliveryInput, ctx: Ctx) => Promise<SaveResult>
  requestApproval: (input: { requestId: string; itemId: string; quoteVersion: number; memo?: string }, ctx: Ctx) => Promise<SaveResult>
  approveQuote: (input: { requestId: string; itemId: string; quoteVersion: number; reason: string }, ctx: Ctx) => Promise<SaveResult>
  recordAgreement: (input: { docId: string; projectId: string; result: UtAgreementResult; evidence: string; note?: string; eventId: string }, ctx: Ctx) => Promise<SaveResult>
}

export const AGREEMENT_RESULTS: { id: UtAgreementResult; description: string }[] = [
  { id: '합의', description: '' },
  { id: '보류', description: '고객 답을 더 기다려요. 이유를 남겨요.' },
  { id: '거절', description: '이번에는 진행하지 않아요. 이유를 남겨요.' },
]
/** 견적 버전의 내부 확인 단계 */
export const approvalOf = (data: EstimateCase, version: number) => data.approvals.find((a) => a.quoteVersion === version)
export const needsNote = (result?: UtAgreementResult) => result === '보류' || result === '거절'

export const latest = <T extends { version: number }>(rows: T[]) => rows[rows.length - 1]
export const quoteDocId = (requestId: string, version: number) => `EST-${requestId.replace(/\D/g, '')}-v${version}`
export const docVersion = (docId: string) => Number(docId.slice(docId.lastIndexOf('-v') + 2))
export const totalHours = (work: WorkRow[]) => work.reduce((sum, row) => sum + (row.hours ?? 0), 0)
export const undecided = (work: WorkRow[]) => work.filter((row) => row.hours === null).length
export const assumptions = (work: WorkRow[]) => work.filter((row) => row.assumption)
export const stamp = (iso: string) => {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${kst.getUTCMonth() + 1}. ${kst.getUTCDate()}. ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}
export const clock = (iso: string) => stamp(iso).split(' ').pop()
/** 버전 번호를 한국어 수로 읽을 때의 조사. v1과 · v2와 */
export const josa = (n: number, consonant: string, vowel: string) => [2, 4, 5, 9].includes(n % 10) ? vowel : consonant
