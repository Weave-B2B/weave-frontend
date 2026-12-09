import { useState } from 'react'
import { Calculator, CheckCircle2, ChevronDown, ChevronUp, FileText, Sparkles } from 'lucide-react'
import type { ChatCitationDto } from '../api/chat'
import type { BaselineDetail } from '../../documents/api/documents'
import { friendlyDocumentLabel, type ResolvedContractEvidence } from './contractEvidence'
import { citationToResolvedEvidence } from './useRequestChat'

function formatDocMeta(cit: ChatCitationDto, rawTitle: string | null, friendlyTitle: string): string {
  const parts: string[] = []
  if (rawTitle && rawTitle !== friendlyTitle) parts.push(rawTitle)
  if (cit.documentVersionNo != null) parts.push(`v${cit.documentVersionNo}.0`)
  if (cit.sectionId) parts.push(cit.sectionId)
  if (cit.pageNumber != null) parts.push(`${cit.pageNumber}쪽`)
  return parts.join(' · ')
}

function DocumentEvidenceCard({
  citation,
  baseline,
  messageBaselineId,
  defaultExpanded,
  onOpenEvidenceOverlay,
}: {
  citation: ChatCitationDto
  baseline: BaselineDetail | null
  messageBaselineId?: string | null
  defaultExpanded: boolean
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const rawTitle = citation.documentTitle || citation.label || null
  const matchedDoc = baseline?.documents?.find(
    (d) =>
      (citation.documentId && d.documentId === citation.documentId) ||
      (citation.documentVersionId && d.documentVersionId === citation.documentVersionId),
  )
  const friendlyTitle = friendlyDocumentLabel(
    matchedDoc?.documentType,
    matchedDoc?.documentCode,
    citation.documentTitle,
    citation.label,
  )
  const meta = formatDocMeta(citation, rawTitle, friendlyTitle)
  const hasDetail = Boolean(citation.quote || (citation.verified && citation.explanation))

  return (
    <div className={`wv-aitask-chat__doc-card${expanded ? ' is-expanded' : ''}`}>
      <div className="wv-aitask-chat__doc-card-head">
        <button
          type="button"
          className="wv-aitask-chat__doc-card-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          <FileText size={15} aria-hidden="true" />
          <span className="wv-aitask-chat__doc-card-title">
            <strong>{friendlyTitle}</strong>
            {meta && <small>{meta}</small>}
          </span>
          {citation.verified && (
            <span className="wv-aitask-chat__verified-badge">✓ 원문 인용 검증 완료</span>
          )}
          {hasDetail && (expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />)}
        </button>
      </div>

      {expanded && (
        <div className="wv-aitask-chat__doc-card-body">
          {citation.quote && (
            <div className="wv-aitask-chat__doc-quote-box">
              <span className="wv-aitask-chat__doc-label">계약서 원문</span>
              <blockquote>{citation.quote}</blockquote>
            </div>
          )}

          {citation.verified && citation.explanation && (
            <div className="wv-aitask-chat__doc-explain-box">
              <span className="wv-aitask-chat__doc-label">💡 쉽게 풀어보면</span>
              <p>{citation.explanation}</p>
            </div>
          )}

          <div className="wv-aitask-chat__doc-card-actions">
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() =>
                onOpenEvidenceOverlay(citationToResolvedEvidence(citation, baseline, messageBaselineId))
              }
            >
              원본 문서 보기
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function contextIcon(sourceType: string) {
  if (sourceType === 'JUDGMENT') return <CheckCircle2 size={13} aria-hidden="true" />
  if (sourceType === 'ESTIMATE') return <Calculator size={13} aria-hidden="true" />
  return <Sparkles size={13} aria-hidden="true" />
}

export function ChatCitationsSection({
  messageId,
  citations,
  baseline,
  messageBaselineId,
  onOpenEvidenceOverlay,
}: {
  messageId: string
  citations: ChatCitationDto[]
  baseline: BaselineDetail | null
  messageBaselineId?: string | null
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
}) {
  if (!citations || citations.length === 0) return null

  const docCitations = citations.filter((c) => c.sourceType === 'DOCUMENT' && (c.documentId || c.documentTitle))
  const ctxCitations = citations.filter((c) => !(c.sourceType === 'DOCUMENT' && (c.documentId || c.documentTitle)))

  return (
    <div className="wv-aitask-chat__citations-wrap" aria-label="답변 근거 및 출처">
      {docCitations.length > 0 && (
        <div className="wv-aitask-chat__doc-cards">
          {docCitations.map((cit, idx) => (
            <DocumentEvidenceCard
              key={`${messageId}-doc-${idx}`}
              citation={cit}
              baseline={baseline}
              messageBaselineId={messageBaselineId}
              defaultExpanded={idx === 0}
              onOpenEvidenceOverlay={onOpenEvidenceOverlay}
            />
          ))}
        </div>
      )}

      {ctxCitations.length > 0 && (
        <div className="wv-aitask-chat__citations">
          {ctxCitations.map((cit, idx) => (
            <span key={`${messageId}-ctx-${idx}`} className="wv-aitask-chat__citation-tag">
              {contextIcon(cit.sourceType)}
              <span>{cit.label || cit.sourceType}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
