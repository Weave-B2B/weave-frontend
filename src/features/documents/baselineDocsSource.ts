import { DRAFT_MARK } from './autoRegisterLogic'
import { deleteDocument, checkDuplicateFile, listTrash, restoreDocument, purgeDocument, getCurrentBaseline, listDocuments, removeBaselineDocument, uploadFile, type ApprovalStatus, type DocumentType, type JudgmentRole } from './api/documents'
import { deleteBaseline, listBaselineTrash, restoreBaseline, purgeBaseline, addConfirmedBaselineDocuments, addDocumentVersion, changeConfirmedBaselineRole, createConfirmedBaseline, createDocumentWithSubtype, getBaseline, getPreviewUrl, listBaselines, listDocumentVersions, getDocumentReview, handleReviewFinding, getProcessingStatus, listDocumentReviews, listVersionAiJudgments, retryProcessing, stopProcessing, listVersionChunks, requestDocumentReview, judgeRegistration, splitDocumentVersion, moveDocumentVersion, editDocument, markVersionSeen, recommendBaseline, getReanalysisTargets, type DocumentReview, type DocumentSummaryExtra, type RegistrationJudgment, type ReviewFinding } from './api/baselineDocs'
import { errorMessage } from '../../shared/api/client'
import { type BaseDoc, type Baseline, type Doc, failedNote, type Group, groupOf, guessCategory, type RegisterResult, shownTitle, type Source, subtypeInfo, typeName, type Version, workbookRegistered } from './baselineDocsModel'
import { today } from '../../shared/lib/format'

export function liveSource(projectId: string): Source {
  let current: Baseline | null = null
  const toBase = (d: { documentId: string; documentVersionId: string; documentTitle: string; documentType: DocumentType; documentVersionNo: number; judgmentRole: JudgmentRole; processingStatus: string }): BaseDoc =>
    ({ documentId: d.documentId, documentVersionId: d.documentVersionId, title: d.documentTitle, type: d.documentType, versionNo: d.documentVersionNo, role: d.judgmentRole, processing: d.processingStatus })
  return {
    live: true,
    load: async () => {
      const [cur, docs, history] = await Promise.all([getCurrentBaseline(projectId), listDocuments(projectId), listBaselines(projectId).catch(() => [])])
      const b = cur.currentBaseline
      current = b ? {
        id: b.baselineId, no: b.baselineVersionNo, effective: b.baselineEffectiveDate, docs: b.documents.map(toBase),
        totalCount: b.totalDocumentCount, searchableCount: b.searchableDocumentCount, failedCount: b.failedDocumentCount,
      } : null
      return {
        baseline: current,
        docs: docs.map((raw) => { const d = raw as typeof raw & DocumentSummaryExtra; const info = subtypeInfo(d.documentSubtype)
          return { documentId: d.documentId, code: d.documentCode, title: shownTitle(d.documentTitle, d.latestVersion?.originalFilename), type: d.documentType, latestVersionId: d.latestVersion?.documentVersionId || null,
            latestNo: d.latestVersion?.documentVersionNo ?? null, approval: d.latestVersion?.documentApprovalStatus || null, processing: d.latestVersion?.processingStatus || null,
            createdAt: d.createdAt, inBaseline: d.includedInCurrentBaseline, group: info?.[0] || groupOf(d.documentType), subtype: info?.[1] || d.subtypeLabel || typeName[d.documentType],
            versionCount: d.versionCount ?? d.latestVersion?.documentVersionNo ?? 0, createdByName: d.createdByName || null,
            sameFiles: d.sameFileDocuments, badge: d.badge ?? null } }),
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
    autoRegister: async (file, workbook, onStage) => {
      onStage('uploading')
      const fileObjectId = await uploadFile(projectId, file, workbook ? 'IMPACT_WORKBOOK' : 'CONTRACT_DOCUMENT')
      onStage('judging')
      const judgment = await judgeRegistration(projectId, fileObjectId)
      if (judgment.link === 'SAME_AS_EXISTING' && judgment.linkDocumentId) {
        return { stage: 'skipped', judgment, documentId: judgment.linkDocumentId, title: judgment.linkDocumentTitle ?? judgment.documentTitle,
          message: '보관함에 같은 문서·같은 버전이 있어 등록하지 않았어요.' }
      }
      onStage('registering')
      const values = { fileObjectId, documentApprovalStatus: (workbook ? 'APPROVED' : 'DRAFT') as ApprovalStatus,
        documentEffectiveDate: judgment.documentEffectiveDate, versionNote: autoNote(file.name, judgment) }
      const created = judgment.link === 'NEW_VERSION' && judgment.linkDocumentId
        ? await addDocumentVersion(projectId, judgment.linkDocumentId, values)
        : await createDocumentWithSubtype(projectId, { ...values, documentTitle: judgment.documentTitle, documentType: judgment.documentType, documentSubtype: judgment.documentSubtype })
      return { stage: 'done', judgment, documentId: judgment.link === 'NEW_VERSION' && judgment.linkDocumentId ? judgment.linkDocumentId : created.documentId,
        documentVersionId: created.documentVersionId, versionNo: created.documentVersionNo, title: judgment.documentTitle, subtype: judgment.documentSubtype,
        review: judgment.needsReview, message: created.processingStatus === 'FAILED' ? failedNote : undefined }
    },
    fixRegistration: async (result, edit) => {
      const documentId = result.documentId!, versionId = result.documentVersionId!
      const attached = (result.versionNo ?? 1) > 1
      if (edit.link === 'version' && edit.targetDocumentId && edit.targetDocumentId !== documentId) {
        const moved = await moveDocumentVersion(projectId, documentId, versionId, edit.targetDocumentId)
        return { ...result, documentId: moved.documentId, versionNo: moved.documentVersionNo, review: false }
      }
      if (edit.link === 'new' && attached) {
        const split = await splitDocumentVersion(projectId, documentId, versionId, { documentTitle: edit.title, documentSubtype: edit.subtype })
        return { ...result, documentId: split.documentId, versionNo: split.documentVersionNo, title: edit.title, subtype: edit.subtype, review: false }
      }
      if (edit.title !== result.title || edit.subtype !== result.subtype) await editDocument(projectId, documentId, { documentTitle: edit.title, documentSubtype: edit.subtype })
      return { ...result, title: edit.title, subtype: edit.subtype, review: false }
    },
    markSeen: (documentId, versionId) => markVersionSeen(projectId, documentId, versionId),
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
    saveDraft: async (items, effective, reason, expectedBaseId) => { await createConfirmedBaseline(projectId, items.map((i) => ({ documentVersionId: i.documentVersionId, judgmentRole: i.role, selectionReason: i.selectionReason ?? null })), effective || null, reason, expectedBaseId) },
    recommend: (ids) => recommendBaseline(projectId, ids),
    reanalysisCount: async (baselineId) => (await getReanalysisTargets(projectId, baselineId)).reanalysisTargetCount,
    processing: (documentId, versionId) => getProcessingStatus(projectId, documentId, versionId),
    retryIndex: async (documentId, versionId) => { await retryProcessing(projectId, documentId, versionId) },
    stopIndex: async (documentId, versionId) => { await stopProcessing(projectId, documentId, versionId) },
    review: {
      request: (ids, force) => requestDocumentReview(projectId, ids, null, force),
      get: (id) => getDocumentReview(projectId, id),
      handle: (id, findingId, status) => handleReviewFinding(projectId, id, findingId, status, null),
      chunks: async (documentId, versionId) => new Map((await listVersionChunks(projectId, documentId, versionId)).map((c) => [c.documentChunkId, { page: c.pageNumber, text: c.chunkText, heading: c.heading, masking: c.masking }])),
      list: () => listDocumentReviews(projectId),
      judgments: async (versionId) => (await listVersionAiJudgments(projectId, versionId)).judgments,
    },
  }
}

/** 로그인 전 미리보기 — Figma 예시(모노마켓) 데이터를 메모리에서만 바꾼다 */
export function demoSource(): Source {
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
    // 미리보기: AI 대신 파일 이름 규칙으로 흉내 낸다. 규칙에 안 맞으면 확인 필요로 둔다
    autoRegister: async (file, workbook, onStage) => {
      onStage('judging'); await wait()
      const guess = workbook ? { label: '일정·공수 자료', type: 'IMPACT_WORKBOOK' as DocumentType, subtype: 'IMPACT_WORKBOOK' as const } : guessCategory(file.name)
      const title = file.name.replace(/\.(pdf|xlsx)$/i, '')
      const subtype = guess?.subtype ?? 'UNCLASSIFIED'
      const n = 20 + docs.length
      docs = [{ ...d(n, title, guess?.type ?? 'OTHER', 1, workbook ? 'STORED' : 'PENDING', workbook ? 'APPROVED' : 'DRAFT', today(), subtypeInfo(subtype) || undefined), badge: 'NEW' }, ...docs]
      return { stage: 'done', documentId: docs[0].documentId, documentVersionId: docs[0].latestVersionId ?? undefined, versionNo: 1, title, subtype, review: !guess,
        message: '미리보기에서는 파일 이름으로만 판단해요.' }
    },
    fixRegistration: async (result, edit) => {
      await wait()
      docs = docs.map((x) => x.documentId === result.documentId ? { ...x, title: edit.title, ...(subtypeInfo(edit.subtype) ? { group: subtypeInfo(edit.subtype)![0], subtype: subtypeInfo(edit.subtype)![1] } : {}) } : x)
      return { ...result, title: edit.title, subtype: edit.subtype, review: false }
    },
    markSeen: async (documentId) => { docs = docs.map((x) => x.documentId === documentId ? { ...x, badge: null } : x) },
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
    recommend: async () => {
      await wait()
      const row = (b: BaseDoc, mark: 'KEEP' | 'ADD', reason: string) => ({ mark, documentId: b.documentId, documentVersionId: b.documentVersionId, versionNo: b.versionNo, fromVersionNo: null, title: b.title, documentCode: null,
        documentType: b.type, documentSubtype: null, subtypeLabel: null, subtypeGroup: null, role: b.role, processingStatus: b.processing, reason, needsCheck: false, checkReason: null })
      return { baseBaselineId: history[0]?.id ?? null, baseBaselineNo: history[0]?.no ?? null, included: history[0].docs.map((b) => row(b, 'KEEP', '[예시] 지금 기준선 문서예요.')), excluded: [], candidates: [],
        missing: [], summary: '[예시] 미리보기에서는 지금 기준선을 그대로 추천해요.', suggestedEffectiveDate: today(), effectiveDateReason: '[예시] 오늘', unchanged: true, aiAvailable: false }
    },
    reanalysisCount: async () => 0,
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

/** 자동 등록 버전 메모 — AI 판단 근거와 원본 파일 이름을 버전 기록에 남긴다 (설계 6.3·5장) */
export function autoNote(filename: string, j: RegistrationJudgment): string {
  const parts = [j.status === 'FAILED' ? 'AI 판단 실패: 직접 확인 필요' : `AI 판단: ${j.reason ?? `${j.subtypeLabel}로 분류`}`]
  if (j.versionLabel) parts.push(`표지 버전 ${j.versionLabel}`)
  if (j.draftOrUnapproved) parts.push(`${DRAFT_MARK}${j.draftEvidence ? ` (${j.draftEvidence})` : ''}`)
  parts.push(`올린 파일: ${filename}`)
  return parts.join(' · ').slice(0, 1000)
}
