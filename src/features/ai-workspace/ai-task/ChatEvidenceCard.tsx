import { useState } from 'react'
import { Calculator, CheckCircle2, ChevronDown, ChevronUp, ExternalLink, FileText, GitCommitHorizontal, GitPullRequest, LocateFixed, Sparkles } from 'lucide-react'
import type { ChatCitationDto } from '../api/chat'
import type { BaselineDetail } from '../../documents/api/documents'
import { AiStatusBadge } from './aiTaskStatus'
import { friendlyDocumentLabel, type ResolvedContractEvidence } from './contractEvidence'
import { citationToResolvedEvidence } from './useRequestChat'

export type ContextCitationTarget = 'analysis' | 'judgment' | 'estimate'

export interface ContextCitationSelection {
  target: ContextCitationTarget
  typeLabel: string
  itemLabel: string | null
  description: string
  referenceId: string | null
}

const CONTEXT_CITATION_META: Record<
  string,
  { target: ContextCitationTarget; typeLabel: string; description: string }
> = {
  ANALYSIS: {
    target: 'analysis',
    typeLabel: 'AI 분석 내용',
    description: '요청 항목별 AI 범위 분석 결과를 참고해 답변했어요.',
  },
  JUDGMENT: {
    target: 'judgment',
    typeLabel: '담당자 범위 판단',
    description: '담당자(PM)가 기록한 범위 판단 결과를 참고해 답변했어요.',
  },
  ESTIMATE: {
    target: 'estimate',
    typeLabel: '공수·견적 산정표',
    description: '산정된 공수·납기·금액 결과를 참고해 답변했어요.',
  },
}

export function resolveContextCitationMeta(cit: ChatCitationDto): ContextCitationSelection {
  const key = (cit.sourceType || '').toUpperCase()
  const meta = CONTEXT_CITATION_META[key] ?? {
    target: 'analysis' as const,
    typeLabel: '요청 참고 자료',
    description: '현재 변경 요청에 등록된 분석·판단 자료를 참고해 답변했어요.',
  }
  const rawLabel = cit.label?.trim() || null
  const itemLabel = rawLabel && rawLabel.toUpperCase() !== key ? rawLabel : null
  return {
    target: meta.target,
    typeLabel: meta.typeLabel,
    itemLabel,
    description: meta.description,
    referenceId: cit.referenceId || null,
  }
}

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
              <span className="wv-aitask-chat__doc-label">💡 쉽게 풀어보면 (AI 해석)</span>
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

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') ? trimmed : null
}

function JiraEvidenceCard({ citation }: { citation: ChatCitationDto }) {
  const [expanded, setExpanded] = useState(false)
  const key = citation.referenceId || 'JIRA'
  const title = citation.label || key
  const externalUrl = safeExternalUrl(citation.url)

  return (
    <div className="wv-aitask-chat__doc-card is-jira">
      <div className="wv-aitask-chat__doc-card-head">
        <button
          type="button"
          className="wv-aitask-chat__doc-card-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          <GitPullRequest size={15} aria-hidden="true" />
          <span className="wv-aitask-chat__doc-card-title">
            <strong>{title}</strong>
            <small>
              {[citation.issueType, citation.assignee || '미배정', citation.updatedAt?.slice(0, 10)]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </span>
          {citation.status && <AiStatusBadge label={citation.status} variant="info" />}
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {expanded && (
        <div className="wv-aitask-chat__doc-card-body">
          <div className="wv-aitask-chat__doc-explain-box">
            <span className="wv-aitask-chat__doc-label">Jira 작업 진행 자료 (계약 확정 근거 아님)</span>
            <p>
              이슈 키: <strong>{key}</strong> · 담당자: {citation.assignee || '미배정'} · 상태: {citation.status || '-'}
            </p>
          </div>
          {externalUrl && (
            <div className="wv-aitask-chat__doc-card-actions">
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="wv-aitask__btn is-secondary"
              >
                <span>Jira 원본 열기</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function githubStateVariant(status: string | null | undefined): 'success' | 'info' | 'warning' | 'neutral' {
  const s = (status || '').toLowerCase()
  if (s === 'merged') return 'success'
  if (s === 'open') return 'info'
  if (s === 'draft') return 'warning'
  return 'neutral'
}

function GithubEvidenceCard({ citation }: { citation: ChatCitationDto }) {
  const [expanded, setExpanded] = useState(false)
  const ref = citation.referenceId || 'GitHub'
  const title = citation.label || ref
  const externalUrl = safeExternalUrl(citation.url)
  const isCommit = citation.sourceType === 'GITHUB_COMMIT'
  const isReview = citation.sourceType === 'GITHUB_REVIEW'
  const kindLabel = isCommit ? 'Commit' : isReview ? 'Review' : 'Pull Request'
  const repoName = citation.repo || (ref.includes('#') ? ref.split('#')[0] : ref.includes('@') ? ref.split('@')[0] : '')

  return (
    <div className="wv-aitask-chat__doc-card is-github">
      <div className="wv-aitask-chat__doc-card-head">
        <button
          type="button"
          className="wv-aitask-chat__doc-card-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          {isCommit ? <GitCommitHorizontal size={15} aria-hidden="true" /> : <GitPullRequest size={15} aria-hidden="true" />}
          <span className="wv-aitask-chat__doc-card-title">
            <strong>{title}</strong>
            <small>
              {[
                kindLabel,
                repoName,
                citation.assignee,
                citation.mergedAt ? `병합 ${citation.mergedAt.slice(0, 10)}` : citation.updatedAt?.slice(0, 10),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </span>
          {citation.status && <AiStatusBadge label={citation.status} variant={githubStateVariant(citation.status)} />}
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {expanded && (
        <div className="wv-aitask-chat__doc-card-body">
          <div className="wv-aitask-chat__doc-explain-box">
            <span className="wv-aitask-chat__doc-label">GitHub 개발 활동 자료 (계약 확정 근거 아님)</span>
            <p>
              저장소: <strong>{repoName || '-'}</strong> · 참조: <strong>{ref}</strong>
              {citation.assignee ? ` · 작성자: ${citation.assignee}` : ''}
              {citation.status ? ` · 상태: ${citation.status}` : ''}
              {citation.mergedAt ? ` · 병합일: ${citation.mergedAt.slice(0, 10)}` : ''}
            </p>
            {citation.issueKeys && citation.issueKeys.length > 0 && (
              <p>관련 Jira 이슈: {citation.issueKeys.join(', ')}</p>
            )}
          </div>
          {externalUrl && (
            <div className="wv-aitask-chat__doc-card-actions">
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="wv-aitask__btn is-secondary"
              >
                <span>GitHub 원본 열기</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function ChatCitationsSection({
  messageId,
  citations,
  baseline,
  messageBaselineId,
  onOpenEvidenceOverlay,
  onInspectContextCitation,
}: {
  messageId: string
  citations: ChatCitationDto[]
  baseline: BaselineDetail | null
  messageBaselineId?: string | null
  onOpenEvidenceOverlay: (ev: ResolvedContractEvidence) => void
  onInspectContextCitation?: (selection: ContextCitationSelection) => void
}) {
  const [showAllGithub, setShowAllGithub] = useState(false)
  if (!citations || citations.length === 0) return null

  const docCitations = citations.filter((c) => c.sourceType === 'DOCUMENT' && (c.documentId || c.documentTitle))
  const jiraCitations = citations.filter((c) => c.sourceType === 'JIRA_ISSUE')
  const githubCitations = citations.filter((c) => c.sourceType.startsWith('GITHUB_'))
  const visibleGithubCitations = showAllGithub ? githubCitations : githubCitations.slice(0, 4)
  const hiddenGithubCount = Math.max(0, githubCitations.length - visibleGithubCitations.length)
  const ctxCitations = citations.filter(
    (c) =>
      !(c.sourceType === 'DOCUMENT' && (c.documentId || c.documentTitle)) &&
      c.sourceType !== 'JIRA_ISSUE' &&
      !c.sourceType.startsWith('GITHUB_'),
  )

  return (
    <div className="wv-aitask-chat__citations-wrap" aria-label="답변 근거 및 출처">
      {docCitations.length > 0 && (
        <div className="wv-aitask-chat__doc-cards">
          <span className="wv-aitask-chat__citation-group-label">계약 범위 근거 · {docCitations.length}건</span>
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

      {jiraCitations.length > 0 && (
        <div className="wv-aitask-chat__doc-cards">
          <span className="wv-aitask-chat__citation-group-label">참고한 Jira 작업 · {jiraCitations.length}건</span>
          {jiraCitations.map((cit, idx) => (
            <JiraEvidenceCard key={`${messageId}-jira-${idx}`} citation={cit} />
          ))}
        </div>
      )}

      {githubCitations.length > 0 && (
        <div className="wv-aitask-chat__doc-cards">
          <span className="wv-aitask-chat__citation-group-label">참고한 GitHub 개발 활동 · {githubCitations.length}건</span>
          {visibleGithubCitations.map((cit, idx) => (
            <GithubEvidenceCard key={`${messageId}-gh-${idx}`} citation={cit} />
          ))}
          {githubCitations.length > 4 && (
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={() => setShowAllGithub((prev) => !prev)}
            >
              {showAllGithub ? '접기' : `더 보기 (+${hiddenGithubCount}건)`}
            </button>
          )}
        </div>
      )}

      {ctxCitations.length > 0 && (
        <div className="wv-aitask-chat__doc-cards">
          <span className="wv-aitask-chat__citation-group-label">참고한 요청 자료 · {ctxCitations.length}건</span>
          <div className="wv-aitask-chat__ctx-list">
            {ctxCitations.map((cit, idx) => {
              const info = resolveContextCitationMeta(cit)
              const content = (
                <>
                  <span className="wv-aitask-chat__ctx-icon" aria-hidden="true">
                    {contextIcon(cit.sourceType)}
                  </span>
                  <span className="wv-aitask-chat__ctx-body">
                    <span className="wv-aitask-chat__ctx-type">{info.typeLabel}</span>
                    {info.itemLabel && <span className="wv-aitask-chat__ctx-label">{info.itemLabel}</span>}
                  </span>
                  {onInspectContextCitation && (
                    <span className="wv-aitask-chat__ctx-action">
                      <LocateFixed size={13} aria-hidden="true" />
                      <span>위치 보기</span>
                    </span>
                  )}
                </>
              )
              if (onInspectContextCitation) {
                return (
                  <button
                    key={`${messageId}-ctx-${idx}`}
                    type="button"
                    className="wv-aitask-chat__ctx-item is-interactive"
                    onClick={() => onInspectContextCitation(info)}
                  >
                    {content}
                  </button>
                )
              }
              return (
                <span key={`${messageId}-ctx-${idx}`} className="wv-aitask-chat__ctx-item">
                  {content}
                </span>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
