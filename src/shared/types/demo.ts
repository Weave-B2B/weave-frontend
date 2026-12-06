/* 로그인 전 데모 데이터(demo/requestDemoData)의 타입 — ChangeRequest.demo가 참조한다 */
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
