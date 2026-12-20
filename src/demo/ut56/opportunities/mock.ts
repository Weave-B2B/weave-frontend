/* 제안 기회 모의 데이터와 모의 저장. 실제 API가 생기면 같은 OpportunityRepository를 구현해 바꿔 끼운다.
 * 바뀐 상태는 snapshot.local에만 두어 진행자 초기화로 함께 지워진다 */
import { UT_ME, type UtAction, type UtRequest, type UtSnapshot } from '../contract'
import { newEventId, takeFault, virtualNow } from '../requests/actions'
import { STATUS_LABEL, canLink, canPropose, changedFields, proposalReady, stamp, type Evidence, type Opportunity, type OpportunityEvent, type OpportunityRepository, type OpportunityStatus, type ProposalVersion, type RegisterInput, type Relation } from './model'

const LOCAL_KEY = 'opportunities.data'
const kst = (date: string, time: string) => `${date}T${time}:00+09:00`
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const ADDED_KEY = 'opportunities.added'
type Added = { id: string; at: string } & RegisterInput
const added = (snapshot: UtSnapshot) => (snapshot.local[ADDED_KEY] || []) as Added[]

const PROPOSAL_KEY = 'opportunities.proposals'
const proposals = (snapshot: UtSnapshot) => (snapshot.local[PROPOSAL_KEY] || {}) as Record<string, ProposalVersion[]>

type Overlay = { status?: OpportunityStatus; owner?: string; updatedAt?: string; linkedRequestId?: string; history?: OpportunityEvent[] }
const overlays = (snapshot: UtSnapshot) => (snapshot.local[LOCAL_KEY] || {}) as Record<string, Overlay>

type Base = Omit<Opportunity, 'evidence' | 'relations'> & { evidence: (snapshot: UtSnapshot) => Evidence[]; relations: (snapshot: UtSnapshot) => Relation[]; interestBody?: string }

const original = (snapshot: UtSnapshot, requestId: string, description: string): Evidence[] => {
  const request = snapshot.requests.find((r) => r.id === requestId)
  return request ? [{ kind: 'original', title: `${request.id} ${request.title}`, description, badge: '요청 원문', meta: `${request.requester} · ${stamp(request.receivedAt)} 수신`, action: '원문 보기',
    target: { screen: 'requests', requestId, from: 'opportunities' } }] : []
}
const judgment = (snapshot: UtSnapshot, requestId: string, itemId: string): Evidence[] => {
  const item = snapshot.requests.find((r) => r.id === requestId)?.items.find((i) => i.id === itemId)
  if (!item) return []
  const entry = snapshot.history.find((h) => h.requestId === requestId && h.itemIds.includes(itemId))
  const state = item.status === 'decided' ? `확정 · ${item.judgment?.label}` : item.status === 'held' ? '보류' : item.status === 'reviewed' ? '검토함' : '판단 전'
  return [{ kind: 'judgment', title: `${requestId} ${itemId} ${item.title}`, description: item.status === 'needs-judgment' ? '아직 담당자 판단이 없어요' : `${state}${item.judgment?.note ? ` · ${item.judgment.note}` : ''}`,
    badge: '판단', meta: entry ? `${entry.actor} PM · ${stamp(entry.at)}` : '판단 기록 없음', action: '판단 기록 열기', target: { screen: 'requests', requestId, itemId, from: 'opportunities' } }]
}
const specDoc: Evidence = { kind: 'document', title: '기능명세서 v1.0 14쪽', description: '결제 실패 안내는 전체 회원 공통 문구 1종이에요 · 등급별 분리 없음', badge: '계약 문서', meta: '계약 기준 문서 · 11. 3. 확정', action: '문서 보기',
  target: { screen: 'projects', projectId: 'P-01', tab: 'docs', itemId: 'DOC-SPEC', from: 'opportunities' } }

const noEstimate: Relation[] = [
  { badge: '산정', title: '이 기회 전용 산정 없음', description: '금액·공수 미산정 · 요청으로 연결한 뒤 그 요청에서 산정해요' },
  { badge: '견적', title: '이 기회의 견적 없음', description: '고객 전달·합의는 견적 상태로 따로 보여요' },
]
const relatedRequest = (requestId: string, itemId?: string, title?: string): Relation => ({ badge: '관련 요청', title: `${requestId}${itemId ? ` ${itemId}` : ''} ${title || ''}`.trim(), description: '기존 요청이에요 · 이 기회로 바뀌지 않아요',
  action: { label: '요청 열기', target: { screen: 'requests', requestId, itemId, from: 'opportunities' } } })
const itemTitle = (snapshot: UtSnapshot, requestId: string, itemId?: string) => {
  const request = snapshot.requests.find((r) => r.id === requestId)
  return itemId ? request?.items.find((i) => i.id === itemId)?.title : request?.title
}

const AI_NOTE = '접근할 수 있는 요청·판단·계약 문서만 봤어요 · 이 결과는 후보이고 판단은 담당자가 해요'

const BASE: Base[] = [
  { id: 'OPP-12', title: 'VIP 등급별 결제 안내 분리 제안', origin: 'ai', projectId: 'P-01', customer: '베리온 커머스', status: 'adopted', owner: '김하늘 PM', updatedAt: kst('2026-12-21', '11:05'),
    evidenceSummary: '근거 3건 · CR-042 R-2 외', evidenceNote: '고객 관심 확인 (12. 21. 메일)',
    discovery: '베리온 커머스가 CR-042에서 VIP 고객에게만 결제 실패 안내를 따로 보내 달라고 했어요. 회원 등급별로 안내 채널과 문구를 나누는 일은 기능명세서 v1.0 14쪽 범위에 없어요. 등급별 결제 안내를 하나의 기능으로 제안할 여지가 있어요.',
    analysisNote: `AI 분석 결과 · 12. 20. 15:10 AI 탐색 · ${AI_NOTE}`,
    evidence: (s) => [...original(s, 'CR-042', 'VIP 고객에게는 별도 SMS를 보내고, 두 번 연속 결제 실패 시 추가 발송을 원해요'), ...judgment(s, 'CR-042', 'R-2'), specDoc],
    relations: (s) => [relatedRequest('CR-042', 'R-2', itemTitle(s, 'CR-042', 'R-2')), ...noEstimate],
    checks: ['고객 실제 필요 · 12. 21. 메일로 관심 확인', '계약 범위 · 밖 (기능명세서 v1.0 14쪽)', '예상 효과(정성) · VIP 결제 이탈 감소 가능, 수치 없음', '금액·공수 · 미산정'],
    history: [{ at: kst('2026-12-21', '11:05'), label: '채택 · 김하늘 PM · 고객 관심 확인' }, { at: kst('2026-12-21', '09:30'), label: '검토 시작 · 김하늘 PM' }, { at: kst('2026-12-20', '15:10'), label: '새 후보 · AI 탐색' }],
    customerInterest: { source: '이서진 매니저 메일', at: kst('2026-12-21', '09:12') }, suggestedRequestTitle: 'VIP 등급별 결제 실패 안내 분리',
    interestBody: 'VIP 고객은 등급에 맞춰 결제 실패 안내 채널과 문구를 따로 받으면 좋겠습니다. 가능한 방법과 일정을 알려 주세요.' },
  { id: 'OPP-11', title: '해지 직전 재결제 안내 제안', origin: 'ai', projectId: 'P-01', customer: '베리온 커머스', status: 'new', updatedAt: kst('2026-12-21', '08:40'), updatedNote: 'AI 탐색',
    evidenceSummary: '근거 2건 · CR-043 외', evidenceNote: '고객 관심 미확인',
    discovery: 'CR-043에서 해지 사유 선택지를 늘려 달라는 요청이 들어왔어요. 해지 직전 고객에게 재결제 안내를 먼저 보여 주는 기능은 지금 계약에 없어요.',
    analysisNote: `AI 분석 결과 · 12. 21. 08:40 AI 탐색 · ${AI_NOTE}`,
    evidence: (s) => [...original(s, 'CR-043', '해지 사유 선택지를 늘려 달라고 했어요'), specDoc],
    relations: (s) => [relatedRequest('CR-043', undefined, itemTitle(s, 'CR-043')), ...noEstimate],
    checks: ['고객 실제 필요 · 확인 전', '계약 범위 · 확인 전', '금액·공수 · 미산정'],
    history: [{ at: kst('2026-12-21', '08:40'), label: '새 후보 · AI 탐색' }] },
  { id: 'OPP-10', title: '정산 리포트 정기 발송 제안', origin: 'ai', projectId: 'P-01', customer: '베리온 커머스', status: 'reviewing', owner: '김하늘 PM', updatedAt: kst('2026-12-20', '17:30'),
    evidenceSummary: '근거 2건 · CR-041 외', evidenceNote: '같은 요청이 매월 반복돼요',
    discovery: '베리온 커머스가 CR-041에서 11월 정산 리포트에 열 추가를 요청했어요. 지난 요청에서도 정산 리포트를 따로 요청한 기록이 있어, 매월 반복되는 요청을 정기 발송으로 묶는 제안 후보로 정리했어요.',
    analysisNote: `AI 분석 결과 · 12. 20. 17:10 AI 탐색 · ${AI_NOTE}`,
    evidence: (s) => [...original(s, 'CR-041', '11월 정산 리포트에 결제 수단별 실패 건수 열을 넣어 달라고 했어요'),
      { ...specDoc, title: '기능명세서 v1.0 18쪽', description: '정산 리포트는 요청할 때 수동으로 보내요 · 정기 발송 없음' }],
    relations: (s) => [relatedRequest('CR-041', undefined, itemTitle(s, 'CR-041')), ...noEstimate],
    checks: ['고객 실제 필요 · 아직 확인 전', '계약 범위 · 밖 (기능명세서 v1.0 18쪽)', '예상 효과(정성) · 매월 같은 요청 처리 감소 가능, 수치 없음', '금액·공수 · 미산정'],
    history: [{ at: kst('2026-12-20', '17:30'), label: '검토 시작 · 김하늘 PM' }, { at: kst('2026-12-20', '17:10'), label: '새 후보 · AI 탐색' }] },
  { id: 'OPP-09', title: '관리자 권한 그룹 세분화 제안', origin: 'ai', projectId: 'P-02', customer: '루멘 클래스', status: 'new', updatedAt: kst('2026-12-20', '18:10'), updatedNote: 'AI 탐색',
    evidenceSummary: '근거 1건 · CR-040', evidenceNote: '기존 요청과 겹칠 수 있어요',
    discovery: 'CR-040에서 관리자 권한 그룹을 나눠 달라는 문의가 왔어요. 이미 받은 요청과 겹칠 수 있어 담당자 확인이 필요해요.',
    analysisNote: `AI 분석 결과 · 12. 20. 18:10 AI 탐색 · ${AI_NOTE}`,
    evidence: (s) => original(s, 'CR-040', '관리자 권한 그룹을 나눠 달라고 문의했어요'),
    relations: (s) => [relatedRequest('CR-040', undefined, itemTitle(s, 'CR-040')), ...noEstimate],
    checks: ['고객 실제 필요 · 확인 전', '기존 요청과 중복 · 확인 전', '금액·공수 · 미산정'],
    history: [{ at: kst('2026-12-20', '18:10'), label: '새 후보 · AI 탐색' }] },
  { id: 'OPP-08', title: '결제 실패 알림 채널 확대 제안', origin: 'pm', projectId: 'P-01', customer: '베리온 커머스', status: 'held', owner: '김하늘 PM', updatedAt: kst('2026-12-21', '10:20'),
    evidenceSummary: '근거 1건 · CR-042 R-3', evidenceNote: '고객 답변을 기다려요',
    discovery: '두 번 연속 결제에 실패한 고객에게 추가 안내를 보내 달라는 요청에서, 알림 채널을 넓히는 제안을 직접 등록했어요.',
    analysisNote: 'PM 등록 · 12. 21. 10:20 김하늘 PM',
    evidence: (s) => judgment(s, 'CR-042', 'R-3'),
    relations: (s) => [relatedRequest('CR-042', 'R-3', itemTitle(s, 'CR-042', 'R-3')), ...noEstimate],
    checks: ['고객 실제 필요 · 답변 대기', '금액·공수 · 미산정'],
    history: [{ at: kst('2026-12-21', '10:20'), label: '보류 · 김하늘 PM · 고객 답변 대기' }, { at: kst('2026-12-21', '10:10'), label: 'PM 등록 · 김하늘 PM' }] },
  { id: 'OPP-07', title: '쿠폰 중복 적용 방지 개선 제안', origin: 'ai', projectId: 'P-01', customer: '베리온 커머스', status: 'rejected', owner: '김하늘 PM', updatedAt: kst('2026-12-19', '16:05'),
    evidenceSummary: '근거 1건 · CR-039', evidenceNote: '오류 수정은 기존 계약 범위예요',
    discovery: '쿠폰이 중복 적용되는 오류를 막는 개선을 후보로 찾았어요.',
    analysisNote: `AI 분석 결과 · 12. 19. 14:20 AI 탐색 · ${AI_NOTE}`,
    evidence: (s) => original(s, 'CR-039', '쿠폰이 중복 적용되는 오류를 확인해 달라고 했어요'),
    relations: (s) => [relatedRequest('CR-039', undefined, itemTitle(s, 'CR-039')), ...noEstimate],
    checks: ['계약 범위 · 안 (오류 수정)', '금액·공수 · 해당 없음'],
    history: [{ at: kst('2026-12-19', '16:05'), label: '기각 · 김하늘 PM · 기존 계약 범위' }, { at: kst('2026-12-19', '14:20'), label: '새 후보 · AI 탐색' }] },
]

const registered = (snapshot: UtSnapshot, item: Added): Base => ({
  id: item.id, title: item.title, origin: 'pm', projectId: item.projectId, customer: snapshot.projects.find((p) => p.id === item.projectId)?.customer || '', status: 'new', owner: `${UT_ME} PM`, updatedAt: item.at,
  evidenceSummary: `근거 1건${item.relatedRequestId ? ` · ${item.relatedRequestId}` : ''}`, evidenceNote: 'PM이 직접 등록',
  discovery: item.evidence, analysisNote: `PM 등록 · ${stamp(item.at)} · 담당자가 적은 근거예요. AI 분석 결과가 아니에요`,
  evidence: (s) => item.relatedRequestId ? original(s, item.relatedRequestId, '함께 보면 좋은 기존 요청이에요') : [],
  relations: (s) => [...(item.relatedRequestId ? [relatedRequest(item.relatedRequestId, undefined, itemTitle(s, item.relatedRequestId))] : []), ...noEstimate],
  checks: ['고객 실제 필요 · 확인 전', '계약 범위 · 확인 전', '금액·공수 · 미산정'],
  history: [{ at: item.at, label: `새 후보 · PM 등록 · ${UT_ME} PM` }],
})
const bases = (snapshot: UtSnapshot) => [...added(snapshot).map((item) => registered(snapshot, item)).reverse(), ...BASE]

const linkedRelation = (snapshot: UtSnapshot, requestId: string): Relation => {
  const request = snapshot.requests.find((r) => r.id === requestId)
  return { badge: '고객 요청 연결', title: `${requestId} ${request?.title || ''}`.trim(), description: '새 요청 · 원문 검토 전',
    action: { label: '요청 열기', target: { screen: 'requests', requestId, from: 'opportunities' } } }
}

const build = (snapshot: UtSnapshot, base: Base): Opportunity => {
  const overlay = overlays(snapshot)[base.id] || {}
  const { evidence, relations, interestBody: _body, ...rest } = base
  const linkedRequestId = overlay.linkedRequestId
  const interest: Relation[] = linkedRequestId ? [linkedRelation(snapshot, linkedRequestId)]
    : base.customerInterest ? [{ badge: '고객 요청 연결', title: '연결된 고객 요청 없음', description: `고객 관심은 ${stamp(base.customerInterest.at)} ${base.customerInterest.source}로 확인했어요` }] : []
  return {
    ...rest,
    status: overlay.status || base.status,
    owner: overlay.owner || base.owner,
    updatedAt: overlay.updatedAt || base.updatedAt,
    updatedNote: overlay.updatedAt ? undefined : base.updatedNote,
    linkedRequestId,
    history: [...(overlay.history || []), ...base.history],
    evidence: evidence(snapshot),
    relations: [...relations(snapshot), ...interest],
  }
}

const patch = (snapshot: UtSnapshot, dispatch: (action: UtAction) => void, id: string, change: (current: Overlay) => Overlay) => {
  const all = overlays(snapshot)
  dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [id]: change(all[id] || {}) } })
}

const nextRequestId = (snapshot: UtSnapshot) => `CR-${String(Math.max(...snapshot.requests.map((r) => Number(r.id.replace('CR-', '')) || 0)) + 1).padStart(3, '0')}`

const busy = new Set<string>()

export const mockOpportunities: OpportunityRepository = {
  list: (snapshot) => bases(snapshot).map((base) => build(snapshot, base)),

  review: async ({ opportunityId, status, reason }, { snapshot, dispatch }) => {
    if (busy.has(opportunityId)) return { ok: false, reason: 'duplicate' }
    busy.add(opportunityId)
    await wait(1200)
    busy.delete(opportunityId)
    if (takeFault('review')) return { ok: false, reason: 'failed' }
    const at = virtualNow()
    patch(snapshot, dispatch, opportunityId, (current) => ({ ...current, status, owner: current.owner || `${UT_ME} PM`, updatedAt: at,
      history: [{ at, label: `${STATUS_LABEL[status]} · ${UT_ME} PM${reason?.trim() ? ` · ${reason.trim()}` : ''}` }, ...(current.history || [])] }))
    return { ok: true }
  },

  linkRequest: async ({ opportunityId, title }, { snapshot, dispatch }) => {
    const base = bases(snapshot).find((b) => b.id === opportunityId)
    const current = base && build(snapshot, base)
    if (!base || !current || !canLink(current) || !title.trim() || busy.has(opportunityId)) return { ok: false, reason: 'not-allowed' }
    busy.add(opportunityId)
    await wait(700)
    busy.delete(opportunityId)
    if (takeFault('link')) return { ok: false, reason: 'failed' }
    const project = snapshot.projects.find((p) => p.id === base.projectId)
    const request: UtRequest = {
      id: nextRequestId(snapshot), projectId: base.projectId, title: title.trim(), customer: project?.customer || base.customer, requester: base.customerInterest!.source.replace(/ 메일$/, ''),
      channel: 'mail', receivedAt: base.customerInterest!.at, unread: true, body: base.interestBody || '', itemsState: 'none', items: [], baseStatus: 'needs-me',
    }
    dispatch({ type: 'linkOpportunity', eventId: newEventId(), opportunityId, request })
    const at = virtualNow()
    patch(snapshot, dispatch, opportunityId, (overlay) => ({ ...overlay, linkedRequestId: request.id,
      history: [{ at, label: `고객 요청 ${request.id} 연결 · ${UT_ME} PM` }, ...(overlay.history || [])] }))
    return { ok: true, requestId: request.id }
  },

  register: async (input, { snapshot, dispatch }) => {
    if (!input.title.trim() || !input.evidence.trim() || busy.has('register')) return { ok: false, reason: 'not-allowed' }
    busy.add('register')
    await wait(800)
    busy.delete('register')
    if (takeFault('register')) return { ok: false, reason: 'failed' }
    const id = `OPP-${Math.max(...bases(snapshot).map((b) => Number(b.id.replace('OPP-', '')) || 0)) + 1}`
    const item: Added = { id, at: virtualNow(), title: input.title.trim(), projectId: input.projectId, evidence: input.evidence.trim(), relatedRequestId: input.relatedRequestId || undefined }
    dispatch({ type: 'setLocal', key: ADDED_KEY, value: [...added(snapshot), item] })
    return { ok: true, opportunityId: id }
  },

  proposals: (snapshot, opportunityId) => proposals(snapshot)[opportunityId] || [],

  saveProposal: async ({ opportunityId, fields }, { snapshot, dispatch }) => {
    const base = bases(snapshot).find((b) => b.id === opportunityId)
    if (!base || !canPropose(build(snapshot, base)) || !proposalReady(fields)) return { ok: false, reason: 'failed' }
    const key = `proposal:${opportunityId}`
    if (busy.has(key)) return { ok: false, reason: 'duplicate' }
    busy.add(key)
    await wait(1200)
    busy.delete(key)
    if (takeFault('proposal')) return { ok: false, reason: 'failed' }
    const all = proposals(snapshot)
    const versions = all[opportunityId] || []
    const at = virtualNow()
    const trimmed = { title: fields.title.trim(), value: fields.value.trim(), scope: fields.scope.trim() }
    const next: ProposalVersion = { ...trimmed, version: versions.length + 1, savedAt: at, by: `${UT_ME} PM`, changed: changedFields(versions[0], trimmed) }
    dispatch({ type: 'setLocal', key: PROPOSAL_KEY, value: { ...all, [opportunityId]: [next, ...versions] } })
    patch(snapshot, dispatch, opportunityId, (overlay) => ({ ...overlay,
      history: [{ at, label: `정식 제안 초안 v${next.version} 저장 · ${UT_ME} PM · 기회 상태는 그대로` }, ...(overlay.history || [])] }))
    return { ok: true }
  },
}
