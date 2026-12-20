/* 화면 모델 타입 — 프로젝트·문서·변경 요청 */
export type DocRole = '기준 적용' | '검토 중' | '참고'
export type ProjectDoc = {
  id: string; title: string; type: string; version: string; role: DocRole; registered: string; pending?: boolean
  /** 실제 연동(로그인 상태)일 때만 채워진다. id는 문서 버전 ID */
  documentId?: string; effective?: string | null; processing?: string; approved?: boolean
}
export type RequestItem = { title: string; scope: '범위 밖' | '범위 내' | '판단 보류'; status: '검토 필요' | '내부 검토 중' | '고객 협의' }
export type RequestKind = 'CHANGE' | 'INQUIRY'

export type ChangeRequest = {
  id: string; title: string; channel: string; owner: string; date: string; items: RequestItem[]; reviewCount: number
  /** 실제 연동일 때만: 요청 번호·진행 상태·AI가 뽑은 항목 수 (항목 내용은 AI 분석 화면에서 본다) */
  number?: string; status?: string; itemCount?: number; createdAt?: string; originalText?: string
  /** 원문 출처 목록과 최근 AI 범위 분석 상태(null = 분석 전) */
  sources?: { channel: string; receivedAt: string }[]; analysis?: string | null
  /** AI 분석 실행 상태 (QUEUED·RUNNING이면 진행 중, 삭제 시 중단 안내) */
  runStatus?: string | null
  /** 로그인 사용자의 즐겨찾기 여부 (서버 저장) */
  favorite?: boolean
  /** 로그인 사용자에게 신규 (아직 열지 않은 새 요청). 수신함 카드에 NEW로 표시 */
  isNew?: boolean
  /** 첫 원문의 AI(Agent 1) 요약. 분석 전이면 null (실제 연동일 때만) */
  summary?: string | null
  /** 기준 문서가 바뀌어 재분석이 필요한지 (실제 연동일 때만) */
  needsReanalysis?: boolean | null
  /** 요청 항목 내용과 판단 문구 (수신함 카드 R1~ 행, 항목 순서). 비면 항목 분석 전 */
  /** displayNo: AI 화면과 같은 항목 번호. 없으면 화면에서 순서 번호 */
  itemRows?: { requestItemId?: string; displayNo?: string | null; content: string; judgment: string }[]
  /** 현재 검토 버전 (분해 요청용) */
  reviewVersionId?: string | null
  /** 수집 메일 분류: 사람이 변경요청 여부를 판단해야 함 / 분류 결과가 있는 자동 수집 요청 / 분류 사유 */
  intakeReview?: boolean; intakeClassified?: boolean; intakeReason?: string | null
  intakeMaskingStatus?: import('../../features/requests/api/changeRequests').MailMaskingStatus | null
  /** 수집 메일 의도 분류 (CHANGE_REQUEST·INQUIRY·SCHEDULE·ACKNOWLEDGEMENT·OTHER). 분류하지 않은 요청이면 null */
  intakeIntent?: string | null
  /** 요청 종류 (#147): CHANGE 변경요청 · INQUIRY 문의·일정. 구 서버·데모면 없다 */
  requestKind?: RequestKind | null
  /** 현재 검토 버전의 산정 요약 (수신함 카드 공수·원가 한 줄) */
  estimate?: import('../../features/requests/api/changeRequests').EstimateBrief | null
  /** 로그인 전 데모: Figma 예시 데이터(requestDemoData) */
  demo?: import('./demo').RequestDemo
}
export type Project = {
  id: string; name: string; client: string; role: string; manager: string; start: string; end: string; amount: number
  delay?: string; impactMd: string; impactAmount: string; status: '준비 중' | '진행 중' | '완료' | '취소'; mine: boolean
  baselineNo: number; docs: ProjectDoc[]; requests: ChangeRequest[]
  /** 내 즐겨찾기 (실제 연동일 때만) */
  favorite?: boolean
  /** 실제 연동일 때만: 프로젝트 목록 API의 집계 (null = 아직 집계되지 않음) */
  stats?: { requestCount: number; openRequestCount?: number; currentBaselineVersionNo?: number | null; needsReview: number | null; additionalMd: number | null; additionalAmount: number | null; scheduleDays: number | null }
}

