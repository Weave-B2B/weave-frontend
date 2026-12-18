import type { BaselineRecommendation, RegistrationJudgment } from './api/baselineDocs'
import type { DraftAi } from './baselineRecommendLogic'
import type { TrashDocument, ApprovalStatus, DocumentType, JudgmentRole } from './api/documents'
import type { BaselineSummary, DocumentJudgmentRef, DocumentReview, ProcessingStatusView, DocumentReviewSummary, DocumentSubtype, FindingHandling, ReviewFinding } from './api/baselineDocs'

/* ───────── 분류 ─────────
 * 화면 분류(대분류·세부 유형)는 v1.2 디자인을 따른다. 세부 유형은 BE #126 documentSubtype으로 저장하고,
 * 저장·검색·AI는 기존 문서 유형(DocumentType)을 그대로 쓴다. 세부 유형이 없는 데이터는 유형의 대표 이름으로 보인다. */
export type Group = '계약·합의' | '과업·명세' | '금액·견적' | '승인·검수' | '회의·보고' | '기타·참고'
export const groups: { group: Group; note?: string; items: [string, DocumentType, DocumentSubtype][] }[] = [
  { group: '계약·합의', items: [['계약서', 'CONTRACT', 'CONTRACT'], ['변경계약서', 'CHANGE_ORDER', 'AMENDMENT'], ['부속합의서', 'CHANGE_ORDER', 'SUPPLEMENTARY_AGREEMENT']] },
  { group: '과업·명세', items: [['과업지시서', 'SOW', 'STATEMENT_OF_WORK'], ['요구사항정의서', 'FUNCTIONAL_SPEC', 'REQUIREMENTS_DEFINITION'], ['기능명세서', 'FUNCTIONAL_SPEC', 'FUNCTIONAL_SPEC'], ['화면설계서', 'FUNCTIONAL_SPEC', 'SCREEN_DESIGN']] },
  { group: '금액·견적', note: '문서 유형으로만 등록하며, 견적·예산·정산 기능과는 별개입니다.', items: [['견적서', 'QUOTATION', 'QUOTATION'], ['산출내역서', 'QUOTATION', 'COST_BREAKDOWN'], ['계약금액 관련 문서', 'QUOTATION', 'CONTRACT_AMOUNT']] },
  { group: '승인·검수', note: '분류만으로 승인·검수가 완료된 것으로 처리되지 않습니다.', items: [['변경요청서', 'OTHER', 'CHANGE_REQUEST'], ['변경승인서', 'APPROVAL_EVIDENCE', 'CHANGE_APPROVAL'], ['승인 확인서', 'APPROVAL_EVIDENCE', 'APPROVAL_CONFIRMATION'], ['검수확인서', 'APPROVAL_EVIDENCE', 'ACCEPTANCE_CONFIRMATION']] },
  { group: '회의·보고', items: [['회의록', 'OTHER', 'MEETING_MINUTES'], ['업무보고서', 'OTHER', 'WORK_REPORT'], ['요구사항 검토 보고서', 'OTHER', 'REQUIREMENTS_REVIEW_REPORT'], ['검수·결함 기록', 'OTHER', 'INSPECTION_DEFECT_RECORD']] },
  { group: '기타·참고', items: [['참고자료', 'OTHER', 'REFERENCE'], ['고객 전달 자료', 'OTHER', 'CUSTOMER_MATERIAL'], ['미분류 자료', 'OTHER', 'UNCLASSIFIED']] },
]
export const subtypeInfo = (code: DocumentSubtype | undefined): [Group, string] | null => {
  if (code === 'IMPACT_WORKBOOK') return ['금액·견적', '일정·공수 자료']
  for (const g of groups) { const hit = g.items.find((i) => i[2] === code); if (hit) return [g.group, hit[0]] }
  return null
}
/** 파일 이름으로 분류 추천 (#57). 코드(CTR-·FSP-…)나 단어로 고르고, 못 맞추면 null — 사용자가 고른다.
 * 순서가 중요하다: '변경계약서'가 '계약서'보다, '변경요청'이 '변경'보다 먼저 맞아야 한다 */
const autoRules: [RegExp, DocumentSubtype][] = [
  [/(^|[^a-z])cr[-_ ]|변경\s*요청/i, 'CHANGE_REQUEST'],
  [/(^|[^a-z])co[-_ ]|변경\s*(계약|합의)/i, 'AMENDMENT'],
  [/부속\s*합의/, 'SUPPLEMENTARY_AGREEMENT'],
  [/변경\s*승인/, 'CHANGE_APPROVAL'],
  [/(^|[^a-z])qa[-_ ]|결함/i, 'INSPECTION_DEFECT_RECORD'],
  [/(^|[^a-z])acc[-_ ]|검수/i, 'ACCEPTANCE_CONFIRMATION'],
  [/산출\s*내역/, 'COST_BREAKDOWN'],
  [/(^|[^a-z])(quo|est)[-_ ]|견적|quotation|estimate/i, 'QUOTATION'],
  [/(^|[^a-z])sow[-_ ]|과업/i, 'STATEMENT_OF_WORK'],
  [/요구\s*사항\s*정의|(^|[^a-z])srs[-_ ]/i, 'REQUIREMENTS_DEFINITION'],
  [/화면\s*설계|(^|[^a-z])ui[-_ ]/i, 'SCREEN_DESIGN'],
  [/(^|[^a-z])(fsp|fs|spec)[-_ ]|명세|specification/i, 'FUNCTIONAL_SPEC'],
  [/(^|[^a-z])min[-_ ]|회의록/i, 'MEETING_MINUTES'],
  [/업무\s*보고/, 'WORK_REPORT'],
  [/(^|[^a-z])(ctr|cnt)[-_ ]|계약서|contract/i, 'CONTRACT'],
]
export const guessCategory = (filename: string): { label: string; type: DocumentType; subtype: DocumentSubtype } | null => {
  const rule = autoRules.find(([re]) => re.test(filename))
  if (!rule) return null
  for (const g of groups) { const hit = g.items.find((i) => i[2] === rule[1]); if (hit) return { label: hit[0], type: hit[1] as DocumentType, subtype: hit[2] as DocumentSubtype } }
  return null
}
/** 화면에 보일 문서 이름. 등록 때 이름에 버전(-v1.0 등)이 붙어 있으면 최신 버전의 파일 이름을 보여 준다(새 버전을 올려도 v1 이름이 남지 않게) */
export const shownTitle = (title: string, latestFile?: string | null) => {
  if (!latestFile || !/[-_ ]?v\d+(\.\d+)*\s*(\(.*\))?$/i.test(title.trim())) return title
  const file = latestFile.replace(/\.(pdf|xlsx|docx|hwp)$/i, '')
  return docStem(file) === docStem(title) ? file : title
}
/** 버전 표기(-v2.0, _v3, (초안) 등)를 뺀 문서 이름 — 같은 문서의 새 버전인지 볼 때 쓴다 */
export const docStem = (name: string) => name.replace(/\.(pdf|xlsx)$/i, '').replace(/\s*\(.*?\)\s*/g, '').replace(/[-_ ]?v\d+(\.\d+)*$/i, '').trim().toLowerCase()

export const typeName: Record<DocumentType, string> = {
  CONTRACT: '계약서', CHANGE_ORDER: '변경계약서', SOW: '과업지시서', FUNCTIONAL_SPEC: '기능명세서', QUOTATION: '견적서',
  APPROVAL_EVIDENCE: '승인 확인서', IMPACT_WORKBOOK: '일정·공수 자료', OTHER: '참고자료',
}
export const groupOf = (type: DocumentType): Group => ({ CONTRACT: '계약·합의', CHANGE_ORDER: '계약·합의', SOW: '과업·명세', FUNCTIONAL_SPEC: '과업·명세',
  QUOTATION: '금액·견적', IMPACT_WORKBOOK: '금액·견적', APPROVAL_EVIDENCE: '승인·검수', OTHER: '기타·참고' } as Record<DocumentType, Group>)[type]
/** 기준선 문서(BaseDoc)는 세부 유형이 없어 보관함 문서에서 찾는다 */
export const docLabel = (docs: { documentId: string; group: Group; subtype: string }[], documentId: string, type: DocumentType): [Group, string] => {
  const d = docs.find((x) => x.documentId === documentId); return d ? [d.group, d.subtype] : [groupOf(type), typeName[type]]
}
export const roleLabel = (role: JudgmentRole) => role === 'BASELINE' ? '판단 근거로 사용' : '참고용'
/** 회의·보고·참고(OTHER)는 판단 근거가 될 수 없다 (정책 4, BE #125) */
export const judgeable = (type: DocumentType) => type !== 'OTHER' && type !== 'IMPACT_WORKBOOK'
export const judgeHint = '판단 근거 지정은 PM·관리자만 할 수 있어요.'
export const busy = (status: string | null) => status === 'PENDING' || status === 'PROCESSING'
export const aiState = (status: string | null): [string, string] => ({ READY: ['분석 완료', 'ok'], PENDING: ['추출 대기', 'info'], PROCESSING: ['추출 중', 'info'], FAILED: ['추출 실패', 'danger'], STORED: ['근거 미사용', 'muted'] } as Record<string, [string, string]>)[status || ''] || ['—', 'muted']
export const dot = (value: string | null | undefined) => value ? value.slice(0, 10).replace(/-/g, '.') : '—'
/** 날짜·시각 (예: 2026.12.02 14:05) — 같은 날 기록끼리 구별할 때 */
export const dotTime = (value: string | null | undefined) => { if (!value) return '—'; const d = new Date(value); if (isNaN(d.getTime())) return dot(value)
  const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` }
/** 검토 기록이 버전 비교(한 문서의 여러 버전)인지 다중 검토인지 */
export const reviewKind = (r: { targets?: { documentId: string }[] }) => r.targets?.length && new Set(r.targets.map((t) => t.documentId)).size === 1 ? 'diff' : 'multi'
export const reviewTitle = (r: { targets?: { documentId: string; documentTitle: string; documentVersionNo: number }[]; targetCount: number }) => !r.targets?.length ? `문서 ${r.targetCount}개`
  : reviewKind(r) === 'diff' ? `${r.targets[0].documentTitle} · V${r.targets.map((t) => t.documentVersionNo).sort((a, b) => a - b).join('·V')}`
  : r.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(', ')
export const isWorkbook = (file: File) => /\.xlsx$/i.test(file.name)
export const isPdf = (file: File) => /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
export const size = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)}MB` : bytes === 0 ? '0KB' : `${Math.max(1, Math.round(bytes / 1024))}KB`

/* ───────── 화면 모델 ───────── */
export type BaselineDocsProject = { id: string; name: string; client: string; start: string; end: string; status: string }
export type SameFileDoc = {
  documentId: string; documentCode: string; documentTitle: string; documentType: DocumentType
  documentVersionNo: number; documentApprovalStatus: ApprovalStatus; processingStatus: string
  includedInCurrentBaseline: boolean
}
export type Doc = {
  documentId: string; code: string; title: string; type: DocumentType; latestVersionId: string | null; latestNo: number | null
  approval: ApprovalStatus | null; processing: string | null; createdAt: string; inBaseline: boolean
  /** 대분류·세부 유형 이름 (BE #126, 없으면 유형의 대표 이름) */
  group: Group; subtype: string; versionCount: number; createdByName: string | null
  sameFiles?: SameFileDoc[]
  /** 보관함 배지 (사용자별, 최근 7일 안에 올라와 내가 아직 안 본 최신 버전) */
  badge?: 'NEW' | 'NEW_VERSION' | null
}
export type BaseDoc = { documentId: string; documentVersionId: string; title: string; type: DocumentType; versionNo: number; role: JudgmentRole; processing: string }
export type Baseline = { id: string; no: number; effective: string; docs: BaseDoc[]; totalCount?: number; searchableCount?: number; failedCount?: number }
export type BaselineOption = { id: string; no: number; effective: string; count: number; current: boolean; blocked?: string | null; reason?: string | null }
export type Version = { id: string; no: number; fileObjectId: string; createdAt: string; baselineNos: number[]; effective: string | null; approval: ApprovalStatus; note: string | null; by: string | null; filename: string; processing: string }
export type NewFile = { key: string; file: File; title: string; label: string; type: DocumentType | ''; subtype: DocumentSubtype | null; note: string; workbook: boolean; auto?: boolean }
export type Snapshot = { baseline: Baseline | null; docs: Doc[]; baselines: BaselineOption[] }
/** AI 자동 등록 결과 한 줄 (docs/document-auto-register.md 6.2) */
export type AutoStage = 'waiting' | 'uploading' | 'judging' | 'registering' | 'done' | 'skipped' | 'failed'
export type AutoResult = {
  key: string; name: string; workbook: boolean; stage: AutoStage; message?: string
  judgment?: RegistrationJudgment
  /** 등록된 문서·버전 */
  documentId?: string; documentVersionId?: string; versionNo?: number; title?: string; subtype?: DocumentSubtype
  /** 확인 필요 (AI 확신 낮음·판단 실패). 사용자가 확인하면 false */
  review?: boolean
}
export type AutoEdit = { title: string; subtype: DocumentSubtype; link: 'new' | 'version'; targetDocumentId: string | null }
export type RegisterResult = { key: string; name: string; workbook: boolean; ok: boolean; message: string; documentId?: string }

/* ───────── 데이터 소스: 백엔드 / 미리보기 데모 ───────── */
export type Source = {
  live: boolean
  load: () => Promise<Snapshot>
  versions: (documentId: string) => Promise<Version[]>
  baselineDocs: (baselineId: string) => Promise<BaseDoc[]>
  /** 기준선 휴지통 */
  baselineTrash: { list: () => Promise<BaselineSummary[]>; remove: (id: string) => Promise<void>; restore: (id: string) => Promise<void>; purge: (id: string) => Promise<void> }
  previewUrl: (fileObjectId: string) => Promise<string | null>
  /** 일반 문서는 보관함에 등록하고, 일정·공수 자료는 Agent 3 전용 입력으로 등록한다. */
  register: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>
  /** AI 자동 등록 — 파일 하나를 올리고, 판단 받고, 판단대로 등록한다. 단계마다 onStage로 알린다 */
  autoRegister: (file: File, workbook: boolean, onStage: (stage: AutoStage) => void) => Promise<Omit<AutoResult, 'key' | 'name' | 'workbook'>>
  /** 자동 등록 결과 [수정] — 문서명·종류를 고치고, 버전 연결이 틀렸으면 분리하거나 옮긴다 */
  fixRegistration: (result: AutoResult, edit: AutoEdit) => Promise<Omit<AutoResult, 'key' | 'name' | 'workbook'>>
  /** 문서 버전을 봤다고 남긴다 (NEW·새 버전 배지) */
  markSeen: (documentId: string, versionId: string) => Promise<void>
  addToBaseline: (items: { documentVersionId: string; role: JudgmentRole }[]) => Promise<void>
  setRole: (documentVersionId: string, role: JudgmentRole) => Promise<void>
  remove: (documentVersionId: string) => Promise<void>
  /** 문서 삭제 — 기준선에서 빼기(remove)와 별개 */
  deleteDocument: (documentId: string) => Promise<void>
  /** 같은 내용의 파일이 이미 있는지 (등록 전 확인). 중복이면 안내 문구 */
  duplicateFile: (file: File) => Promise<string | null>
  /** 휴지통 — 삭제한 문서 목록·복원·완전 삭제 */
  trash: { list: () => Promise<TrashDocument[]>; restore: (documentId: string) => Promise<void>; purge: (documentId: string) => Promise<void> }
  saveDraft: (items: { documentVersionId: string; role: JudgmentRole; selectionReason?: string | null }[], effective: string, reason?: string, expectedBaseId?: string | null) => Promise<void>
  /** 기준선 AI 추천 (지금 기준선에서 출발) */
  recommend: (documentIds?: string[]) => Promise<BaselineRecommendation>
  /** 이 기준선으로 검토 중인 변경 요청 수 (바꾸면 재검토로 바뀜) */
  reanalysisCount: (baselineId: string) => Promise<number>
  /** 색인 상태(실패 이유·재시도 가능 여부)와 다시 색인 (A-21, #59) */
  processing: (documentId: string, versionId: string) => Promise<ProcessingStatusView>
  retryIndex: (documentId: string, versionId: string) => Promise<void>
  /** 추출 대기 중인 색인 중단 → 다시 색인할 수 있는 실패(STOPPED) */
  stopIndex: (documentId: string, versionId: string) => Promise<void>
  /** 문서 검토 (BE #127): 같은 문서의 여러 버전 비교와 다중 문서 검토를 같은 API로 */
  review: {
    request: (documentVersionIds: string[], force: boolean) => Promise<DocumentReview>
    get: (reviewId: string) => Promise<DocumentReview>
    handle: (reviewId: string, findingId: string, status: FindingHandling) => Promise<ReviewFinding>
    /** 청크 ID → 쪽·원문 (항목 키의 원문 표시) */
    chunks: (documentId: string, documentVersionId: string) => Promise<Map<string, { page: number | null; text: string; heading?: string; masking?: Partial<import('../protection/Protection').Example> & { status?: string } }>>
    /** 최근 검토 기록 */
    list: () => Promise<DocumentReviewSummary[]>
    /** 이 문서 버전을 근거로 쓴 기존 AI 판정 */
    judgments: (documentVersionId: string) => Promise<DocumentJudgmentRef[]>
  }
}

export const workbookRegistered = '일정·공수 자료를 등록했어요. 다음 일정 영향 산정에 사용됩니다.'
export const failedNote = '등록은 완료됐지만 내용을 추출하지 못해 AI 근거로 쓸 수 없습니다. 문서 상세에서 원문을 확인하세요.'

/* ───────── 화면 ───────── */
export type Page =
  | { kind: 'baseline'; viewId?: string }
  | { kind: 'compare'; targetId: string | 'draft' }
  | { kind: 'draft' }
  | { kind: 'archive' }
  | { kind: 'trash' }
  | { kind: 'baselineTrash' }
  | { kind: 'history' }
  | { kind: 'detail'; documentId: string }
  | { kind: 'diff'; documentId: string; versions: Version[]; /** 기준선 작성 화면에서 열었으면 그리로 돌아간다 */ back?: 'draft' }
  | { kind: 'ai'; step: 'confirm' | 'run' | 'result'; base?: string }
  | { kind: 'review'; reviewId: string }

/* 화면 이동을 주소(#/baseline-docs?project=…&view=…)에 남겨 브라우저 뒤로·앞으로가 앱 안에서 동작하게 한다 (QA N1) */
export const viewOf = (p: Page): string => p.kind === 'baseline' ? (p.viewId ? `baseline:${p.viewId}` : '')
  : p.kind === 'compare' ? `compare:${p.targetId}` : p.kind === 'detail' || p.kind === 'diff' ? `detail:${p.documentId}`
  : p.kind === 'review' ? `review:${p.reviewId}` : p.kind === 'ai' ? `ai:${p.base || ''}` : p.kind
export const pageOf = (view: string | null): Page => {
  const [kind, arg] = (view || '').split(':')
  switch (kind) {
    case 'baseline': return { kind: 'baseline', viewId: arg }
    case 'compare': return arg ? { kind: 'compare', targetId: arg } : { kind: 'baseline' }
    case 'detail': return arg ? { kind: 'detail', documentId: arg } : { kind: 'archive' }
    case 'review': return arg ? { kind: 'review', reviewId: arg } : { kind: 'baseline' }
    case 'ai': return { kind: 'ai', step: 'confirm', base: arg || undefined }
    case 'draft': case 'archive': case 'trash': case 'baselineTrash': case 'history': return { kind } as Page
    default: return { kind: 'baseline' }
  }
}
/** 문서함 검색 — 이름·코드에 더해, 버전 표기가 붙은 옛 이름(예: FSP-VD-001-v1.0)이나 버전 번호(v1, v1.0)로도 찾는다 (QA 13) */
export const matchDoc = (x: Doc, query: string) => {
  // 띄어쓰기·하이픈·밑줄 차이는 무시한다 ("FSP VD" = "FSP-VD"). 버전 번호만 친 검색은 이름 그대로 찾는다 (QA ABC-6)
  const norm = (t: string) => t.toLowerCase().replace(/[\s_-]+/g, '')
  const q = norm(query.trim()); if (!q) return true
  if (norm(`${x.title} ${x.code}`).includes(q) || `${x.title} ${x.code}`.toLowerCase().includes(query.trim().toLowerCase())) return true
  // 옛 버전 파일 이름(예: FSP-VD-001-v1.0)으로 찾으면 지금 이름이 바뀐 같은 문서를 찾아 준다
  const m = /[-_ ]?v(\d+)(?:\.\d+)*$/i.exec(query.trim()); const stem = docStem(query.trim())
  return !!m && !!stem && docStem(x.title) === stem && (x.latestNo ?? 0) >= Number(m[1])
}
/** 버전이 들어간 기준선 표시 — 휴지통에 있는 기준선은 빼고, 과거 기준선은 최근 2개까지만 (QA N2) */
export const baselineLabel = (nos: number[], data: Snapshot, none: string) => {
  const live = nos.filter((n) => !data.baselines.length || data.baselines.some((b) => b.no === n)).sort((a, b) => b - a)
  if (!live.length) return none
  const cur = live.includes(data.baseline?.no ?? -1) ? `현재 기준선 V${data.baseline!.no}` : ''
  const past = live.filter((n) => n !== data.baseline?.no)
  const pastText = past.length ? `과거 V${past.slice(0, 2).join(', V')}${past.length > 2 ? ` 외 ${past.length - 2}개` : ''}` : ''
  return [cur, pastText].filter(Boolean).join(' · ')
}
export const readView = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('view')
export const hashWithView = (view: string) => {
  const [path, q] = window.location.hash.split('?'); const params = new URLSearchParams(q || '')
  if (view) params.set('view', view); else params.delete('view')
  const query = params.toString(); return `${path}${query ? `?${query}` : ''}`
}
export type Panel = { tab: 'new' | 'load'; target: 'baseline' | 'draft'; versionOf?: string; /** 이 문서의 버전을 바꾸러 열었음 */ swap?: string; /** 방금 등록해 미리 골라 둘 문서 */ preselect?: string[] } | null
export type Draft = { from: number; items: BaseDoc[]; effective: string; /** 변경안을 시작할 때의 현재 기준선 (저장 때 서버가 그 사이 바뀌었는지 확인) */ baseId?: string | null; /** AI 추천 (없으면 직접 작성) */ ai?: DraftAi; /** 사람이 바꾼 줄에 적은 이유 (문서 ID별) */ memos?: Record<string, string> }
export type Preview = { title: string; label: string; fileObjectId: string; filename?: string } | null

/* 기준선 / 구성 비교 */
export type CompareRow = { documentId: string; title: string; type: DocumentType; a: BaseDoc | null; b: BaseDoc | null; result: '동일' | '추가' | '제외' | '버전 다름' | '역할 다름' }
