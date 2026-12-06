/* Figma 핸드오프 "04 요청 수신함·목록"의 예시 데이터 (flows/request-data.md) — 로그인 전 '화면 목록' 데모에서만 쓴다.
 * 실제 연동은 요청 ID로 조회한 값으로 같은 화면을 그린다 */
import type { ChangeRequest } from '../shared/types/domain'

export type DemoTone = 'ai' | 'warn' | 'neutral' | 'success' | 'danger'
export type RequestDemo = {
  /** 제목 옆 배지 (처리 단계·판단 상태·출처 이상) */
  badges: { label: string; tone: DemoTone }[]
  info: { project: string; source: string; date: string; file: string }
  /** 원문 검토 LNB: 고객사 · 프로젝트 코드 · 계약 유형 */
  crumbs: string[]
  original: string[]
  attachment?: string
  rows: { label: string; content: string; quote: string; judgment: string; tone: DemoTone }[]
  checks: string[]
  evidence: { linked: boolean; badge: string; tone: DemoTone; doc: string; quote: string; preview: boolean; history?: string }
  ai: { result: string; impact: string }
  /** 요청 목록 표·카드 */
  list: { stage: string; judgment: string; impact: string; extra: string; requester: string; aiBadge: { label: string; tone: DemoTone } }
  /** 요청 목록 Drawer */
  drawer: { source: string; impact: string }
}

const unjudged = '담당자 판단 · 미확정'

const cr042: ChangeRequest = {
  id: 'cr-042', number: 'CR-042', title: '결제 실패 안내 문구 확대', channel: 'Figma', owner: '달빛구독', date: '미확인', items: [], reviewCount: 3,
  status: 'RECEIVED', analysis: 'COMPLETED', originalText: '결제 실패 시 고객에게 재결제 방법을 안내해 주세요.',
  demo: {
    badges: [{ label: '고객 확인 대기', tone: 'warn' }, { label: '판단 미확정', tone: 'neutral' }],
    info: { project: '달빛구독 · 달빛구독 프로젝트 (P-03)', source: 'Figma', date: '미확인', file: '없음' },
    crumbs: ['달빛구독', 'P-03', '도급 계약'],
    original: ['결제 실패 시 고객에게 재결제 방법을 안내해 주세요.'],
    rows: [
      { label: 'R-1', content: '결제 실패 SMS 문구 유지', quote: '“결제 실패 시 고객에게 재결제 방법을…”', judgment: '기승인 변경', tone: 'ai' },
      { label: 'R-2', content: 'VIP 고객용 SMS 추가', quote: '원문에 명시 없음', judgment: '고객 질문 필요', tone: 'warn' },
      { label: 'R-3', content: '2회 연속 결제 실패 SMS 추가', quote: '원문에 명시 없음', judgment: '판단 불가', tone: 'neutral' },
    ],
    checks: ['VIP 고객 분류 기준', '결제 실패 후 발송 시점 및 최종 문구', '‘2회 연속 실패’ 판단 기간 기준', '정기 결제 자동 재시도 실패 포함 여부'],
    evidence: { linked: true, badge: '확인 필요', tone: 'warn', doc: '계약서 v1.4 · 알림 범위 확인 필요', quote: '기본 결제 알림에 추가 안내가 포함되는지 검토합니다.', preview: false },
    ai: { result: '범위 밖 가능성 · PM 검토 필요', impact: '추가 문구와 발송 조건 확인 후 산정' },
    list: { stage: '고객 확인 대기', judgment: '기승인 변경', impact: '정보 부족', extra: '계약서 v1.4 · 알림 범위 확인 필요', requester: '달빛구독', aiBadge: { label: '분석 완료', tone: 'success' } },
    drawer: { source: 'Figma', impact: '추가 문구와 발송 조건 확인 후 산정' },
  },
}

const cr043: ChangeRequest = {
  id: 'cr-043', number: 'CR-043', title: '상품 리뷰 및 평점 기능', channel: '이메일', owner: '모노마켓', date: '10.28', items: [], reviewCount: 3,
  status: 'IN_REVIEW', analysis: 'COMPLETED', originalText: '상품 별점과 텍스트 리뷰를 남길 수 있도록 해 주세요.',
  demo: {
    badges: [{ label: '담당자 검토', tone: 'ai' }, { label: '판단 미확정', tone: 'neutral' }],
    info: { project: '모노마켓 · 모노마켓 커머스 플랫폼 구축 (P-01)', source: '이메일 · 이하늘 / 고객사 PM', date: '2026.10.28', file: '고객요청_1028.eml · 124 KB' },
    crumbs: ['모노마켓', 'P-01', '도급 계약'],
    original: ['구매한 고객이 상품에 별점과 텍스트 리뷰를 남길 수 있도록 추가해 주세요.', '관리자가 부적절한 리뷰를 숨길 수 있으면 좋겠어요.', '기존 상품 상세 화면과 같은 스타일로 맞춰 주세요.'],
    attachment: '고객요청_1028.eml · 124 KB',
    rows: [
      { label: 'R-1', content: '별점·텍스트 리뷰', quote: '“구매한 고객이 상품에 별점과 텍스트 리뷰를…”', judgment: unjudged, tone: 'neutral' },
      { label: 'R-2', content: '관리자 리뷰 숨김', quote: '“관리자가 부적절한 리뷰를 숨길 수…”', judgment: unjudged, tone: 'neutral' },
      { label: 'R-3', content: '기존 스타일 적용', quote: '“기존 상품 상세 화면과 같은 스타일로…”', judgment: unjudged, tone: 'neutral' },
    ],
    checks: ['기능명세서 v1.0 8쪽의 구축 범위 제외 조항과 대조해야 합니다.', 'R-1~R-3 항목별 담당자 판단이 필요합니다.'],
    evidence: { linked: true, badge: '근거 연결', tone: 'ai', doc: '기능명세서 v1.0 · 8쪽', quote: '상품 리뷰 및 평점 기능은 본 구축 범위에서 제외한다.', preview: true },
    ai: { result: '범위 밖 가능성 · 근거 확인', impact: '공수·일정은 적용 범위 확인 후 산정' },
    list: { stage: '담당자 검토', judgment: `R1\n${unjudged}`, impact: '정보 부족', extra: '기능명세서 v1.0 · 8쪽 대조', requester: '모노마켓 · 고객사 PM 이하늘', aiBadge: { label: '진행 중', tone: 'ai' } },
    drawer: { source: '이메일 / 고객요청_1028.eml', impact: '공수·일정은 적용 범위 확인 후 산정' },
  },
}

const cr044: ChangeRequest = {
  id: 'cr-044', number: 'CR-044', title: '리뷰 노출 조건 확인', channel: '출처 미확인', owner: '모노마켓', date: '미확인', items: [], reviewCount: 1,
  status: 'RECEIVED', analysis: 'COMPLETED', originalText: '관리자가 부적절한 리뷰를 숨길 수 있으면 좋겠어요.',
  demo: {
    badges: [{ label: '근거 검토', tone: 'ai' }, { label: '출처 정보 부족', tone: 'warn' }],
    info: { project: '모노마켓 · 모노마켓 커머스 플랫폼 구축 (P-01)', source: '수집 채널 미확인 · 요청자 정보 없음', date: '미확인', file: '없음' },
    crumbs: ['모노마켓', 'P-01', '도급 계약'],
    original: ['관리자가 부적절한 리뷰를 숨길 수 있으면 좋겠어요.'],
    rows: [{ label: '요청', content: '리뷰 노출 조건 확인', quote: '“관리자가 부적절한 리뷰를 숨길 수…”', judgment: unjudged, tone: 'neutral' }],
    checks: ['수집 채널과 요청자를 확인해야 합니다.', '연결된 계약 근거가 없습니다.', '과거 이력은 확인되지 않았습니다.'],
    evidence: { linked: false, badge: '근거 미연결', tone: 'warn', doc: '연결된 계약 근거 없음', quote: '요청 원문을 먼저 검토하고 관련 조항을 확인하세요.', preview: false, history: '과거 이력 · 미확인' },
    ai: { result: '근거 부족 · 판단 보류 후보', impact: '근거 확인 전 산정 불가' },
    list: { stage: '근거 검토', judgment: unjudged, impact: '정보 부족', extra: '연결된 계약 근거 없음', requester: '모노마켓 · 고객사 담당자 미확인', aiBadge: { label: '추가 정보 필요', tone: 'warn' } },
    drawer: { source: '수집 채널 미확인', impact: '근거 확인 전 산정 불가' },
  },
}

// 카드 R-1~ 행은 원문 검토 항목과 같은 값을 쓴다
for (const request of [cr042, cr043, cr044]) request.itemRows = request.demo!.rows.map((row) => ({ content: row.content, judgment: row.judgment }))

/** 프로젝트별 예시 요청. 호출할 때마다 새 객체를 돌려준다 */
export const demoRequests = {
  monomarket: (): ChangeRequest[] => [structuredClone(cr043), structuredClone(cr044)],
  dalbit: (): ChangeRequest[] => [structuredClone(cr042)],
}

/** 요청 등록 전 수집 메시지 예시 (백엔드 없음) */
export const demoCollectedMessage = {
  channel: 'Slack #cs-접수', author: '내부 김민준', at: '11.24 11:02', kind: '내부 메모 · 고객 원문 아님',
  text: '[전화 메모] 달빛 담당자 통화 · SMS 발송 시점을 다시 확인해 달라고 함',
  candidates: [
    { name: 'P-03 · 달빛구독 프로젝트', reason: '본문에 “달빛”·“SMS 발송” 포함 · 최근 요청 CR-042와 주제 유사' },
    { name: 'P-01 · 모노마켓 커머스 플랫폼 구축', reason: '같은 작성자가 최근 메모를 남긴 프로젝트' },
  ],
}
