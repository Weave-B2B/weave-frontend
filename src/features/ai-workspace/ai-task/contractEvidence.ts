import type { OrchestrationView } from '../api/workflow'

export interface ResolvedContractEvidence {
  id: string
  itemId: string
  documentId: string | null
  documentVersionId: string | null
  documentTitle: string
  /** 화면 표시용 쉬운 문서명 (계약서·기능 명세서 등). 실제 파일명/코드는 documentTitle·documentCode */
  documentLabel: string
  documentCode: string | null
  versionLabel: string
  baselineLabel: string
  pageNumber: number | null
  sectionLabel: string | null
  quote: string
  verified: boolean
}

export function canMemberViewCosts(params: {
  canApprove: boolean
  companyRole: string
  projectRole: string | null
}): boolean {
  if (params.canApprove) return true
  if (params.projectRole === 'PM') return true
  const role = (params.companyRole || '').toUpperCase()
  return role === 'OWNER' || role === 'ADMIN'
}

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  CONTRACT: '계약서',
  SOW: '과업 정의서',
  FUNCTIONAL_SPEC: '기능 명세서',
  QUOTATION: '견적서',
  CHANGE_ORDER: '변경 합의서',
  APPROVAL_EVIDENCE: '승인 근거 자료',
  IMPACT_WORKBOOK: '공수 산정 자료',
  OTHER: '참고 문서',
}

const DOCUMENT_CODE_PREFIX_LABELS: [RegExp, string][] = [
  [/^(CTR|CON)/i, '계약서'],
  [/^SOW/i, '과업 정의서'],
  [/^(FSP|FS|SPEC)/i, '기능 명세서'],
  [/^(QTN|QUO|EST)/i, '견적서'],
  [/^(CHG|CO)/i, '변경 합의서'],
]

/** 파일명·문서 코드 대신 보여줄 쉬운 문서명. 문서 유형 → 코드 접두어 순으로 판단하고, 모르면 '참고 문서' */
export function friendlyDocumentLabel(documentType?: string | null, ...codes: (string | null | undefined)[]): string {
  if (documentType && DOCUMENT_TYPE_LABELS[documentType]) return DOCUMENT_TYPE_LABELS[documentType]
  for (const code of codes) {
    if (!code) continue
    const hit = DOCUMENT_CODE_PREFIX_LABELS.find(([re]) => re.test(code.trim()))
    if (hit) return hit[1]
  }
  return '참고 문서'
}

/** 내부 청크 ID(chunk:uuid)는 화면에 노출하지 않는다 */
function cleanSectionLabel(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v || /^chunk[:\s_-]/i.test(v)) return null
  return v
}

export function resolveContractEvidences(params: {
  itemId: string
  orchestrationItemId?: string | null
  view: OrchestrationView | null
  scopeAnalysis: {
    items?: {
      requestItemId: string
      evidences: {
        itemEvidenceId: string
        quote: string
        locationVerified: boolean | null
        excluded: boolean
        source: {
          documentId: string
          documentTitle: string
          documentVersionId: string
          documentVersionNo: number
          pageNumber: number | null
          paragraphRef: string | null
        } | null
      }[]
    }[]
  } | null
  baseline: {
    baselineVersionNo: number
    documents: {
      documentId: string
      documentTitle: string
      documentCode: string
      documentType?: string
      documentVersionId: string
      documentVersionNo: number
    }[]
  } | null
  documents: {
    documentId: string
    documentTitle: string
    documentCode: string
    documentType?: string
    latestVersion: {
      documentVersionId: string
      documentVersionNo: number
    } | null
  }[]
}): ResolvedContractEvidence[] {
  const baselineLabel = params.baseline ? `기준선 v${params.baseline.baselineVersionNo}.0` : '기준선 미확인'
  const baselineDocs = params.baseline?.documents ?? []
  const allDocs = params.documents ?? []

  const findDocMeta = (rawDocId: string | null | undefined, rawVersionId: string | null | undefined) => {
    const candidates = [rawVersionId, rawDocId].filter((v): v is string => Boolean(v && v.trim()))
    for (const candidate of candidates) {
      const fromBaseline = baselineDocs.find(
        (d) =>
          d.documentVersionId === candidate ||
          d.documentId === candidate ||
          d.documentCode === candidate,
      )
      if (fromBaseline) {
        return {
          documentId: fromBaseline.documentId,
          documentVersionId: fromBaseline.documentVersionId,
          documentTitle: fromBaseline.documentTitle,
          documentType: fromBaseline.documentType ?? null,
          documentCode: fromBaseline.documentCode,
          versionLabel: `v${fromBaseline.documentVersionNo}.0`,
        }
      }
      const fromList = allDocs.find(
        (d) =>
          d.latestVersion?.documentVersionId === candidate ||
          d.documentId === candidate ||
          d.documentCode === candidate,
      )
      if (fromList) {
        return {
          documentId: fromList.documentId,
          documentVersionId: fromList.latestVersion?.documentVersionId ?? null,
          documentTitle: fromList.documentTitle,
          documentType: fromList.documentType ?? null,
          documentCode: fromList.documentCode,
          versionLabel: fromList.latestVersion ? `v${fromList.latestVersion.documentVersionNo}.0` : '버전 미확인',
        }
      }
    }
    return null
  }

  const results: ResolvedContractEvidence[] = []
  const targetOrchId = params.orchestrationItemId || params.itemId
  const orchAssessment = params.view?.latestScopeAnalysis?.assessments?.find((a) => a.item_id === targetOrchId)

  if (orchAssessment?.evidence?.length) {
    orchAssessment.evidence.forEach((ev, index) => {
      const matched = findDocMeta(ev.doc_id, ev.doc_version)
      results.push({
        id: `orch-${targetOrchId}-${index}`,
        itemId: params.itemId,
        documentId: matched?.documentId ?? null,
        documentVersionId: matched?.documentVersionId ?? (ev.doc_version || null),
        documentTitle: matched?.documentTitle ?? (ev.doc_id || '참조 기준 문서'),
        documentLabel: friendlyDocumentLabel(matched?.documentType, matched?.documentCode, matched?.documentTitle, ev.doc_id),
        documentCode: matched?.documentCode ?? null,
        versionLabel: matched?.versionLabel ?? '버전 확인',
        baselineLabel,
        pageNumber: ev.page ?? null,
        sectionLabel: cleanSectionLabel(ev.locator) ?? cleanSectionLabel(ev.section_id),
        quote: ev.quote,
        verified: ev.verified === true,
      })
    })
  }

  if (results.length === 0 && params.scopeAnalysis?.items?.length) {
    const domainItem = params.scopeAnalysis.items.find((item) => item.requestItemId === params.itemId)
    domainItem?.evidences
      .filter((ev) => !ev.excluded)
      .forEach((ev) => {
        const src = ev.source
        const matched = src ? findDocMeta(src.documentId, src.documentVersionId) : null
        results.push({
          id: ev.itemEvidenceId,
          itemId: params.itemId,
          documentId: src?.documentId ?? matched?.documentId ?? null,
          documentVersionId: src?.documentVersionId ?? matched?.documentVersionId ?? null,
          documentTitle: src?.documentTitle ?? matched?.documentTitle ?? '참조 기준 문서',
          documentLabel: friendlyDocumentLabel(matched?.documentType, matched?.documentCode, src?.documentTitle, matched?.documentTitle),
          documentCode: matched?.documentCode ?? null,
          versionLabel: src?.documentVersionNo != null ? `v${src.documentVersionNo}.0` : matched?.versionLabel ?? '버전 미확인',
          baselineLabel,
          pageNumber: src?.pageNumber ?? null,
          sectionLabel: cleanSectionLabel(src?.paragraphRef),
          quote: ev.quote,
          verified: ev.locationVerified === true,
        })
      })
  }

  return results
}
