/* UT(56) 가상 데이터 원본 — 업무 현황·프로젝트·요청 분석이 모두 이 값을 쓴다. 실제 고객 데이터가 아니다 */
import type { UtHistoryEntry, UtProject, UtRequest, UtRequestItem, UtSnapshot } from './contract'

const kst = (date: string, time = '09:00') => `${date}T${time}:00+09:00`
const item = (id: string, title: string, status: UtRequestItem['status'], rest: Partial<UtRequestItem> = {}): UtRequestItem => ({ id, title, status, ...rest })

const projects: UtProject[] = [
  { id: 'P-01', name: '정기결제 플랫폼 운영·고도화', customer: '베리온 커머스', pm: '김하늘', mine: true, status: '진행 중', favorite: true, start: '2026-07-01', end: '2027-06-30', baseline: 'v1.0', actualHours: 412, plannedHours: 480 },
  { id: 'P-02', name: '구독 관리자 콘솔 구축', customer: '루멘 클래스', pm: '김하늘', mine: true, status: '진행 중', favorite: false, start: '2026-09-01', end: '2027-02-26', baseline: 'v1.1', actualHours: 236, plannedHours: 520 },
  { id: 'P-03', name: '멤버십 앱 리뉴얼', customer: '오름 리테일', pm: '박서연', mine: false, status: '진행 중', favorite: false, start: '2026-08-17', end: '2027-03-31', baseline: 'v2.0', actualHours: 588, plannedHours: 640 },
  { id: 'P-04', name: '정산 데이터 연동 유지보수', customer: '베리온 커머스', pm: '이도윤', mine: false, status: '진행 중', favorite: false, start: '2026-04-01', end: '2027-03-31', baseline: 'v1.2', actualHours: null, plannedHours: 360 },
  { id: 'P-05', name: '파트너 포털 2차 개발', customer: '한결 물류', pm: '박서연', mine: false, status: '준비 중', favorite: false, start: '2027-01-11', end: '2027-07-30', baseline: 'v0.9', actualHours: null, plannedHours: null },
  { id: 'P-06', name: '고객센터 챗봇 도입 지원을 위한 상담 이력 정비와 응대 시나리오 표준화', customer: '소담 헬스케어', pm: '이도윤', mine: false, status: '완료', favorite: false, start: '2026-02-02', end: '2026-10-30', baseline: 'v1.0', actualHours: 702, plannedHours: 700 },
]

const requests: UtRequest[] = [
  { id: 'CR-043', projectId: 'P-01', title: '정기결제 해지 사유 선택지 추가', customer: '베리온 커머스', requester: '이서진 매니저', channel: 'slack', receivedAt: kst('2026-12-21', '10:12'), unread: true,
    body: '해지 화면에서 고객이 해지 사유를 고를 수 있게 선택지를 추가해 주세요. 사유별 통계도 관리자 화면에서 보고 싶습니다.', itemsState: 'counting', items: [], baseStatus: 'analyzing' },
  { id: 'CR-042', projectId: 'P-01', title: '결제 실패 안내 메시지 변경 요청', customer: '베리온 커머스', requester: '이서진 매니저', channel: 'mail', receivedAt: kst('2026-12-21', '10:05'), unread: false,
    body: '결제 실패 안내 문구를 변경하고 싶습니다. VIP 고객에게는 별도 SMS를 보내고, 두 번 연속 결제에 실패하면 추가 안내도 부탁드립니다. VIP 구분 기준은 내부에서 정리 중이며, 최종 문구는 운영팀에서 검토하고 있어요.',
    itemsState: 'ready', baseStatus: 'needs-me', items: [
      item('R-1', '기존 결제 실패 안내 문구 변경', 'reviewed', { quote: '결제 실패 안내 문구를 변경하고 싶습니다.' }),
      item('R-2', 'VIP 고객용 SMS 추가', 'needs-judgment', { quote: 'VIP 고객에게는 별도 SMS를 보내고' }),
      item('R-3', '2회 연속 결제 실패 시 추가 발송', 'needs-judgment', { quote: '두 번 연속 결제에 실패하면 추가 안내도 부탁드립니다.' }),
    ] },
  { id: 'CR-041', projectId: 'P-01', title: '11월 정산 리포트 열 추가 요청', customer: '베리온 커머스', requester: '정유나 팀장', channel: 'mail', receivedAt: kst('2026-12-20', '16:40'), unread: false,
    body: '11월 정산 리포트에 환불 수수료 열과 부분 취소 건수 열을 추가해 주세요.', itemsState: 'ready', baseStatus: 'waiting', items: [
      item('R-1', '환불 수수료 열 추가', 'held', { holdReason: '수수료 산식 고객 확인 대기' }),
      item('R-2', '부분 취소 건수 열 추가', 'decided', { judgment: { response: 'in-scope', label: '기준 범위로 처리' } }),
    ] },
  { id: 'CR-040', projectId: 'P-02', title: '관리자 권한 그룹 분리 문의', customer: '루멘 클래스', requester: '한지우 대리', channel: 'manual', receivedAt: kst('2026-12-20', '11:20'), unread: true,
    body: '운영자와 정산 담당자의 권한 그룹을 나누고, 그룹 템플릿을 저장해 재사용하고 싶습니다.', itemsState: 'ready', baseStatus: 'needs-me', items: [
      item('R-1', '운영·정산 권한 그룹 분리', 'reviewed'),
      item('R-2', '권한 그룹 템플릿 저장', 'needs-judgment'),
    ] },
  { id: 'CR-039', projectId: 'P-01', title: '쿠폰 중복 적용 오류 확인 요청', customer: '베리온 커머스', requester: '이서진 매니저', channel: 'manual', receivedAt: kst('2026-11-16', '14:05'), unread: false,
    body: '정기결제 쿠폰과 첫 결제 쿠폰이 함께 적용되는 사례가 있습니다. 원인 확인과 중복 차단을 요청드립니다.', itemsState: 'ready', baseStatus: 'needs-me', items: [
      item('R-1', '쿠폰 중복 적용 원인 확인', 'needs-judgment'),
      item('R-2', '중복 적용 차단 규칙 추가', 'needs-judgment'),
    ] },
  { id: 'CR-038', projectId: 'P-02', title: '결제 수단 변경 화면 문구 수정', customer: '루멘 클래스', requester: '한지우 대리', channel: 'mail', receivedAt: kst('2026-11-14', '09:30'), unread: false,
    body: '결제 수단 변경 화면의 안내 문구를 첨부한 시안대로 수정해 주세요.', itemsState: 'none', items: [], baseStatus: 'waiting' },
  { id: 'CR-037', projectId: 'P-01', title: '휴면 회원 재결제 안내 일정 문의', customer: '베리온 커머스', requester: '정유나 팀장', channel: 'mail', receivedAt: kst('2026-11-13', '15:10'), unread: false,
    body: '휴면 회원 대상 재결제 안내를 언제부터 보낼 수 있는지 일정 확인 부탁드립니다.', itemsState: 'none', items: [], baseStatus: 'done' },
  { id: 'CR-036', projectId: 'P-01', title: '알림톡 발송 실패 재시도 기준 문의', customer: '베리온 커머스', requester: '이서진 매니저', channel: 'manual', receivedAt: kst('2026-11-12', '10:45'), unread: false,
    body: '알림톡 발송이 실패했을 때 재시도 횟수와 간격 기준을 확인하고, 필요하면 3회까지 늘려 주세요.', itemsState: 'ready', baseStatus: 'needs-me', items: [
      item('R-1', '현재 재시도 기준 안내', 'reviewed'),
      item('R-2', '재시도 횟수 3회로 확대', 'needs-judgment'),
    ] },
  { id: 'CR-035', projectId: 'P-02', title: '관리자 콘솔 로그인 이력 내보내기', customer: '루멘 클래스', requester: '한지우 대리', channel: 'slack', receivedAt: kst('2026-11-11', '13:25'), unread: false,
    body: '관리자 콘솔의 로그인 이력을 기간을 정해 파일로 내려받고 싶습니다.', itemsState: 'ready', baseStatus: 'waiting', items: [
      item('R-1', '로그인 이력 내보내기', 'held', { holdReason: '내보낼 기간과 항목 고객 확인 대기' }),
    ] },
  { id: 'CR-034', projectId: 'P-01', title: '환불 처리 결과 메일 문구 수정', customer: '베리온 커머스', requester: '정유나 팀장', channel: 'mail', receivedAt: kst('2026-11-10', '11:00'), unread: false,
    body: '환불 처리 결과 메일의 안내 문구를 첨부한 내용으로 수정해 주세요.', itemsState: 'none', items: [], baseStatus: 'done' },
  { id: 'CR-033', projectId: 'P-01', title: '구독 일시정지 기간을 최대 3개월로 늘리고 재개 예정일 안내 메일 추가', customer: '베리온 커머스', requester: '이서진 매니저', channel: 'mail', receivedAt: kst('2026-11-08', '17:30'), unread: false,
    body: '구독 일시정지 기간을 최대 3개월까지 늘려 주세요. 재개 예정일이 다가오면 고객에게 안내 메일도 보내고 싶습니다.', itemsState: 'ready', baseStatus: 'done', items: [
      item('R-1', '일시정지 기간 최대 3개월로 확대', 'decided', { judgment: { response: 'in-scope', label: '기준 범위로 처리' } }),
      item('R-2', '재개 예정일 안내 메일 추가', 'decided', { judgment: { response: 'in-scope', label: '기준 범위로 처리' } }),
    ] },
  { id: 'CR-032', projectId: 'P-02', title: '운영자 계정 2단계 인증 적용 요청', customer: '루멘 클래스', requester: '한지우 대리', channel: 'mail', receivedAt: kst('2026-11-07', '10:15'), unread: false,
    body: '운영자 계정 로그인에 2단계 인증을 적용해 주세요.', itemsState: 'ready', baseStatus: 'done', items: [
      item('R-1', '운영자 계정 2단계 인증 적용', 'decided', { judgment: { response: 'extra', label: '추가 합의로 처리' } }),
    ] },
]

const history: UtHistoryEntry[] = [
  { id: 'H-003', at: kst('2026-12-20', '17:10'), actor: '김하늘', requestId: 'CR-041', itemIds: ['R-1'], kind: 'hold', label: '보류', note: '수수료 산식 고객 확인 대기' },
  { id: 'H-002', at: kst('2026-12-20', '17:05'), actor: '김하늘', requestId: 'CR-041', itemIds: ['R-2'], kind: 'judge', label: '기준 범위로 처리' },
  { id: 'H-001', at: kst('2026-11-09', '10:20'), actor: '김하늘', requestId: 'CR-033', itemIds: ['R-1', 'R-2'], kind: 'judge', label: '기준 범위로 처리' },
]

export const createSeed = (): UtSnapshot => structuredClone({ projects, requests, history, returnState: {}, agreements: [], local: {}, appliedEvents: [] })
