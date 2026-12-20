/** 투입·청구 합계를 집계한 시각. UT 기준 시각(12. 21.)으로 바꾸지 않는다 */
export const AGGREGATED_AT = '12. 11. 09:00'
export const SYNCED_AT = '12. 11. 08:40'

/** 공통 시드(snapshot.projects)에 없는 프로젝트 화면 전용 값. 없는 프로젝트는 시드 값만으로 그린다 */
export type ProjectExtra = {
  limited?: boolean
  attention?: string
  statusNote?: string
  myActions?: { count: number; note: string } | null
  pipeline?: { label: string; note: string } | null
  actualNote?: string
  planNote?: string
  compareNote?: string
  compareAsOf?: string
  noCompare?: boolean
  lastActivity: string
}

export const PROJECT_EXTRAS: Record<string, ProjectExtra> = {
  'P-01': {
    attention: '확인 필요', statusNote: '기준 범위 12. 3. 이후 미갱신', myActions: { count: 2, note: '결과 확인 외 1건' }, pipeline: { label: '기회 1', note: '요청 집계 확인 필요' },
    actualNote: '12. 3.까지 · 이후 미갱신', planNote: '같은 범위와 기간 · 가상', compareAsOf: '12. 3.까지', lastActivity: '2026-12-21T10:12:00+09:00',
  },
  'P-02': {
    myActions: { count: 1, note: '요청 재판단' }, pipeline: { label: '집계 확인 필요', note: '요청·기회' },
    actualNote: '12. 10.까지 기록', planNote: '1차 범위만 · 대상 다름', noCompare: true, compareNote: '계획과 실제의 대상이 달라요', lastActivity: '2026-12-20T11:20:00+09:00',
  },
  'P-03': { myActions: { count: 0, note: '내 조치 없음' }, pipeline: { label: '기회 0', note: '요청 1건 처리 완료' }, actualNote: '12. 9.까지 기록', planNote: '기준 범위', lastActivity: '2026-12-09T18:00:00+09:00' },
  'P-04': {
    limited: true, myActions: null, pipeline: null, actualNote: '투입 미등록 · 0h 아님', planNote: '기준 범위', compareNote: '실제 투입을 확인할 수 없어요', lastActivity: '2026-12-15T09:00:00+09:00',
  },
  'P-05': { myActions: { count: 0, note: '착수 전' }, pipeline: { label: '기회 0', note: '착수 전' }, actualNote: '착수 전 · 0h 아님', planNote: '기준 공수 없음', compareNote: '실제와 계획이 모두 없어요', lastActivity: '2026-12-01T10:00:00+09:00' },
  'P-06': { myActions: { count: 0, note: '종료됨' }, pipeline: { label: '기회 0', note: '종료됨' }, actualNote: '10. 30. 종료', planNote: '기준 범위', lastActivity: '2026-10-30T18:00:00+09:00' },
}

/** 상세 화면의 정보 카드 한 장: 제목, 항목·값 줄, 아래 설명 */
export type InfoCard = { title: string; rows: [string, string][]; note?: string }
export type DetailLink = { label: string; opportunityId?: string; requestId?: string; itemId?: string; tab?: string; itemKey?: string; workScope?: WorkScope }

export type Billing = { pending: number; unpaid: number; asOf: string; rows: { title: string; period: string; status: '청구 전' | '입금 완료' | '미입금'; scope: string }[] }
export const BILLING: Billing = { pending: 1, unpaid: 0, asOf: '12. 20.', rows: [
  { title: '12월 운영 기본 범위', period: '12. 1. – 12. 31. · 청구 예정 12. 31.', status: '청구 전', scope: '기준 범위' },
  { title: '11월 운영 기본 범위', period: '11. 1. – 11. 30. · 입금 12. 8.', status: '입금 완료', scope: '기준 범위' },
] }

export type Opportunity = {
  id: string; title: string; origin: string; status: string; tone: 'neutral' | 'brand' | 'warning' | 'success' | 'danger'
  evidenceCount: number; evidenceLead: string; owner: string; updated: string
  detail: { sectionDesc: string; cards: [InfoCard, InfoCard]; links: DetailLink[] }
}
export const OPPORTUNITIES: Opportunity[] = [
  { id: 'OPP-12', title: 'VIP 등급별 결제 안내 분리 제안', origin: 'AI 후보', status: '채택', tone: 'success', evidenceCount: 3, evidenceLead: 'CR-042 R-2 외', owner: '김하늘 PM', updated: '12. 21. 11:05',
    detail: { sectionDesc: '조회만 해요 · 후보는 고객 요청이나 확정 매출이 아니에요', cards: [
      { title: '후보', rows: [['검토 상태', '채택'], ['담당', '김하늘 PM'], ['고객 관심', '확인됨 (12. 21. 메일)'], ['금액', '미산정 · 금액 근거 없음'], ['출처', 'AI 후보']], note: '검토와 제안 준비는 제안 기회에서 이어서 해요' },
      { title: '발견 근거 3건', rows: [['근거 1', 'CR-042 R-2 · VIP 고객용 SMS 추가'], ['나머지 2건', '제안 기회 상세에서 확인'], ['요청 연결 뒤', '기회 상태는 그대로예요']], note: '연결된 요청의 산정은 별도 참조값이에요 · 기회 금액에 넣지 않아요' },
    ], links: [{ label: '제안 기회에서 열기', opportunityId: 'OPP-12' }, { label: '근거 요청 보기', requestId: 'CR-042', itemId: 'R-2' }] } },
  { id: 'OPP-11', title: '해지 직전 재결제 안내 제안', origin: 'AI 후보', status: '새 후보', tone: 'brand', evidenceCount: 2, evidenceLead: 'CR-043 외', owner: '담당 미지정', updated: '12. 21. 08:40',
    detail: { sectionDesc: '조회만 해요 · 후보는 고객 요청이나 확정 매출이 아니에요', cards: [
      { title: '후보', rows: [['검토 상태', '새 후보'], ['담당', '담당 미지정'], ['고객 관심', '미확인'], ['금액', '미산정 · 금액 근거 없음'], ['출처', 'AI 탐색 (12. 21. 08:40)']], note: '담당 지정과 검토는 제안 기회에서 해요' },
      { title: '발견 근거 2건', rows: [['근거 1', 'CR-043 · 정기결제 해지 사유 선택지 추가'], ['나머지 1건', '제안 기회 상세에서 확인'], ['요청 연결 뒤', '기회 상태는 그대로예요']] },
    ], links: [{ label: '제안 기회에서 열기', opportunityId: 'OPP-11' }, { label: '근거 요청 보기', requestId: 'CR-043' }] } },
  { id: 'OPP-10', title: '정산 리포트 정기 발송 제안', origin: 'AI 후보', status: '검토 중', tone: 'warning', evidenceCount: 2, evidenceLead: 'CR-041 외', owner: '김하늘 PM', updated: '12. 20. 17:30',
    detail: { sectionDesc: '조회만 해요 · 후보는 고객 요청이나 확정 매출이 아니에요', cards: [
      { title: '후보', rows: [['검토 상태', '검토 중 · 검토 결정 필요'], ['담당', '김하늘 PM'], ['고객 관심', '미확인'], ['금액', '미산정 · 금액 근거 없음'], ['출처', 'AI 후보']], note: '채택·보류·기각은 담당자가 제안 기회에서 정해요' },
      { title: '발견 근거 2건', rows: [['근거 1', 'CR-041 · 11월 정산 리포트 열 추가 요청'], ['근거 2', '11월 정산 데이터 수동 추출 지원 (무상 지원 2.5h)'], ['요청 연결 뒤', '기회 상태는 그대로예요']], note: 'AI가 짚은 후보예요 · 실제 매출이나 고객 요청이 아니에요' },
    ], links: [{ label: '제안 기회에서 열기', opportunityId: 'OPP-10' }, { label: '근거 요청 보기', requestId: 'CR-041' }, { label: '무상 지원 기록 보기', tab: 'work', itemKey: 'SUP-009' }] } },
  { id: 'OPP-08', title: '결제 실패 알림 채널 확대 제안', origin: 'PM 등록', status: '보류', tone: 'neutral', evidenceCount: 1, evidenceLead: 'CR-042 R-3', owner: '김하늘 PM', updated: '12. 21. 10:20',
    detail: { sectionDesc: '조회만 해요 · 보류를 푸는 것은 제안 기회에서 해요', cards: [
      { title: '후보', rows: [['검토 상태', '보류'], ['담당', '김하늘 PM'], ['보류 이유', '고객 답변을 기다려요'], ['금액', '미산정 · 금액 근거 없음'], ['출처', 'PM 직접 등록']] },
      { title: '발견 근거 1건', rows: [['근거', 'CR-042 R-3 · 2회 연속 결제 실패 시 추가 발송'], ['요청 연결 뒤', '기회 상태는 그대로예요']], note: 'R-3의 판단과 합의는 요청 분석과 제안·합의에서 따로 진행돼요' },
    ], links: [{ label: '제안 기회에서 열기', opportunityId: 'OPP-08' }, { label: '근거 요청 보기', requestId: 'CR-042', itemId: 'R-3' }] } },
  { id: 'OPP-07', title: '쿠폰 중복 적용 방지 개선 제안', origin: 'AI 후보', status: '기각', tone: 'neutral', evidenceCount: 1, evidenceLead: 'CR-039', owner: '김하늘 PM', updated: '12. 19. 16:05',
    detail: { sectionDesc: '조회만 해요 · 기각한 후보도 근거와 이유를 남겨요', cards: [
      { title: '후보', rows: [['검토 상태', '기각'], ['담당', '김하늘 PM'], ['기각 이유', '오류 수정은 기존 계약 범위예요'], ['금액', '미산정'], ['출처', 'AI 후보']] },
      { title: '발견 근거 1건', rows: [['근거', 'CR-039 · 쿠폰 중복 적용 오류 확인 요청'], ['요청 연결 뒤', '기회 상태는 그대로예요']] },
    ], links: [{ label: '제안 기회에서 열기', opportunityId: 'OPP-07' }, { label: '근거 요청 보기', requestId: 'CR-039' }] } },
]

/** 제안·합의와 문서·기준선의 읽기 전용 문서. section·sectionDesc는 상세 화면의 구역 제목과 설명 */
type ReadOnlyDoc = { section: string; sectionDesc: string; cards: [InfoCard, InfoCard]; links: DetailLink[] }
/** 문서 변경 이력 한 줄 */
export type DocEvent = { at: string; label: string; actor: string }
export type AgreementDoc = ReadOnlyDoc & {
  /** 합의 결과를 기록하는 문서만 변경 이력을 가진다 */
  history?: DocEvent[]
  id: string; title: string; sub: string; version: string; status: string; statusNote: string; request: string; requestId?: string; itemId?: string; amount: string; desc: string
}
export const AGREEMENTS: AgreementDoc[] = [
  { id: 'EST-042-v2', title: '결제 실패 추가 발송 견적', sub: '추가 합의 · 2회 연속 결제 실패 시 추가 발송', version: 'v2', status: '합의 확인 필요', statusNote: '고객 동의 응답 기록됨 (12. 10.)', request: 'CR-042 R-3', requestId: 'CR-042', itemId: 'R-3', amount: '견적 원본에서 확인',
    desc: 'v2 · 합의 확인 필요 · CR-042 R-3', section: '현재 버전', sectionDesc: '조회만 해요 · 작성·전달·합의 기록은 요청 분석과 견적에서 해요', cards: [
      { title: '문서', rows: [['현재 버전', 'v2 (v1은 대체됨)'], ['대상', 'CR-042 R-3 · 2회 연속 결제 실패 시 추가 발송'], ['합의 상태', '합의 확인 필요'], ['고객 응답', '동의 응답 기록됨 (12. 10.)'], ['금액·VAT', '견적 원본에서 확인']], note: '금액과 VAT를 이 화면에서 계산하거나 0으로 두지 않아요' },
      { title: '근거와 연결', rows: [['판단', 'CR-042 R-3 판단 v1'], ['근거 조항', '기능명세서 v1.0 14쪽'], ['기준선', '프로젝트 기준선 v1.0'], ['처리할 일', '합의 확인 · 개요']] },
    ], links: [{ label: '이전 버전 v1 보기', tab: 'proposal', itemKey: 'EST-042-v1' }, { label: '근거 조항 보기', tab: 'docs', itemKey: 'DOC-SPEC' }],
    history: [
      { at: '12. 10.', label: '고객 동의 응답 기록', actor: '김하늘 PM' },
      { at: '12. 9.', label: 'v2 작성 · R-3만 추가 합의 후보로 분리 (고객 요청 12. 9. 메일)', actor: '김하늘 PM' },
      { at: '12. 2.', label: 'v1 작성 · R-2·R-3를 한 건으로 묶음', actor: '김하늘 PM' },
    ] },
  { id: 'EST-042-v1', title: '결제 실패 추가 발송 견적', sub: 'v2로 대체된 이전 버전 · 조회만', version: 'v1', status: '대체됨', statusNote: 'v2 전달 후 효력 없음', request: 'CR-042 R-3', requestId: 'CR-042', itemId: 'R-3', amount: '견적 원본에서 확인',
    desc: 'v1 · 대체됨 · CR-042 R-3', section: '이전 버전', sectionDesc: '조회만 해요 · v2를 전달한 뒤로 효력이 없어요', cards: [
      { title: '문서', rows: [['버전', 'v1 (대체됨)'], ['현재 버전', 'v2'], ['대상', 'CR-042 R-3 · 2회 연속 결제 실패 시 추가 발송'], ['합의 상태', '대체됨'], ['금액·VAT', '견적 원본에서 확인']], note: '금액과 VAT를 이 화면에서 계산하거나 0으로 두지 않아요' },
      { title: '근거와 연결', rows: [['판단', 'CR-042 R-3 판단 v1'], ['근거 조항', '기능명세서 v1.0 14쪽'], ['기준선', '프로젝트 기준선 v1.0']] },
    ], links: [{ label: '현재 버전 v2 보기', tab: 'proposal', itemKey: 'EST-042-v2' }, { label: '근거 조항 보기', tab: 'docs', itemKey: 'DOC-SPEC' }] },
  { id: 'CONTRACT-v1', title: '정기결제 플랫폼 운영·고도화 계약', sub: '기본 계약 · 26. 7. 1. – 27. 6. 30.', version: 'v1.0', status: '적용 중', statusNote: '프로젝트 기준선 v1.0의 근거', request: '없음', amount: '계약 원본에서 확인',
    desc: 'v1.0 · 적용 중 · 기본 계약', section: '기본 계약', sectionDesc: '조회만 해요 · 계약 변경은 추가 합의로만 다뤄요', cards: [
      { title: '계약', rows: [['버전', 'v1.0 (적용 중)'], ['고객', '베리온 커머스'], ['계약 기간', '26. 7. 1. – 27. 6. 30.'], ['담당', '김하늘 PM'], ['금액·VAT', '계약 원본에서 확인']] },
      { title: '기준과 연결', rows: [['기준선', '프로젝트 기준선 v1.0'], ['기준 문서', '기능명세서 v1.0'], ['추가 합의', '견적 v2 · 합의 확인 필요']], note: '범위 밖 요청은 이 계약을 고치지 않고 추가 합의로 이어져요' },
    ], links: [{ label: '기준선과 문서 보기', tab: 'docs', itemKey: 'DOC-BASELINE' }] },
]

export type BaselineDoc = ReadOnlyDoc & { id: string; title: string; sub: string; version: string; status: string; usedFor: string; usedNote: string; pageTitle: string; desc: string }
export const DOCUMENTS: BaselineDoc[] = [
  { id: 'DOC-BASELINE', title: '프로젝트 기준선', sub: '범위·일정·계획 공수 480h의 기준', version: 'v1.0', status: '현재 적용', usedFor: '요청 판단·산정', usedNote: 'R-2·R-3 판단 v1 당시 버전',
    pageTitle: '프로젝트 기준선 v1.0', desc: '현재 적용 · 읽기 전용', section: '기준선 요약', sectionDesc: '고칠 수 없어요 · 판단과 산정은 각 기록 당시 버전을 따로 보관해요', cards: [
      { title: '기준선', rows: [['버전', 'v1.0 (현재 적용)'], ['범위', '정기결제 플랫폼 운영·고도화 기준 범위'], ['계획 공수', '480h'], ['기간', '26. 7. 1. – 27. 6. 30.']] },
      { title: '구성 문서', rows: [['기준 문서', '기능명세서 v1.0'], ['계약', '기본 계약 v1.0'], ['쓰인 판단', 'CR-042 R-2 · R-3 판단 v1']], note: '계획 480h는 예산·정산의 기준 범위 계획과 같은 값이에요' },
    ], links: [{ label: '기능명세서 14쪽 보기', tab: 'docs', itemKey: 'DOC-SPEC' }] },
  { id: 'DOC-SPEC', title: '기능명세서', sub: '기준 문서 · 14쪽 결제 실패 안내 포함', version: 'v1.0', status: '현재 적용', usedFor: '범위 판단 근거', usedNote: '14쪽 조항 2개',
    pageTitle: '기능명세서 v1.0 · 14쪽', desc: '결제 실패 안내 · 현재 적용 · 읽기 전용', section: '읽기 전용 조항', sectionDesc: '고칠 수 없어요 · 판단 당시 버전은 요청 분석에 따로 보관돼요', cards: [
      { title: '문서', rows: [['문서', '기능명세서'], ['버전', 'v1.0 (현재 적용)'], ['위치', '14쪽 · 결제 실패 안내'], ['기준선', '프로젝트 기준선 v1.0']] },
      { title: '조항 2개', rows: [['조항 1', '결제 실패 횟수 누적 집계 · 범위 제외'], ['조항 2', '회원 등급별 분기 처리 · 범위 제외'], ['추가할 때', '별도 변경 합의 필요'], ['쓰인 판단', 'CR-042 R-2 · R-3 판단 v1']], note: '요청 분석의 조항 보기에서 열면 이 화면으로 와요' },
    ], links: [{ label: '이 조항을 쓴 요청 보기', requestId: 'CR-042', itemId: 'R-2' }] },
  { id: 'DOC-TERMS', title: '계약·산정 조건', sub: '계약 기간 26. 7. 1. – 27. 6. 30.', version: 'v1.0', status: '현재 적용', usedFor: '견적·청구', usedNote: '금액·VAT는 원본에서 확인',
    pageTitle: '계약·산정 조건 v1.0', desc: '현재 적용 · 읽기 전용', section: '조건 요약', sectionDesc: '고칠 수 없어요 · 금액·VAT 같은 원본에서만 확인해요', cards: [
      { title: '조건', rows: [['버전', 'v1.0 (현재 적용)'], ['계약 기간', '26. 7. 1. – 27. 6. 30.'], ['단가 기준', '조직 표준 단가표 (설정)'], ['금액·VAT', '계약 원본에서 확인']] },
      { title: '쓰이는 곳', rows: [['견적', '결제 실패 추가 발송 견적 v2'], ['청구', `청구 전 ${BILLING.pending}건 · ${BILLING.asOf} 기준`]], note: '단가 값은 원가 권한이 있는 사람만 설정에서 봐요' },
    ], links: [{ label: '기본 계약 보기', tab: 'proposal', itemKey: 'CONTRACT-v1' }] },
  { id: 'DOC-RATES', title: '조직 표준 단가표', sub: '원본은 설정에 있어요', version: '설정', status: '참조', usedFor: '산정', usedNote: '이 프로젝트에서 고치지 않아요',
    pageTitle: '조직 표준 단가표', desc: '설정 원본 · 참조만', section: '참조 정보', sectionDesc: '이 프로젝트에서 고치지 않아요 · 단가 값은 원가 권한이 있어야 볼 수 있어요', cards: [
      { title: '단가표', rows: [['원본 위치', '설정 · 조직 표준'], ['적용', '이 프로젝트 산정'], ['단가 값', '원가 권한 필요 · 여기서 보여 주지 않아요']] },
      { title: '쓰이는 곳', rows: [['산정', '결제 실패 추가 발송 견적 v2'], ['조건', '계약·산정 조건 v1.0']] },
    ], links: [] },
]

export type WorkScope = 'base' | 'extra' | 'free'
export const SCOPE_LABEL: Record<WorkScope, string> = { base: '기준 범위', extra: '추가 합의', free: '무상 지원' }
export type WorkRecord = {
  id: string
  key: string
  title: string
  date: string
  hours: number
  author: string
  scope: WorkScope
  taskStatus: '진행 중' | '완료'
  due: string | null
  dueNote: string
  related: string
  requestId?: string
}

const recent: WorkRecord[] = [
  { id: 'PAY-214', key: 'PAY-214', title: '정기결제 실패 재시도 배치 점검', date: '2026-12-03', hours: 6, author: '개발 담당', scope: 'base', taskStatus: '진행 중', due: '2026-12-05', dueNote: '연동 업무의 마감', related: '없음' },
  { id: 'PAY-209', key: 'PAY-209', title: '결제 수단 관리 화면 개선', date: '2026-12-02', hours: 7.5, author: '프론트엔드 담당', scope: 'base', taskStatus: '진행 중', due: '2026-12-12', dueNote: '연동 업무의 마감', related: '없음' },
  { id: 'PAY-205', key: 'PAY-205', title: '월간 결제 리포트 자동화', date: '2026-12-01', hours: 5, author: '개발 담당', scope: 'base', taskStatus: '진행 중', due: '2026-12-19', dueNote: '연동 업무의 마감', related: '없음' },
  { id: 'PAY-201', key: 'PAY-201', title: '결제 승인 응답 캐시 정리', date: '2026-11-28', hours: 4, author: '개발 담당', scope: 'base', taskStatus: '완료', due: '2026-11-28', dueNote: '마감일에 완료', related: '없음' },
]
const named: [string, string, number, string][] = [
  ['PAY-196', '결제 실패 사유 코드 정리', 5, '개발 담당'],
  ['PAY-193', '정기결제 해지 흐름 점검', 6.5, '개발 담당'],
  ['PAY-190', '카드 만료 안내 문구 수정', 3, '프론트엔드 담당'],
  ['PAY-188', '결제 대행사 응답 지연 로그 점검', 4.5, '개발 담당'],
]
const pool = ['정기결제 배치 모니터링', '결제 오류 알림 점검', '결제 대행사 연동 점검', '청구 데이터 정합성 확인', '구독 갱신 처리 개선', '결제 화면 접근성 수정', '운영 지표 대시보드 갱신', '환불 처리 흐름 점검', '쿠폰 적용 로직 점검', '정산 파일 생성 점검']
const cycle = [6, 5.5, 4, 7, 5, 6.5, 3.5, 8, 4.5, 6]
const iso = (date: Date) => date.toISOString().slice(0, 10)

/** 기준 범위 합계가 정확히 412h가 되도록 7. 1.부터의 기록을 만든다 */
const buildBase = (): WorkRecord[] => {
  const list = [...recent]
  let total = recent.reduce((sum, row) => sum + row.hours, 0)
  const day = new Date('2026-11-27T00:00:00Z')
  let number = 186
  let index = 0
  const target = 412
  while (total < target) {
    const preset = named[index]
    const remaining = target - total
    let hours = preset ? preset[2] : cycle[index % cycle.length]
    if (remaining - hours < 3) hours = remaining
    const date = iso(day)
    list.push({
      id: preset ? preset[0] : `PAY-${number}`, key: preset ? preset[0] : `PAY-${number}`, title: preset ? preset[1] : pool[index % pool.length], date, hours,
      author: preset ? preset[3] : index % 3 === 1 ? '프론트엔드 담당' : '개발 담당', scope: 'base', taskStatus: '완료', due: date, dueNote: '마감일에 완료', related: '없음',
    })
    total += hours
    index += 1
    if (!preset) number -= 2
    day.setUTCDate(day.getUTCDate() - (preset ? [2, 1, 3, 2][index - 1] ?? 2 : 2))
  }
  return list
}

export const WORK_RECORDS: WorkRecord[] = [
  ...buildBase(),
  { id: 'SUP-012', key: 'SUP-012', title: 'VIP 고객 결제 오류 문의 확인', date: '2026-12-01', hours: 1.5, author: '김하늘 PM', scope: 'free', taskStatus: '완료', due: null, dueNote: '마감 없음', related: 'CR-042 · 무상 지원 결정', requestId: 'CR-042' },
  { id: 'SUP-009', key: 'SUP-009', title: '11월 정산 데이터 수동 추출 지원', date: '2026-12-04', hours: 2.5, author: '개발 담당', scope: 'free', taskStatus: '완료', due: null, dueNote: '마감 없음', related: 'CR-041 · 무상 지원 결정', requestId: 'CR-041' },
]


/** 합의가 기록된 항목에서 생기는 실행 항목. 담당 후보는 이 프로젝트 작업 기록의 기록자 */
export type ExecutionItem = { id: string; docId: string; title: string; requestId: string; itemId: string; source: string; scope: WorkScope }
export const EXECUTION_ITEMS: ExecutionItem[] = [
  { id: 'EX-042-R3', docId: 'EST-042-v2', title: '2회 연속 결제 실패 시 추가 발송', requestId: 'CR-042', itemId: 'R-3', source: 'CR-042 R-3 · 추가 합의 견적 v2 · 합의 기록됨', scope: 'extra' },
]
export const EXECUTION_ASSIGNEES = [
  { id: 'dev', label: '개발 담당', note: 'PAY-214·205를 맡고 있어요' },
  { id: 'fe', label: '프론트엔드 담당', note: 'PAY-209를 맡고 있어요' },
] as const
