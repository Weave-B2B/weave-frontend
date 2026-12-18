/* 기준선 AI 추천 — 작성 화면의 표시(사용중·추가·교체…)와 추천 적용·저장 입력을 계산하는 순수 함수 */
import type { BaselineRecommendation, CandidateGroup, RecommendRow } from './api/baselineDocs'
import type { BaselineInput } from './api/documents'
import type { BaseDoc } from './baselineDocsModel'

/** 추천 문서 한 줄의 근거 (문서 ID별) */
/** AI가 표지에서 읽은 것 (문서 정보 패널) */
export type CoverSeen = { sameProject: string | null; agreed: string | null; date: string | null; project: string | null; /** false면 원문이 없거나 읽지 못함 */ read?: boolean | null }
export type AiNote = { reason: string | null; check: string | null; seen?: CoverSeen }
/** 작성 중인 기준선에 붙는 AI 추천 상태 */
export type DraftAi = {
  state: 'loading' | 'done' | 'failed'
  error?: string
  summary?: string | null
  missing?: string[]
  effectiveReason?: string | null
  aiAvailable?: boolean
  masking?: import('../protection/Protection').Report
  notes: Record<string, AiNote>
  /** AI가 추천한 그대로 (↺ 되돌리기 기준) */
  recommended: BaseDoc[]
  /** AI가 보고도 넣지 않은 문서 */
  candidates: Candidate[]
  /** 사람이 직접 넣은 문서 ID */
  manual: string[]
  /** 추천 때 AI가 본 문서 ID (이후 문서함에 새로 생긴 문서를 알아본다) */
  known?: string[]
  /** 지금 AI가 따로 읽고 있는 문서 ID */
  checking?: string[]
}

/** 넣지 않은 후보 — 묶음과 표지의 프로젝트 이름을 함께 둔다 */
export type Candidate = BaseDoc & AiNote & { group: CandidateGroup; project: string | null; label: string | null }

export const loadingAi = (): DraftAi => ({ state: 'loading', notes: {}, recommended: [], candidates: [], manual: [] })

const seenOf = (r: RecommendRow): CoverSeen | undefined => r.sameProject || r.agreed || r.coverEffectiveDate || r.coverProject || r.coverRead != null
  ? { sameProject: r.sameProject ?? null, agreed: r.agreed ?? null, date: r.coverEffectiveDate ?? null, project: r.coverProject ?? null, read: r.coverRead ?? null } : undefined

export const rowToDoc = (r: RecommendRow): BaseDoc => ({
  documentId: r.documentId, documentVersionId: r.documentVersionId, title: r.title, type: r.documentType, versionNo: r.versionNo, role: r.role, processing: r.processingStatus,
})

/** 추천 결과를 작성 화면 상태로 — 포함 문서·적용일·근거 */
export function applyRecommendation(rec: BaselineRecommendation, today: string): { items: BaseDoc[]; effective: string; ai: DraftAi } {
  const items = rec.included.map(rowToDoc)
  const notes: Record<string, AiNote> = {}
  for (const r of [...rec.included, ...rec.excluded]) notes[r.documentId] = { reason: r.reason, check: r.needsCheck ? r.checkReason || '확인이 필요해요.' : null, seen: seenOf(r) }
  return {
    items,
    effective: rec.suggestedEffectiveDate || today,
    ai: {
      state: 'done', summary: rec.summary, missing: rec.missing, effectiveReason: rec.effectiveDateReason, aiAvailable: rec.aiAvailable, masking: rec.masking, notes, recommended: items,
      candidates: rec.candidates.map((r) => ({ ...rowToDoc(r), reason: r.reason, check: r.needsCheck ? r.checkReason || '확인이 필요해요.' : null, seen: seenOf(r),
        group: r.candidateGroup || (r.needsCheck ? 'CHECK' : 'REFERENCE'), project: r.coverProject?.trim() || null, label: r.subtypeLabel })), manual: [],
      known: [...rec.included, ...rec.excluded, ...rec.candidates].map((r) => r.documentId),
    },
  }
}

export type Mark = { kind: 'keep' | 'replace' | 'role' | 'add'; label: string; /** 배지에 넣을 짧은 표시 */ base: string; /** 사람이 바꿨으면 '직접'·'직접 수정' */ who: string; manual: boolean; edited: boolean }

/** 지금 기준선과 비교한 표시. 사람이 바꾼 줄은 '직접'을 붙인다 */
export function markOf(item: BaseDoc, current: BaseDoc[], ai?: DraftAi): Mark {
  const cur = current.find((c) => c.documentId === item.documentId)
  const manual = !!ai?.manual.includes(item.documentId)
  const rec = ai?.state === 'done' ? ai.recommended.find((r) => r.documentId === item.documentId) : undefined
  const edited = !!rec && !manual && (rec.documentVersionId !== item.documentVersionId || rec.role !== item.role)
  const roleToo = !!cur && cur.documentVersionId !== item.documentVersionId && cur.role !== item.role
  const who = [roleToo && '역할도 변경', manual ? '직접' : edited ? '직접 수정' : ''].filter(Boolean).join(' · ')
  const kind: Mark['kind'] = !cur ? 'add' : cur.documentVersionId !== item.documentVersionId ? 'replace' : cur.role !== item.role ? 'role' : 'keep'
  const base = kind === 'add' ? '추가' : kind === 'replace' ? `교체 V${cur!.versionNo}→V${item.versionNo}` : kind === 'role' ? '역할 변경' : '사용중'
  const label = !who ? base : kind === 'add' ? `추가·${who}` : `${base} · ${who}`
  return { kind, label, base, who, manual, edited }
}

/** 지금 기준선에서 빠지는 문서 */
export const excludedOf = (items: BaseDoc[], current: BaseDoc[]) => current.filter((c) => !items.some((x) => x.documentId === c.documentId))

/** 지금 기준선과 같은지 (같으면 새 기준선을 만들지 않는다) */
export const sameAsCurrent = (items: BaseDoc[], current: BaseDoc[]) =>
  items.length === current.length && items.every((x) => current.some((c) => c.documentVersionId === x.documentVersionId && c.role === x.role))

export function countMarks(items: BaseDoc[], current: BaseDoc[]) {
  const counts = { add: 0, replace: 0, keep: 0, role: 0, exclude: excludedOf(items, current).length }
  for (const x of items) counts[markOf(x, current).kind] += 1
  return counts
}

/** 저장 입력 — 문서마다 넣은 이유를 함께 보낸다 */
export function saveInputs(items: BaseDoc[], current: BaseDoc[], ai?: DraftAi, memos: Record<string, string> = {}): BaselineInput[] {
  return items.map((x) => {
    const m = markOf(x, current, ai)
    const note = ai?.notes[x.documentId]?.reason || ai?.candidates.find((c) => c.documentId === x.documentId)?.reason || null
    const memo = memos[x.documentId]?.trim()
    const human = m.manual ? '사람이 직접 넣음' : m.edited || (!ai && m.kind !== 'keep') ? '사람이 직접 수정' : ''
    const reason = human ? [human, memo && `메모: ${memo}`, note && `AI 의견: ${note}`].filter(Boolean).join(' · ') : [note, memo && `메모: ${memo}`].filter(Boolean).join(' · ') || null
    return { documentVersionId: x.documentVersionId, judgmentRole: x.role, selectionReason: reason ? reason.slice(0, 500) : null }
  })
}

/** 변경 이유 — AI 요약이 있으면 그것, 없으면 표시 개수로 */
export function changeReasonOf(items: BaseDoc[], current: BaseDoc[], ai?: DraftAi): string {
  const c = countMarks(items, current)
  const parts = [c.add && `추가 ${c.add}`, c.replace && `교체 ${c.replace}`, c.role && `역할 변경 ${c.role}`, c.exclude && `제외 ${c.exclude}`].filter(Boolean).join(' · ')
  const edited = ai?.state === 'done' && items.some((x) => { const m = markOf(x, current, ai); return m.manual || m.edited })
  const head = ai?.state === 'done' && ai.summary ? ai.summary : ''
  return [head, parts, edited ? '사람이 일부 수정' : ''].filter(Boolean).join(' / ').slice(0, 500)
}

/** 넣지 않은 후보 묶음 — 사람이 볼 것(확인 필요)을 위에 펼치고, 다른 프로젝트는 표지의 프로젝트 이름별로 다시 묶는다 */
export const CANDIDATE_GROUPS: { key: CandidateGroup; label: string; hint: string; open: boolean }[] = [
  { key: 'CHECK', label: '확인 필요', hint: '같은 프로젝트·합의 여부를 사람이 봐 주세요', open: true },
  { key: 'WAITING', label: 'AI가 읽는 중', hint: '읽기가 끝나면 다시 추천해 주세요', open: true },
  { key: 'NOT_AGREED', label: '합의 전·초안', hint: '합의되면 넣을 문서예요', open: false },
  { key: 'REFERENCE', label: '참고 자료', hint: '필요할 때만 넣어요', open: false },
  { key: 'OTHER_PROJECT', label: '다른 프로젝트', hint: '표지의 프로젝트 이름이 달라요', open: false },
]
export type CandidateSection = { key: CandidateGroup; label: string; hint: string; open: boolean; items: Candidate[]; projects: { name: string; items: Candidate[] }[] }

export function groupCandidates(cands: Candidate[]): CandidateSection[] {
  return CANDIDATE_GROUPS.map((g) => {
    const items = cands.filter((c) => (c.group || 'CHECK') === g.key).sort((a, b) => a.title.localeCompare(b.title, 'ko'))
    const byName = new Map<string, Candidate[]>()
    if (g.key === 'OTHER_PROJECT') for (const c of items) { const name = shortProject(c.project); byName.set(name, [...(byName.get(name) || []), c]) }
    const projects = [...byName].map(([name, list]) => ({ name, items: list })).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name, 'ko'))
    return { ...g, items, projects }
  }).filter((s) => s.items.length)
}

/** 표지의 프로젝트 이름을 묶음용으로 줄인다 — 'TripBranch 여행 추천 서비스'와 'TripBranch'를 같은 묶음으로 */
export const shortProject = (name: string | null) => (name || '').trim().split(/[\s(·,]+/)[0] || '이름 없음'

const SAME: Record<string, string> = { yes: '이 프로젝트와 같아요', no: '다른 프로젝트예요', unclear: '표지에서 확인하지 못했어요' }
const AGREED: Record<string, string> = { agreed: '서명·승인 표시가 있어요', not_agreed: '합의 전·초안으로 보여요', unclear: '서명·승인 표시를 찾지 못했어요', not_applicable: '합의 대상 문서가 아니에요' }
/** 패널에 보여 줄 'AI가 표지에서 읽은 것' 줄 */
export function coverLines(seen?: CoverSeen): [string, string][] {
  if (!seen) return []
  return ([
    ['프로젝트', [seen.project, seen.sameProject && SAME[seen.sameProject]].filter(Boolean).join(' · ')],
    ['합의 여부', seen.agreed ? AGREED[seen.agreed] || seen.agreed : ''],
    ['효력일', seen.date || ''],
  ] as [string, string][]).filter(([, v]) => v)
}

/** 추천 뒤에 문서함에 새로 생긴 문서 — AI가 다 읽었고, 아직 넣지도 보지도 않은 것 */
export function newSinceRecommend(docs: { documentId: string; type: string; processing: string | null; latestVersionId: string | null }[], items: BaseDoc[], ai?: DraftAi): string[] {
  if (ai?.state !== 'done' || !ai.known) return []
  return docs.filter((d) => d.type !== 'IMPACT_WORKBOOK' && d.processing === 'READY' && d.latestVersionId
    && !ai.known!.includes(d.documentId) && !items.some((x) => x.documentId === d.documentId) && !ai.checking?.includes(d.documentId)).map((d) => d.documentId)
}

/**
 * 문서 몇 개만 AI가 읽은 결과를 붙인다.
 * - check: 사람이 직접 넣은 문서 — 넣은 것은 그대로 두고 근거·확인 필요만 붙인다
 * - recommend: 새로 생긴 문서 — AI 추천대로 넣거나 후보로 둔다 (사람이 고친 다른 줄은 건드리지 않는다)
 */
export function mergeScoped(draft: { items: BaseDoc[]; ai?: DraftAi }, rec: BaselineRecommendation, ids: string[], mode: 'check' | 'recommend'): { items: BaseDoc[]; ai: DraftAi } {
  const base: DraftAi = draft.ai || { ...loadingAi(), state: 'done' }
  const notes = { ...base.notes }
  let items = draft.items
  let recommended = base.recommended
  let candidates = base.candidates.filter((c) => !ids.includes(c.documentId))
  const fresh = applyRecommendation(rec, '').ai
  for (const id of ids) {
    const inc = rec.included.find((r) => r.documentId === id)
    const cand = fresh.candidates.find((c) => c.documentId === id)
    if (mode === 'check') {
      if (inc) notes[id] = { ...fresh.notes[id], check: fresh.notes[id]?.check ?? null }
      else if (cand) notes[id] = { reason: cand.reason, seen: cand.seen, check: cand.check || `AI는 넣지 않길 추천해요${cand.reason ? `: ${cand.reason}` : ''}` }
      else notes[id] = { reason: null, check: 'AI가 이 문서를 읽지 못했어요' }
    } else if (inc && !items.some((x) => x.documentId === id)) {
      const doc = rowToDoc(inc)
      items = [...items, doc]
      recommended = [...recommended.filter((r) => r.documentId !== id), doc]
      notes[id] = fresh.notes[id]
    } else if (cand) {
      candidates = [...candidates, cand]
    }
  }
  return {
    items,
    ai: { ...base, notes, recommended, candidates, known: [...new Set([...(base.known || []), ...ids])], checking: (base.checking || []).filter((id) => !ids.includes(id)) },
  }
}
