/* 문서·기준선 — Figma 05-1 / Dev Handoff v1.2 섹션 06 화면 (#/baseline-docs?project=<ID>).
 * 로그인 + 프로젝트가 있으면 백엔드와 연동하고, 로그인 전(화면 목록 미리보기)에는 Figma 예시 데이터로 그린다.
 * 문서 버전 비교·AI 다중 문서 검토는 BE #127 · AI #93 문서 검토 API로 실제 결과를 보여 준다(로그인 전 미리보기는 예시 결과).
 * 기존 프로젝트 상세의 "문서 기준" 탭(features/projects/projects.tsx)은 그대로 두고, 같은 API(features/documents/api/documents.ts)를 다시 쓴다. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { AlarmClock, ArrowLeft, ArrowLeftRight, ArrowRight, Bell, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, Copy, Eye, FileText, Trash2, Globe, LayoutGrid, Link2, List, MoreHorizontal, Plus, Search, Star, X } from 'lucide-react'
import {
  deleteDocument, checkDuplicateFile, listTrash, restoreDocument, purgeDocument, type TrashDocument, getCurrentBaseline, listDocuments, removeBaselineDocument, uploadFile,
  MAX_FILE_BYTES, MAX_WORKBOOK_BYTES, type ApprovalStatus, type DocumentType, type JudgmentRole,
} from './api/documents'
import { deleteBaseline, listBaselineTrash, restoreBaseline, purgeBaseline, type BaselineSummary, addConfirmedBaselineDocuments, addDocumentVersion, changeConfirmedBaselineRole, createConfirmedBaseline, createDocumentWithSubtype, getBaseline, getPreviewUrl, listBaselines, listDocumentVersions, getDocumentReview, handleReviewFinding, getProcessingStatus, listDocumentReviews, listVersionAiJudgments, retryProcessing, stopProcessing, listVersionChunks, parseItemKey, requestDocumentReview,
  type DocumentJudgmentRef, type DocumentReview, type ProcessingStatusView, type DocumentReviewSummary, type DocumentSubtype, type DocumentSummaryExtra, type FindingHandling, type FindingType, type ReviewFinding } from './api/baselineDocs'
import { ApiError, errorMessage } from '../../shared/api/client'
import { Modal } from '../../components/Modal'
import { MoreMenu } from '../../components/MoreMenu'
import { AppFrame } from '../../layouts/AppLayout'
import './baseline-docs.css'

/* ───────── 분류 ─────────
 * 화면 분류(대분류·세부 유형)는 v1.2 디자인을 따른다. 세부 유형은 BE #126 documentSubtype으로 저장하고,
 * 저장·검색·AI는 기존 문서 유형(DocumentType)을 그대로 쓴다. 세부 유형이 없는 데이터는 유형의 대표 이름으로 보인다. */
type Group = '계약·합의' | '과업·명세' | '금액·견적' | '승인·검수' | '회의·보고' | '기타·참고'
const groups: { group: Group; note?: string; items: [string, DocumentType, DocumentSubtype][] }[] = [
  { group: '계약·합의', items: [['계약서', 'CONTRACT', 'CONTRACT'], ['변경계약서', 'CHANGE_ORDER', 'AMENDMENT'], ['부속합의서', 'CHANGE_ORDER', 'SUPPLEMENTARY_AGREEMENT']] },
  { group: '과업·명세', items: [['과업지시서', 'SOW', 'STATEMENT_OF_WORK'], ['요구사항정의서', 'FUNCTIONAL_SPEC', 'REQUIREMENTS_DEFINITION'], ['기능명세서', 'FUNCTIONAL_SPEC', 'FUNCTIONAL_SPEC'], ['화면설계서', 'FUNCTIONAL_SPEC', 'SCREEN_DESIGN']] },
  { group: '금액·견적', note: '문서 유형으로만 등록하며, 견적·예산·정산 기능과는 별개입니다.', items: [['견적서', 'QUOTATION', 'QUOTATION'], ['산출내역서', 'QUOTATION', 'COST_BREAKDOWN'], ['계약금액 관련 문서', 'QUOTATION', 'CONTRACT_AMOUNT']] },
  { group: '승인·검수', note: '분류만으로 승인·검수가 완료된 것으로 처리되지 않습니다.', items: [['변경승인서', 'APPROVAL_EVIDENCE', 'CHANGE_APPROVAL'], ['승인 확인서', 'APPROVAL_EVIDENCE', 'APPROVAL_CONFIRMATION'], ['검수확인서', 'APPROVAL_EVIDENCE', 'ACCEPTANCE_CONFIRMATION']] },
  { group: '회의·보고', items: [['회의록', 'OTHER', 'MEETING_MINUTES'], ['업무보고서', 'OTHER', 'WORK_REPORT'], ['요구사항 검토 보고서', 'OTHER', 'REQUIREMENTS_REVIEW_REPORT']] },
  { group: '기타·참고', items: [['참고자료', 'OTHER', 'REFERENCE'], ['고객 전달 자료', 'OTHER', 'CUSTOMER_MATERIAL'], ['미분류 자료', 'OTHER', 'UNCLASSIFIED']] },
]
const subtypeInfo = (code: DocumentSubtype | undefined): [Group, string] | null => {
  if (code === 'IMPACT_WORKBOOK') return ['금액·견적', '일정·공수 자료']
  for (const g of groups) { const hit = g.items.find((i) => i[2] === code); if (hit) return [g.group, hit[0]] }
  return null
}
/** 파일 이름으로 분류 추천 (#57). 코드(CTR-·FSP-…)나 단어로 고르고, 못 맞추면 null — 사용자가 고른다.
 * 순서가 중요하다: '변경계약서'가 '계약서'보다, '변경요청'이 '변경'보다 먼저 맞아야 한다 */
const autoRules: [RegExp, DocumentSubtype][] = [
  [/(^|[^a-z])cr[-_ ]|변경\s*요청/i, 'CUSTOMER_MATERIAL'],
  [/(^|[^a-z])co[-_ ]|변경\s*(계약|합의)/i, 'AMENDMENT'],
  [/부속\s*합의/, 'SUPPLEMENTARY_AGREEMENT'],
  [/변경\s*승인/, 'CHANGE_APPROVAL'],
  [/(^|[^a-z])(qa|acc)[-_ ]|검수/i, 'ACCEPTANCE_CONFIRMATION'],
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
const guessCategory = (filename: string): { label: string; type: DocumentType; subtype: DocumentSubtype } | null => {
  const rule = autoRules.find(([re]) => re.test(filename))
  if (!rule) return null
  for (const g of groups) { const hit = g.items.find((i) => i[2] === rule[1]); if (hit) return { label: hit[0], type: hit[1] as DocumentType, subtype: hit[2] as DocumentSubtype } }
  return null
}
/** 화면에 보일 문서 이름. 등록 때 이름에 버전(-v1.0 등)이 붙어 있으면 최신 버전의 파일 이름을 보여 준다(새 버전을 올려도 v1 이름이 남지 않게) */
const shownTitle = (title: string, latestFile?: string | null) => {
  if (!latestFile || !/[-_ ]?v\d+(\.\d+)*\s*(\(.*\))?$/i.test(title.trim())) return title
  const file = latestFile.replace(/\.(pdf|xlsx|docx|hwp)$/i, '')
  return docStem(file) === docStem(title) ? file : title
}
/** 버전 표기(-v2.0, _v3, (초안) 등)를 뺀 문서 이름 — 같은 문서의 새 버전인지 볼 때 쓴다 */
const docStem = (name: string) => name.replace(/\.(pdf|xlsx)$/i, '').replace(/\s*\(.*?\)\s*/g, '').replace(/[-_ ]?v\d+(\.\d+)*$/i, '').trim().toLowerCase()

const typeName: Record<DocumentType, string> = {
  CONTRACT: '계약서', CHANGE_ORDER: '변경계약서', SOW: '과업지시서', FUNCTIONAL_SPEC: '기능명세서', QUOTATION: '견적서',
  APPROVAL_EVIDENCE: '승인 확인서', IMPACT_WORKBOOK: '일정·공수 자료', OTHER: '참고자료',
}
const groupOf = (type: DocumentType): Group => ({ CONTRACT: '계약·합의', CHANGE_ORDER: '계약·합의', SOW: '과업·명세', FUNCTIONAL_SPEC: '과업·명세',
  QUOTATION: '금액·견적', IMPACT_WORKBOOK: '금액·견적', APPROVAL_EVIDENCE: '승인·검수', OTHER: '기타·참고' } as Record<DocumentType, Group>)[type]
/** 기준선 문서(BaseDoc)는 세부 유형이 없어 보관함 문서에서 찾는다 */
const docLabel = (docs: { documentId: string; group: Group; subtype: string }[], documentId: string, type: DocumentType): [Group, string] => {
  const d = docs.find((x) => x.documentId === documentId); return d ? [d.group, d.subtype] : [groupOf(type), typeName[type]]
}
const roleLabel = (role: JudgmentRole) => role === 'BASELINE' ? '판단 근거로 사용' : '참고용'
/** 회의·보고·참고(OTHER)는 판단 근거가 될 수 없다 (정책 4, BE #125) */
const judgeable = (type: DocumentType) => type !== 'OTHER' && type !== 'IMPACT_WORKBOOK'
const judgeHint = '판단 근거 지정은 PM·관리자만 할 수 있어요.'
const busy = (status: string | null) => status === 'PENDING' || status === 'PROCESSING'
const aiState = (status: string | null): [string, string] => ({ READY: ['분석 완료', 'ok'], PENDING: ['추출 대기', 'info'], PROCESSING: ['추출 중', 'info'], FAILED: ['추출 실패', 'danger'], STORED: ['근거 미사용', 'muted'] } as Record<string, [string, string]>)[status || ''] || ['—', 'muted']
const dot = (value: string | null | undefined) => value ? value.slice(0, 10).replace(/-/g, '.') : '—'
/** 같은 순간의 연타로 같은 요청이 여러 번 나가지 않게 막는다. 상태(useState)는 다음 렌더에야 바뀌므로 ref로 잠근다 (QA D-4 등) */
function useOnce() {
  const lock = useRef(false)
  return useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined
    lock.current = true
    try { return await fn() } finally { lock.current = false }
  }, [])
}
/** 날짜·시각 (예: 2026.12.02 14:05) — 같은 날 기록끼리 구별할 때 */
const dotTime = (value: string | null | undefined) => { if (!value) return '—'; const d = new Date(value); if (isNaN(d.getTime())) return dot(value)
  const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` }
/** 검토 기록이 버전 비교(한 문서의 여러 버전)인지 다중 검토인지 */
const reviewKind = (r: { targets?: { documentId: string }[] }) => r.targets?.length && new Set(r.targets.map((t) => t.documentId)).size === 1 ? 'diff' : 'multi'
const reviewTitle = (r: { targets?: { documentId: string; documentTitle: string; documentVersionNo: number }[]; targetCount: number }) => !r.targets?.length ? `문서 ${r.targetCount}개`
  : reviewKind(r) === 'diff' ? `${r.targets[0].documentTitle} · V${r.targets.map((t) => t.documentVersionNo).sort((a, b) => a - b).join('·V')}`
  : r.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(', ')
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
const isWorkbook = (file: File) => /\.xlsx$/i.test(file.name)
const isPdf = (file: File) => /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
const size = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)}MB` : bytes === 0 ? '0KB' : `${Math.max(1, Math.round(bytes / 1024))}KB`

/* ───────── 화면 모델 ───────── */
export type BaselineDocsProject = { id: string; name: string; client: string; start: string; end: string; status: string }
type Doc = {
  documentId: string; code: string; title: string; type: DocumentType; latestVersionId: string | null; latestNo: number | null
  approval: ApprovalStatus | null; processing: string | null; createdAt: string; inBaseline: boolean
  /** 대분류·세부 유형 이름 (BE #126, 없으면 유형의 대표 이름) */
  group: Group; subtype: string; versionCount: number; createdByName: string | null
}
type BaseDoc = { documentId: string; documentVersionId: string; title: string; type: DocumentType; versionNo: number; role: JudgmentRole; processing: string }
type Baseline = { id: string; no: number; effective: string; docs: BaseDoc[] }
type BaselineOption = { id: string; no: number; effective: string; count: number; current: boolean; blocked?: string | null; reason?: string | null }
type Version = { id: string; no: number; fileObjectId: string; createdAt: string; baselineNos: number[]; effective: string | null; approval: ApprovalStatus; note: string | null; by: string | null; filename: string; processing: string }
type NewFile = { key: string; file: File; title: string; label: string; type: DocumentType | ''; subtype: DocumentSubtype | null; note: string; workbook: boolean; auto?: boolean }
type Snapshot = { baseline: Baseline | null; docs: Doc[]; baselines: BaselineOption[] }
type RegisterResult = { key: string; name: string; workbook: boolean; ok: boolean; message: string; documentId?: string }

/* ───────── 데이터 소스: 백엔드 / 미리보기 데모 ───────── */
type Source = {
  live: boolean
  load: () => Promise<Snapshot>
  versions: (documentId: string) => Promise<Version[]>
  baselineDocs: (baselineId: string) => Promise<BaseDoc[]>
  /** 기준선 휴지통 */
  baselineTrash: { list: () => Promise<BaselineSummary[]>; remove: (id: string) => Promise<void>; restore: (id: string) => Promise<void>; purge: (id: string) => Promise<void> }
  previewUrl: (fileObjectId: string) => Promise<string | null>
  /** 일반 문서는 보관함에 등록하고, 일정·공수 자료는 Agent 3 전용 입력으로 등록한다. */
  register: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>
  addToBaseline: (items: { documentVersionId: string; role: JudgmentRole }[]) => Promise<void>
  setRole: (documentVersionId: string, role: JudgmentRole) => Promise<void>
  remove: (documentVersionId: string) => Promise<void>
  /** 문서 삭제 — 기준선에서 빼기(remove)와 별개 */
  deleteDocument: (documentId: string) => Promise<void>
  /** 같은 내용의 파일이 이미 있는지 (등록 전 확인). 중복이면 안내 문구 */
  duplicateFile: (file: File) => Promise<string | null>
  /** 휴지통 — 삭제한 문서 목록·복원·완전 삭제 */
  trash: { list: () => Promise<TrashDocument[]>; restore: (documentId: string) => Promise<void>; purge: (documentId: string) => Promise<void> }
  saveDraft: (items: { documentVersionId: string; role: JudgmentRole }[], effective: string, reason?: string, expectedBaseId?: string | null) => Promise<void>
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
    chunks: (documentId: string, documentVersionId: string) => Promise<Map<string, { page: number | null; text: string }>>
    /** 최근 검토 기록 */
    list: () => Promise<DocumentReviewSummary[]>
    /** 이 문서 버전을 근거로 쓴 기존 AI 판정 */
    judgments: (documentVersionId: string) => Promise<DocumentJudgmentRef[]>
  }
}

const workbookRegistered = '일정·공수 자료를 등록했어요. 다음 일정 영향 산정에 사용됩니다.'
const failedNote = '등록은 완료됐지만 내용을 추출하지 못해 AI 근거로 쓸 수 없습니다. 문서 상세에서 원문을 확인하세요.'

function liveSource(projectId: string): Source {
  let current: Baseline | null = null
  const toBase = (d: { documentId: string; documentVersionId: string; documentTitle: string; documentType: DocumentType; documentVersionNo: number; judgmentRole: JudgmentRole; processingStatus: string }): BaseDoc =>
    ({ documentId: d.documentId, documentVersionId: d.documentVersionId, title: d.documentTitle, type: d.documentType, versionNo: d.documentVersionNo, role: d.judgmentRole, processing: d.processingStatus })
  return {
    live: true,
    load: async () => {
      const [cur, docs, history] = await Promise.all([getCurrentBaseline(projectId), listDocuments(projectId), listBaselines(projectId).catch(() => [])])
      const b = cur.currentBaseline
      current = b ? { id: b.baselineId, no: b.baselineVersionNo, effective: b.baselineEffectiveDate, docs: b.documents.map(toBase) } : null
      return {
        baseline: current,
        docs: docs.map((raw) => { const d = raw as typeof raw & DocumentSummaryExtra; const info = subtypeInfo(d.documentSubtype)
          return { documentId: d.documentId, code: d.documentCode, title: shownTitle(d.documentTitle, d.latestVersion?.originalFilename), type: d.documentType, latestVersionId: d.latestVersion?.documentVersionId || null,
            latestNo: d.latestVersion?.documentVersionNo ?? null, approval: d.latestVersion?.documentApprovalStatus || null, processing: d.latestVersion?.processingStatus || null,
            createdAt: d.createdAt, inBaseline: d.includedInCurrentBaseline, group: info?.[0] || groupOf(d.documentType), subtype: info?.[1] || d.subtypeLabel || typeName[d.documentType],
            versionCount: d.versionCount ?? d.latestVersion?.documentVersionNo ?? 0, createdByName: d.createdByName || null } }),
        baselines: history.map((h) => ({ id: h.baselineId, no: h.baselineVersionNo, effective: h.baselineEffectiveDate, count: h.documentCount, current: h.baselineId === b?.baselineId, blocked: h.deleteBlockedReason ?? null, reason: h.changeReason })).sort((x, y) => y.no - x.no),
      }
    },
    versions: async (documentId) => (await listDocumentVersions(projectId, documentId))
      .map((v) => ({ id: v.documentVersionId, no: v.documentVersionNo, fileObjectId: v.fileObjectId, createdAt: v.createdAt, baselineNos: v.includedBaselineVersionNos || [], effective: v.documentEffectiveDate, approval: v.documentApprovalStatus,
        note: v.versionNote || null, by: v.createdByName || null, filename: v.originalFilename, processing: v.processingStatus }))
      .sort((x, y) => y.no - x.no),
    baselineTrash: { list: () => listBaselineTrash(projectId), remove: (id) => deleteBaseline(projectId, id), restore: (id) => restoreBaseline(projectId, id), purge: (id) => purgeBaseline(projectId, id) },
    baselineDocs: async (baselineId) => baselineId === current?.id ? current.docs : (await getBaseline(projectId, baselineId)).documents.map(toBase),
    previewUrl: async (fileObjectId) => (await getPreviewUrl(projectId, fileObjectId)).downloadUrl,
    register: async (files, target) => {
      const results: RegisterResult[] = []
      for (const item of files) {
        try {
          const fileObjectId = await uploadFile(projectId, item.file, item.workbook ? 'IMPACT_WORKBOOK' : 'CONTRACT_DOCUMENT')
          // 일정 조회는 승인된 STORED 자료만 선택한다. 일반 문서는 보관함 초안으로 등록한다.
          const approval: ApprovalStatus = item.workbook ? 'APPROVED' : 'DRAFT'
          const values = { fileObjectId, documentApprovalStatus: approval, documentEffectiveDate: null, versionNote: item.note.trim() || null }
          const created = target.mode === 'version' ? await addDocumentVersion(projectId, target.documentId, values)
            : await createDocumentWithSubtype(projectId, { ...values, documentTitle: item.title.trim(), documentType: item.workbook ? 'IMPACT_WORKBOOK' : item.type as DocumentType,
                documentSubtype: item.workbook ? 'IMPACT_WORKBOOK' : item.subtype })
          results.push({ key: item.key, name: item.file.name, workbook: item.workbook, ok: true, documentId: target.mode === 'version' ? target.documentId : created.documentId, message: created.processingStatus === 'FAILED' ? failedNote
            : item.workbook ? workbookRegistered : `보관함에 V${created.documentVersionNo}로 등록되었습니다. AI 분석 준비는 추출이 끝난 뒤입니다.` })
        } catch (error) { results.push({ key: item.key, name: item.file.name, workbook: item.workbook, ok: false, message: `오류 상세: ${errorMessage(error)} 다른 파일의 등록 결과는 유지됩니다.` }) }
      }
      return results
    },
    addToBaseline: async (items) => {
      const input = items.map((i) => ({ documentVersionId: i.documentVersionId, judgmentRole: i.role }))
      if (current) await addConfirmedBaselineDocuments(projectId, current.id, input)
      else await createConfirmedBaseline(projectId, input, null)
    },
    setRole: async (dv, role) => { if (!current) throw new Error('현재 기준선이 없어요.'); await changeConfirmedBaselineRole(projectId, current.id, dv, role) },
    remove: async (dv) => { if (!current) throw new Error('현재 기준선이 없어요.'); await removeBaselineDocument(projectId, current.id, dv) },
    deleteDocument: (documentId) => deleteDocument(projectId, documentId),
    duplicateFile: (file) => checkDuplicateFile(projectId, file).catch(() => null),
    trash: { list: () => listTrash(projectId), restore: (documentId) => restoreDocument(projectId, documentId), purge: (documentId) => purgeDocument(projectId, documentId) },
    saveDraft: async (items, effective, reason, expectedBaseId) => { await createConfirmedBaseline(projectId, items.map((i) => ({ documentVersionId: i.documentVersionId, judgmentRole: i.role })), effective || null, reason, expectedBaseId) },
    processing: (documentId, versionId) => getProcessingStatus(projectId, documentId, versionId),
    retryIndex: async (documentId, versionId) => { await retryProcessing(projectId, documentId, versionId) },
    stopIndex: async (documentId, versionId) => { await stopProcessing(projectId, documentId, versionId) },
    review: {
      request: (ids, force) => requestDocumentReview(projectId, ids, null, force),
      get: (id) => getDocumentReview(projectId, id),
      handle: (id, findingId, status) => handleReviewFinding(projectId, id, findingId, status, null),
      chunks: async (documentId, versionId) => new Map((await listVersionChunks(projectId, documentId, versionId)).map((c) => [c.documentChunkId, { page: c.pageNumber, text: c.chunkText }])),
      list: () => listDocumentReviews(projectId),
      judgments: async (versionId) => (await listVersionAiJudgments(projectId, versionId)).judgments,
    },
  }
}

/** 로그인 전 미리보기 — Figma 예시(모노마켓) 데이터를 메모리에서만 바꾼다 */
function demoSource(): Source {
  const d = (n: number, title: string, type: DocumentType, no: number, processing: string, approval: ApprovalStatus, createdAt: string, label?: [Group, string]): Doc =>
    ({ documentId: `d${n}`, code: `DOC-010${n}`, title, type, latestVersionId: `d${n}-v${no}`, latestNo: no, approval, processing, createdAt, inBaseline: false,
      group: label?.[0] || groupOf(type), subtype: label?.[1] || typeName[type], versionCount: no, createdByName: '김민준' })
  let docs: Doc[] = [
    d(1, '모노마켓 구축 계약서', 'CONTRACT', 3, 'READY', 'APPROVED', '2026-11-04'), d(7, '변경계약서 (1차)', 'CHANGE_ORDER', 1, 'PENDING', 'DRAFT', '2026-11-20'),
    d(2, '기능 요구사항 명세서', 'FUNCTIONAL_SPEC', 2, 'READY', 'APPROVED', '2026-11-04'), d(4, '화면 설계서', 'FUNCTIONAL_SPEC', 1, 'READY', 'DRAFT', '2026-10-02', ['과업·명세', '화면설계서']),
    d(5, '견적서 (초기 제안)', 'QUOTATION', 1, 'STORED', 'DRAFT', '2026-09-08'), d(3, '킥오프 회의록', 'OTHER', 1, 'READY', 'APPROVED', '2026-09-12', ['회의·보고', '회의록']),
    d(6, '운영 정책 문서', 'OTHER', 1, 'FAILED', 'DRAFT', '2026-10-21'),
  ]
  let trashed: { doc: Doc; at: string }[] = []
  const vers: Record<string, Version[]> = { d1: [
    { id: 'd1-v3', no: 3, fileObjectId: 'f', createdAt: '2026-11-04', baselineNos: [2], effective: '2026-11-07', approval: 'APPROVED', note: '결제 알림 조항 개정', by: '김민준', filename: '계약서.pdf', processing: 'READY' },
    { id: 'd1-v2', no: 2, fileObjectId: 'f', createdAt: '2026-10-15', baselineNos: [1], effective: '2026-10-15', approval: 'APPROVED', note: '일정 조항 수정', by: '김민준', filename: '계약서.pdf', processing: 'READY' },
    { id: 'd1-v1', no: 1, fileObjectId: 'f', createdAt: '2026-09-01', baselineNos: [], effective: null, approval: 'APPROVED', note: '최초 등록', by: '김민준', filename: '계약서.pdf', processing: 'READY' }] }
  const toBase = (x: Doc, role: JudgmentRole, dv = x.latestVersionId!): BaseDoc => ({ documentId: x.documentId, documentVersionId: dv, title: x.title, type: x.type, versionNo: Number(dv.split('-v')[1]), role, processing: x.processing || '' })
  const byId = (id: string) => docs.find((x) => x.documentId === id)!
  let history: Baseline[] = [
    { id: 'b2', no: 2, effective: '2026-11-07', docs: [toBase(byId('d1'), 'BASELINE'), toBase(byId('d2'), 'BASELINE'), toBase(byId('d3'), 'REFERENCE')] },
    { id: 'b1', no: 1, effective: '2026-10-15', docs: [toBase(byId('d1'), 'BASELINE', 'd1-v2'), toBase(byId('d3'), 'REFERENCE')] },
  ]
  const wait = () => new Promise((resolve) => setTimeout(resolve, 200))
  const push = (items: BaseDoc[], effective: string) => { const no = history[0].no + 1; history = [{ id: `b${no}`, no, effective, docs: items }, ...history] }
  const sync = () => { docs = docs.map((x) => ({ ...x, inBaseline: history[0].docs.some((b) => b.documentId === x.documentId) })) }
  const find = (dv: string): BaseDoc => { const x = byId(dv.split('-v')[0]); return toBase(x, 'BASELINE', dv) }
  sync()
  return {
    live: false,
    load: async () => { await wait(); return { baseline: { ...history[0], docs: [...history[0].docs] }, docs: [...docs],
      baselines: history.map((h, i) => ({ id: h.id, no: h.no, effective: h.effective, count: h.docs.length, current: i === 0 })) } },
    versions: async (id) => { await wait(); const x = byId(id); return vers[id] || Array.from({ length: x.latestNo! }, (_, i) => ({ id: `${id}-v${x.latestNo! - i}`, no: x.latestNo! - i, fileObjectId: 'f', createdAt: x.createdAt, baselineNos: i === 0 && x.inBaseline ? [history[0].no] : [], effective: null, approval: x.approval || 'DRAFT', note: null, by: x.createdByName, filename: `${x.title}.pdf`, processing: i === 0 ? x.processing || 'READY' : 'READY' })) },
    baselineDocs: async (id) => { await wait(); return [...(history.find((h) => h.id === id)?.docs || [])] },
    baselineTrash: {
      list: async () => { await wait(); return [] },
      remove: async () => { await wait(); throw new Error('미리보기에서는 기준선을 삭제할 수 없어요.') },
      restore: async () => { await wait() }, purge: async () => { await wait() },
    },
    previewUrl: async () => null,
    register: async (files, target) => {
      await wait()
      return files.map((f, i) => {
        if (target.mode === 'version') { const x = byId(target.documentId); docs = docs.map((y) => y === x ? { ...y, latestNo: y.latestNo! + 1, versionCount: y.versionCount + 1, latestVersionId: `${y.documentId}-v${y.latestNo! + 1}`, createdAt: today() } : y); return { key: f.key, name: f.file.name, workbook: f.workbook, ok: true, message: `${x.title}의 새 버전으로 등록되었습니다.` } }
        const n = 20 + docs.length + i
        docs = [d(n, f.title.trim(), f.workbook ? 'IMPACT_WORKBOOK' : f.type as DocumentType, 1, f.workbook ? 'STORED' : 'PENDING', f.workbook ? 'APPROVED' : 'DRAFT', today(), f.workbook ? undefined : subtypeInfo(f.subtype ?? undefined) || undefined), ...docs]
        return { key: f.key, name: f.file.name, workbook: f.workbook, ok: true, message: f.workbook ? workbookRegistered : '보관함에 등록되었습니다. AI 분석 준비는 추출이 끝난 뒤입니다.' }
      })
    },
    addToBaseline: async (items) => { await wait(); const added = items.map((i) => ({ ...find(i.documentVersionId), role: i.role })); push([...history[0].docs.filter((b) => !added.some((a) => a.documentId === b.documentId)), ...added], today()); sync() },
    setRole: async (dv, role) => { await wait(); push(history[0].docs.map((b) => b.documentVersionId === dv ? { ...b, role } : b), today()); sync() },
    remove: async (dv) => { await wait(); push(history[0].docs.filter((b) => b.documentVersionId !== dv), today()); sync() },
    duplicateFile: async () => null,
    deleteDocument: async (id) => { await wait(); const x = docs.find((y) => y.documentId === id); if (x) trashed = [{ doc: x, at: new Date().toISOString() }, ...trashed]; docs = docs.filter((y) => y.documentId !== id) },
    trash: {
      list: async () => { await wait(); return trashed.map(({ doc, at }) => ({ documentId: doc.documentId, documentTitle: doc.title, documentCode: doc.code, documentType: doc.type, versionCount: doc.versionCount, deletedAt: at, usedInBaselineHistory: doc.documentId === 'd1' })) },
      restore: async (id) => { await wait(); const t = trashed.find((x) => x.doc.documentId === id); if (t) docs = [...docs, t.doc]; trashed = trashed.filter((x) => x.doc.documentId !== id) },
      purge: async (id) => { await wait(); trashed = trashed.filter((x) => x.doc.documentId !== id) },
    },
    saveDraft: async (items, effective) => { await wait(); push(items.map((i) => ({ ...(history[0].docs.find((b) => b.documentVersionId === i.documentVersionId) || find(i.documentVersionId)), role: i.role })), effective || today()); sync() },
    processing: async (_, versionId) => ({ documentVersionId: versionId, processingStatus: 'FAILED', failedStage: 'EXTRACT', errorCode: 'EXTRACT_FAILED',
      errorMessage: '[예시] 원본을 읽는 중 일시적인 오류가 났어요.', retryable: true, requestedAt: today(), completedAt: today() }),
    retryIndex: async () => { await wait() },
    stopIndex: async (id) => { await wait(); docs = docs.map((x) => x.documentId === id ? { ...x, processing: 'FAILED' } : x) },
    review: demoReview(byId),
  }
}

/** 로그인 전 미리보기용 문서 검토 — 요청 뒤 잠시 진행 중이었다가 예시 후보를 돌려준다 */
function demoReview(byId: (id: string) => Doc): Source['review'] {
  const store = new Map<string, DocumentReview>()
  return {
    request: async (ids) => {
      const targets = ids.map((v) => { const x = byId(v.split('-v')[0]); return { documentVersionId: v, documentId: x.documentId, documentTitle: x.title, documentType: x.type, documentSubtype: null, documentVersionNo: Number(v.split('-v')[1]), extractionStatus: 'READY', pageCount: 3 } })
      const key = (t: typeof targets[number]) => `${t.documentVersionId}@v${t.documentVersionNo}#c1`
      const same = targets.length > 1 && targets.every((t) => t.documentId === targets[0].documentId)
      const findings: ReviewFinding[] = targets.length < 2 ? [] : (same ? [
        { type: 'CHANGE', change: 'modified', title: '검수 기간이 7일에서 14일로 바뀜', explanation: '[예시] 검수 조항의 기간이 늘었습니다.', confidence: 'high' },
        { type: 'CHANGE', change: 'added', title: '결제 알림 조항 추가', explanation: '[예시] 새 조항이 추가됐습니다.', confidence: 'medium' },
      ] : [
        { type: 'SCOPE_MISMATCH', change: null, title: `${targets[0].documentTitle}과 ${targets[1].documentTitle}의 범위 차이`, explanation: '[예시] 한 문서는 포함, 다른 문서는 제외로 적었습니다.', confidence: 'medium' },
        { type: 'VALUE_MISMATCH', change: null, title: '금액 표기가 서로 다름', explanation: '[예시] 같은 항목의 금액이 문서마다 다릅니다.', confidence: 'low' },
      ]).map((f, i) => ({ ...f, findingId: `f${i}`, findingNo: i + 1, source: 'agent', itemKeys: (same ? targets.slice(-2) : targets.slice(0, 2)).map(key), handlingStatus: 'UNREVIEWED', handlingNote: null, handledBy: null, handledAt: null }) as ReviewFinding)
      const id = `r${store.size + 1}`
      const done: DocumentReview = { documentReviewId: id, status: 'COMPLETED', reused: false, needsReReview: false, asOf: today(), pageCount: 3 * targets.length, targets, errorCode: null, retryable: false,
        requestedAt: today(), completedAt: today(), coverage: { items: targets.length * 6, checked: targets.length * 6, failed_documents: 0 }, unchecked: [], findings }
      store.set(id, done)
      return { ...done, status: 'QUEUED', completedAt: null, coverage: null, findings: [] }
    },
    get: async (id) => { await new Promise((r) => setTimeout(r, 1200)); return store.get(id)! },
    handle: async (id, findingId, status) => { const r = store.get(id)!; const f = r.findings.find((x) => x.findingId === findingId)!; Object.assign(f, { handlingStatus: status, handledAt: today() }); return { ...f } },
    chunks: async () => new Map([['c1', { page: 1, text: '[예시 원문] 실제 서비스에서는 이 자리에 해당 항목의 문서 원문이 표시됩니다.' }]]),
    list: async () => [...store.values()].reverse().map((r) => ({ documentReviewId: r.documentReviewId, status: r.status, needsReReview: false, targetCount: r.targets.length, findingCount: r.findings.length, requestedAt: r.requestedAt, completedAt: r.completedAt })),
    judgments: async (versionId) => versionId.startsWith('d1-') ? [{ changeRequestId: 'cr1', crNumber: 'CR-2026-014', changeRequestTitle: '[예시] 결제 알림 추가 요청', requestItemId: 'i1', itemContent: '결제 완료 알림 발송',
      label: 'out_of_scope', documentVersionId: versionId, documentChunkId: 'c1', heading: '제7조 결제', pageNumber: 4, quote: '[예시] 결제 알림은 본 계약 범위에 포함하지 않는다.' }] : [],
  }
}

/* ───────── 공통 틀 ───────── */
export type BaselineDocsProps = {
  project: BaselineDocsProject; live: boolean; memberName: string; roleLabel: string
  projectOptions: { id: string; name: string }[]; onSwitch: (projectId: string) => void
  /** 판단 근거 지정·변경·새 기준선 저장 권한 (프로젝트 PM 또는 회사 관리자) */
  canJudge: boolean
  /** 문서 등록·새 버전·삭제·복원·완전 삭제·다시 색인 권한 (서버 규칙: 프로젝트 PM만). 없으면 canJudge를 따른다 */
  canManageDocs?: boolean
  onHome: () => void; onSettings: () => void; onProject: () => void; onRequests: () => void
  /** 「개요」 탭: 프로젝트 상세의 개요로 이동 (#42) */ onOverview?: () => void
}

function Header({ project, options, onSwitch, onHome, onAiJobs, onRequests, onOverview }: { project: BaselineDocsProject; options: { id: string; name: string }[]; onSwitch: (id: string) => void; onHome: () => void; onAiJobs: () => void; onRequests: () => void; onOverview?: () => void }) {
  const days = project.start && project.end ? Math.round((Date.parse(project.end) - Date.parse(project.start)) / 86_400_000) : null
  const short = (value: string) => value ? value.slice(5) : '--'
  return <>
    <header className="wv-bd__gnb">
      <div><button type="button" aria-label="뒤로" onClick={() => history.back()}><ChevronLeft size={22} /></button><button type="button" aria-label="앞으로" onClick={() => history.forward()}><ChevronRight size={22} /></button></div>
      <div><button type="button" className="wv-bd__aijob" title="문서 검토 기록" onClick={onAiJobs}><AlarmClock size={16} />AI 작업</button><span className="wv-bd__ai">AI</span><button type="button" className="wv-bd__quick" disabled><Plus size={18} />빠른 생성</button>
        <button type="button" aria-label="알림 예약" disabled><AlarmClock size={20} /></button><button type="button" aria-label="알림" disabled><Bell size={20} /></button><button type="button" aria-label="홈" onClick={onHome}><Search size={20} /></button></div>
    </header>
    <div className="wv-bd__lnb">
      <p><i aria-hidden="true" />{project.client || '고객사 미확인'}<Copy size={16} /></p>
      <div>{options.length > 1 && <select className="wv-bd__switch" aria-label="프로젝트 바꾸기" value={project.id} onChange={(e) => onSwitch(e.target.value)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}<Globe size={18} /><span>공유</span><Link2 size={18} /><Star size={18} /><MoreHorizontal size={18} /></div>
    </div>
    <div className="wv-bd__title">
      <div><h1>{project.name}</h1><span className="wv-bd__badge">{project.status === '진행 중' ? '정상' : project.status}</span></div>
      <div className="wv-bd__period"><p><Calendar size={18} />{short(project.start)} - {short(project.end)}<small>예상: {days != null && days > 0 ? `${days}일` : '—'}</small></p><span><i style={{ width: '40%' }} /></span></div>
    </div>
    <nav className="wv-bd__tabs" aria-label="프로젝트 메뉴">
      {/* #42: 프로젝트 상세와 같은 탭 구성. 변경 요청은 프로젝트 상세로 이동 */}
      {['개요', '작업·일정'].map((tab) => tab === '개요'
        ? <button type="button" key={tab} onClick={onOverview}>{tab}</button>
        : <button type="button" key={tab} disabled>{tab}</button>)}
      <button type="button" onClick={onRequests}>변경 요청</button>
      {['제안·합의', '예산·정산'].map((tab) => <button type="button" key={tab} disabled>{tab}</button>)}
      <button type="button" className="is-selected" aria-current="page">문서</button><button type="button" disabled>멤버</button>
    </nav>
  </>
}

const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`wv-bd__pill is-${tone}`}>{children}</span>
const Back = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="wv-bd__back" onClick={onClick}><ArrowLeft size={14} />{label}</button>
const Example = () => <span className="wv-bd__example">예시 데이터</span>

/* ───────── 화면 ───────── */
type Page =
  | { kind: 'baseline'; viewId?: string }
  | { kind: 'compare'; targetId: string | 'draft' }
  | { kind: 'draft' }
  | { kind: 'archive' }
  | { kind: 'trash' }
  | { kind: 'baselineTrash' }
  | { kind: 'history' }
  | { kind: 'detail'; documentId: string }
  | { kind: 'diff'; documentId: string; versions: Version[] }
  | { kind: 'ai'; step: 'confirm' | 'run' | 'result'; base?: string }
  | { kind: 'reviews' }
  | { kind: 'review'; reviewId: string }

/* 화면 이동을 주소(#/baseline-docs?project=…&view=…)에 남겨 브라우저 뒤로·앞으로가 앱 안에서 동작하게 한다 (QA N1) */
const viewOf = (p: Page): string => p.kind === 'baseline' ? (p.viewId ? `baseline:${p.viewId}` : '')
  : p.kind === 'compare' ? `compare:${p.targetId}` : p.kind === 'detail' || p.kind === 'diff' ? `detail:${p.documentId}`
  : p.kind === 'review' ? `review:${p.reviewId}` : p.kind === 'ai' ? `ai:${p.base || ''}` : p.kind
const pageOf = (view: string | null): Page => {
  const [kind, arg] = (view || '').split(':')
  switch (kind) {
    case 'baseline': return { kind: 'baseline', viewId: arg }
    case 'compare': return arg ? { kind: 'compare', targetId: arg } : { kind: 'baseline' }
    case 'detail': return arg ? { kind: 'detail', documentId: arg } : { kind: 'archive' }
    case 'review': return arg ? { kind: 'review', reviewId: arg } : { kind: 'reviews' }
    case 'ai': return { kind: 'ai', step: 'confirm', base: arg || undefined }
    case 'draft': case 'archive': case 'trash': case 'baselineTrash': case 'history': case 'reviews': return { kind } as Page
    default: return { kind: 'baseline' }
  }
}
/** 문서함 검색 — 이름·코드에 더해, 버전 표기가 붙은 옛 이름(예: FSP-VD-001-v1.0)이나 버전 번호(v1, v1.0)로도 찾는다 (QA 13) */
const matchDoc = (x: Doc, query: string) => {
  // 띄어쓰기·하이픈·밑줄 차이는 무시한다 ("FSP VD" = "FSP-VD"). 버전 번호만 친 검색은 이름 그대로 찾는다 (QA ABC-6)
  const norm = (t: string) => t.toLowerCase().replace(/[\s_-]+/g, '')
  const q = norm(query.trim()); if (!q) return true
  if (norm(`${x.title} ${x.code}`).includes(q) || `${x.title} ${x.code}`.toLowerCase().includes(query.trim().toLowerCase())) return true
  // 옛 버전 파일 이름(예: FSP-VD-001-v1.0)으로 찾으면 지금 이름이 바뀐 같은 문서를 찾아 준다
  const m = /[-_ ]?v(\d+)(?:\.\d+)*$/i.exec(query.trim()); const stem = docStem(query.trim())
  return !!m && !!stem && docStem(x.title) === stem && (x.latestNo ?? 0) >= Number(m[1])
}
/** 버전이 들어간 기준선 표시 — 휴지통에 있는 기준선은 빼고, 과거 기준선은 최근 2개까지만 (QA N2) */
const baselineLabel = (nos: number[], data: Snapshot, none: string) => {
  const live = nos.filter((n) => !data.baselines.length || data.baselines.some((b) => b.no === n)).sort((a, b) => b - a)
  if (!live.length) return none
  const cur = live.includes(data.baseline?.no ?? -1) ? `현재 기준선 V${data.baseline!.no}` : ''
  const past = live.filter((n) => n !== data.baseline?.no)
  const pastText = past.length ? `과거 V${past.slice(0, 2).join(', V')}${past.length > 2 ? ` 외 ${past.length - 2}개` : ''}` : ''
  return [cur, pastText].filter(Boolean).join(' · ')
}
const readView = () => new URLSearchParams(window.location.hash.split('?')[1] || '').get('view')
const hashWithView = (view: string) => {
  const [path, q] = window.location.hash.split('?'); const params = new URLSearchParams(q || '')
  if (view) params.set('view', view); else params.delete('view')
  const query = params.toString(); return `${path}${query ? `?${query}` : ''}`
}
type Panel = { tab: 'new' | 'load'; target: 'baseline' | 'draft'; versionOf?: string; /** 이 문서의 버전을 바꾸러 열었음 */ swap?: string; /** 방금 등록해 미리 골라 둘 문서 */ preselect?: string[] } | null
type Draft = { from: number; items: BaseDoc[]; effective: string; /** 변경안을 시작할 때의 현재 기준선 (저장 때 서버가 그 사이 바뀌었는지 확인) */ baseId?: string | null }
type Preview = { title: string; label: string; fileObjectId: string; filename?: string } | null

export function BaselineDocsScreen(props: BaselineDocsProps) {
  const source = useMemo(() => props.live ? liveSource(props.project.id) : demoSource(), [props.live, props.project.id])
  const [page, setPage] = useState<Page>(() => pageOf(readView()))
  const [data, setData] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  // 변경안은 새로고침해도 남게 이 탭의 sessionStorage에 둔다 (QA E-4). 저장소를 못 쓰면 그냥 메모리에만
  const draftKey = `wv-bd-draft:${props.project.id}`
  const [draft, setDraft] = useState<Draft | null>(() => { try { const raw = sessionStorage.getItem(draftKey); return raw ? JSON.parse(raw) as Draft : null } catch { return null } })
  useEffect(() => { try { if (draft) sessionStorage.setItem(draftKey, JSON.stringify(draft)); else sessionStorage.removeItem(draftKey) } catch { /* 저장소 없음 */ } }, [draft, draftKey])
  useEffect(() => {
    if (!draft) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft])
  const [draftConflict, setDraftConflict] = useState(false)
  const [preview, setPreview] = useState<Preview>(null)
  const [deleting, setDeleting] = useState<Doc[] | null>(null)

  const reload = useCallback(async () => { try { setData(await source.load()); setError('') } catch (e) { setError(errorMessage(e)) } }, [source])
  useEffect(() => { void reload() }, [reload])
  const indexing = !!data && data.docs.some((x) => busy(x.processing))
  useEffect(() => { if (!indexing) return; const t = setInterval(() => void reload(), 5000); return () => clearInterval(t) }, [indexing, reload])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  const go = (next: Page) => {
    setPage(next); setPanel(null); window.scrollTo(0, 0)
    const hash = hashWithView(viewOf(next)); if (hash !== window.location.hash) window.history.pushState(null, '', hash)
  }
  useEffect(() => {
    const onPop = () => { const v = readView(); setPage((cur) => viewOf(cur) === (v || '') ? cur : pageOf(v)); setPanel(null) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const run = async (action: () => Promise<unknown>, done: string) => { try { await action(); setNotice(done); await reload(); return true } catch (e) { setError(errorMessage(e)); return false } }
  // 기준선 채택: 고른 기준선의 문서 구성을 오늘부터 바로 적용한다. 서버에는 새 버전으로 기록돼 지난 판단의 근거가 바뀌지 않는다
  const adoptLock = useRef(false)
  const adopt = async (b: { id: string; no: number }) => {
    if (!data || adoptLock.current) return
    adoptLock.current = true
    try {
    const items = await source.baselineDocs(b.id)
    const alive = items.filter((x) => data.docs.some((d) => d.documentId === x.documentId))
    if (!alive.length) { setError(`V${b.no} 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요.`); return }
    const skipped = items.length - alive.length
    if (await run(() => source.saveDraft(alive, today(), `V${b.no} 기준선 채택`, data.baseline?.id ?? null),
      `V${b.no} 기준선을 채택했어요. 오늘부터 현재 기준선으로 적용돼요.${skipped ? ` 휴지통에 있는 문서 ${skipped}개는 빠졌어요.` : ''}`)) go({ kind: 'baseline' })
    else void reload()
    } finally { adoptLock.current = false }
  }
  const docTab = page.kind === 'archive' || page.kind === 'detail' || page.kind === 'diff' || page.kind === 'trash'
  // 추출 대기 중인 색인 중단 — 중단되면 추출 실패(다시 색인 가능)가 되고, 그때부터 삭제할 수 있다
  const stopDocs = async (docs: Doc[]) => {
    const failed: string[] = []
    for (const doc of docs) { try { await source.stopIndex(doc.documentId, doc.latestVersionId!) } catch (e) { failed.push(`${doc.title}: ${errorMessage(e)}`) } }
    await reload()
    if (failed.length) setError(`중단하지 못한 문서가 있어요. ${failed.join(' / ')}`)
    const done = docs.length - failed.length
    if (done) setNotice(docs.length === 1 ? `${docs[0].title}의 색인을 중단했어요.` : `문서 ${done}개의 색인을 중단했어요.`)
  }

  const openPreview = async (title: string, label: string, documentId: string, versionId?: string | null) => {
    try { const list = await source.versions(documentId); const v = list.find((x) => x.id === versionId) || list[0]; if (v) setPreview({ title, label: `V${v.no}${label ? ` · ${label}` : ''}`, fileObjectId: v.fileObjectId, filename: v.filename }) }
    catch (e) { setError(errorMessage(e)) }
  }

  const docPerm = props.canManageDocs ?? props.canJudge
  let content: ReactNode = error && !data ? <p className="wv-bd__loading">문서·기준선을 불러오지 못했어요. 위의 "다시 불러오기"를 눌러 주세요.</p> : <p className="wv-bd__loading">불러오는 중…</p>
  if (data) {
    if (page.kind === 'archive') content = <ArchiveView data={data} source={source} canJudge={docPerm} onReindexed={() => void reload()} onRegister={() => setPanel({ tab: 'new', target: 'baseline' })} onTrash={() => go({ kind: 'trash' })} onDetail={(id) => go({ kind: 'detail', documentId: id })}
      onDelete={(docs) => setDeleting(docs)} onStop={(docs) => void stopDocs(docs)} onPreview={(x) => void openPreview(x.title, x.subtype, x.documentId, x.latestVersionId)}
      onPreviewVersion={(x, v) => setPreview({ title: x.title, label: `V${v.no}`, fileObjectId: v.fileObjectId, filename: v.filename })} />
    else if (page.kind === 'history') content = <HistoryView data={data} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'baseline' })} onOpen={(id) => go({ kind: 'baseline', viewId: id })}
      onTrash={() => go({ kind: 'baselineTrash' })}
      onRevert={adopt}
      onDelete={async (b) => { await run(() => source.baselineTrash.remove(b.id), `V${b.no} 기준선을 휴지통으로 옮겼어요.`) }} />
    else if (page.kind === 'baselineTrash') content = <BaselineTrashView source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'history' })} onChanged={() => void reload()} />
    else if (page.kind === 'trash') content = <TrashView source={source} canJudge={docPerm} onBack={() => go({ kind: 'archive' })} onChanged={() => void reload()} />
    else if (page.kind === 'detail') content = <DetailView key={page.documentId} onOpenReview={(id) => go({ kind: 'review', reviewId: id })} doc={data.docs.find((x) => x.documentId === page.documentId)} data={data} source={source} canJudge={docPerm} onReindexed={() => void reload()} onDelete={(doc) => setDeleting([doc])} onStop={(doc) => void stopDocs([doc])}
      onBack={() => go({ kind: 'archive' })} onNewVersion={() => setPanel({ tab: 'new', target: 'baseline', versionOf: page.documentId })}
      onPreview={(x, v) => setPreview({ title: x.title, label: `V${v.no}`, fileObjectId: v.fileObjectId, filename: v.filename })} onCompare={(versions) => go({ kind: 'diff', documentId: page.documentId, versions })} />
    else if (page.kind === 'diff') content = <DiffView data={data} doc={data.docs.find((x) => x.documentId === page.documentId)} versions={page.versions} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'detail', documentId: page.documentId })} />
    else if (page.kind === 'reviews') content = <ReviewHistory source={source} onOpen={(id) => go({ kind: 'review', reviewId: id })} onBack={() => go({ kind: 'baseline' })} />
    else if (page.kind === 'review') content = <ReviewDetail key={page.reviewId} reviewId={page.reviewId} source={source} canJudge={props.canJudge} onBack={() => go({ kind: 'reviews' })} />
    else if (page.kind === 'compare') content = <CompareView data={data} source={source} draft={draft} targetId={page.targetId} setTarget={(id) => setPage({ kind: 'compare', targetId: id })}
      onBack={() => go({ kind: 'baseline' })} onAi={() => go({ kind: 'ai', step: 'confirm', base: page.targetId })} onDetail={(id) => go({ kind: 'detail', documentId: id })}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} />
    else if (page.kind === 'ai') content = <AiReview step={page.step} initialBase={page.base} data={data} draft={draft} source={source} canJudge={props.canJudge} setStep={(step) => setPage({ kind: 'ai', step, base: page.base })} onBack={() => go({ kind: 'compare', targetId: page.base || (draft ? 'draft' : data.baselines.find((b) => !b.current)?.id || '') })} onOpenReview={(id) => go({ kind: 'review', reviewId: id })} />
    else if (page.kind === 'draft' && draft) content = <DraftView draft={draft} setDraft={setDraft} panelOpen={!!panel} canJudge={props.canJudge}
      onLoad={() => setPanel({ tab: 'load', target: 'draft' })} onCancel={() => { setDraft(null); go({ kind: 'baseline' }) }}
      conflict={draftConflict} onSwap={(documentId) => setPanel({ tab: 'load', target: 'draft', swap: documentId })}
      onRestart={(keep) => {
        // 그 사이 바뀐 최신 기준선 위에서 다시 시작. keep이면 지금 변경안의 문서 구성을 그대로 가져간다
        if (!data.baseline && !keep) { setDraft(null); setDraftConflict(false); go({ kind: 'baseline' }); return }
        setDraft((d) => d && { from: data.baseline?.no || 0, items: keep ? d.items : data.baseline?.docs || [], effective: d.effective, baseId: data.baseline?.id ?? null })
        setDraftConflict(false)
      }}
      onSave={async () => {
        try {
          await source.saveDraft(draft.items.map((x) => ({ documentVersionId: x.documentVersionId, role: x.role })), draft.effective, undefined, draft.baseId)
          setNotice(`기준선 V${(data.baseline?.no || 0) + 1}을 저장하고 현재 기준으로 적용했어요.`); setDraft(null); setDraftConflict(false); await reload(); go({ kind: 'baseline' })
        } catch (e) {
          if (e instanceof ApiError && e.code === 'PROJECT_BASELINE_OUTDATED') setDraftConflict(true)
          else setError(errorMessage(e))
          await reload()
        }
      }} />
    else if (!data.baseline?.docs.length && !(page.kind === 'baseline' && page.viewId)) content = <EmptyBaseline docCount={data.docs.length} onArchive={() => go({ kind: 'archive' })} onLoad={() => setPanel({ tab: 'load', target: 'baseline' })} />
    else content = <BaselineView key={page.kind === 'baseline' ? page.viewId || 'current' : 'current'} data={data} source={source} viewId={page.kind === 'baseline' ? page.viewId : undefined} canJudge={props.canJudge}
      onCurrent={() => go({ kind: 'baseline' })} onAdopt={adopt} onHistory={() => go({ kind: 'history' })} onCompare={() => go({ kind: 'compare', targetId: draft ? 'draft' : data.baselines[1]?.id || '' })}
      onNewVersion={() => {
        // 현재 기준선 문서를 그대로 담은 변경안으로 시작하고, 오른쪽에 '저장된 문서 불러오기'를 연다
        if (!draft) setDraft({ from: data.baseline?.no || 0, items: data.baseline?.docs || [], effective: today(), baseId: data.baseline?.id ?? null })
        go({ kind: 'draft' }); setPanel({ tab: 'load', target: 'draft' })
      }}
      onRole={(x, role) => run(() => source.setRole(x.documentVersionId, role), `${x.title}을 ${roleLabel(role)}으로 바꿨어요. 새 기준선 버전으로 기록돼요.`)}
      onRemove={(x) => run(() => source.remove(x.documentVersionId), `${x.title}을 기준선에서 뺐어요. 새 기준선 버전으로 기록돼요.`)}
      onPreview={(x) => void openPreview(x.title, docLabel(data.docs, x.documentId, x.type)[1], x.documentId, x.documentVersionId)} onDetail={(id) => go({ kind: 'detail', documentId: id })} />
  }

  return <AppFrame sidebar={{ active: '프로젝트', favorite: props.project.name, onFavorite: props.onProject }}><div className="wv-bd">
    <main className="wv-bd__main">
      <Header project={props.project} options={props.projectOptions} onSwitch={props.onSwitch} onHome={props.onHome} onAiJobs={() => go({ kind: 'reviews' })} onRequests={props.onRequests} onOverview={props.onOverview} />
      <div className="wv-bd__subtabs" role="tablist">
        <button type="button" role="tab" aria-selected={!docTab} className={!docTab ? 'is-selected' : ''} onClick={() => go(draft ? { kind: 'draft' } : { kind: 'baseline' })}>기준선</button>
        <button type="button" role="tab" aria-selected={docTab} className={docTab ? 'is-selected' : ''} onClick={() => go({ kind: 'archive' })}>문서함</button>
      </div>
      {!props.live && <p className="wv-bd__demo">미리보기 데이터예요. 로그인 후 프로젝트를 고르면 실제 문서와 기준선을 보여 줘요.</p>}
      {error && <p className="wv-bd__error" role="alert">{error}<button type="button" className="wv-bd__retry" onClick={() => { setError(''); void reload() }}>다시 불러오기</button><button type="button" onClick={() => setError('')} aria-label="닫기"><X size={14} /></button></p>}
      {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
      <div className={`wv-bd__body${panel ? ' has-panel' : ''}`}>
        <section className="wv-bd__content">{content}</section>
        {panel && data && <RegisterPanel key={`${panel.target}-${panel.tab}-${panel.versionOf || ''}`} panel={panel} setPanel={setPanel} data={data} source={source} canJudge={props.canJudge}
          excluded={(panel.target === 'draft' ? draft?.items.map((x) => x.documentId) || [] : data.baseline?.docs.map((x) => x.documentId) || []).filter((id) => id !== panel.swap)}
          onRegister={async (files, target) => { const results = await source.register(files, target); await reload(); return results }}
          onPicked={async (picked) => {
            if (panel.target === 'draft') { setDraft((cur) => cur && { ...cur, items: [...cur.items.filter((x) => !picked.some((p) => p.documentId === x.documentId)), ...picked] }); setPanel(null); return }
            if (await run(() => source.addToBaseline(picked.map((p) => ({ documentVersionId: p.documentVersionId, role: p.role }))), `${picked.length}개 문서를 현재 기준선에 추가했어요. 새 기준선 버전으로 기록돼요.`)) setPanel(null)
          }} />}
      </div>
    </main>
    {preview && <PreviewModal preview={preview} source={source} onClose={() => setPreview(null)} />}
    {deleting && <DeleteModal docs={deleting} onClose={() => setDeleting(null)}
      onConfirm={async () => {
        const failed: string[] = []
        for (const doc of deleting) { try { await source.deleteDocument(doc.documentId) } catch (e) { failed.push(`${doc.title}: ${errorMessage(e)}`) } }
        const done = deleting.length - failed.length
        setDeleting(null); await reload()
        if (failed.length) setError(`삭제하지 못한 문서가 있어요. ${failed.join(' / ')}`)
        if (done) { setNotice(deleting.length === 1 ? `${deleting[0].title}을 휴지통으로 옮겼어요.` : `문서 ${done}개를 휴지통으로 옮겼어요.`); if (page.kind !== 'archive') go({ kind: 'archive' }) }
      }} />}
  </div></AppFrame>
}

/* 기준선 기본 (현재 / 과거 기준선 열람) */
function BaselineView({ data, source, viewId, canJudge, onCurrent, onHistory, onCompare, onNewVersion, onRole, onRemove, onPreview, onDetail, onAdopt }: {
  data: Snapshot; source: Source; viewId?: string; canJudge: boolean; onCurrent: () => void; onAdopt: (b: { id: string; no: number }) => Promise<void>; onHistory: () => void; onCompare: () => void; onNewVersion: () => void
  onRole: (doc: BaseDoc, role: JudgmentRole) => void; onRemove: (doc: BaseDoc) => void; onPreview: (doc: BaseDoc) => void; onDetail: (documentId: string) => void
}) {
  const option = viewId ? data.baselines.find((b) => b.id === viewId) : undefined
  const [past, setPast] = useState<BaseDoc[] | null>(null)
  useEffect(() => { if (viewId) source.baselineDocs(viewId).then(setPast).catch(() => setPast([])) }, [viewId, source])
  const [sort, setSort] = useState<'asc' | 'desc' | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const readonly = !!viewId && !option?.current
  const storedBase = readonly ? past : data.baseline?.docs || []
  const base = readonly ? storedBase : storedBase?.filter((x) => x.processing !== 'FAILED') ?? null
  const hiddenFailed = readonly ? 0 : (storedBase || []).filter((x) => x.processing === 'FAILED').length
  const no = readonly ? option?.no : data.baseline?.no
  const effective = readonly ? option?.effective : data.baseline?.effective
  const docs = !base ? null : sort ? [...base].sort((a, b) => a.title.localeCompare(b.title, 'ko') * (sort === 'asc' ? 1 : -1)) : base
  // 추출에 실패한 문서는 AI가 읽을 내용이 없어 어느 역할로도 쓰이지 않는다 (#142)
  const [adoptAsk, setAdoptAsk] = useState(false)
  const [adopting, setAdopting] = useState(false)
  const unusable = (base || []).filter((x) => x.processing === 'FAILED').length
  const judged = (base || []).filter((x) => x.role === 'BASELINE' && x.processing !== 'FAILED').length
  return <>
    <h2 className="wv-bd__section">기준선 문서</h2>
    <div className="wv-bd__version">
      <div><p><strong>V{no ?? '-'}</strong>{readonly ? <span className="wv-bd__dot is-muted">과거 기준선 · 열람 전용</span> : <span className="wv-bd__dot">현재 적용</span>}</p>
        <small>{dot(effective)}부터 적용{readonly ? '' : ` · ${hiddenFailed ? '표시' : '포함'} 문서 ${base?.length ?? 0}`}</small></div>
      {readonly ? <>
        <button type="button" onClick={onCurrent}>← 현재 기준선 보기</button>
        <button type="button" className="is-primary" disabled={!canJudge || adopting} title={canJudge ? undefined : judgeHint} onClick={() => setAdoptAsk(true)}>이 기준선 채택</button>
        {adoptAsk && <Modal label="기준선 채택" onClose={() => setAdoptAsk(false)} className="wv-bd-modal is-small">
          <div className="wv-bd-modal__head"><h2>기준선 채택</h2></div>
          <p className="wv-bd-modal__label">V{no} 기준선을 다시 채택할까요?</p>
          <p className="wv-bd__muted">V{no}의 문서 {(base || []).filter((x) => data.docs.some((d) => d.documentId === x.documentId)).length}개가 오늘부터 바로 현재 기준선으로 적용돼요. 기록에는 새 번호로 남고, 지난 기준선과 판단 기록은 그대로예요.</p>
          {(() => { const gone = (base || []).filter((x) => !data.docs.some((d) => d.documentId === x.documentId)); return gone.length > 0 && <p className="wv-bd__warning">{gone.length === (base || []).length ? '이 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요. 휴지통에서 먼저 복원해 주세요.' : `휴지통에 있는 문서 ${gone.length}개(${gone.map((x) => x.title).join(', ')})는 빼고 채택돼요.`}</p> })()}
          <div className="wv-bd-modal__actions"><button type="button" disabled={adopting} onClick={() => setAdoptAsk(false)}>취소</button>
            <button type="button" className="is-primary" disabled={adopting} onClick={async () => { setAdopting(true); try { await onAdopt({ id: viewId!, no: no! }) } finally { setAdopting(false); setAdoptAsk(false) } }}>{adopting ? '처리 중…' : '채택'}</button></div>
        </Modal>}</> : <>
        <button type="button" onClick={onHistory}>이전 기준선</button>
        <button type="button" onClick={onCompare} disabled={data.baselines.length < 2} title={data.baselines.length < 2 ? '비교할 다른 기준선이 없어요.' : undefined}>기준선 구성 비교</button>
        <button type="button" className="is-primary" onClick={onNewVersion} disabled={!canJudge} title={canJudge ? undefined : judgeHint}>새 기준선 만들기</button></>}
    </div>
    <div className="wv-bd__card">
      <div className="wv-bd__card-head"><h3>문서 목록</h3><span>{hiddenFailed ? '표시' : '포함'} 문서 {base?.length ?? '…'}</span></div>
      <table className="wv-bd__table">
        <thead><tr>
          <th><button type="button" className="wv-bd__sort" onClick={() => setSort(sort === 'asc' ? 'desc' : 'asc')} aria-label="문서 이름순 정렬">문서 <ChevronsUpDown size={14} /></button></th>
          <th>문서 유형</th><th>문서 버전</th><th>AI 사용 방식</th><th aria-label="동작" />
        </tr></thead>
        <tbody>{!docs ? <tr><td colSpan={5} className="wv-bd__none">불러오는 중…</td></tr> : docs.length === 0 ? <tr><td colSpan={5} className="wv-bd__none">{hiddenFailed ? '표시할 문서가 없어요. 문서 탭에서 추출 상태를 확인해 주세요.' : '포함된 문서가 없어요.'}</td></tr> : docs.map((x) => <tr key={x.documentVersionId}>
          <td className="wv-bd__name">{x.title}{busy(x.processing) && <small>{aiState(x.processing)[0]}</small>}{x.processing === 'FAILED' && <small className="is-danger">추출 실패 · AI 근거로 쓰이지 않아요</small>}</td>
          <td>{docLabel(data.docs, x.documentId, x.type)[1]}</td><td>V{x.versionNo}</td><td><span className={`wv-bd__chip${x.processing === 'FAILED' ? ' is-danger' : ''}`}>{x.processing === 'FAILED' ? '사용 안 됨 · 추출 실패' : roleLabel(x.role)}</span></td>
          <td><MoreMenu open={menu === x.documentVersionId} onToggle={(open) => setMenu(open ? x.documentVersionId : null)} label={`${x.title} 더보기`} items={[
            { label: '미리보기', onClick: () => onPreview(x) }, { label: '문서 상세', onClick: () => onDetail(x.documentId) },
            ...(readonly || !canJudge ? [] : [
              ...(x.processing !== 'FAILED' && (x.role === 'BASELINE' || judgeable(x.type)) ? [{ label: x.role === 'BASELINE' ? '참고용으로 바꾸기' : '판단 근거로 사용', onClick: () => onRole(x, x.role === 'BASELINE' ? 'REFERENCE' : 'BASELINE') }] : []),
              { label: '기준선에서 빼기', danger: true, onClick: () => onRemove(x) }]),
          ]} /></td>
        </tr>)}</tbody>
      </table>
      <p className="wv-bd__summary">판단 근거 {judged} · 참고용 {(base?.length || 0) - judged - unusable}{unusable ? ` · 사용 안 됨(추출 실패) ${unusable}` : ''}{hiddenFailed ? ` · 추출 실패 ${hiddenFailed}개는 목록에서 숨김 (문서 탭에서 확인)` : ''}</p>
    </div>
  </>
}

/* 기준선 / 버전 기록 · Overlay */
/* 기준선 / 이전 기준선 — 열람·채택·삭제 */
function HistoryView({ data, source, canJudge, onBack, onOpen, onRevert, onDelete, onTrash }: { data: Snapshot; source: Source; canJudge: boolean; onBack: () => void; onOpen: (id: string) => void
  onRevert: (b: BaselineOption) => Promise<void>; onDelete: (b: BaselineOption) => Promise<void>; onTrash: () => void }) {
  const list = data.baselines.length ? data.baselines : data.baseline ? [{ id: data.baseline.id, no: data.baseline.no, effective: data.baseline.effective, count: data.baseline.docs.length, current: true }] : []
  const [confirm, setConfirm] = useState<{ kind: 'revert'; b: BaselineOption } | { kind: 'delete' } | null>(null)
  const [busy, setBusy] = useState(false)
  // 채택 전에 휴지통 문서가 섞였는지 미리 알려 준다 (QA E-26·27)
  const [revertGone, setRevertGone] = useState<{ total: number; gone: string[] } | null>(null)
  const revertId = confirm?.kind === 'revert' ? confirm.b.id : null
  useEffect(() => {
    setRevertGone(null); if (!revertId) return
    source.baselineDocs(revertId).then((items) => setRevertGone({ total: items.length, gone: items.filter((x) => !data.docs.some((d) => d.documentId === x.documentId)).map((x) => x.title) })).catch(() => {})
  }, [revertId, source, data.docs])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const pmHint = canJudge ? undefined : '프로젝트 PM만 할 수 있어요.'
  const sel = list.filter((b) => picked.has(b.id))
  const locked = sel.filter((b) => b.current || b.blocked)
  const deleteHint = pmHint || (!sel.length ? '삭제할 기준선을 선택해 주세요.' : undefined)
    || (locked.length ? `삭제할 수 없는 기준선이 있어요. 선택에서 빼 주세요: ${locked.map((b) => `V${b.no}(${b.current ? '현재 적용 중' : b.blocked})`).join(', ')}` : undefined)
  const adoptHint = pmHint || (sel.length !== 1 ? '채택할 기준선을 하나만 선택해 주세요.' : sel[0].current ? '이미 현재 적용 중인 기준선이에요.' : undefined)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>이전 기준선</h2><p>지난 기준선을 열람하거나, 하나를 골라 바로 현재 기준선으로 채택할 수 있어요. 버전 번호가 높다고 더 좋은 기준선은 아니에요.</p></div>
      <div className="wv-bd__head-actions">
        <button type="button" className="is-delete" disabled={!!deleteHint || busy} title={deleteHint} onClick={() => setConfirm({ kind: 'delete' })}>{`삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" onClick={onTrash}><Trash2 size={14} />기준선 휴지통</button>
        <button type="button" className="is-primary" disabled={!!adoptHint || busy} title={adoptHint} onClick={() => setConfirm({ kind: 'revert', b: sel[0] })}>기준선 채택</button></div>
    </div>
    {!!locked.length && <p className="wv-bd__warning">{deleteHint}</p>}
    <table className="wv-bd__table is-flat is-history">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="기준선 모두 선택" disabled={!list.length} checked={list.length > 0 && list.every((b) => picked.has(b.id))}
        onChange={(e) => setPicked(e.target.checked ? new Set(list.map((b) => b.id)) : new Set())} /></th><th>버전</th><th>적용 기간</th><th>포함 문서</th><th>상태</th><th aria-label="동작" /></tr></thead>
      <tbody>{!list.length ? <tr><td colSpan={6} className="wv-bd__none">아직 기준선이 없어요.</td></tr> : list.map((b, i) => <tr key={b.id} className={picked.has(b.id) ? 'is-picked' : undefined}>
        <td className="wv-bd__check"><input type="checkbox" aria-label={`V${b.no} 선택`} checked={picked.has(b.id)} onChange={() => toggle(b.id)} /></td>
        <td className="wv-bd__name">V{b.no}{b.reason?.endsWith('기준선 채택') && (() => { const src = Number(/^V(\d+)/.exec(b.reason!)?.[1]); const gone = !list.some((x) => x.no === src)
          return <small className="wv-bd__sub" title={gone ? '채택한 원래 기준선은 지금 기준선 휴지통에 있거나 지워졌어요.' : undefined}>{b.reason}{gone ? ' (원본은 휴지통)' : ''}</small> })()}</td>
        <td>{dot(b.effective)}{b.current ? ' ~ 현재' : ` ~ ${dot(list[i - 1]?.effective)}`}</td>
        <td>{b.count}개</td>
        <td>{b.current ? <Pill tone="ok">현재 적용</Pill> : <Pill tone="dark">지난 버전</Pill>}{!b.current && b.blocked && <small className="wv-bd__sub" title={b.blocked}>삭제 불가</small>}</td>
        <td className="wv-bd__actions">
          <button type="button" onClick={() => onOpen(b.id)}>{b.current ? '현재 보기' : '열람'}</button>
        </td></tr>)}</tbody>
    </table>
    {confirm && <Modal label={confirm.kind === 'revert' ? '기준선 채택' : '기준선 삭제'} onClose={() => setConfirm(null)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>{confirm.kind === 'revert' ? '기준선 채택' : '기준선 삭제'}</h2></div>
      <p className="wv-bd-modal__label">{confirm.kind === 'revert' ? `V${confirm.b.no} 기준선을 다시 채택할까요?` : `${sel.map((b) => `V${b.no}`).join(', ')} 기준선을 휴지통으로 옮길까요?`}</p>
      <p className="wv-bd__muted">{confirm.kind === 'revert'
        ? `V${confirm.b.no}의 문서 ${revertGone ? revertGone.total - revertGone.gone.length : confirm.b.count}개가 오늘부터 바로 현재 기준선으로 적용돼요. 기록에는 새 번호로 남고(“V${confirm.b.no} 기준선 채택”), 지난 기준선과 판단 기록은 그대로예요.`
        : '이전 기준선 목록에서 빠져요. 버전 번호는 다시 매기지 않고, 기준선 휴지통에서 복원할 수 있어요.'}</p>
      {confirm.kind === 'revert' && revertGone && revertGone.gone.length > 0 && <p className="wv-bd__warning">{revertGone.gone.length === revertGone.total ? '이 기준선의 문서가 모두 휴지통에 있어 채택할 수 없어요. 휴지통에서 먼저 복원해 주세요.' : `휴지통에 있는 문서 ${revertGone.gone.length}개(${revertGone.gone.join(', ')})는 빼고 채택돼요.`}</p>}
      <div className="wv-bd-modal__actions"><button type="button" disabled={busy} onClick={() => setConfirm(null)}>취소</button>
        <button type="button" className={confirm.kind === 'delete' ? 'is-delete' : 'is-primary'} disabled={busy}
          onClick={async () => {
            setBusy(true)
            try { if (confirm.kind === 'revert') await onRevert(confirm.b); else { for (const b of sel) await onDelete(b); setPicked(new Set()) } } finally { setBusy(false); setConfirm(null) }
          }}>
          {busy ? '처리 중…' : confirm.kind === 'revert' ? '채택' : '휴지통으로 옮기기'}</button></div>
    </Modal>}
  </>
}

/* 기준선 휴지통 — 복원하거나 완전 삭제한다 (문서는 남는다) */
function BaselineTrashView({ source, canJudge, onBack, onChanged }: { source: Source; canJudge: boolean; onBack: () => void; onChanged: () => void }) {
  const [list, setList] = useState<BaselineSummary[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'purge'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [purging, setPurging] = useState(false)
  const load = useCallback(() => { source.baselineTrash.list().then((l) => { setList(l); setPicked((p) => new Set([...p].filter((id) => l.some((x) => x.baselineId === id)))) }).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  const rows = list || []
  const sel = rows.filter((x) => picked.has(x.baselineId))
  const locked = sel.filter((x) => x.deleteBlockedReason)
  const once = useOnce()
  const act = (kind: 'restore' | 'purge') => once(async () => {
    setBusy(kind); setError('')
    const failed: string[] = []
    for (const x of sel) { try { await (kind === 'restore' ? source.baselineTrash.restore(x.baselineId) : source.baselineTrash.purge(x.baselineId)) } catch (e) { failed.push(`V${x.baselineVersionNo}: ${errorMessage(e)}`) } }
    const done = sel.length - failed.length
    if (done) setNotice(kind === 'restore' ? `기준선 ${done}개를 이전 기준선 목록으로 복원했어요.` : `기준선 ${done}개를 완전히 삭제했어요.`)
    if (failed.length) setError(`처리하지 못한 기준선이 있어요. ${failed.join(' / ')}`)
    setBusy(''); setPurging(false); setPicked(new Set()); load(); onChanged()
  })
  const pmHint = canJudge ? undefined : '프로젝트 PM만 복원하거나 완전 삭제할 수 있어요.'
  const noneHint = !sel.length ? '기준선을 선택해 주세요.' : undefined
  const purgeHint = pmHint || noneHint || (locked.length ? `판단·합의에 쓰인 기준선은 완전 삭제할 수 없어요: ${locked.map((x) => `V${x.baselineVersionNo}`).join(', ')}` : undefined)
  return <>
    <Back label="이전 기준선" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>기준선 휴지통</h2><p>삭제한 기준선이에요. 복원하면 이전 기준선 목록으로 돌아가요. 완전 삭제해도 문서는 문서함에 남아요.</p></div>
      <div className="wv-bd__head-actions">
        <button type="button" disabled={!!pmHint || !!noneHint || !!busy} title={pmHint || noneHint} onClick={() => void act('restore')}>{busy === 'restore' ? '복원 중…' : `복원${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!purgeHint || !!busy} title={purgeHint} onClick={() => setPurging(true)}>{`완전 삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
      </div>
    </div>
    {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
    {error && <p className="wv-bd__field-error">{error}</p>}
    <table className="wv-bd__table is-flat is-trash">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="기준선 모두 선택" disabled={!rows.length} checked={rows.length > 0 && rows.every((x) => picked.has(x.baselineId))}
        onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((x) => x.baselineId)) : new Set())} /></th><th>기준선</th><th>적용일</th><th>포함 문서</th><th>삭제한 날</th><th>완전 삭제</th></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={6} className="wv-bd__none">{error ? <>휴지통을 불러오지 못했어요. <button type="button" className="wv-bd__retry" onClick={() => { setError(''); load() }}>다시 불러오기</button></> : '불러오는 중…'}</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">휴지통이 비어 있어요.</td></tr>
        : rows.map((x) => <tr key={x.baselineId} className={picked.has(x.baselineId) ? 'is-picked' : undefined}>
          <td className="wv-bd__check"><input type="checkbox" aria-label={`V${x.baselineVersionNo} 선택`} checked={picked.has(x.baselineId)}
            onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(x.baselineId)) n.delete(x.baselineId); else n.add(x.baselineId); return n })} /></td>
          <td className="wv-bd__name">V{x.baselineVersionNo}</td><td>{dot(x.baselineEffectiveDate)}</td><td>{x.documentCount}개</td><td>{x.deletedAt ? dot(x.deletedAt) : '—'}</td>
          <td>{x.deleteBlockedReason ? <Pill tone="warn">불가 · 판단에 쓰임</Pill> : <Pill tone="ok">가능</Pill>}</td></tr>)}</tbody>
    </table>
    {purging && <Modal label="기준선 완전 삭제" onClose={() => setPurging(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>기준선 완전 삭제</h2></div>
      <p className="wv-bd-modal__label">{sel.map((x) => `V${x.baselineVersionNo}`).join(', ')} 기준선을 완전히 삭제할까요?</p>
      <p className="wv-bd__warning">기준선 기록이 지워지고 되돌릴 수 없어요. 문서는 문서함에 남아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setPurging(false)} disabled={!!busy}>취소</button>
        <button type="button" className="is-delete" disabled={!!busy} onClick={() => void act('purge')}>{busy ? '삭제 중…' : '완전 삭제'}</button></div>
    </Modal>}
  </>
}

/* 기준선 / 등록 문서 없음 — 기준선에서는 파일을 바로 올리지 않고 문서함에 등록된 문서를 불러온다 */
function EmptyBaseline({ docCount, onArchive, onLoad }: { docCount: number; onArchive: () => void; onLoad: () => void }) {
  return <div className="wv-bd__empty-baseline">
    <h2>기준선 문서</h2><p>계약 범위 판단에 사용할 문서를 문서함에서 골라 첫 기준선을 만들어 주세요.</p>
    <p className="wv-bd__counts">포함 문서 0<b>·</b>판단 근거 0<b>·</b>참고용 0</p>
    <p className="wv-bd__muted">{docCount ? `문서함에 저장된 문서 ${docCount}개 중에서 고를 수 있어요.` : '아직 문서함에 등록된 문서가 없어요. 문서함에서 먼저 등록해 주세요.'}</p>
    <div className="wv-bd__row">
      <button type="button" className={docCount ? 'is-primary' : undefined} disabled={!docCount} title={docCount ? undefined : '문서함에 등록된 문서가 없어요.'} onClick={onLoad}>저장된 문서 불러오기</button>
      <button type="button" className={docCount ? undefined : 'is-primary'} onClick={onArchive}>문서함으로 가기</button>
    </div>
  </div>
}

/* 새 버전 / 시작 방식 · Modal */

/* 새 버전 / 작성 */
function DraftView({ draft, setDraft, panelOpen, canJudge, onLoad, onCancel, onSave, conflict, onRestart, onSwap }: {
  draft: Draft; setDraft: (update: (d: Draft | null) => Draft | null) => void; panelOpen: boolean; canJudge: boolean
  onLoad: () => void; onCancel: () => void; onSave: () => Promise<void>; conflict: boolean; onRestart: (keep: boolean) => void; onSwap: (documentId: string) => void
}) {
  const [confirmSave, setConfirmSave] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)   // 취소하면 작성 중인 변경안이 사라지므로 한 번 묻는다 (QA N-3)
  const saveLock = useRef(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const update = (fn: (items: BaseDoc[]) => BaseDoc[]) => setDraft((d) => d && { ...d, items: fn(d.items) })
  return <>
    {conflict && <div className="wv-bd__warning wv-bd__conflict" role="alert">
      <p><strong>그 사이 현재 기준선이 바뀌었어요.</strong> 다른 탭이나 다른 사람이 새 기준선을 적용해서 작성 중인 기준선은 저장할 수 없어요. 최신 기준선 위에서 다시 시작해 주세요.</p>
      <div className="wv-bd__row"><button type="button" className="is-primary" onClick={() => onRestart(true)}>지금 넣은 문서로 다시 시작</button>
        <button type="button" onClick={() => onRestart(false)}>최신 기준선 문서로 다시 시작</button></div></div>}
    <div className="wv-bd__draft-head">
      <div><p><strong>새 기준선 V{draft.from + 1}</strong><span className="wv-bd__dot">작성 중 · 저장 전</span></p><small>현재 적용 V{draft.from || '-'} · "새 기준선 저장"을 누르면 적용일부터 현재 기준선으로 바로 적용돼요.</small></div>
      <label className="wv-bd__date">적용일<input type="date" value={draft.effective} onChange={(e) => { const value = e.target.value; setDraft((d) => d && { ...d, effective: value }) }} /></label>
      <button type="button" onClick={() => setConfirmCancel(true)}>취소</button>
      <button type="button" className="is-primary" disabled={saving || conflict || !draft.items.length || !canJudge} title={conflict ? '최신 기준선으로 다시 시작한 뒤 저장할 수 있어요.' : !canJudge ? judgeHint : draft.items.length ? undefined : '포함할 문서를 하나 이상 넣어 주세요.'}
        onClick={() => setConfirmSave(true)}>{saving ? '저장 중…' : '새 기준선 저장'}</button>
    </div>
    {confirmCancel && <Modal label="새 기준선 작성 취소" onClose={() => setConfirmCancel(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>작성 취소</h2></div>
      <p className="wv-bd-modal__label">작성 중인 새 기준선 V{draft.from + 1}을 버릴까요?</p>
      <p className="wv-bd__muted">넣은 문서 {draft.items.length}개와 적용일 설정이 사라져요. 현재 기준선(V{draft.from || '-'})은 바뀌지 않아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setConfirmCancel(false)}>계속 작성</button>
        <button type="button" className="is-delete" onClick={() => { setConfirmCancel(false); onCancel() }}>작성 내용 버리기</button></div>
    </Modal>}
    {confirmSave && <Modal label="새 기준선 저장" onClose={() => setConfirmSave(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>새 기준선으로 적용</h2></div>
      <p className="wv-bd-modal__label">새 기준선 V{draft.from + 1}을 저장하고 {dot(draft.effective)}부터 현재 기준선으로 적용할까요?</p>
      <p className="wv-bd__muted">포함 문서 {draft.items.length}개. 저장하면 바로 적용되고, 지금 기준선(V{draft.from || '-'})은 이전 기준선으로 남아요.</p>
      <div className="wv-bd-modal__actions"><button type="button" disabled={saving} onClick={() => setConfirmSave(false)}>취소</button>
        <button type="button" className="is-primary" disabled={saving} onClick={async () => {
          if (saveLock.current) return; saveLock.current = true   // 같은 순간의 연타로 기준선이 여러 개 생기지 않게 (QA E-높음1)
          setSaving(true); try { await onSave() } finally { saveLock.current = false; setSaving(false); setConfirmSave(false) } }}>{saving ? '저장 중…' : '저장하고 적용'}</button></div>
    </Modal>}
    <div className="wv-bd__draft-bar"><h3>포함할 문서</h3><span>시작 기준선 <b>V{draft.from || '-'}</b></span>
      <button type="button" onClick={onLoad} disabled={panelOpen}>저장된 문서 불러오기</button></div>
    <table className="wv-bd__table is-flat">
      <thead><tr><th>문서</th><th>문서 유형</th><th>문서 버전</th><th>AI 사용 방식</th><th>상태</th><th aria-label="동작" /></tr></thead>
      <tbody>{!draft.items.length ? <tr><td colSpan={6} className="wv-bd__none">포함할 문서가 없어요. 저장된 문서를 불러와 주세요.</td></tr>
        : draft.items.map((x) => <tr key={x.documentVersionId}>
          <td className="wv-bd__name">{x.title}</td><td>{typeName[x.type] || x.type}</td><td>V{x.versionNo}</td><td>{roleLabel(x.role)}</td><td>{busy(x.processing) || x.processing === 'FAILED' ? aiState(x.processing)[0] : '—'}</td>
          <td><MoreMenu open={menu === x.documentVersionId} onToggle={(open) => setMenu(open ? x.documentVersionId : null)} label={`${x.title} 더보기`} items={[
            ...(x.role === 'BASELINE' || judgeable(x.type) ? [{ label: x.role === 'BASELINE' ? '참고용으로 바꾸기' : '판단 근거로 사용', onClick: () => update((items) => items.map((y) => y.documentVersionId === x.documentVersionId ? { ...y, role: y.role === 'BASELINE' ? 'REFERENCE' as JudgmentRole : 'BASELINE' as JudgmentRole } : y)) }] : []),
            { label: '다른 버전으로 바꾸기', onClick: () => onSwap(x.documentId) },
            { label: '새 기준선에서 빼기', danger: true, onClick: () => update((items) => items.filter((y) => y.documentVersionId !== x.documentVersionId)) },
          ]} /></td></tr>)}</tbody>
    </table>
  </>
}

/* 문서 등록 패널 — 새 파일 등록 / 저장된 문서 불러오기 */
function RegisterPanel({ panel, setPanel, data, source, canJudge, excluded, onRegister, onPicked }: {
  panel: NonNullable<Panel>; setPanel: (panel: Panel) => void; data: Snapshot; source: Source; canJudge: boolean; excluded: string[]
  onRegister: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>; onPicked: (picked: BaseDoc[]) => Promise<void> | void
}) {
  // 등록 중에는 닫지 않는다 — 닫으면 결과를 볼 곳이 없어진다 (QA ABC-5)
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => { if (!busy) setPanel(null) }, [busy, setPanel])
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [close])
  return <aside className="wv-bd__panel" aria-label="문서 등록">
    {/* 들어온 곳에 맞는 한 가지만 보여 준다: 문서함 '문서 등록'은 새 파일, 새 기준선 만들기의 '저장된 문서 불러오기'는 보관함 문서 */}
    <div className="wv-bd__panel-head"><h2>{panel.tab === 'load' ? '저장된 문서 불러오기' : panel.versionOf ? '새 버전 등록' : '새 파일 등록'}</h2><button type="button" aria-label="패널 닫기" disabled={busy} title={busy ? '등록이 끝날 때까지 기다려 주세요.' : undefined} onClick={close}><X size={18} /></button></div>
    <p className="wv-bd__panel-note">{panel.tab === 'load'
      ? '문서함에 저장된 문서에서 골라 기준선에 넣어요. 새 파일은 문서함에서 먼저 등록해 주세요.'
      : '등록한 문서는 문서함에 추가됩니다. 현재 기준선에는 자동으로 포함되지 않고, 분류를 계약서로 골라도 효력이 승인되지 않습니다.'}</p>
    {panel.tab === 'new' ? <NewFiles data={data} source={source} versionOf={panel.versionOf} onBusy={setBusy} onClose={() => setPanel(null)} onLoad={(registered) => setPanel({ ...panel, tab: 'load', preselect: registered })} onRegister={onRegister} />
      : <LoadDocuments data={data} source={source} canJudge={canJudge} excluded={excluded} draft={panel.target === 'draft'} focus={panel.swap ? [panel.swap] : panel.preselect || []} swapping={!!panel.swap} onPick={onPicked} onCancel={() => setPanel(null)} />}
  </aside>
}

function CategoryModal({ onPick, onClose }: { onPick: (label: string, type: DocumentType, subtype: DocumentSubtype) => void; onClose: () => void }) {
  return <Modal label="문서 분류 선택" onClose={onClose} className="wv-bd-modal is-category">
    <div className="wv-bd-modal__head"><h2>문서 분류 선택</h2></div>
    <p className="wv-bd-modal__label">분류는 문서의 성격만 나타냅니다. 기준선 포함, 계약 효력, AI 근거 활용은 등록 후 따로 확인합니다.</p>
    {groups.map((g) => <section key={g.group} className="wv-bd-modal__group"><h3>{g.group}{g.note && <small>{g.note}</small>}</h3>
      <div>{g.items.map(([label, type, code]) => <button type="button" key={label} onClick={() => onPick(label, type, code)}>{label}</button>)}</div></section>)}
    <div className="wv-bd-modal__actions"><button type="button" onClick={onClose}>취소</button></div>
  </Modal>
}

function NewFiles({ data, source, versionOf, onBusy, onClose, onLoad, onRegister }: {
  data: Snapshot; source: Source; versionOf?: string; onBusy: (busy: boolean) => void; onClose: () => void; onLoad: (registered: string[]) => void
  onRegister: (files: NewFile[], target: { mode: 'new' } | { mode: 'version'; documentId: string }) => Promise<RegisterResult[]>
}) {
  const [files, setFiles] = useState<NewFile[]>([])
  const [mode, setMode] = useState<'new' | 'version'>(versionOf ? 'version' : 'new')
  const [target, setTarget] = useState(versionOf || '')
  const [rejected, setRejected] = useState<string[]>([])
  const [results, setResults] = useState<RegisterResult[] | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  useEffect(() => { onBusy(sending) }, [sending, onBusy])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const add = (list: FileList | null) => {
    if (!list || sending) return
    const ok: NewFile[] = [], bad: string[] = []
    for (const file of Array.from(list)) {
      const workbook = isWorkbook(file)
      if (!(workbook || isPdf(file))) { bad.push(`${file.name}: 지원하지 않는 파일이에요. PDF 또는 일정·공수 자료(XLSX)만 올릴 수 있어요.`); continue }
      if (file.size === 0) { bad.push(`${file.name}: 빈 파일(0바이트)이에요. 내용이 있는 파일을 골라 주세요.`); continue }
      if (file.size > (workbook ? MAX_WORKBOOK_BYTES : MAX_FILE_BYTES)) { bad.push(`${file.name}: ${workbook ? '10MB' : '50MB'}를 넘어요.`); continue }
      const guess = workbook ? null : guessCategory(file.name)
      ok.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file, title: file.name.replace(/\.(pdf|xlsx)$/i, ''),
        label: workbook ? '일정·공수 자료' : guess?.label || '', type: workbook ? 'IMPACT_WORKBOOK' : guess?.type || '',
        subtype: workbook ? 'IMPACT_WORKBOOK' : guess?.subtype || null, note: '', workbook, auto: !!guess })
    }
    setRejected(bad); setResults(null)
    if (ok.some((file) => file.workbook)) setMode('new')
    setFiles((cur) => [...cur, ...ok.filter((n) => !cur.some((c) => c.key === n.key))])
  }
  const versionTargets = data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK')
  const hasWorkbook = files.some((file) => file.workbook)
  const completed = !!results?.length && results.every((result) => result.ok)
  const canContinueToBaseline = completed && results.some((result) => !result.workbook)
  const ready = files.length > 0 && (mode === 'version'
    ? !hasWorkbook && versionTargets.some((doc) => doc.documentId === target) && files.length === 1
    : files.every((file) => file.type && file.title.trim()))
  // 파일을 고른 순간 같은 내용의 파일이 이미 있는지 확인한다 (QA M2). 등록 때 서버가 한 번 더 막는다
  const [dupes, setDupes] = useState<Record<string, string | null>>({})
  useEffect(() => {
    files.filter((f) => !(f.key in dupes)).forEach((f) => {
      setDupes((d) => ({ ...d, [f.key]: null }))
      void source.duplicateFile(f.file).then((message) => { if (message) setDupes((d) => ({ ...d, [f.key]: message })) })
    })
  }, [files, dupes, source])
  const dupeCount = files.filter((f) => dupes[f.key]).length
  const blocker = dupeCount ? `이미 올라간 파일 ${dupeCount}개를 빼 주세요.` : !files.length ? '파일과 문서 분류를 선택해야 등록할 수 있습니다.' : mode === 'version' ? (!target ? '연결할 문서를 선택해 주세요.' : files.length > 1 ? '새 버전은 파일 하나씩 등록해요.' : '')
    : files.some((f) => !f.workbook && !f.type) ? '파일마다 문서 분류를 선택해 주세요.' : ''
  // 연타 방지: 상태(sending)는 다음 렌더에야 바뀌므로 같은 순간의 두 번째 클릭은 ref로 막는다 (QA ABC-2)
  const submitting = useRef(false)
  const submit = async () => {
    if (!ready || sending || submitting.current) return
    submitting.current = true
    setSending(true)
    const out = await onRegister(files, mode === 'version' ? { mode: 'version', documentId: target } : { mode: 'new' }).catch((e) => files.map((f) => ({ key: f.key, name: f.file.name, workbook: f.workbook, ok: false, message: errorMessage(e) })))
    setSending(false); submitting.current = false
    setResults((previous) => [...(previous ?? []).filter((result) => result.ok), ...out])
    const failed = new Set(out.filter((result) => !result.ok).map((result) => result.key))
    setFiles((current) => current.filter((file) => failed.has(file.key)))
  }
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); add(event.dataTransfer.files) }
  return <div className="wv-bd__panel-body">
    <p className="wv-bd__label">파일</p>
    <div className={`wv-bd__dropzone is-left${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <strong>파일을 드래그하거나 선택하세요.</strong><small>PDF 최대 50MB · 일정·공수 XLSX 최대 10MB</small>
      <button type="button" disabled={sending} onClick={() => input.current?.click()}><Plus size={16} />파일 선택</button>
      <small>등록 후 추출 상태를 확인할 수 있습니다.</small>
      <input ref={input} type="file" multiple hidden accept=".pdf,.xlsx,application/pdf" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
    {rejected.map((m) => <p key={m} className="wv-bd__field-error">{m}</p>)}
    {files.map((f) => <div key={f.key} className="wv-bd__file">
      <FileText size={18} /><span><strong>{f.file.name}</strong><small>{f.workbook ? 'XLSX' : 'PDF'} · {size(f.file.size)} · {dupes[f.key] ? '이미 올라간 파일' : '등록 대기'}</small></span>
      <button type="button" aria-label={`${f.file.name} 빼기`} disabled={sending} onClick={() => setFiles((cur) => cur.filter((x) => x.key !== f.key))}><X size={14} /></button>
      {dupes[f.key] && <p className="wv-bd__hint is-warning">{dupes[f.key]} 같은 파일은 다시 올리지 않아요.</p>}
      <input className="wv-bd__file-note" value={f.note} maxLength={1000} aria-label={`${f.file.name} 메모`} placeholder="등록·변경 메모 (선택)"
        onChange={(e) => setFiles((cur) => cur.map((x) => x.key === f.key ? { ...x, note: e.target.value } : x))} />
      {mode === 'new' && <div className="wv-bd__file-meta">
        <input value={f.title} aria-label="문서명" placeholder="문서명" onChange={(e) => setFiles((cur) => cur.map((x) => x.key === f.key ? { ...x, title: e.target.value } : x))} />
        <button type="button" className={f.type ? '' : 'is-empty'} disabled={f.workbook} onClick={() => setPicking(f.key)}>{f.workbook ? '금액·견적 · 일정·공수 자료' : f.type ? `${subtypeInfo(f.subtype ?? undefined)?.[0] || groupOf(f.type)} · ${f.label}` : '분류를 선택하세요'}<ChevronDown size={14} /></button>
        {f.auto && <small className="wv-bd__auto">파일 이름으로 자동 선택 · 맞지 않으면 바꿔 주세요</small>}
      </div>}
      {mode === 'new' && !f.workbook && !dupes[f.key] && (() => {
        const same = versionTargets.find((x) => docStem(x.title) === docStem(f.file.name) || docStem(x.title) === docStem(f.title))
        return same && <p className="wv-bd__hint is-suggest">보관함에 같은 문서 <strong>{same.title}</strong>(현재 V{same.latestNo ?? '-'})가 있어요.
          {files.length === 1 ? <button type="button" onClick={() => { setMode('version'); setTarget(same.documentId) }}>새 버전으로 올리기</button>
            : ' 새 버전으로 올리려면 이 파일만 남기고 "기존 문서의 새 버전"을 고르세요.'}</p>
      })()}
    </div>)}
    <p className="wv-bd__label">등록 대상</p>
    <label className={`wv-bd__radio${mode === 'new' ? ' is-checked' : ''}`}><input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} /><span><strong>새 문서로 등록</strong><small>보관함에 별도 문서로 추가합니다.</small></span></label>
    <label className={`wv-bd__radio${mode === 'version' ? ' is-checked' : ''}`}><input type="radio" checked={mode === 'version'} onChange={() => setMode('version')} disabled={hasWorkbook || !versionTargets.length} /><span><strong>기존 문서의 새 버전</strong><small>선택한 문서의 버전 기록에 추가합니다.</small></span></label>
    {mode === 'version' && <label className="wv-bd__select">연결할 문서<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">문서 선택</option>
      {versionTargets.map((x) => <option key={x.documentId} value={x.documentId}>{x.title} · 현재 V{x.latestNo ?? '-'}</option>)}</select>
      <small>파일명이 같아도 자동으로 덮어쓰거나 새 버전으로 확정하지 않습니다. 대상 문서와 버전 번호를 확인하세요.</small></label>}
    {mode === 'version' && target && (() => {
      const doc = versionTargets.find((x) => x.documentId === target); if (!doc) return null
      const next = (doc.latestNo ?? 0) + 1
      const fileNo = (f: NewFile) => { const m = /[-_ ]?v(\d+)(?:\.\d+)*(?:\s*\(.*\))?$/i.exec(f.file.name.replace(/\.[a-z0-9]+$/i, '')); return m ? Number(m[1]) : null }
      const odd = files.map((f) => ({ f, n: fileNo(f) })).filter((x) => x.n != null && x.n !== next)
      return <p className={`wv-bd__hint${odd.length ? ' is-warning' : ''}`}>{files.length === 1 ? `V${next}로 등록돼요.` : `V${next}부터 차례로 등록돼요.`}
        {odd.map(({ f, n }) => <span key={f.key}> 파일 이름은 v{n}인데 V{next}로 붙어요. {n! > next ? '빠진 버전이 없는지' : '이미 올린 버전이 아닌지'} 확인해 주세요.</span>)}</p>
    })()}
    {(hasWorkbook || results?.some((result) => result.workbook)) && <p className="wv-bd__hint">일정·공수 자료는 Agent 3의 일정 영향 산정에만 사용됩니다. 기준선에 포함하거나 임베딩하지 않습니다.</p>}
    {(files.some((file) => !file.workbook) || results?.some((result) => !result.workbook)) && <p className="wv-bd__hint">PDF의 AI 근거 활용은 내용 추출이 끝난 뒤 기준선에 넣을 때 고릅니다.</p>}
    {results && <div className="wv-bd__results"><p className="wv-bd__label">등록 결과 <span>{results.filter((r) => r.ok).length}건 등록됨{results.some((r) => !r.ok) ? ` · ${results.filter((r) => !r.ok).length}건 실패` : ''}</span></p>
      {results.map((r) => <p key={r.key} className={r.ok ? '' : 'is-failed'}><strong>{r.name}</strong>{r.message}</p>)}</div>}
    {blocker && !results && <p className="wv-bd__muted">{blocker}</p>}
    <div className={`wv-bd__panel-actions${completed && !canContinueToBaseline ? ' is-single' : ''}`}>
      {(!completed || canContinueToBaseline) && <button type="button" onClick={canContinueToBaseline ? () => onLoad((results || []).filter((r) => r.ok && !r.workbook && r.documentId).map((r) => r.documentId!)) : onClose}>{canContinueToBaseline ? '기준선에 넣기' : '취소'}</button>}
      {completed && !canContinueToBaseline ? <button type="button" className="is-primary" onClick={onClose}>완료</button>
        : <button type="button" className="is-primary" disabled={sending || !ready || !!dupeCount} title={dupeCount ? blocker : undefined} onClick={() => void submit()}>{sending ? '등록 중…' : results?.some((r) => !r.ok) ? '다시 시도' : `${files.length > 1 ? `${files.length}개 ` : ''}문서 등록`}</button>}
    </div>
    {picking && <CategoryModal onClose={() => setPicking(null)} onPick={(label, type, subtype) => { setFiles((cur) => cur.map((x) => x.key === picking ? { ...x, label, type, subtype, auto: false } : x)); setPicking(null) }} />}
  </div>
}

function LoadDocuments({ data, source, canJudge, excluded, draft, focus = [], swapping = false, onPick, onCancel }: { data: Snapshot; source: Source; canJudge: boolean; excluded: string[]; draft: boolean; focus?: string[]; swapping?: boolean; onPick: (picked: BaseDoc[]) => Promise<void> | void; onCancel: () => void }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<Group | '전체'>('전체')
  const [open, setOpen] = useState<string | null>(swapping ? focus[0] ?? null : null)
  const [versions, setVersions] = useState<Record<string, Version[] | 'error'>>({})
  // 방금 등록한 문서는 최신 버전으로 미리 골라 둔다 (QA E-6). 버전 바꾸기로 열었으면 그 문서의 버전 목록을 연다 (QA E-5)
  const [picked, setPicked] = useState<Record<string, { versionId: string; versionNo: number; role: JudgmentRole }>>(() => swapping ? {} : Object.fromEntries(
    focus.map((id) => data.docs.find((x) => x.documentId === id)).filter((x): x is Doc => !!x && !!x.latestVersionId && !excluded.includes(x.documentId) && x.type !== 'IMPACT_WORKBOOK')
      .map((x) => [x.documentId, { versionId: x.latestVersionId!, versionNo: x.latestNo ?? 1, role: (judgeable(x.type) ? 'BASELINE' : 'REFERENCE') as JudgmentRole }])))
  const [confirmFirst, setConfirmFirst] = useState(false)
  const [preview, setPreview] = useState<{ documentId: string; version: Version; url: string | null | 'loading' | 'error' } | null>(null)
  const [adding, setAdding] = useState(false)
  const list = data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK' && (group === '전체' || x.group === group) && x.title.toLowerCase().includes(query.trim().toLowerCase()))
  const loadVersions = async (doc: Doc) => {
    if (versions[doc.documentId]) return
    try { const vs = await source.versions(doc.documentId); setVersions((v) => ({ ...v, [doc.documentId]: vs })) } catch { setVersions((v) => ({ ...v, [doc.documentId]: 'error' })) }
  }
  useEffect(() => { if (swapping && focus[0]) { const d = data.docs.find((x) => x.documentId === focus[0]); if (d) void loadVersions(d) } }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const check = (doc: Doc, on: boolean) => setPicked((p) => {
    const next = { ...p }
    if (on && doc.latestVersionId) next[doc.documentId] = { versionId: doc.latestVersionId, versionNo: doc.latestNo || 1, role: canJudge && judgeable(doc.type) ? 'BASELINE' : 'REFERENCE' }
    else delete next[doc.documentId]
    return next
  })
  const showPreview = async (doc: Doc, version: Version) => {
    if (preview?.version.id === version.id) { setPreview(null); return }
    setPreview({ documentId: doc.documentId, version, url: 'loading' })
    try { setPreview({ documentId: doc.documentId, version, url: await source.previewUrl(version.fileObjectId) }) } catch { setPreview({ documentId: doc.documentId, version, url: 'error' }) }
  }
  const count = Object.keys(picked).length
  return <div className="wv-bd__panel-body">
    <label className="wv-bd__search"><input value={query} placeholder="문서 검색" onChange={(e) => setQuery(e.target.value)} /><Search size={18} /></label>
    <div className="wv-bd__chips">{(['전체', ...groups.map((g) => g.group)] as (Group | '전체')[]).map((g) => <button type="button" key={g} className={group === g ? 'is-selected' : ''} onClick={() => setGroup(g)}>{g}</button>)}</div>
    {!list.length ? <p className="wv-bd__none">{data.docs.length ? '조건에 맞는 문서가 없어요.' : '보관함에 저장된 문서가 없어요. 새 파일을 먼저 등록해 주세요.'}</p>
      : <ul className="wv-bd__saved">{list.map((doc) => {
        const blocked = excluded.includes(doc.documentId), vs = versions[doc.documentId], sel = picked[doc.documentId]
        return <li key={doc.documentId} className={`${open === doc.documentId ? 'is-open' : ''}${sel ? ' is-checked' : ''}`}>
          <div className="wv-bd__saved-head">
            <input type="checkbox" aria-label={`${doc.title} 선택`} disabled={blocked || !doc.latestVersionId || doc.processing === 'FAILED'} checked={!!sel} onChange={(e) => check(doc, e.target.checked)} />
            <span><strong>{doc.title}</strong><small>{sel ? `V${sel.versionNo} 선택` : `V${doc.latestNo ?? '-'}`} · {doc.subtype}{blocked ? ' · 이미 포함됨' : ''}{busy(doc.processing) ? ' · 추출 중' : ''}{doc.processing === 'FAILED' ? ' · 추출 실패 · 기준선에 넣을 수 없어요' : ''}</small></span>
            <button type="button" onClick={() => { setOpen(open === doc.documentId ? null : doc.documentId); void loadVersions(doc) }} aria-expanded={open === doc.documentId}>버전 보기{open === doc.documentId ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
          </div>
          {open === doc.documentId && <div className="wv-bd__versions">
            {vs === undefined ? <p>불러오는 중…</p> : vs === 'error' ? <p className="wv-bd__field-error">버전 목록을 불러오지 못했어요.</p>
              : vs.map((v, index) => <div key={v.id} className="wv-bd__version-row">
                <label><input type="radio" name={`v-${doc.documentId}`} disabled={blocked || v.processing === 'FAILED'} checked={sel?.versionId === v.id}
                  onChange={() => setPicked((p) => ({ ...p, [doc.documentId]: { versionId: v.id, versionNo: v.no, role: p[doc.documentId]?.role || (canJudge && judgeable(doc.type) ? 'BASELINE' : 'REFERENCE') } }))} />
                  <span><strong>V{v.no}{index === 0 && <em>최신</em>}</strong><small>{dot(v.createdAt)} 등록{v.by ? ` · ${v.by}` : ''}{v.baselineNos.length ? ` · ${baselineLabel(v.baselineNos, data, '')}` : ''}{v.note ? ` · ${v.note}` : ''}{v.processing === 'FAILED' ? ' · 추출 실패' : ''}</small></span></label>
                <button type="button" className="wv-bd__preview-btn" onClick={() => void showPreview(doc, v)}><Eye size={14} />미리보기</button>
              </div>)}
          </div>}
          {sel && <div className="wv-bd__role"><span>AI 사용 방식</span>
            {(['BASELINE', 'REFERENCE'] as JudgmentRole[]).map((role) => { const blocked = role === 'BASELINE' && (!canJudge || !judgeable(doc.type))
              return <button type="button" key={role} className={sel.role === role ? 'is-selected' : ''} disabled={blocked} title={blocked ? (canJudge ? '회의·보고·참고 문서는 참고용으로만 넣을 수 있어요.' : judgeHint) : undefined}
                onClick={() => setPicked((p) => ({ ...p, [doc.documentId]: { ...sel, role } }))}>{roleLabel(role)}</button> })}</div>}
          {preview?.documentId === doc.documentId && <div className="wv-bd__preview">
            <div><strong>{doc.subtype} V{preview.version.no} 미리보기</strong><button type="button" aria-label="미리보기 닫기" onClick={() => setPreview(null)}><X size={16} /></button></div>
            {preview.url === 'loading' ? <p>불러오는 중…</p> : preview.url === 'error' ? <p className="wv-bd__field-error">문서를 불러오지 못했어요. 권한이 없거나 파일을 찾을 수 없어요.</p>
              : preview.url ? <iframe title={`${doc.title} 미리보기`} src={preview.url} /> : <p>실제 서비스에서는 이 영역에 해당 버전의 PDF 원문을 표시합니다.</p>}
          </div>}
        </li>
      })}</ul>}
    {confirmFirst && !draft && !data.baseline && <p className="wv-bd__warning" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>첫 기준선 V1이 오늘부터 바로 현재 기준선으로 적용되고, 판단 근거 문서는 확정본으로 처리돼요. 맞으면 위 버튼을 한 번 더 눌러 주세요.</p>}
    {confirmFirst && !draft && data.baseline && <p className="wv-bd__warning" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>선택한 {count}개 문서를 더한 기준선 V{data.baseline.no + 1}이 오늘부터 바로 현재 기준선으로 적용돼요. 지금 기준선 V{data.baseline.no}은 이전 기준선으로 남아요. 맞으면 위 버튼을 한 번 더 눌러 주세요.</p>}
    <div className="wv-bd__panel-foot"><span>{count ? `${count}개 선택됨` : '문서와 버전을 선택해 주세요'}</span>
      {count ? <button type="button" className="is-primary" disabled={adding} onClick={async () => {
        // 첫 기준선과 현재 기준선에 추가는 바로 새 기준선으로 적용되므로 한 번 확인한다 (QA E-7, N-2)
        if (!draft && !confirmFirst) { setConfirmFirst(true); return }
        setAdding(true)
        await onPick(Object.entries(picked).map(([documentId, p]) => { const x = data.docs.find((y) => y.documentId === documentId)!; return { documentId, documentVersionId: p.versionId, title: x.title, type: x.type, versionNo: p.versionNo, role: p.role, processing: x.processing || '' } }))
        setAdding(false)
      }}>{draft ? (swapping ? '이 버전으로 바꾸기' : '새 기준선에 추가') : !data.baseline ? (confirmFirst ? `첫 기준선 V1으로 적용` : `선택된 ${count}개로 첫 기준선 만들기`) : (confirmFirst ? `기준선 V${data.baseline.no + 1}으로 적용` : `선택된 ${count}개 기준선에 추가`)}</button> : <button type="button" className="is-primary" onClick={onCancel}>취소</button>}</div>
  </div>
}

/* 문서 / 보관함 */
const PAGE_SIZE = 10
function ArchiveView({ data, source, canJudge, onRegister, onTrash, onDetail, onPreview, onPreviewVersion, onReindexed, onDelete, onStop }: {
  data: Snapshot; source: Source; canJudge: boolean; onRegister: () => void; onTrash: () => void; onDetail: (id: string) => void; onPreview: (doc: Doc) => void
  onPreviewVersion: (doc: Doc, version: Version) => void; onReindexed: () => void; onDelete: (docs: Doc[]) => void; onStop: (docs: Doc[]) => void
}) {
  // 버전이 여러 개인 문서는 펼쳐서 올라간 모든 버전(파일)을 본다
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [versionsOf, setVersionsOf] = useState<Record<string, Version[] | 'error'>>({})
  const expand = (x: Doc) => {
    setExpanded((s) => { const n = new Set(s); if (n.has(x.documentId)) n.delete(x.documentId); else n.add(x.documentId); return n })
    if (!versionsOf[x.documentId]) source.versions(x.documentId).then((v) => setVersionsOf((m) => ({ ...m, [x.documentId]: v }))).catch(() => setVersionsOf((m) => ({ ...m, [x.documentId]: 'error' })))
  }
  const allOpen = data.docs.length > 0 && data.docs.filter((x) => x.versionCount > 1).every((x) => expanded.has(x.documentId))
  const toggleAllVersions = () => {
    if (allOpen) setExpanded(new Set()); else data.docs.filter((x) => x.versionCount > 1).forEach((x) => { if (!expanded.has(x.documentId)) expand(x) })
  }
  const [query, setQuery] = useState('')
  // 목록에서 문서를 골라 삭제하거나, 고른 것 중 AI 처리가 끝나지 않은 문서를 다시 색인(추출 실패)·중단(대기)한다 (#59). 다시 색인은 최신 버전을 요청한다
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [onlyFailed, setOnlyFailed] = useState(false)
  const [reindexing, setReindexing] = useState(false)
  const [reindexResults, setReindexResults] = useState<{ title: string; ok: boolean; message: string }[]>([])
  const failedDocs = data.docs.filter((x) => x.processing === 'FAILED' && x.latestVersionId)
  const incomplete = (x: Doc) => !!x.latestVersionId && x.type !== 'IMPACT_WORKBOOK' && x.processing !== 'READY' && x.processing !== 'STORED'
  const pickedAll = data.docs.filter((x) => picked.has(x.documentId))
  const pickedDocs = pickedAll.filter(incomplete)                       // 다시 색인 대상
  const pickedPending = pickedDocs.filter((x) => x.processing === 'PENDING')  // 중단 대상
  const pickedFailed = pickedDocs.filter((x) => x.processing === 'FAILED')    // 다시 색인 대상
  const pickedInBaseline = pickedAll.filter((x) => x.inBaseline)        // 이 문서가 있으면 삭제할 수 없다
  const deleteHint = !canJudge ? '문서 삭제는 이 프로젝트의 PM만 할 수 있어요.' : !pickedAll.length ? '목록에서 삭제할 문서를 선택해 주세요.'
    : pickedPending.length ? '처리 대기 중인 문서는 먼저 중단한 뒤 삭제할 수 있어요.'
    : pickedInBaseline.length ? `현재 기준선에 포함된 문서는 삭제할 수 없어요. 기준선에서 먼저 빼 주세요: ${pickedInBaseline.map((x) => x.title).join(', ')}` : undefined
  const allPicked = (list: Doc[]) => !!list.length && list.every((x) => picked.has(x.documentId))
  const pickAll = (list: Doc[], on: boolean) => setPicked((cur) => { const next = new Set(cur); list.forEach((x) => on ? next.add(x.documentId) : next.delete(x.documentId)); return next })
  const togglePick = (id: string) => setPicked((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const once = useOnce()
  const reindex = () => once(async () => {
    setReindexing(true); setReindexResults([])
    const out: { title: string; ok: boolean; message: string }[] = []
    for (const x of pickedFailed) {
      try { await source.retryIndex(x.documentId, x.latestVersionId!); out.push({ title: x.title, ok: true, message: '다시 색인을 요청했어요.' }) }
      catch (e) {
        const notRetryable = e instanceof Error && /NOT_RETRYABLE/.test(errorMessage(e))
        out.push({ title: x.title, ok: false, message: notRetryable ? '같은 파일로는 다시 해도 실패해요. 파일을 고쳐 새 버전으로 올려 주세요.' : errorMessage(e) })
      }
    }
    setReindexResults(out); setReindexing(false)
    setPicked((cur) => { const next = new Set(cur); out.forEach((r, i) => { if (r.ok) next.delete(pickedFailed[i].documentId) }); return next })
    if (out.some((r) => r.ok)) onReindexed()
  })
  const [group, setGroup] = useState<Group | '전체'>('전체')
  const [scope, setScope] = useState<'all' | 'in'>('all')
  const [grid, setGrid] = useState(false)
  const [page, setPage] = useState(0)
  const rows = data.docs.filter((x) => (group === '전체' || x.group === group) && (scope === 'all' || x.inBaseline) && (!onlyFailed || x.processing === 'FAILED') && matchDoc(x, query))
  // 필터·검색으로 가려진 문서는 선택에서 뺀다 (QA ABC-4: 안 보이는 문서가 삭제 대상에 남지 않게)
  const rowKey = rows.map((x) => x.documentId).join(',')
  useEffect(() => { const visible = new Set(rowKey.split(',')); setPicked((p) => [...p].every((id) => visible.has(id)) ? p : new Set([...p].filter((id) => visible.has(id)))) }, [rowKey])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const shown = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)
  useEffect(() => { if (page >= pages) setPage(0) }, [page, pages])
  const reset = () => { setQuery(''); setGroup('전체'); setScope('all'); setOnlyFailed(false); setPage(0) }
  const relation = (x: Doc) => x.type === 'IMPACT_WORKBOOK' ? '해당 없음 · 영향 산정 자료' : x.inBaseline ? `현재 기준선 V${data.baseline?.no ?? '-'} 포함${data.baseline?.docs.find((b) => b.documentId === x.documentId)?.role === 'REFERENCE' ? ' · 참고용' : ''}` : '기준선 미포함'
  const approval = (x: Doc): [string, string] => x.type === 'OTHER' || x.type === 'IMPACT_WORKBOOK' ? ['해당 없음', 'muted'] : x.approval === 'APPROVED' ? [x.type === 'CONTRACT' || x.type === 'CHANGE_ORDER' ? '효력 확인됨' : '확인됨', 'ok'] : [x.type === 'CONTRACT' || x.type === 'CHANGE_ORDER' ? '효력 확인 필요' : '확인 필요', 'warn']
  const empty = !data.docs.length ? { title: '문서 보관함이 비어 있어요.', body: '프로젝트 문서를 등록하면 이곳에서 버전과 기준선 포함 여부를 관리할 수 있어요.', action: '문서 등록', run: onRegister }
    : scope === 'in' && !query && group === '전체' ? { title: '현재 기준선에 연결된 문서가 없습니다.', body: '다른 조건으로 문서를 찾아보세요.', action: '전체 문서 보기', run: reset }
    : { title: '조건에 맞는 문서가 없어요.', body: '검색어나 필터를 바꿔 보세요.', action: '필터 초기화', run: reset }
  return <>
    <div className="wv-bd__archive-head">
      <div><h2>문서 보관함</h2><p>저장된 문서입니다. 등록만으로 현재 기준선에 적용되지 않습니다.</p></div>
      <div className="wv-bd__head-actions">
        {!!pickedPending.length && <button type="button" disabled={!canJudge || reindexing}
          title={!canJudge ? '프로젝트 PM만 중단할 수 있어요.' : undefined}
          onClick={() => onStop(pickedPending)}>{`중단 (${pickedPending.length})`}</button>}
        <button type="button" disabled={!canJudge || !pickedFailed.length || reindexing}
          title={!canJudge ? '프로젝트 PM만 다시 색인할 수 있어요.' : !pickedFailed.length ? '선택한 문서 중 추출에 실패한 문서만 다시 색인해요. 대기 중인 문서는 중단할 수 있어요.' : undefined}
          onClick={() => void reindex()}>{reindexing ? '요청 중…' : `다시 색인${pickedFailed.length ? ` (${pickedFailed.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!deleteHint || reindexing} title={deleteHint}
          onClick={() => onDelete(pickedAll)}>{`삭제${pickedAll.length ? ` (${pickedAll.length})` : ''}`}</button>
        <button type="button" onClick={onTrash}><Trash2 size={14} />휴지통</button>
        <button type="button" className="is-primary" disabled={!canJudge} title={canJudge ? undefined : '문서 등록은 이 프로젝트의 PM만 할 수 있어요.'} onClick={onRegister}>문서 등록</button>
      </div>
    </div>
    {!!reindexResults.length && <div className="wv-bd__reindex-result">{reindexResults.map((r) => <p key={r.title} className={r.ok ? '' : 'wv-bd__field-error'}><strong>{r.title}</strong> · {r.message}</p>)}</div>}
    <div className="wv-bd__filters">
      <label className="wv-bd__search is-inline"><Search size={16} /><input value={query} placeholder="문서 검색" onChange={(e) => { setQuery(e.target.value); setPage(0) }} /></label>
      <span className="wv-bd__filter-label">분류</span>
      {(['전체', ...groups.map((g) => g.group)] as (Group | '전체')[]).map((g) => <button type="button" key={g} className={`wv-bd__fchip${group === g ? ' is-selected' : ''}`} onClick={() => { setGroup(g); setPage(0) }}>{g}</button>)}
      <span className="wv-bd__gap" />
      <button type="button" className={`wv-bd__fchip${scope === 'all' ? ' is-selected' : ''}`} onClick={() => { setScope('all'); setPage(0) }}>모든 문서</button>
      <button type="button" className={`wv-bd__fchip${scope === 'in' ? ' is-selected' : ''}`} onClick={() => { setScope('in'); setPage(0) }}>현재 기준선 포함</button>
      {!!failedDocs.length && <button type="button" className={`wv-bd__fchip${onlyFailed ? ' is-selected' : ''}`} onClick={() => { setOnlyFailed(!onlyFailed); setPage(0) }}>추출 실패 {failedDocs.length}</button>}
      <span className="wv-bd__count">문서 {rows.length}건</span>
      <button type="button" className={`wv-bd__icon${!grid ? ' is-selected' : ''}`} aria-label="목록 보기" onClick={() => setGrid(false)}><List size={16} /></button>
      <button type="button" className={`wv-bd__icon${grid ? ' is-selected' : ''}`} aria-label="카드 보기" onClick={() => setGrid(true)}><LayoutGrid size={16} /></button>
    </div>
    {!rows.length ? <div className="wv-bd__empty"><div aria-hidden="true" /><h3>{empty.title}</h3><p>{empty.body}</p><button type="button" className="is-primary" onClick={empty.run}>{empty.action}</button></div>
      : grid ? <><div className="wv-bd__card-bar"><label className="wv-bd__card-all"><input type="checkbox" aria-label="목록의 문서 모두 선택" checked={allPicked(rows)} onChange={(e) => pickAll(rows, e.target.checked)} />목록의 문서 모두 선택</label>
          {data.docs.some((x) => x.versionCount > 1) && <button type="button" className="is-plain" onClick={toggleAllVersions}>{allOpen ? '모든 버전 접기' : '모든 버전 펼치기'}</button>}</div>
        <div className="wv-bd__cards">{shown.map((x) => <article key={x.documentId} className={picked.has(x.documentId) ? 'is-picked' : ''}>
          <label className="wv-bd__card-check"><input type="checkbox" aria-label={`${x.title} 선택`} checked={picked.has(x.documentId)} onChange={() => togglePick(x.documentId)} /><Pill tone="dark">{x.group}</Pill></label><h3>{x.title}</h3><p>{x.code} · V{x.latestNo ?? '-'} · {dot(x.createdAt)}{x.createdByName ? ` · ${x.createdByName}` : ''}</p><p>{relation(x)}</p>
          <div><Pill tone={approval(x)[1]}>{approval(x)[0]}</Pill><Pill tone={aiState(x.processing)[1]}>{aiState(x.processing)[0]}</Pill></div>
          {x.versionCount > 1 && (() => { const open = expanded.has(x.documentId), vs = versionsOf[x.documentId]
            return <section className="wv-bd__card-vers"><button type="button" className="wv-bd__ver-toggle" aria-expanded={open} onClick={() => expand(x)}>버전 {x.versionCount}개 {open ? '접기' : '모두 보기'}</button>
              {open && (!vs ? <p className="wv-bd__muted">버전 불러오는 중…</p> : vs === 'error' ? <p className="wv-bd__field-error">버전을 불러오지 못했어요.</p>
                : <ul>{vs.map((v) => <li key={v.id}><span><strong>V{v.no}</strong>{v.no === x.latestNo && <Pill tone="info">최신</Pill>}<small>{v.filename} · {dot(v.createdAt)}</small></span>
                  <Pill tone={aiState(v.processing)[1]}>{aiState(v.processing)[0]}</Pill><button type="button" onClick={() => onPreviewVersion(x, v)}>미리보기</button></li>)}</ul>)}</section> })()}
          <div><button type="button" onClick={() => onPreview(x)}>미리보기</button><button type="button" onClick={() => onDetail(x.documentId)}>상세</button></div></article>)}</div></>
      : <>{data.docs.some((x) => x.versionCount > 1) && <div className="wv-bd__ver-all"><button type="button" className="is-plain" onClick={toggleAllVersions}>{allOpen ? '모든 버전 접기' : '모든 버전 펼치기'}</button></div>}
        <div className="wv-bd__table-wrap"><table className="wv-bd__table is-archive">
          <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="목록의 문서 모두 선택" disabled={!rows.length}
            checked={allPicked(rows)} onChange={(e) => pickAll(rows, e.target.checked)} /></th><th>문서</th><th>분류</th><th>버전</th><th>기준선 관계</th><th>승인·효력</th><th>AI 처리</th><th>등록</th><th aria-label="동작" /></tr></thead>
          <tbody>{shown.map((x) => { const open = expanded.has(x.documentId), vs = versionsOf[x.documentId]
            return <Fragment key={x.documentId}><tr className={open ? 'is-open' : undefined}>
            <td className="wv-bd__check"><input type="checkbox" aria-label={`${x.title} 선택`} checked={picked.has(x.documentId)} onChange={() => togglePick(x.documentId)} /></td>
            <td className="wv-bd__name is-icon"><FileText size={16} /><span>{x.title}<small>{x.code}</small></span></td>
            <td><Pill tone="dark">{x.group}</Pill><small className="wv-bd__sub">{x.subtype}</small></td>
            <td className="wv-bd__ver-cell"><span>V{x.latestNo ?? '-'}</span>{x.versionCount > 1
              ? <button type="button" className="wv-bd__ver-toggle" aria-expanded={open} onClick={() => expand(x)}>버전 {x.versionCount}개 {open ? '접기' : '모두 보기'}</button>
              : <small className="wv-bd__sub">버전 1개</small>}</td>
            <td>{relation(x)}</td><td><Pill tone={approval(x)[1]}>{approval(x)[0]}</Pill></td><td><Pill tone={aiState(x.processing)[1]}>{aiState(x.processing)[0]}</Pill></td>
            <td>{dot(x.createdAt)}{x.createdByName && <small className="wv-bd__sub">{x.createdByName}</small>}</td>
            <td className="wv-bd__actions"><button type="button" onClick={() => onPreview(x)}>미리보기</button><button type="button" onClick={() => onDetail(x.documentId)}>상세</button></td>
          </tr>
            {open && (!vs ? <tr className="wv-bd__ver-row"><td /><td colSpan={8} className="wv-bd__none">버전 불러오는 중…</td></tr>
              : vs === 'error' ? <tr className="wv-bd__ver-row"><td /><td colSpan={8} className="wv-bd__field-error">버전을 불러오지 못했어요.</td></tr>
              : vs.map((v) => <tr key={v.id} className="wv-bd__ver-row"><td />
                <td className="wv-bd__name"><span>└ V{v.no}{v.no === x.latestNo && <Pill tone="info">최신</Pill>}<small>{v.filename}</small></span></td>
                <td /><td>V{v.no}</td>
                <td>{baselineLabel(v.baselineNos, data, '기준선 미포함')}</td>
                <td>{v.effective ? `${dot(v.effective)} 적용` : '—'}</td><td><Pill tone={aiState(v.processing)[1]}>{aiState(v.processing)[0]}</Pill></td>
                <td>{dot(v.createdAt)}{v.by && <small className="wv-bd__sub">{v.by}</small>}</td>
                <td className="wv-bd__actions"><button type="button" onClick={() => onPreviewVersion(x, v)}>미리보기</button></td></tr>))}
          </Fragment> })}</tbody>
        </table></div></>}
    {rows.length > PAGE_SIZE && <div className="wv-bd__pager"><span>전체 {rows.length}개 · 현재 {shown.length}개 표시</span>
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
      {Array.from({ length: pages }, (_, i) => <button type="button" key={i} className={i === page ? 'is-current' : 'is-plain'} aria-current={i === page ? 'page' : undefined} onClick={() => setPage(i)}>{i + 1}</button>)}
      <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>다음</button></div>}
  </>
}

/* 문서 삭제 — 현재 기준선에 포함된 문서는 기준선에서 먼저 빼야 한다 (BE와 같은 규칙) */
const deleteBlocked = (doc: Doc, canJudge: boolean) => !canJudge ? '문서 삭제는 이 프로젝트의 PM만 할 수 있어요.' : doc.inBaseline ? '현재 기준선에서 먼저 빼 주세요.' : undefined
/** 추출 대기 중이면 「중단」, 중단되거나 끝난 뒤에는 「삭제」 */
function DeleteButton({ doc, canJudge, onDelete, onStop }: { doc: Doc; canJudge: boolean; onDelete: (doc: Doc) => void; onStop: (doc: Doc) => void }) {
  if (doc.processing === 'PENDING' && doc.latestVersionId) return <button type="button" disabled={!canJudge} title={canJudge ? undefined : '프로젝트 PM만 중단할 수 있어요.'} onClick={() => onStop(doc)}>중단</button>
  const blocked = deleteBlocked(doc, canJudge)
  return <button type="button" className="is-delete" disabled={!!blocked} title={blocked} onClick={() => onDelete(doc)}>삭제</button>
}
function DeleteModal({ docs, onClose, onConfirm }: { docs: Doc[]; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const once = useOnce()
  return <Modal label="문서 삭제" onClose={onClose} className="wv-bd-modal is-small">
    <div className="wv-bd-modal__head"><h2>문서 삭제</h2></div>
    <p className="wv-bd-modal__label">{docs.length === 1 ? `${docs[0].title} (${docs[0].code})을 휴지통으로 옮길까요?` : `선택한 문서 ${docs.length}개를 휴지통으로 옮길까요?`}</p>
    <p className="wv-bd__muted">문서함에서 빠지고 AI 검색·검토·영향 산정에도 쓰이지 않아요. 휴지통에서 언제든 복원할 수 있어요.</p>
    <div className="wv-bd-modal__actions"><button type="button" onClick={onClose} disabled={saving}>취소</button>
      <button type="button" className="is-delete" disabled={saving} onClick={() => void once(async () => { setSaving(true); try { await onConfirm() } finally { setSaving(false) } })}>{saving ? '옮기는 중…' : '휴지통으로 옮기기'}</button></div>
  </Modal>
}

/* 문서함 / 휴지통 — 복원하거나 완전 삭제한다 */
function TrashView({ source, canJudge, onBack, onChanged }: { source: Source; canJudge: boolean; onBack: () => void; onChanged: () => void }) {
  const [list, setList] = useState<TrashDocument[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'purge'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [purging, setPurging] = useState(false)
  const load = useCallback(() => { source.trash.list().then((l) => { setList(l); setPicked((p) => new Set([...p].filter((id) => l.some((x) => x.documentId === id)))) }).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t) }, [notice])
  useEffect(() => { load() }, [load])
  const rows = list || []
  const sel = rows.filter((x) => picked.has(x.documentId))
  const locked = sel.filter((x) => x.usedInBaselineHistory)
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const all = rows.length > 0 && rows.every((x) => picked.has(x.documentId))
  const once = useOnce()
  const act = (kind: 'restore' | 'purge') => once(async () => {
    setBusy(kind); setError('')
    const failed: string[] = []
    for (const x of sel) { try { await (kind === 'restore' ? source.trash.restore(x.documentId) : source.trash.purge(x.documentId)) } catch (e) { failed.push(`${x.documentTitle}: ${errorMessage(e)}`) } }
    const done = sel.length - failed.length
    if (done) setNotice(kind === 'restore' ? `문서 ${done}개를 문서함으로 복원했어요.` : `문서 ${done}개를 완전히 삭제했어요.`)
    if (failed.length) setError(`${kind === 'restore' ? '복원' : '완전 삭제'}하지 못한 문서가 있어요. ${failed.join(' / ')}`)
    setBusy(''); setPurging(false); setPicked(new Set()); load(); onChanged()
  })
  const pmHint = canJudge ? undefined : '프로젝트 PM만 복원하거나 완전 삭제할 수 있어요.'
  const noneHint = !sel.length ? '문서를 선택해 주세요.' : undefined
  const purgeHint = pmHint || noneHint || (locked.length ? `과거 기준선에 쓰인 문서는 판단 기록을 지키기 위해 완전 삭제할 수 없어요. 선택에서 빼 주세요: ${locked.map((x) => x.documentTitle).join(', ')}` : undefined)
  return <>
    <Back label="문서함" onClick={onBack} />
    <div className="wv-bd__archive-head">
      <div><h2>휴지통</h2><p>삭제한 문서예요. 복원하면 문서함으로 돌아가요. 완전 삭제하면 파일과 추출 내용까지 지워지고 되돌릴 수 없어요.</p></div>
      <div className="wv-bd__head-actions">
        {!source.live && <Example />}
        <button type="button" disabled={!!pmHint || !!noneHint || !!busy} title={pmHint || noneHint} onClick={() => void act('restore')}>
          {busy === 'restore' ? '복원 중…' : `복원${sel.length ? ` (${sel.length})` : ''}`}</button>
        <button type="button" className="is-delete" disabled={!!purgeHint || !!busy} title={purgeHint} onClick={() => setPurging(true)}>
          {`완전 삭제${sel.length ? ` (${sel.length})` : ''}`}</button>
      </div>
    </div>
    {notice && <p className="wv-bd__toast" role="status">{notice}</p>}
    {error && <p className="wv-bd__field-error">{error}</p>}
    {!!locked.length && <p className="wv-bd__warning">{purgeHint}</p>}
    <table className="wv-bd__table is-flat is-trash">
      <thead><tr><th className="wv-bd__check"><input type="checkbox" aria-label="휴지통 문서 모두 선택" disabled={!rows.length} checked={all}
        onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((x) => x.documentId)) : new Set())} /></th><th>문서</th><th>분류</th><th>버전</th><th>삭제한 날</th><th>완전 삭제</th></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={6} className="wv-bd__none">{error ? <>휴지통을 불러오지 못했어요. <button type="button" className="wv-bd__retry" onClick={() => { setError(''); load() }}>다시 불러오기</button></> : '불러오는 중…'}</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">휴지통이 비어 있어요.</td></tr>
        : rows.map((x) => <tr key={x.documentId} className={picked.has(x.documentId) ? 'is-picked' : undefined}>
          <td className="wv-bd__check"><input type="checkbox" aria-label={`${x.documentTitle} 선택`} checked={picked.has(x.documentId)} onChange={() => toggle(x.documentId)} /></td>
          <td className="wv-bd__name is-icon"><FileText size={16} /><span>{x.documentTitle}<small>{x.documentCode}</small></span></td>
          <td><Pill tone="dark">{groupOf(x.documentType)}</Pill></td><td>버전 {x.versionCount}개</td><td>{dot(x.deletedAt)}</td>
          <td>{x.usedInBaselineHistory ? <Pill tone="warn">불가 · 과거 기준선</Pill> : <Pill tone="ok">가능</Pill>}</td></tr>)}</tbody>
    </table>
    {purging && <Modal label="완전 삭제" onClose={() => setPurging(false)} className="wv-bd-modal is-small">
      <div className="wv-bd-modal__head"><h2>완전 삭제</h2></div>
      <p className="wv-bd-modal__label">{sel.length === 1 ? `${sel[0].documentTitle} (${sel[0].documentCode})을 완전히 삭제할까요?` : `선택한 문서 ${sel.length}개를 완전히 삭제할까요?`}</p>
      <p className="wv-bd__warning">버전 {sel.reduce((n, x) => n + x.versionCount, 0)}개의 원본 파일과 추출 내용이 모두 지워져요. 되돌릴 수 없어요.</p>
      <div className="wv-bd-modal__actions"><button type="button" onClick={() => setPurging(false)} disabled={!!busy}>취소</button>
        <button type="button" className="is-delete" disabled={!!busy} onClick={() => void act('purge')}>{busy ? '삭제 중…' : '완전 삭제'}</button></div>
    </Modal>}
  </>
}

/* 문서 / 상세 / 버전 기록 */
const stageLabel: Record<string, string> = { EXTRACT: '글자 추출', CHUNK: '조항 나누기', EMBED: '임베딩' }

function DetailView({ doc, data, source, canJudge, onDelete, onStop, onBack, onNewVersion, onPreview, onCompare, onReindexed, onOpenReview }: {
  doc?: Doc; data: Snapshot; source: Source; canJudge: boolean; onDelete: (doc: Doc) => void; onStop: (doc: Doc) => void; onBack: () => void; onNewVersion: () => void; onOpenReview: (id: string) => void
  onPreview: (doc: Doc, version: Version) => void; onCompare: (versions: Version[]) => void; onReindexed: () => void
}) {
  const [versions, setVersions] = useState<Version[] | null>(null)
  // 추출 실패 버전의 이유·재시도 가능 여부 (#59)
  const [failure, setFailure] = useState<Record<string, ProcessingStatusView | 'error'>>({})
  const [retrying, setRetrying] = useState('')
  const [retryError, setRetryError] = useState('')
  useEffect(() => {
    if (!doc || !versions) return
    versions.filter((v) => v.processing === 'FAILED' && !(v.id in failure)).forEach((v) =>
      source.processing(doc.documentId, v.id).then((x) => setFailure((f) => ({ ...f, [v.id]: x }))).catch(() => setFailure((f) => ({ ...f, [v.id]: 'error' }))))
  }, [doc, versions, source]) // failure는 이미 받은 버전을 건너뛰는 데만 쓴다
  const reindex = async (v: Version) => {
    if (!doc) return
    setRetrying(v.id); setRetryError('')
    try {
      await source.retryIndex(doc.documentId, v.id)
      setVersions((list) => list && list.map((x) => x.id === v.id ? { ...x, processing: 'PENDING' } : x))
      setFailure((f) => { const next = { ...f }; delete next[v.id]; return next })   // 다시 실패하면 새 이유를 받는다
      onReindexed()
    } catch (e) { setRetryError(errorMessage(e)) } finally { setRetrying('') }
  }
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => { if (doc) source.versions(doc.documentId).then(setVersions).catch(() => setVersions([])) }, [doc, source])
  if (!doc) return <><Back label="문서 보관함" onClick={onBack} /><p className="wv-bd__none">문서를 찾을 수 없어요.</p></>
  const inBase = data.baseline?.docs.find((b) => b.documentId === doc.documentId)
  // 최대 개수를 넘기면 앞에 고른 버전을 몰래 빼지 않고 막는다 (QA F R8)
  const toggle = (id: string) => setPicked((p) => p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_DIFF_VERSIONS ? p : [...p, id])
  const pair = versions?.filter((v) => picked.includes(v.id)).sort((a, b) => a.no - b.no) || []
  // 비교 버튼이 꺼진 이유를 버튼 옆에 그대로 보여 준다
  const compareBlock = !versions || versions.length < 2 ? '버전이 1개라 비교할 수 없어요.'
    : pair.length < 2 ? '비교할 버전을 2개 이상 선택해 주세요.'
    : pair.some((v) => v.processing !== 'READY') ? '추출이 끝난 버전만 비교할 수 있어요. 추출 중이거나 실패한 버전을 빼 주세요.' : undefined
  const related = data.docs.filter((x) => x.documentId !== doc.documentId && x.group === doc.group).slice(0, 3)
  return <>
    <Back label="문서 보관함" onClick={onBack} />
    <div className="wv-bd__detail-head">
      <div><h2>{doc.title}<Pill tone="dark">{doc.group}</Pill></h2><p>{doc.subtype} · {doc.code} · V{doc.latestNo ?? '-'} · 버전 {versions?.length ?? doc.versionCount}개</p></div>
      <button type="button" disabled={!versions?.length} onClick={() => versions?.[0] && onPreview(doc, versions[0])}>미리보기</button>
      <DeleteButton doc={doc} canJudge={canJudge} onDelete={onDelete} onStop={onStop} />
      <button type="button" className="is-primary" disabled={doc.type === 'IMPACT_WORKBOOK' || !canJudge} title={!canJudge ? '새 버전 등록은 이 프로젝트의 PM만 할 수 있어요.' : undefined} onClick={onNewVersion}>새 버전 등록</button>
    </div>
    <div className="wv-bd__detail">
      <div>
        <section className="wv-bd__box"><h3>문서 정보</h3>
          <dl className="wv-bd__info">
            <div><dt>대분류</dt><dd>{doc.group}</dd></div><div><dt>세부 유형</dt><dd>{doc.subtype}</dd></div><div><dt>문서 ID</dt><dd>{doc.code}</dd></div>
            <div><dt>최신 버전</dt><dd>V{doc.latestNo ?? '-'} · 버전 {versions?.length ?? doc.versionCount}개</dd></div><div><dt>등록</dt><dd>{dot(doc.createdAt)}{doc.createdByName ? ` · ${doc.createdByName}` : ''}</dd></div><div><dt>원본 파일</dt><dd>{versions?.[0]?.filename || '—'}</dd></div>
            <div><dt>승인·효력 확인</dt><dd>{doc.approval === 'APPROVED' ? '확인됨' : '확인 필요'}</dd></div><div><dt>AI 근거 활용</dt><dd>{inBase ? roleLabel(inBase.role) : '기준선 미포함 · 사용 안 함'}</dd></div>
            <div><dt>추출·분석 상태</dt><dd>{aiState(doc.processing)[0]}</dd></div>
          </dl>
          <p className="wv-bd__muted">분류·기준선 포함·계약 효력·AI 근거 활용은 서로 다른 속성입니다. 분류를 계약서로 등록해도 효력이 승인되거나 기준선에 포함되지 않습니다.</p>
        </section>
        {doc && <RecentReviews source={source} documentId={doc.documentId} onOpen={onOpenReview} />}
        <section className="wv-bd__box"><div className="wv-bd__box-head"><h3>버전 기록</h3><small>문서 버전 ≠ 기준선 버전</small>
          <button type="button" className={pair.length >= 2 && !compareBlock ? 'is-primary' : ''} disabled={!!compareBlock} title={compareBlock} onClick={() => onCompare(pair)}>버전 비교</button></div>
          {versions && <p className={`wv-bd__compare-hint${versions.length < 2 ? ' is-muted' : ''}`}>{versions.length < 2
            ? '버전이 1개라 비교할 수 없어요. 이 문서의 새 버전을 등록하면(오른쪽 위 "새 버전 등록") 버전끼리 비교할 수 있어요.'
            : pair.length < 2 ? `비교할 버전을 왼쪽 체크박스로 2개 이상 골라 주세요. (선택 ${pair.length}개 / 최대 ${MAX_DIFF_VERSIONS}개)`
            : compareBlock || `V${pair.map((v) => v.no).join(' · V')}을 비교해요. 위의 버튼을 눌러 주세요.`}</p>}
          <table className="wv-bd__table is-flat is-versions"><thead><tr><th className="wv-bd__check" aria-label="비교 선택" /><th>버전</th><th>파일 · 등록·변경 메모</th><th>포함된 기준선</th><th aria-label="동작" /></tr></thead>
            <tbody>{!versions ? <tr><td colSpan={5} className="wv-bd__none">불러오는 중…</td></tr> : versions.map((v) => <tr key={v.id} className={picked.includes(v.id) ? 'is-picked' : undefined}>
              <td className="wv-bd__check"><input type="checkbox" aria-label={`V${v.no} 비교 선택`} checked={picked.includes(v.id)} onChange={() => toggle(v.id)} disabled={versions.length < 2 || (!picked.includes(v.id) && picked.length >= MAX_DIFF_VERSIONS)} title={!picked.includes(v.id) && picked.length >= MAX_DIFF_VERSIONS ? `한 번에 최대 ${MAX_DIFF_VERSIONS}개 버전까지 비교할 수 있어요. 다른 버전을 먼저 빼 주세요.` : undefined} /></td>
              <td>V{v.no}</td><td><span className="wv-bd__file-name" title={v.filename}>{v.filename}</span><small className="wv-bd__sub">{dot(v.createdAt)}{v.by ? ` · ${v.by}` : ''}{v.note ? ` · ${v.note}` : ''}{v.effective ? ` · ${dot(v.effective)} 적용` : ''}</small></td>
              <td>{baselineLabel(v.baselineNos, data, '포함된 기준선 없음')}</td>
              <td className="wv-bd__actions"><button type="button" onClick={() => onPreview(doc, v)}>미리보기</button>
                {v.processing === 'FAILED' && (() => { const f = failure[v.id], can = f && f !== 'error' && f.retryable === true
                  return <button type="button" className="is-primary" disabled={!canJudge || !can || retrying === v.id}
                    title={!canJudge ? '프로젝트 PM만 다시 색인할 수 있어요.' : f === undefined ? '실패 이유를 확인하는 중이에요.' : can ? undefined : '같은 파일로는 다시 해도 실패해요. 새 버전으로 올려 주세요.'}
                    onClick={() => void reindex(v)}>{retrying === v.id ? '요청 중…' : '다시 색인'}</button> })()}</td></tr>)}</tbody></table>
          {versions?.some((v) => v.processing === 'FAILED') && <div className="wv-bd__fail-list">{versions.filter((v) => v.processing === 'FAILED').map((v) => { const f = failure[v.id]
            return <p key={v.id} className="wv-bd__field-error">V{v.no} 추출 실패 · {f === undefined ? '이유 확인 중…' : f === 'error' ? '실패 이유를 불러오지 못했어요.'
              : `${f.errorMessage || f.errorCode || '이유 없음'}${f.failedStage ? ` (${stageLabel[f.failedStage] || f.failedStage} 단계)` : ''} — ${f.retryable ? '다시 색인할 수 있어요.' : '같은 파일로는 다시 해도 실패해요. 파일을 고쳐 새 버전으로 올려 주세요.'}`}</p> })}
            {retryError && <p className="wv-bd__field-error">다시 색인하지 못했어요. {retryError}</p>}</div>}
          <p className="wv-bd__muted">새 파일은 등록할 때 '기존 문서의 새 버전'을 고른 경우에만 이 문서의 버전으로 묶입니다. 파일명이 같아도 자동으로 덮어쓰지 않습니다.</p>
        </section>
      </div>
      <aside>
        <section className="wv-bd__box"><h3>기준선 관계</h3><dl className="wv-bd__info is-single"><div><dt>현재 적용 기준선 V{data.baseline?.no ?? '-'}</dt><dd>{inBase ? `V${inBase.versionNo} 포함` : '포함되지 않음'}</dd></div>
          <div><dt>AI 판단 근거</dt><dd>{inBase ? roleLabel(inBase.role) : '—'}</dd></div></dl></section>
        <section className="wv-bd__box"><h3>AI 분석 상태</h3><dl className="wv-bd__info is-single"><div><dt>상태</dt><dd>{aiState(doc.processing)[0]}</dd></div></dl></section>
        <section className="wv-bd__box"><h3>관련 문서</h3><dl className="wv-bd__info is-single"><div><dt>같은 분류의 문서</dt><dd>{related.length ? related.map((x) => x.title).join(' · ') : '없음'}</dd></div></dl></section>
      </aside>
    </div>
  </>
}

/* 문서 / 버전 비교 / 변경 내용 — 원문 비교 기능이 아직 없어 예시 데이터 */
/* ───────── 문서 검토 결과 (BE #127 · AI #93) ───────── */
const MAX_DIFF_VERSIONS = 5
const findingKind: Record<FindingType, [string, string]> = {
  CHANGE: ['변경', 'info'], SCOPE_MISMATCH: ['범위 불일치', 'warn'], MISSING: ['누락', 'warn'], VALUE_MISMATCH: ['값 불일치', 'warn'],
  EFFECT_APPROVAL: ['효력·승인', 'danger'], PRIOR_JUDGMENT_IMPACT: ['기존 AI 판단 영향', 'danger'], UNCHECKED: ['미확인', 'muted'],
}
const changeKind: Record<string, [string, string]> = { added: ['추가', 'ok'], removed: ['삭제', 'danger'], modified: ['수정', 'info'], reverted: ['되돌림', 'warn'] }
const confidenceLabel: Record<string, string> = { high: '확신 높음', medium: '확신 보통', low: '확신 낮음' }
const handlingLabel: Record<FindingHandling, string> = { UNREVIEWED: '확인 전', CONFIRMED: '확인함', NO_ISSUE: '문제 없음', FOLLOW_UP: '후속 필요' }
const reviewErrors: Record<string, string> = {
  RETRIEVAL_UNAVAILABLE: '문서 원문을 읽지 못했어요. 잠시 후 다시 시도해 주세요.', OUTPUT_INVALID: 'AI 결과 형식이 맞지 않아 저장하지 못했어요.',
  DISPATCH_FAILED: 'AI 서버에 요청을 보내지 못했어요.', INVALID_INPUT: '검토 대상이 올바르지 않아요.', MODEL_TIMEOUT: 'AI 응답 시간이 초과됐어요.',
}

/** 검토 요청 → 끝날 때까지 3초마다 조회 */
const inflightReviews = new Map<string, Promise<DocumentReview>>()

function useDocumentReview(source: Source) {
  const [review, setReview] = useState<DocumentReview | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [resumed, setResumed] = useState(false)   // 같은 조합이 이미 진행 중이라 서버가 그 검토를 돌려줬는지
  useEffect(() => {
    if (!review || review.status !== 'QUEUED') return
    const t = setTimeout(() => { source.review.get(review.documentReviewId).then(setReview).catch((e) => setError(errorMessage(e))) }, 3000)
    return () => clearTimeout(t)
  }, [review, source])
  const start = useCallback(async (ids: string[], force = false) => {
    setError(''); setStarting(true); setResumed(false)
    const askedAt = Date.now()
    // 같은 문서 조합 요청이 이미 날아가 있으면(개발 모드 StrictMode의 두 번 실행, 버튼 연타) 그 요청을 같이 기다린다.
    // 서버는 같은 조합을 동시에 두 번 받으면 '이미 진행 중'으로 거절한다.
    const key = `${[...ids].sort().join(',')}|${force}`
    let req = inflightReviews.get(key)
    if (!req) { req = source.review.request(ids, force).finally(() => inflightReviews.delete(key)); inflightReviews.set(key, req) }
    try {
      const r = await req; setReview(r)
      setResumed(r.status === 'QUEUED' && Date.parse(r.requestedAt) < askedAt - 5000)
    } catch (e) { setError(errorMessage(e)) } finally { setStarting(false) }
  }, [source])
  return { review, setReview, error, starting, start, resumed }
}

function ReviewFindings({ review, source, canJudge, onChanged }: { review: DocumentReview; source: Source; canJudge: boolean; onChanged: (f: ReviewFinding) => void }) {
  const [active, setActive] = useState(0)
  const [texts, setTexts] = useState<Record<string, { page: number | null; text: string } | null>>({})
  const [saving, setSaving] = useState('')
  const finding = review.findings[active]
  const target = (versionId: string) => review.targets.find((t) => t.documentVersionId === versionId)
  useEffect(() => {
    if (!finding) return
    const need = finding.itemKeys.map(parseItemKey).filter((k): k is NonNullable<typeof k> => !!k && !(k.chunkId in texts))
    const byVersion = [...new Set(need.map((k) => k.versionId))]
    byVersion.forEach((v) => { const t = target(v); if (!t) return
      source.review.chunks(t.documentId, v).then((m) => setTexts((x) => ({ ...x, ...Object.fromEntries(need.filter((k) => k.versionId === v).map((k) => [k.chunkId, m.get(k.chunkId) || null])) })))
        .catch(() => setTexts((x) => ({ ...x, ...Object.fromEntries(need.filter((k) => k.versionId === v).map((k) => [k.chunkId, null])) }))) })
  }, [finding])
  const mark = async (status: FindingHandling) => {
    if (!finding) return
    setSaving(status)
    try { onChanged(await source.review.handle(review.documentReviewId, finding.findingId, status)) } finally { setSaving('') }
  }
  if (!review.findings.length) return <p className="wv-bd__muted">AI가 확인을 요청한 후보가 없어요. 미확인 항목이 있으면 위에 따로 표시돼요.</p>
  const docTags = (f: ReviewFinding) => [...new Set(f.itemKeys.map((k) => { const p = parseItemKey(k); const t = p && target(p.versionId); return t ? `${t.documentTitle} V${t.documentVersionNo}` : '' }).filter(Boolean))]
  return <div className="wv-bd__split">
    <div>{review.findings.map((f, i) => <button type="button" key={f.findingId} className={`wv-bd__item${i === active ? ' is-active' : ''}`} onClick={() => setActive(i)}>
      <Pill tone={findingKind[f.type][1]}>{f.change ? changeKind[f.change]?.[0] : findingKind[f.type][0]}</Pill>
      <span><strong>{f.title}</strong><small>{docTags(f).join(' ↔ ') || '관련 문서 없음'} · {f.confidence ? confidenceLabel[f.confidence] : '확신도 없음'} · {handlingLabel[f.handlingStatus]}</small></span></button>)}</div>
    {finding && <section className="wv-bd__box">
      <h3><Pill tone={findingKind[finding.type][1]}>{findingKind[finding.type][0]}</Pill>{finding.change && <Pill tone={changeKind[finding.change]?.[1] || 'info'}>{changeKind[finding.change]?.[0]}</Pill>}{finding.confidence && <Pill tone="dark">{confidenceLabel[finding.confidence]}</Pill>}</h3>
      <h3>{finding.title}</h3>
      <dl className="wv-bd__info is-single">
        <div><dt>무엇이 다른가</dt><dd>{finding.explanation || '설명 없음'}</dd></div>
        <div><dt>관련 문서</dt><dd>{docTags(finding).join(' · ') || '—'}</dd></div>
        <div><dt>근거 원문</dt><dd>{finding.itemKeys.length ? <div className="wv-bd__compare">{finding.itemKeys.map((k) => { const p = parseItemKey(k); const t = p && target(p.versionId); const x = p ? texts[p.chunkId] : null
          return <div key={k}><small>{t ? `${t.documentTitle} V${t.documentVersionNo}` : '문서'}{x?.page ? ` · ${x.page}쪽` : ''}</small><p>{p && !(p.chunkId in texts) ? '원문 불러오는 중…' : x ? x.text.slice(0, 400) : '원문 위치를 찾지 못했어요.'}</p></div> })}</div> : '—'}</dd></div>
        <div><dt>담당자 확인</dt><dd>{handlingLabel[finding.handlingStatus]}{finding.handledAt ? ` · ${dot(finding.handledAt)}` : ''}{finding.handlingNote ? <small className="wv-bd__sub">{finding.handlingNote}</small> : null}</dd></div>
      </dl>
      <div className="wv-bd__actions">{(['CONFIRMED', 'NO_ISSUE', 'FOLLOW_UP'] as FindingHandling[]).map((s) => <button type="button" key={s} className={finding.handlingStatus === s ? 'is-picked' : 'is-soft'}
        disabled={!canJudge || !!saving} title={canJudge ? undefined : judgeHint} onClick={() => void mark(s)}>{saving === s ? '저장 중…' : handlingLabel[s]}</button>)}</div>
      <p className="wv-bd__muted">AI 결과는 확인할 후보이며 최종 판정이 아니에요. 기준선과 기존 판단은 자동으로 바뀌지 않아요.</p>
    </section>}
  </div>
}

/** 검토 진행 과정 — 서버는 대기·완료·실패만 알려 줘서, 중간 단계는 경과 시간으로 짐작해 보여 준다(예상 단계). */
const reviewStages: [string, string, number][] = [
  ['요청 접수', '검토할 문서 조합을 등록해요.', 0],
  ['문서 내용 불러오기', '추출해 둔 문서 내용을 항목 단위로 가져와요.', 3],
  ['항목 대조', '같은 항목끼리 짝을 지어 추가·삭제·수정을 찾아요.', 10],
  ['AI 정리', '의미 있는 차이만 골라 설명을 붙여요.', 25],
  ['결과 저장', '결과를 저장하고 화면에 보여 줘요.', Infinity],
]
/** 같은 문서 조합(같은 버전·기준일)의 검토가 이미 돌고 있으면 새로 만들지 않고 그 검토를 이어서 보여 준다 */
function ResumedNote({ review, resumed }: { review: DocumentReview | null; resumed: boolean }) {
  if (!resumed || !review || review.status !== 'QUEUED') return null
  return <p className="wv-bd__warning">같은 문서·버전 조합의 검토가 이미 진행 중이라, {dotTime(review.requestedAt)}에 시작한 그 검토를 이어서 보여 줘요. 다른 문서나 버전을 고르면 새 검토로 시작해요.</p>
}

function ReviewProgress({ review, error }: { review: DocumentReview | null; error: string }) {
  const [now, setNow] = useState(() => Date.now())
  const running = !error && (!review || review.status === 'QUEUED')
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [running])
  if (review && review.status !== 'QUEUED') return null
  const sec = review ? Math.max(0, Math.round((now - new Date(review.requestedAt).getTime()) / 1000)) : 0
  const SLOW = 180
  const slow = running && !!review && sec >= SLOW
  // 늦어지면 단계를 더 넘기지 않는다 (실제로 멈췄는데 진행되는 것처럼 보이지 않게, QA F-8)
  const at = error ? -1 : !review ? 0 : slow ? 1 : reviewStages.findIndex((_, i) => i > 0 && sec < (reviewStages[i + 1]?.[2] ?? Infinity))
  return <section className="wv-bd__box wv-bd__progress"><h3>진행 과정 {running && <small className="wv-bd__muted">· {sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`} 지남</small>}</h3>
    {reviewStages.map(([name, desc], i) => <div key={name} className="wv-bd__line is-step">
      <span className={`wv-bd__step${i < at ? ' is-done' : i === at ? ' is-now' : ''}`}>{i < at ? <Check size={12} /> : i + 1}</span>
      <span><strong>{name}</strong><small>{desc}</small></span>
      <Pill tone={i < at ? 'ok' : i === at ? (slow ? 'warn' : 'info') : 'dark'}>{i < at ? '완료' : i === at ? (slow ? '응답 대기' : i === 0 ? '진행 중' : '진행 중(예상)') : '대기'}</Pill></div>)}
    {slow && <p className="wv-bd__warning" role="status">AI 처리가 {Math.floor(sec / 60)}분 넘게 끝나지 않고 있어요. AI 작업 서버가 바쁘거나 멈췄을 수 있어요. 요청은 그대로 남아 있어서 서버가 돌아오면 이어서 처리되고, 끝나면 문서 검토 기록에서 볼 수 있어요. 계속 이러면 담당자에게 알려 주세요.</p>}
    <p className="wv-bd__muted">"요청 접수" 뒤의 단계는 실제 진행이 아니라 걸린 시간으로 짐작한 표시예요. 문서 수에 따라 몇 분 걸릴 수 있고, 화면을 떠나도 검토는 계속돼요.</p>
  </section>
}

function ReviewStatus({ review, error, onRetry }: { review: DocumentReview | null; error: string; onRetry: () => void }) {
  if (error) return <p className="wv-bd__field-error">{error} <button type="button" onClick={onRetry}>다시 시도</button></p>
  if (!review) return <p className="wv-bd__muted">검토를 요청하는 중…</p>
  if (review.status === 'QUEUED') return null
  if (review.status === 'FAILED') return <p className="wv-bd__field-error">검토하지 못했어요. {reviewErrors[review.errorCode || ''] || review.errorCode}{review.retryable && <> <button type="button" onClick={onRetry}>다시 검토</button></>}</p>
  const c = review.coverage
  return <>
    {review.needsReReview && <p className="wv-bd__warning">검토한 뒤 문서에 새 버전이 등록됐어요. 최신 내용으로 다시 검토해 주세요. <button type="button" onClick={onRetry}>다시 검토</button></p>}
    {review.reused && <p className="wv-bd__muted">같은 문서 조합의 이전 검토 결과({dot(review.completedAt || review.requestedAt)})를 보여 줘요. <button type="button" onClick={onRetry}>새로 검토</button></p>}
    {!!review.unchecked?.length && <p className="wv-bd__warning">확인하지 못한 항목 {review.unchecked.length}개가 있어요. 전체 문서를 검증한 결과가 아니에요.</p>}
    {c && <p className="wv-bd__muted">항목 {c.checked ?? 0}/{c.items ?? 0}개 확인{c.failed_documents ? ` · 추출 실패 문서 ${c.failed_documents}개` : ''}</p>}
  </>
}

function DiffView({ doc, data, versions, source, canJudge, onBack }: { doc?: Doc; data: Snapshot; versions: Version[]; source: Source; canJudge: boolean; onBack: () => void }) {
  const { review, setReview, error, start, resumed } = useDocumentReview(source)
  const ids = useMemo(() => versions.map((v) => v.id), [versions])
  useEffect(() => { void start(ids) }, [ids, start])
  // 결과가 정해지면 주소를 그 검토로 바꿔 둔다 — 새로고침해도 같은 결과(또는 진행 상황)가 다시 열린다 (QA G-3)
  useEffect(() => { if (review?.documentReviewId) window.history.replaceState(null, '', hashWithView(`review:${review.documentReviewId}`)) }, [review?.documentReviewId])
  const counts = review?.findings.reduce<Record<string, number>>((a, f) => { const k = f.change || f.type; a[k] = (a[k] || 0) + 1; return a }, {}) || {}
  return <>
    <Back label="돌아가기" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 버전 비교 <span className="wv-bd__light">· {doc?.title}</span><small className="wv-bd__code">{doc?.code}</small></h2>
      <p>같은 문서의 버전 {versions.length}개를 항목 단위로 비교하고, AI가 의미 있는 변경만 요약해요. 번호만 바뀐 항목은 변경으로 보지 않아요.</p></div>
      {!source.live && <Example />}</div>
    <div className="wv-bd__pair">{versions.map((v, i) => <span key={v.id} className="wv-bd__pair-step">{i > 0 && <ArrowRight size={18} />}
      <div className="wv-bd__box is-tight"><small>{i === 0 ? '가장 이전' : i === versions.length - 1 ? '가장 최근' : '중간 버전'}</small><strong>V{v.no}</strong><small>{baselineLabel(v.baselineNos, data, '기준선 미포함')}</small></div></span>)}</div>
    {review?.status === 'COMPLETED' && <div className="wv-bd__bar"><span>비교 결과</span>{Object.entries(counts).map(([k, n]) => <Pill key={k} tone={changeKind[k]?.[1] || findingKind[k as FindingType]?.[1] || 'info'}>{changeKind[k]?.[0] || findingKind[k as FindingType]?.[0]} {n}</Pill>)}{!review.findings.length && <Pill tone="ok">의미 있는 변경 없음</Pill>}</div>}
    <ResumedNote review={review} resumed={resumed} />
    <ReviewProgress review={review} error={error} />
    <ReviewStatus review={review} error={error} onRetry={() => void start(ids, true)} />
    {review?.status === 'COMPLETED' && <ReviewFindings review={review} source={source} canJudge={canJudge}
      onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />}
  </>
}

/** 기준선 구성 비교 — 현재 기준선에서 바뀌거나 빠지는 문서 버전을 근거로 쓴 기존 AI 판정 (BE #127) */
function RelatedJudgments({ source, rows }: { source: Source; rows: CompareRow[] | null }) {
  const changed = useMemo(() => (rows || []).filter((r) => r.a && r.result !== '동일' && r.result !== '추가'), [rows])
  const key = changed.map((r) => r.a!.documentVersionId).join(',')
  const [refs, setRefs] = useState<(DocumentJudgmentRef & { docTitle: string; result: string })[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (rows === null) return
    if (!changed.length) { setRefs([]); return }
    setRefs(null); setError('')
    Promise.all(changed.map((r) => source.review.judgments(r.a!.documentVersionId).then((list) => list.map((j) => ({ ...j, docTitle: r.title, result: r.result })))))
      .then((all) => setRefs(all.flat())).catch((e) => setError(errorMessage(e)))
  }, [key, rows === null, source]) // 바뀐 문서 버전이 같으면 다시 조회하지 않는다 (불러오기 전→후는 다시 본다)
  const byCr = new Map<string, NonNullable<typeof refs>>()
  for (const j of refs || []) byCr.set(j.changeRequestId, [...(byCr.get(j.changeRequestId) || []), j])
  return <section className="wv-bd__box"><h3>관련 AI 판단 확인 <small>현재 기준선에서 바뀌거나 빠지는 문서를 근거로 쓴 기존 AI 판정이에요. 영향 여부는 담당자가 판단합니다.</small></h3>
    {error ? <p className="wv-bd__field-error">{error}</p> : rows === null || refs === null ? <p className="wv-bd__muted">확인하는 중…</p>
      : !changed.length ? <p className="wv-bd__muted">바뀌거나 빠지는 문서가 없어요.</p>
      : !byCr.size ? <p className="wv-bd__muted">바뀌는 문서 {changed.length}개를 근거로 쓴 기존 AI 판정이 없어요.</p>
      : [...byCr.values()].map((list) => <div key={list[0].changeRequestId} className="wv-bd__line is-judgment">
        <span><strong>{list[0].crNumber} · {list[0].changeRequestTitle}</strong>
          {list.map((j) => <small key={j.documentChunkId + j.requestItemId}>{j.itemContent} — {judgmentLabel[j.label || ''] || '판정 없음'} · 근거 {j.docTitle}({j.result}){j.pageNumber ? ` ${j.pageNumber}쪽` : ''}{j.quote ? ` · "${j.quote.slice(0, 60)}"` : ''}</small>)}</span>
        <Pill tone="warn">다시 확인 필요</Pill></div>)}
    {!!byCr.size && <p className="wv-bd__muted">기준선을 바꾸면 백엔드가 재분석 대상 변경 요청을 알려 줘요.</p>}
  </section>
}
const judgmentLabel: Record<string, string> = { in_scope: '범위 안', out_of_scope: '범위 밖', approved_change: '승인된 변경', unclear: '판단 보류' }

/** 문서 검토 기록 — 상단 'AI 작업'에서 연다 */
function ReviewHistory({ source, onOpen, onBack }: { source: Source; onOpen: (id: string) => void; onBack: () => void }) {
  const [list, setList] = useState<DocumentReviewSummary[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { source.review.list().then(setList).catch((e) => setError(errorMessage(e))) }, [source])
  useEffect(() => { load() }, [load])
  const running = !!list?.some((r) => r.status === 'QUEUED')
  useEffect(() => { if (!running) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [running, load])
  const state = (r: DocumentReviewSummary): [string, string] => r.status === 'QUEUED' ? ['진행 중', 'info'] : r.status === 'FAILED' ? ['실패', 'danger'] : r.needsReReview ? ['재검토 필요', 'warn'] : ['완료', 'ok']
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 검토 기록</h2><p>이 프로젝트에서 실행한 문서 버전 비교·AI 다중 문서 검토의 최근 20건이에요. 결과는 담당자가 확인할 후보예요.</p></div>
      {!source.live && <Example />}</div>
    {error ? <p className="wv-bd__field-error">{error}</p> : <table className="wv-bd__table is-flat is-reviews">
      <thead><tr><th>요청 시각</th><th>종류</th><th>대상</th><th>상태</th><th>후보</th><th>완료 시각</th><th aria-label="동작" /></tr></thead>
      <tbody>{list === null ? <tr><td colSpan={7} className="wv-bd__none">불러오는 중…</td></tr> : !list.length ? <tr><td colSpan={7} className="wv-bd__none">아직 실행한 문서 검토가 없어요.</td></tr>
        : list.map((r) => { const [label, tone] = state(r); return <tr key={r.documentReviewId}>
          <td>{dotTime(r.requestedAt)}</td><td>{reviewKind(r) === 'diff' ? '버전 비교' : '다중 검토'}</td><td className="wv-bd__name" title={reviewTitle(r)}>{reviewTitle(r)}</td>
          <td><Pill tone={tone}>{label}</Pill></td><td>{r.status === 'COMPLETED' ? `${r.findingCount}건` : '—'}</td>
          <td>{r.completedAt ? dotTime(r.completedAt) : '—'}</td><td className="wv-bd__actions"><button type="button" onClick={() => onOpen(r.documentReviewId)}>결과 보기</button></td></tr> })}</tbody></table>}
  </>
}

/** 검토 결과 상태 배지. '담당자 확인 필요'는 아직 확인하지 않은 후보가 있을 때만 붙인다 (QA #47) */
function ReviewBadges({ review }: { review: DocumentReview }) {
  if (review.status === 'QUEUED') return <Pill tone="info">진행 중</Pill>
  if (review.status === 'FAILED') return <Pill tone="danger">실패</Pill>
  const pending = review.findings.filter((f) => f.handlingStatus === 'UNREVIEWED').length
  return <>{review.unchecked?.length ? <Pill tone="warn">일부 완료</Pill> : <Pill tone="ok">완료</Pill>}
    {pending > 0 ? <Pill tone="info">담당자 확인 필요 {pending}</Pill> : review.findings.length ? <Pill tone="ok">모두 확인함</Pill> : <Pill tone="dark">후보 없음</Pill>}</>
}

/** 검토 결과 요약 카드 — 완료 직후 화면과 기록에서 다시 연 화면이 같은 모양을 쓴다 */
function ReviewStats({ review }: { review: DocumentReview }) {
  const unchecked = review.unchecked || []
  const failedDocs = new Set(unchecked.filter((u) => !u.key).map((u) => u.document_version_id))
  return <div className="wv-bd__stats">{[['분석 대상 문서', review.targets.length, `합계 ${review.pageCount}쪽`], ['분석 완료', review.targets.length - failedDocs.size, `항목 ${review.coverage?.checked ?? 0}/${review.coverage?.items ?? 0}`],
    ['미확인', unchecked.length, unchecked.length ? '전체 검증 아님' : '없음'], ['검토 필요 후보', review.findings.length, `확인 전 ${review.findings.filter((f) => f.handlingStatus === 'UNREVIEWED').length}`]].map(([t, v, s]) =>
    <div key={String(t)} className="wv-bd__box is-tight"><small>{t}</small><strong className="is-big">{v}</strong><small>{s}</small></div>)}</div>
}

function ReviewDetail({ reviewId, source, canJudge, onBack }: { reviewId: string; source: Source; canJudge: boolean; onBack: () => void }) {
  const { review, setReview, error, start } = useDocumentReview(source)
  const [loadError, setLoadError] = useState('')
  useEffect(() => { source.review.get(reviewId).then(setReview).catch((e) => setLoadError(errorMessage(e))) }, [reviewId, source, setReview])
  return <>
    <Back label="문서 검토 기록" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>문서 검토 결과 {review && <ReviewBadges review={review} />}</h2>
      <p>{review ? `기준일 ${dot(review.asOf)} · ${review.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(' · ')}` : '불러오는 중…'}</p></div>
      {!source.live && <Example />}</div>
    {loadError ? <p className="wv-bd__field-error">{loadError}</p> : <>
      {review?.status === 'COMPLETED' && <ReviewStats review={review} />}
      {review?.status === 'QUEUED' && <ReviewProgress review={review} error={error} />}
      <ReviewStatus review={review} error={error} onRetry={() => review && void start(review.targets.map((t) => t.documentVersionId), true)} />
      {review?.status === 'COMPLETED' && <ReviewFindings review={review} source={source} canJudge={canJudge}
        onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />}
    </>}
  </>
}

/* 기준선 / 구성 비교 */
type CompareRow = { documentId: string; title: string; type: DocumentType; a: BaseDoc | null; b: BaseDoc | null; result: '동일' | '추가' | '제외' | '버전 다름' | '역할 다름' }
function CompareView({ data, source, draft, targetId, setTarget, onBack, onAi, onDetail, onPreview }: {
  data: Snapshot; source: Source; draft: Draft | null; targetId: string | 'draft'; setTarget: (id: string | 'draft') => void
  onBack: () => void; onAi: () => void; onDetail: (id: string) => void; onPreview: (doc: BaseDoc) => void
}) {
  const [target, setTargetDocs] = useState<BaseDoc[] | null>(null)
  const current = data.baseline
  const others = data.baselines.filter((b) => !b.current)
  useEffect(() => {
    if (targetId === 'draft') { setTargetDocs(draft?.items || []); return }
    if (!targetId) { setTargetDocs([]); return }
    setTargetDocs(null); source.baselineDocs(targetId).then(setTargetDocs).catch(() => setTargetDocs([]))
  }, [targetId, draft, source])
  const label = targetId === 'draft' ? `새 기준선 V${(draft?.from || 0) + 1} · 작성 중 · 저장 전` : (() => { const b = data.baselines.find((x) => x.id === targetId); return b ? `${b.current ? '현재' : '과거'} 기준선 V${b.no} · ${dot(b.effective)}부터` : '비교할 기준선 없음' })()
  const rows: CompareRow[] = []
  for (const a of current?.docs || []) { const b = target?.find((x) => x.documentId === a.documentId) || null; rows.push({ documentId: a.documentId, title: a.title, type: a.type, a, b, result: !b ? '제외' : b.versionNo !== a.versionNo ? '버전 다름' : b.role !== a.role ? '역할 다름' : '동일' }) }
  for (const b of target || []) if (!rows.some((r) => r.documentId === b.documentId)) rows.push({ documentId: b.documentId, title: b.title, type: b.type, a: null, b, result: '추가' })
  const count = (r: CompareRow['result']) => rows.filter((x) => x.result === r).length
  const tone: Record<CompareRow['result'], string> = { 동일: 'dark', 추가: 'ok', 제외: 'danger', '버전 다름': 'warn', '역할 다름': 'info' }
  return <>
    <Back label="기준선" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>기준선 구성 비교</h2><p>두 기준선에 포함된 문서와 문서 버전을 비교합니다. 비교는 조회 전용이며 현재 적용 기준선 V{current?.no ?? '-'}은 바뀌지 않습니다.</p></div>
      <button type="button" onClick={onAi}>AI 다중 문서 검토</button><button type="button" onClick={onBack}>비교 종료 · 현재 기준선으로</button></div>
    <div className="wv-bd__pair">
      <div className="wv-bd__box is-tight"><small>기준</small><strong>현재 적용 기준선 V{current?.no ?? '-'} · {dot(current?.effective)}부터 적용</strong></div>
      <ArrowLeftRight size={18} />
      <div className="wv-bd__box is-tight"><small>비교 대상</small><strong>{label}</strong></div>
      <div className="wv-bd__targets"><small>비교 대상</small>
        {draft && <button type="button" className={`wv-bd__fchip${targetId === 'draft' ? ' is-selected' : ''}`} onClick={() => setTarget('draft')}>작성 중 V{draft.from + 1}</button>}
        {others.map((b) => <button type="button" key={b.id} className={`wv-bd__fchip${targetId === b.id ? ' is-selected' : ''}`} onClick={() => setTarget(b.id)}>과거 V{b.no}</button>)}</div>
    </div>
    <div className="wv-bd__bar"><span>비교 결과</span>추가 {count('추가')} · 제외 {count('제외')} · 버전 다름 {count('버전 다름')} · 역할 다름 {count('역할 다름')} · 동일 {count('동일')}{targetId === 'draft' && <small>저장 전 작성 중인 기준선 기준이에요.</small>}</div>
    <table className="wv-bd__table is-archive is-compare">
      <thead><tr><th>문서</th><th>분류</th><th>기준 · 현재 V{current?.no ?? '-'}</th><th>비교 대상</th><th>결과</th><th aria-label="동작" /></tr></thead>
      <tbody>{target === null ? <tr><td colSpan={6} className="wv-bd__none">불러오는 중…</td></tr> : !rows.length ? <tr><td colSpan={6} className="wv-bd__none">비교할 문서가 없어요.</td></tr>
        : rows.map((r) => <tr key={r.documentId}>
          <td className="wv-bd__name">{r.title}<small>{data.docs.find((x) => x.documentId === r.documentId)?.code}</small></td>
          <td>{docLabel(data.docs, r.documentId, r.type).join(' · ')}</td>
          <td>{r.a ? `문서 V${r.a.versionNo}` : <span className="wv-bd__muted">포함 안 됨</span>}</td><td>{r.b ? `문서 V${r.b.versionNo}${r.b.role === 'REFERENCE' ? ' · 참고용' : ''}` : <span className="wv-bd__muted">포함 안 됨</span>}</td>
          <td><Pill tone={tone[r.result]}>{r.result}</Pill></td>
          <td className="wv-bd__actions"><button type="button" onClick={() => onPreview((r.b || r.a)!)}>미리보기</button><button type="button" onClick={() => onDetail(r.documentId)}>상세</button></td>
        </tr>)}</tbody>
    </table>
    <RelatedJudgments source={source} rows={target === null ? null : rows} />
  </>
}

/* AI 다중 문서 검토 — 검토 대상 확인 → 진행 → 결과. AI 기능이 아직 없어 예시 흐름 */
const reviewTypes: [FindingType, string][] = [
  ['CHANGE', '같은 문서 버전 사이의 의미 있는 변경 (추가·삭제·수정·되돌림)'], ['SCOPE_MISMATCH', '문서끼리 포함·제외 범위가 어긋남'],
  ['MISSING', '한 문서에만 있고 짝이 되는 문서에는 없는 항목'], ['VALUE_MISMATCH', '금액·수량·기간·날짜·조건이 다름'],
  ['EFFECT_APPROVAL', '기준일에 아직 효력이 없는 변경·승인을 현재 내용처럼 씀'], ['PRIOR_JUDGMENT_IMPACT', '기존 AI 판단이 근거로 쓴 항목이 바뀜'],
]
/** 나갔다 다시 들어와도 이어 볼 수 있게: 진행 중인 검토와 가장 최근 완료 결과를 알려 준다 */
function RecentReviews({ source, onOpen, documentId }: { source: Source; onOpen: (id: string) => void; documentId?: string }) {
  const [list, setList] = useState<DocumentReviewSummary[]>([])
  const load = useCallback(() => { source.review.list().then(setList).catch(() => setList([])) }, [source])
  useEffect(() => { load() }, [load])
  // 다중 검토 화면이므로 버전 비교 기록은 뺀다
  const multi = list.filter((r) => documentId ? reviewKind(r) === 'diff' && r.targets?.[0]?.documentId === documentId : reviewKind(r) === 'multi')
  const running = multi.filter((r) => r.status === 'QUEUED')
  useEffect(() => { if (!running.length) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [running.length, load])
  const done = multi.find((r) => r.status === 'COMPLETED')
  if (!running.length && !done) return null
  return <div className="wv-bd__recent">
    {running.map((r) => <p key={r.documentReviewId}><Pill tone="info">진행 중</Pill><span>{dotTime(r.requestedAt)}에 시작한 검토({reviewTitle(r)})가 아직 진행 중이에요.</span>
      <button type="button" onClick={() => onOpen(r.documentReviewId)}>진행 상황 보기</button></p>)}
    {done && <p><Pill tone="ok">최근 결과</Pill><span>{dotTime(done.completedAt || done.requestedAt)} 완료 · {reviewTitle(done)} · 후보 {done.findingCount}건</span>
      <button type="button" onClick={() => onOpen(done.documentReviewId)}>결과 보기</button></p>}
  </div>
}

function AiReview({ step, initialBase, data, draft, source, canJudge, setStep, onBack, onOpenReview }: { step: 'confirm' | 'run' | 'result'; initialBase?: string; data: Snapshot; draft: Draft | null; source: Source; canJudge: boolean; setStep: (s: 'confirm' | 'run' | 'result') => void; onBack: () => void; onOpenReview: (id: string) => void }) {
  // 검토 기준: 기준선 구성 비교에서 고른 기준선(현재·작성 중·과거)의 문서 버전으로 검토한다. 기준선에 없는 문서는 보관함 최신 버전
  const past = data.baselines.filter((b) => !b.current)
  const [base, setBase] = useState<string>(() => initialBase === 'draft' && draft ? 'draft' : past.some((b) => b.id === initialBase) ? initialBase! : draft ? 'draft' : 'current')
  const [pastDocs, setPastDocs] = useState<BaseDoc[] | null>(null)
  useEffect(() => {
    if (base === 'current' || base === 'draft') return
    setPastDocs(null); source.baselineDocs(base).then(setPastDocs).catch(() => setPastDocs([]))
  }, [base, source])
  const baseDocs = useMemo(() => base === 'current' ? data.baseline?.docs || [] : base === 'draft' ? draft?.items || [] : pastDocs, [base, data, draft, pastDocs])
  const baseLabel = base === 'current' ? `현재 기준선 V${data.baseline?.no ?? '-'}` : base === 'draft' ? `작성 중 V${(draft?.from || 0) + 1}` : `과거 기준선 V${past.find((b) => b.id === base)?.no ?? '-'}`
  const targets = useMemo(() => data.docs.filter((x) => x.type !== 'IMPACT_WORKBOOK').map((x) => {
    const inBase = baseDocs?.find((b) => b.documentId === x.documentId)
    const versionId = inBase?.documentVersionId || x.latestVersionId
    const ready = inBase ? inBase.processing === 'READY' : x.processing === 'READY'
    return { doc: x, versionId, ready, inBase: !!inBase, note: inBase ? `V${inBase.versionNo} (${baseLabel}${inBase.role === 'REFERENCE' ? ' · 참고용' : ''})` : `V${x.latestNo ?? '-'} (보관함 · 기준선 미포함)` }
  }), [data, baseDocs, baseLabel])
  const defaults = (list: typeof targets) => new Set(list.filter((t) => t.ready && t.inBase).slice(0, 10).map((t) => t.doc.documentId))
  const [included, setIncluded] = useState<Set<string>>(() => defaults(targets))
  // 기준을 바꾸면 그 기준선에 든 문서로 다시 고른다
  const baseKey = `${base}|${baseDocs ? baseDocs.map((b) => b.documentVersionId).join(',') : 'loading'}`
  const lastKey = useRef(baseKey)
  useEffect(() => { if (lastKey.current !== baseKey) { lastKey.current = baseKey; setIncluded(defaults(targets)) } })   // eslint-disable-line react-hooks/exhaustive-deps
  const { review, setReview, error, starting, start, resumed } = useDocumentReview(source)
  const picked = targets.filter((t) => included.has(t.doc.documentId) && t.ready && t.versionId)
  const skipped = targets.filter((t) => included.has(t.doc.documentId) && !t.ready)
  useEffect(() => { if (step === 'run' && review && review.status !== 'QUEUED') setStep('result') }, [step, review, setStep])
  // 결과가 정해지면 주소를 그 검토로 바꿔 둔다 — 새로고침해도 같은 결과(또는 진행 상황)가 다시 열린다 (QA G-3)
  useEffect(() => { if (review?.documentReviewId) window.history.replaceState(null, '', hashWithView(`review:${review.documentReviewId}`)) }, [review?.documentReviewId])
  const begin = async (force = false) => { setStep('run'); await start(picked.map((t) => t.versionId!), force) }
  const toggle = (id: string) => setIncluded((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 10) n.add(id); return n })
  if (step === 'confirm') return <>
    <Back label="기준선 구성 비교" onClick={onBack} />
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 · 검토 대상 확인</h2><p>여러 문서의 변경·불일치·누락·효력 문제 후보를 AI가 찾아요. 결과는 담당자가 확인할 후보이며, 기준선이나 기존 판단을 자동으로 바꾸지 않아요.</p></div>
      {!source.live && <Example />}<button type="button" onClick={onBack}>취소</button>
      <button type="button" className="is-primary" disabled={picked.length < 2 || !canJudge} title={!canJudge ? judgeHint : picked.length < 2 ? '문서를 두 개 이상 골라 주세요.' : undefined} onClick={() => void begin()}>AI 검토 시작</button></div>
    <RecentReviews source={source} onOpen={onOpenReview} />
    <div className="wv-bd__detail">
      <section className="wv-bd__box"><h3>검토 대상 문서 <small>기준: {baseLabel} · 선택 {picked.length}/10</small></h3>
        <div className="wv-bd__targets"><small>검토 기준</small>
          {data.baseline && <button type="button" className={`wv-bd__fchip${base === 'current' ? ' is-selected' : ''}`} onClick={() => setBase('current')}>현재 V{data.baseline.no}</button>}
          {draft && <button type="button" className={`wv-bd__fchip${base === 'draft' ? ' is-selected' : ''}`} onClick={() => setBase('draft')}>작성 중 V{draft.from + 1}</button>}
          {past.map((b) => <button type="button" key={b.id} className={`wv-bd__fchip${base === b.id ? ' is-selected' : ''}`} onClick={() => setBase(b.id)}>과거 V{b.no}</button>)}</div>
        {!baseDocs ? <p className="wv-bd__muted">기준선 문서를 불러오는 중…</p> : !targets.length ? <p className="wv-bd__muted">검토할 문서가 없어요.</p> : targets.map((t) => <div key={t.doc.documentId} className="wv-bd__line">
          <span><strong>{t.doc.title}</strong><small>{t.doc.group} · {t.doc.subtype}</small></span><span>{t.note}{!t.ready && ' · 추출 미완료'}</span>
          <button type="button" disabled={!t.ready} className={included.has(t.doc.documentId) && t.ready ? 'is-picked' : 'is-soft'} onClick={() => toggle(t.doc.documentId)}>
            {!t.ready ? '검토 불가' : included.has(t.doc.documentId) ? <><Check size={12} />포함</> : '제외'}</button></div>)}</section>
      <aside><section className="wv-bd__box"><h3>찾는 문제 종류</h3>{reviewTypes.map(([k, d]) => <div key={k} className="wv-bd__line is-small"><span><strong>{findingKind[k][0]}</strong><small>{d}</small></span><Pill tone={findingKind[k][1]}><Check size={12} />검토</Pill></div>)}
        <ul className="wv-bd__notes"><li>한 번에 문서 10개, 합계 200쪽까지 검토해요.</li><li>추출이 끝나지 않은 문서는 고를 수 없어요.</li><li>AI가 확인하지 못한 항목은 결과에 '미확인'으로 표시돼요.</li><li>AI 결과는 법적·업무적 최종 판정이 아니에요.</li></ul></section></aside>
    </div>
  </>
  if (step === 'run') return <>
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 <Pill tone="info">진행 중</Pill></h2><p>문서 {picked.length}건{review ? ` · ${review.pageCount}쪽` : ''}. 화면을 떠나도 검토는 계속돼요.</p></div>
      <button type="button" onClick={() => setStep('confirm')}>대상 다시 선택</button></div>
    <div className="wv-bd__split">
      <div><ResumedNote review={review} resumed={resumed} /><ReviewProgress review={review} error={error} />
        <ReviewStatus review={review} error={error} onRetry={() => void begin(true)} /></div>
      <section className="wv-bd__box"><h3>문서별 상태</h3>{(review?.targets || picked.map((t) => ({ documentVersionId: t.versionId!, documentTitle: t.doc.title, documentVersionNo: t.doc.latestNo, pageCount: null }))).map((t) =>
        <div key={t.documentVersionId} className="wv-bd__line"><span>{t.documentTitle} V{t.documentVersionNo}</span><span>{t.pageCount != null ? `${t.pageCount}쪽` : ''}</span><Pill tone="info">대조 대기·진행</Pill></div>)}
        {!!skipped.length && <p className="wv-bd__muted">추출 미완료로 제외: {skipped.map((t) => t.doc.title).join(', ')}</p>}
        <p className="wv-bd__muted">진행률(%)은 표시하지 않아요. 문서별 확인 결과는 검토가 끝나면 표시돼요.</p></section>
    </div>
  </>
  return <>
    <div className="wv-bd__detail-head"><div><h2>AI 다중 문서 검토 결과 {review && <ReviewBadges review={review} />}</h2>
      <p>기준일 {review ? dot(review.asOf) : '-'} · 문서 {review?.targets.length ?? 0}건{review?.targets.length ? `: ${review.targets.map((t) => `${t.documentTitle} V${t.documentVersionNo}`).join(', ')}` : ''}{source.live ? '' : ' (예시)'}</p></div>
      <button type="button" onClick={() => setStep('confirm')}>검토 대상 다시 선택</button><button type="button" onClick={onBack}>기준선 구성 비교로</button></div>
    {review && <ReviewStats review={review} />}
    <ReviewStatus review={review} error={error} onRetry={() => void begin(true)} />
    {review?.status === 'COMPLETED' && <>
      {!!review.findings.length && <div className="wv-bd__bar"><span>문제 종류</span>{Object.entries(review.findings.reduce<Record<string, number>>((a, f) => { a[f.type] = (a[f.type] || 0) + 1; return a }, {})).map(([k, n]) =>
        <Pill key={k} tone={findingKind[k as FindingType][1]}>{findingKind[k as FindingType][0]} {n}</Pill>)}</div>}
      <ReviewFindings review={review} source={source} canJudge={canJudge} onChanged={(f) => setReview((r) => r && { ...r, findings: r.findings.map((x) => x.findingId === f.findingId ? f : x) })} />
    </>}
    {starting && <p className="wv-bd__muted">요청 중…</p>}
  </>
}

/* 미리보기 · Panel */
/** 브라우저에서 바로 열리는 형식. 그 외(eml·docx 등)는 내려받기로 연다 */
const PREVIEWABLE = /\.(pdf|png|jpe?g|gif|webp|txt)$/i
export function PreviewModal({ preview, source, onClose }: { preview: NonNullable<Preview>; source: Pick<Source, 'previewUrl'>; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | 'loading' | 'error'>('loading')
  useEffect(() => { source.previewUrl(preview.fileObjectId).then(setUrl).catch(() => setUrl('error')) }, [preview, source])
  return <Modal label={`${preview.title} 미리보기`} onClose={onClose} className="wv-bd-modal is-preview">
    <div className="wv-bd-modal__head"><h2>{preview.title} <small>{preview.label} 미리보기</small></h2><button type="button" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>
    {url === 'loading' ? <p className="wv-bd-modal__label">불러오는 중…</p> : url === 'error' ? <p className="wv-bd__field-error">문서를 불러오지 못했어요. 접근 권한이 없거나 파일을 찾을 수 없어요.</p>
      : url && /\.xlsx$/i.test(preview.filename || '') ? <div className="wv-bd-modal__placeholder"><p>엑셀 파일은 화면에서 미리보기를 지원하지 않아요.</p><a className="wv-bd__retry" href={url} download={preview.filename}>파일 내려받기</a></div>
      : url && preview.filename && !PREVIEWABLE.test(preview.filename) ? <div className="wv-bd-modal__placeholder"><a className="wv-bd__retry" href={url} download={preview.filename}>파일 내려받기</a></div>
      : url ? <iframe title={`${preview.title} 미리보기`} src={url} /> : <p className="wv-bd-modal__placeholder">실제 서비스에서는 이 영역에 해당 버전의 PDF 원문을 표시합니다.</p>}
  </Modal>
}
