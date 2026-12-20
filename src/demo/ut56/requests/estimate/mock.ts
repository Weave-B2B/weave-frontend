/* 산정·견적 모의 데이터와 모의 저장. 실제 API가 생기면 같은 EstimateRepository를 구현해 바꿔 끼운다.
 * 새 버전은 snapshot.local에만 두어 진행자 초기화로 함께 지워진다. 합의 결과는 공통 합의 기록에 쌓는다 */
import { UT_ME, type UtSnapshot } from '../../contract'
import { takeFault, virtualNow } from '../actions'
import { storedExecution } from '../../projects/execution'
import { latest, quoteDocId, UT_APPROVER, type EstimateCase, type Delivery, type EstimateRepository, type QuoteApproval, type EstimateVersion, type QuoteVersion } from './model'

const LOCAL_KEY = 'estimate.data'
const kst = (date: string, time: string) => `${date}T${time}:00+09:00`
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const BY = `${UT_ME} PM`

type Overlay = { estimates?: EstimateVersion[]; quotes?: QuoteVersion[]; reviewSavedAt?: string; deliveries?: Delivery[]; approvals?: QuoteApproval[] }
const overlays = (snapshot: UtSnapshot) => (snapshot.local[LOCAL_KEY] || {}) as Record<string, Overlay>
const key = (requestId: string, itemId: string) => `${requestId}/${itemId}`

const WORK = [
  { id: 'W-1', title: '2회 연속 실패 판정 로직', note: '집계 기간 결제 주기 1회 기준으로 범위를 정했어요', role: '개발', hours: 8, assumption: false },
  { id: 'W-2', title: 'SMS 추가 발송 연동', note: 'R-2와 겹칠 수 있는 공통 작업 · R-3만으로도 필요해 전액 넣었어요', role: '개발', hours: 6, assumption: true, after: 'W-1' },
  { id: 'W-3', title: '발송 이력 확인 QA', note: '추가 발송 결과가 발송 이력에 남는지 확인', role: 'QA', hours: 3, assumption: true, after: 'W-2' },
]
const QUOTE = {
  scope: '2회 연속 결제에 실패한 회원에게 SMS를 한 번 더 보내요. 발송 결과는 발송 이력에서 볼 수 있어요.',
  conditions: '집계 기간은 결제 주기 1회예요. 자동 재시도는 실패 횟수에 넣지 않아요. 발송 채널은 SMS예요.',
  exclusions: 'VIP 고객용 SMS 추가(R-2)와 기존 결제 실패 안내 문구 변경(R-1)은 이번 견적에 넣지 않았어요.',
}

type Base = Omit<EstimateCase, 'estimates' | 'quotes' | 'review' | 'agreement' | 'execution' | 'deliveries' | 'approvals'> & { estimates: EstimateVersion[]; quotes: QuoteVersion[]; reviewStartedAt: string }
const back = { from: 'requests' as const }
const BASES: Base[] = [{
  requestId: 'CR-042', itemId: 'R-3', itemTitle: '2회 연속 결제 실패 시 추가 발송', projectId: 'P-01', requestTitle: '결제 실패 안내 메시지 변경 요청',
  targets: [
    { id: 'R-3', title: '2회 연속 결제 실패 시 추가 발송', badge: '확정 · 추가 비용 협의', tone: 'success', included: true },
    { id: 'R-2', title: 'VIP 고객용 SMS 추가', badge: '확정 · 무상 지원', tone: 'success', reason: '무상 지원 확정이라', included: false },
    { id: 'R-1', title: '기존 결제 실패 안내 문구 변경', badge: '검토함', tone: 'neutral', reason: '추가 비용 협의 판단이 아니라', included: false },
  ],
  basisSummary: '추가 비용 협의로 확정한 항목이에요. 계약 조건에서 결제 실패 횟수 누적 집계는 범위에서 빠져 있어요.',
  basis: [
    { label: '판단', value: '추가 비용 협의 · 판단 v1 · 12. 20. 12:46 · 김하늘 PM', link: { label: '판단 기록 열기', target: { screen: 'requests', requestId: 'CR-042', itemId: 'R-3' } } },
    { label: '고객 요구 원문', value: 'CR-042 원문의 R-3 문단', link: { label: '원문 열기', target: { screen: 'requests', requestId: 'CR-042', itemId: 'R-3' } } },
    { label: '계약 조건', value: '기능명세서 v1.0 14쪽 · 결제 실패 횟수 누적 집계 제외', link: { label: '당시 버전 열기', target: { screen: 'projects', projectId: 'P-01', tab: 'docs', itemId: 'DOC-SPEC', ...back } } },
    { label: '기준선', value: '프로젝트 기준선 v1.0 (판단 당시)', link: { label: '기준선 열기', target: { screen: 'projects', projectId: 'P-01', tab: 'docs', itemId: 'DOC-BASELINE', ...back } } },
  ],
  conditions: [
    { label: '집계 기간', value: '결제 주기 1회', source: '고객 회신으로 확인 · 12. 21. 10:12 · 초안 v2' },
    { label: '자동 재시도 포함 여부', value: '포함 안 함', source: 'PM 확인 · 12. 20. 16:35' },
    { label: '발송 채널', value: 'SMS', source: '요청 원문 R-3 문단에서 확인했어요' },
  ],
  estimates: [
    { version: 1, savedAt: kst('2026-12-20', '16:40'), by: BY, work: WORK.map((row) => row.id === 'W-1' ? { ...row, note: '집계 기간은 고객 확인 전이라 결제 주기 1회로 가정했어요', assumption: true } : { ...row }) },
    { version: 2, savedAt: kst('2026-12-21', '10:20'), by: BY, work: WORK.map((row) => ({ ...row })) },
  ],
  reviewStartedAt: kst('2026-12-21', '10:25'),
  quotes: [
    { version: 1, savedAt: kst('2026-12-21', '10:40'), by: BY, estimateVersion: 2, title: '2회 연속 결제 실패 시 SMS 추가 발송', ...QUOTE },
    { version: 2, savedAt: kst('2026-12-21', '10:48'), by: BY, estimateVersion: 2, title: '결제 2회 연속 실패 회원 SMS 추가 발송', ...QUOTE, amount: 1320000 },
  ],
  agreementVersion: 2,
  evidence: [
    { id: 'mail', label: '이서진 매니저 메일 · 12. 21. 11:00', quote: '견적 v2 내용으로 진행해 주세요' },
    { id: 'call', label: '통화 메모 · 12. 21. 10:55', quote: '금액이 정해지면 다시 연락 주세요' },
  ],
}]

export const hasEstimate = (requestId: string, itemId: string) => BASES.some((b) => b.requestId === requestId && b.itemId === itemId)
/** 산정·견적이 있는 요청 항목 (제안·합의 목록용) */
export const estimateKeys = () => BASES.map((b) => ({ requestId: b.requestId, itemId: b.itemId }))

let busy = false
const guarded = async (fault: string, run: () => void) => {
  if (busy) return { ok: false } as const
  busy = true
  await wait(1200)
  busy = false
  if (takeFault(fault)) return { ok: false } as const
  run()
  return { ok: true } as const
}

export const mockEstimates: EstimateRepository = {
  load(snapshot, requestId, itemId) {
    const base = BASES.find((b) => b.requestId === requestId && b.itemId === itemId)
    if (!base) return null
    const overlay = overlays(snapshot)[key(requestId, itemId)] || {}
    const { reviewStartedAt, ...rest } = base
    const family = quoteDocId(requestId, 0).replace(/-v0$/, '-v')
    const agreement = snapshot.agreements.find((record) => record.docId.startsWith(family))
    const stored = storedExecution(snapshot)
    return { ...rest, estimates: [...base.estimates, ...(overlay.estimates || [])], quotes: [...base.quotes, ...(overlay.quotes || [])], review: { startedAt: reviewStartedAt, savedAt: overlay.reviewSavedAt }, deliveries: [...(overlay.deliveries || [])].reverse(), approvals: overlay.approvals || [],
      agreement, execution: agreement?.result === '합의' ? !stored.assignee ? '담당 지정 대기' : !stored.task ? '연동 업무 연결 대기' : '연결됨' : undefined }
  },
  async saveEstimate({ requestId, itemId, work, baseVersion }, { snapshot, dispatch }) {
    if (busy) return { ok: false }
    busy = true
    await wait(1200)
    busy = false
    const all = overlays(snapshot)
    const current = all[key(requestId, itemId)] || {}
    const saved = [...(current.estimates || [])]
    const push = (rows: typeof work) => saved.push({ version: latest(mockEstimates.load(snapshot, requestId, itemId)!.estimates).version + saved.length - (current.estimates?.length || 0) + 1, savedAt: virtualNow(), by: BY, work: rows })
    // 진행자 시험: 다른 탭에서 먼저 저장한 버전이 생긴 것으로 만든다
    if (takeFault('est-conflict')) {
      const head = latest(mockEstimates.load(snapshot, requestId, itemId)!.estimates)
      push(head.work.map((row) => row.id === 'W-2' ? { ...row, note: `${row.note} · 기존 SMS 발송 모듈을 쓰는 전제` } : { ...row }))
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, estimates: saved } } })
      return { ok: false, conflict: true }
    }
    if (takeFault('estimate')) return { ok: false }
    if (baseVersion && baseVersion !== latest(mockEstimates.load(snapshot, requestId, itemId)!.estimates).version) return { ok: false, conflict: true }
    push(work)
    dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, estimates: saved } } })
    return { ok: true }
  },
  saveReview({ requestId, itemId }, { snapshot, dispatch }) {
    return guarded('est-review', () => {
      const all = overlays(snapshot)
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...all[key(requestId, itemId)], reviewSavedAt: virtualNow() } } })
    })
  },
  saveQuote({ requestId, itemId, fields }, { snapshot, dispatch }) {
    return guarded('quote', () => {
      const all = overlays(snapshot)
      const current = all[key(requestId, itemId)] || {}
      const loaded = mockEstimates.load(snapshot, requestId, itemId)!
      const quote = { ...fields, version: latest(loaded.quotes).version + 1, savedAt: virtualNow(), by: BY, estimateVersion: latest(loaded.estimates).version }
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, quotes: [...(current.quotes || []), quote] } } })
    })
  },
  recordDelivery({ requestId, itemId, ...input }, { snapshot, dispatch }) {
    return guarded('deliver', () => {
      const all = overlays(snapshot)
      const current = all[key(requestId, itemId)] || {}
      const delivery: Delivery = { ...input, to: input.to.trim(), at: input.at.trim(), note: input.note?.trim() || undefined, savedAt: virtualNow(), by: BY }
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, deliveries: [...(current.deliveries || []), delivery] } } })
    })
  },
  requestApproval({ requestId, itemId, quoteVersion, memo }, { snapshot, dispatch }) {
    return guarded('approval', () => {
      const all = overlays(snapshot)
      const current = all[key(requestId, itemId)] || {}
      const approval: QuoteApproval = { quoteVersion, requestedAt: virtualNow(), requestedBy: BY, approver: UT_APPROVER, memo: memo?.trim() || undefined }
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, approvals: [...(current.approvals || []).filter((a) => a.quoteVersion !== quoteVersion), approval] } } })
    })
  },
  approveQuote({ requestId, itemId, quoteVersion, reason }, { snapshot, dispatch }) {
    return guarded('approve', () => {
      const all = overlays(snapshot)
      const current = all[key(requestId, itemId)] || {}
      dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: { ...current, approvals: (current.approvals || []).map((a) => a.quoteVersion === quoteVersion ? { ...a, approvedAt: virtualNow(), reason: reason.trim() } : a) } } })
    })
  },
  recordAgreement({ eventId, ...record }, { dispatch }) {
    return guarded('agree', () => dispatch({ type: 'recordAgreement', eventId, record: { ...record, at: virtualNow() } }))
  },
}
