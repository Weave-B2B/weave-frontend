import { useState } from 'react'
import { X } from 'lucide-react'
import { errorMessage } from '../../../api/client'
import {
  getFileDownloadUrl,
  listDocumentChunks,
  listDocumentVersions,
  type OrchestrationView,
} from '../../../api/workflow'
import type { ChangeRequestListItem } from '../../../api/changeRequests'
import { Modal } from '../../core'
import { AiStatusBadge, type AiTaskSubview } from './AiTaskSharedShell'
import type { BadgeVariant, ResolvedContractEvidence } from './orchestrationRunner'

export type PmScopeChoice = 'IN_SCOPE' | 'OUT_OF_SCOPE' | 'UNCLEAR'

export const PM_SCOPE_LABELS: Record<PmScopeChoice, string> = {
  IN_SCOPE: '기존 범위 내 가능',
  OUT_OF_SCOPE: '범위 밖 가능성',
  UNCLEAR: '보류 · 추가 확인 필요',
}

/** 2184:22443 — AI 작업 / 항목 판단 선택 · Overlay (440px) */
export function ItemJudgmentOverlay({
  itemLabel,
  currentChoice,
  onSelect,
  onClose,
}: {
  itemLabel: string
  currentChoice: PmScopeChoice | null
  onSelect: (choice: PmScopeChoice) => void
  onClose: () => void
}) {
  return (
    <Modal label="담당자 판단 선택" className="wv-aitask-overlay wv-aitask-overlay--item" onClose={onClose}>
      <h2 className="wv-aitask-overlay__title">담당자 판단 선택</h2>
      <div className="wv-aitask-overlay__meta-row">
        <span className="wv-aitask-overlay__caption">선택 항목</span>
        <strong className="wv-aitask-overlay__target">{itemLabel}</strong>
      </div>

      <div className="wv-aitask-overlay__choice-stack">
        {(['IN_SCOPE', 'OUT_OF_SCOPE', 'UNCLEAR'] as PmScopeChoice[]).map((choice) => (
          <button
            key={choice}
            type="button"
            className={`wv-aitask__btn is-secondary is-size-40 is-full${currentChoice === choice ? ' is-active-choice' : ''}`}
            onClick={() => {
              onSelect(choice)
              onClose()
            }}
          >
            {PM_SCOPE_LABELS[choice]}
          </button>
        ))}
      </div>

      <p className="wv-aitask-overlay__notice">
        선택한 판단은 항목의 &apos;판단 확정&apos;을 눌러야 저장됩니다. AI 제안이 자동으로 확정되지 않으며, 담당자 판단은 내부 승인이나 고객 합의와 다릅니다.
      </p>

      <div className="wv-aitask-overlay__foot-right">
        <button type="button" className="wv-aitask__btn is-secondary" onClick={onClose}>
          취소
        </button>
      </div>
    </Modal>
  )
}

const STRATEGY_OPTIONS = [
  { id: 'paid_change', label: '유상 변경합의 · 추가 공수·견적 확인' },
  { id: 'trade_off', label: '기존 과업과 맞교환 · 제외 과업·일정 비교' },
  { id: 'absorb_free', label: '무상 수용 · 내부 부담 공수·마진 검토' },
  { id: 'separate_opp', label: '별도 제안 기회 · B9 정책 보류' },
] as const

/** 2184:22416 — AI 작업 / 판단 / 판단과 전략 비교 · Overlay (440px) */
export function StrategyComparisonOverlay({
  requestHeader,
  currentSavedStatus,
  hasLinkedEvidence,
  canSaveRepresentativeItem,
  onSaveChoice,
  onClose,
}: {
  requestHeader: string
  currentSavedStatus: string
  hasLinkedEvidence: boolean
  canSaveRepresentativeItem: boolean
  onSaveChoice?: (choice: PmScopeChoice) => void
  onClose: () => void
}) {
  const [selectedScope, setSelectedScope] = useState<PmScopeChoice | null>(null)
  const [selectedStrategy, setSelectedStrategy] = useState<string | null>(null)

  return (
    <Modal label="판단과 전략 비교" className="wv-aitask-overlay wv-aitask-overlay--strategy" onClose={onClose}>
      <p className="wv-aitask-overlay__req-head">{requestHeader}</p>
      <div className="wv-aitask-overlay__section">
        <div className="wv-aitask-overlay__row-between">
          <strong className="wv-aitask-overlay__subtitle">담당자 판단</strong>
          <span className="wv-aitask-overlay__caption">{currentSavedStatus}</span>
        </div>

        <div className="wv-aitask-overlay__scope-grid">
          {(
            [
              ['IN_SCOPE', '기존 범위 내 가능'],
              ['OUT_OF_SCOPE', '범위 밖 가능성'],
              ['UNCLEAR', '판단 보류'],
            ] as const
          ).map(([choice, label]) => (
            <button
              key={choice}
              type="button"
              className={`wv-aitask__btn is-secondary${selectedScope === choice ? ' is-active-choice' : ''}`}
              onClick={() => setSelectedScope(choice)}
            >
              {label}
            </button>
          ))}
        </div>

        {!hasLinkedEvidence && (
          <div className="wv-aitask-overlay__unlinked-box">
            <p>근거 미연결 · 보류를 저장할 수 있습니다. 범위 확정 기준은 계약 근거 확인이 필요합니다.</p>
          </div>
        )}

        {onSaveChoice && (
          <div className="wv-aitask-overlay__save-row">
            <button
              type="button"
              className="wv-aitask__btn is-primary"
              disabled={!selectedScope || !canSaveRepresentativeItem}
              title={
                canSaveRepresentativeItem
                  ? '선택한 판단을 대표 검토 항목에 저장합니다'
                  : '검토 버전에 등록된 요청 항목이 있을 때 개별 판단 저장이 가능합니다'
              }
              onClick={() => {
                if (selectedScope) {
                  onSaveChoice(selectedScope)
                  onClose()
                }
              }}
            >
              선택 저장
            </button>
            {!canSaveRepresentativeItem && (
              <span className="wv-aitask-overlay__caption">개별 요청 항목 등록 전 상태입니다</span>
            )}
          </div>
        )}
      </div>

      <div className="wv-aitask-overlay__section">
        <div className="wv-aitask-overlay__row-between">
          <strong className="wv-aitask-overlay__subtitle">대응 전략 비교 · 시안</strong>
          <AiStatusBadge label="시안 · 서버 미저장" variant="neutral" />
        </div>
        <div className="wv-aitask-overlay__strategy-stack">
          {STRATEGY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`wv-aitask__btn is-secondary is-full is-left${selectedStrategy === opt.id ? ' is-active-choice' : ''}`}
              onClick={() => setSelectedStrategy(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="wv-aitask-overlay__caption">
          {selectedStrategy
            ? `비교 선택(로컬 참고용): ${STRATEGY_OPTIONS.find((o) => o.id === selectedStrategy)?.label} — 대응 전략 확정 API는 정책 보류 범위입니다.`
            : '전략 미선택 · 대응 전략 비교 시안은 검토 참고용이며 백엔드에 자동 저장되지 않습니다.'}
        </p>
      </div>

      <div className="wv-aitask-overlay__foot-right">
        <button type="button" className="wv-aitask__btn is-secondary" onClick={onClose}>
          검토 내용 확인
        </button>
      </div>
    </Modal>
  )
}

/** 2184:22433 — AI 작업 / 근거 / 계약 근거 인용 미리보기 · Overlay (448px) */
export function EvidencePreviewOverlay({
  projectId,
  requestHeader,
  evidence,
  onClose,
}: {
  projectId: string
  requestHeader: string
  evidence: ResolvedContractEvidence
  onClose: () => void
}) {
  const [loadingDoc, setLoadingDoc] = useState(false)
  const [chunkPreview, setChunkPreview] = useState<string | null>(null)
  const [docStatusMessage, setDocStatusMessage] = useState<string | null>(null)

  const handlePreviewDocument = async () => {
    if (!evidence.documentId) {
      setDocStatusMessage('문서 식별자가 연결되지 않아 발췌 인용문만 확인할 수 있습니다.')
      return
    }
    setLoadingDoc(true)
    setDocStatusMessage(null)
    try {
      const versions = await listDocumentVersions(projectId, evidence.documentId)
      const matchedVersion =
        versions.content.find((v) => v.documentVersionId === evidence.documentVersionId) || versions.content[0]
      if (matchedVersion?.fileObjectId) {
        const signed = await getFileDownloadUrl(projectId, matchedVersion.fileObjectId, 'inline')
        if (typeof window !== 'undefined') {
          window.open(signed.downloadUrl, '_blank', 'noopener,noreferrer')
        }
        setDocStatusMessage(`${signed.originalFilename || evidence.documentTitle} 원본 문서를 새 창에서 열었습니다.`)
        return
      }
      if (matchedVersion?.documentVersionId) {
        const chunks = await listDocumentChunks(
          projectId,
          evidence.documentId,
          matchedVersion.documentVersionId,
          evidence.pageNumber,
        )
        const text = chunks.content.map((c) => c.chunkText).join('\n\n').trim()
        if (text) {
          setChunkPreview(text)
          setDocStatusMessage('원본 PDF 파일 대신 색인된 해당 쪽 원문 청크를 표시합니다.')
          return
        }
      }
      setDocStatusMessage('원본 파일이 등록되어 있지 않아 발췌 인용문 기준으로 검토합니다.')
    } catch (error) {
      setDocStatusMessage(errorMessage(error))
    } finally {
      setLoadingDoc(false)
    }
  }

  const locationParts = [
    evidence.baselineLabel,
    `${evidence.documentTitle} ${evidence.versionLabel}`,
    evidence.pageNumber != null ? `인용 위치 ${evidence.pageNumber}쪽` : null,
    evidence.sectionLabel ? `조항 ${evidence.sectionLabel}` : null,
    evidence.documentCode || '문서 코드 미지정',
  ].filter(Boolean)

  return (
    <Modal label="계약 근거 인용 미리보기" className="wv-aitask-overlay wv-aitask-overlay--evidence" onClose={onClose}>
      <div className="wv-aitask-overlay__row-between">
        <span className="wv-aitask-overlay__req-head">{requestHeader}</span>
        <AiStatusBadge
          label={evidence.verified ? '인용 검증됨' : '검토용 발췌'}
          variant={evidence.verified ? 'success' : 'neutral'}
        />
      </div>

      <h2 className="wv-aitask-overlay__doc-title">
        {evidence.documentTitle} {evidence.versionLabel}
        {evidence.pageNumber != null ? ` · ${evidence.pageNumber}쪽` : ''}
        {evidence.sectionLabel ? ` · ${evidence.sectionLabel}` : ''}
      </h2>

      <blockquote className="wv-aitask-overlay__quote">{evidence.quote}</blockquote>

      <p className="wv-aitask-overlay__meta-line">{locationParts.join(' / ')}</p>

      {chunkPreview && (
        <div className="wv-aitask-overlay__chunk-box">
          <strong>색인 원문 청크 미리보기</strong>
          <p>{chunkPreview}</p>
        </div>
      )}

      {docStatusMessage && (
        <p className="wv-aitask-overlay__caption" role="status">
          {docStatusMessage}
        </p>
      )}

      <div className="wv-aitask-overlay__foot-right">
        <button
          type="button"
          className="wv-aitask__btn is-secondary"
          disabled={loadingDoc}
          onClick={() => void handlePreviewDocument()}
        >
          {loadingDoc ? '불러오는 중…' : '문서 미리보기'}
        </button>
        <button type="button" className="wv-aitask__btn is-secondary" onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  )
}

/**
 * 2184:23984 — AI 작업 / 오케스트레이션 / 취소 확인 · Modal (448px, 반드시 height: auto 렌더링!)
 */
export function CancelConfirmModal({
  runLabel,
  crNumber,
  onContinue,
  onConfirmCancel,
}: {
  runLabel: string
  crNumber: string
  onContinue: () => void
  onConfirmCancel: () => void
}) {
  return (
    <Modal label="AI 작업을 취소할까요?" className="wv-aitask-overlay wv-aitask-overlay--cancel" onClose={onContinue}>
      <h2 className="wv-aitask-overlay__title">AI 작업을 취소할까요?</h2>
      <p className="wv-aitask-overlay__body">
        {runLabel} · {crNumber} 분석 진행을 중단합니다. 진행 중인 단계가 끝난 뒤 중단될 수 있으며, 실제 중단 시점은 서버 처리에 따라 다릅니다. 기존 AI 결과와 담당자 판단은 바뀌지 않습니다.
      </p>
      <div className="wv-aitask-overlay__foot-right">
        <button type="button" className="wv-aitask__btn is-secondary is-size-40" onClick={onContinue}>
          계속 진행
        </button>
        <button type="button" className="wv-aitask__btn is-primary is-size-40" onClick={onConfirmCancel}>
          작업 취소
        </button>
      </div>
    </Modal>
  )
}

export interface ProjectRunSummaryRow {
  request: ChangeRequestListItem
  view: OrchestrationView | null
  loading: boolean
}

export function classifyRunBucket(view: OrchestrationView | null): {
  bucket: 'active_or_needs_info' | 'review_wait' | 'completed' | 'failed' | 'unstarted'
  badgeLabel: string
  badgeVariant: BadgeVariant
  stepSummary: string
} {
  if (!view) {
    return {
      bucket: 'unstarted',
      badgeLabel: '미실행',
      badgeVariant: 'neutral',
      stepSummary: '아직 AI 분석이 실행되지 않았습니다',
    }
  }
  if (view.status === 'running' || view.status === 'ready') {
    return {
      bucket: 'active_or_needs_info',
      badgeLabel: '진행 중',
      badgeVariant: 'info',
      stepSummary: `리비전 #${view.stateRevision} · Supervisor 분석 진행 중`,
    }
  }
  if (view.status === 'waiting_input') {
    const openCount = (view.questions ?? []).filter((q) => q.status === 'open').length
    return {
      bucket: 'active_or_needs_info',
      badgeLabel: '추가 정보 필요',
      badgeVariant: 'warning',
      stepSummary: `확인 질문 ${openCount}건 대기 중`,
    }
  }
  if (view.status === 'waiting') {
    return {
      bucket: 'active_or_needs_info',
      badgeLabel: '보류 · 확인 필요',
      badgeVariant: 'warning',
      stepSummary: view.reason || '담당자 확인 필요',
    }
  }
  if (view.status === 'error') {
    return {
      bucket: 'failed',
      badgeLabel: '실행 실패',
      badgeVariant: 'error',
      stepSummary: view.reason || '실행 중 오류 발생',
    }
  }
  if (view.status === 'waiting_final_review') {
    return {
      bucket: 'review_wait',
      badgeLabel: '완료 · 검토 대기',
      badgeVariant: 'success',
      stepSummary: `항목 ${(view.items ?? []).length}건 분석 완료 · 담당자 검토 대기`,
    }
  }
  return {
    bucket: 'completed',
    badgeLabel: '완료',
    badgeVariant: 'success',
    stepSummary: `최종 검토 완료 · 항목 ${(view.items ?? []).length}건`,
  }
}

/** 2184:23907 — AI 작업 / 작업 현황 / Drawer (우측 480px 슬라이드 패널) */
export function AiActivityDrawer({
  open,
  projectName,
  rows,
  onClose,
  onOpenRequestSubview,
  onOpenAllRuns,
  projectNameOf,
}: {
  open: boolean
  projectName: string
  rows: ProjectRunSummaryRow[]
  /** 여러 프로젝트를 함께 보여 줄 때 카드별 프로젝트명 */
  projectNameOf?: (row: ProjectRunSummaryRow) => string
  onClose: () => void
  onOpenRequestSubview: (requestId: string, subview: AiTaskSubview) => void
  onOpenAllRuns: () => void
}) {
  const [tab, setTab] = useState<'status' | 'chat' | 'logs'>('status')
  if (!open) return null

  const activeRows = rows.filter((r) => classifyRunBucket(r.view).bucket === 'active_or_needs_info')
  const failedRows = rows.filter((r) => classifyRunBucket(r.view).bucket === 'failed')
  const reviewRows = rows.filter((r) => classifyRunBucket(r.view).bucket === 'review_wait')
  const completedRows = rows.filter((r) => classifyRunBucket(r.view).bucket === 'completed')

  const runningCount = rows.filter((r) => r.view?.status === 'running' || r.view?.status === 'ready').length
  const needsInfoCount = rows.filter((r) => r.view?.status === 'waiting_input' || r.view?.status === 'waiting').length
  const errorCount = failedRows.length

  const renderCard = (row: ProjectRunSummaryRow, actionLabel: string, targetSubview: AiTaskSubview) => {
    const info = classifyRunBucket(row.view)
    const runShort = row.view ? `작업 ${row.view.runId.slice(0, 6)}` : '미실행'
    return (
      <div key={row.request.changeRequestId} className="wv-aitask-drawer__card">
        <div className="wv-aitask-drawer__card-top">
          <span className="wv-aitask-drawer__card-meta">
            {row.request.crNumber} · {projectNameOf?.(row) || projectName} · {runShort}
          </span>
          <AiStatusBadge label={info.badgeLabel} variant={info.badgeVariant} />
        </div>
        <div className="wv-aitask-drawer__card-main">
          <div className="wv-aitask-drawer__card-texts">
            <strong>{row.request.aiTitle || row.request.title}</strong>
            <span>{info.stepSummary}</span>
          </div>
          <button
            type="button"
            className="wv-aitask__btn is-secondary"
            onClick={() => {
              onClose()
              onOpenRequestSubview(row.request.changeRequestId, targetSubview)
            }}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="wv-aitask-drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <aside className="wv-aitask-drawer" role="dialog" aria-modal="true" aria-label="AI 작업 현황">
        <header className="wv-aitask-drawer__head">
          <h2>AI 작업 현황</h2>
          <button type="button" className="wv-aitask__icon-btn" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <nav className="wv-aitask__subtabs" aria-label="작업 현황 탭">
          <button
            type="button"
            className={tab === 'status' ? 'is-active' : ''}
            onClick={() => setTab('status')}
          >
            작업 현황
          </button>
          <button
            type="button"
            className={tab === 'chat' ? 'is-active' : ''}
            onClick={() => {
              setTab('chat')
              if (rows[0]) {
                onClose()
                onOpenRequestSubview(rows[0].request.changeRequestId, 'chat')
              }
            }}
          >
            대화 기록
          </button>
          <button
            type="button"
            className={tab === 'logs' ? 'is-active' : ''}
            onClick={() => {
              setTab('logs')
              if (rows[0]) {
                onClose()
                onOpenRequestSubview(rows[0].request.changeRequestId, 'logs')
              }
            }}
          >
            실행 기록
          </button>
        </nav>

        <div className="wv-aitask-drawer__summary-badges">
          <AiStatusBadge label={`진행 ${runningCount}`} variant="info" />
          <AiStatusBadge label={`확인 필요 ${needsInfoCount}`} variant="warning" />
          <AiStatusBadge label={`실패 ${errorCount}`} variant={errorCount > 0 ? 'error' : 'neutral'} />
        </div>

        <div className="wv-aitask-drawer__scroll">
          <section className="wv-aitask-drawer__group">
            <h3>실행 중 · 확인 필요 {activeRows.length + failedRows.length}</h3>
            {activeRows.length + failedRows.length === 0 ? (
              <p className="wv-aitask-drawer__empty">현재 실행 중이거나 확인이 필요한 작업이 없습니다.</p>
            ) : (
              <>
                {activeRows.map((row) => renderCard(row, '상세', 'orchestration'))}
                {failedRows.map((row) => renderCard(row, '상세', 'orchestration'))}
              </>
            )}
          </section>

          <section className="wv-aitask-drawer__group">
            <h3>검토 대기 {reviewRows.length}</h3>
            {reviewRows.length === 0 ? (
              <p className="wv-aitask-drawer__empty">담당자 검토 대기 중인 작업이 없습니다.</p>
            ) : (
              reviewRows.map((row) => renderCard(row, '검토', 'workspace'))
            )}
          </section>

          <section className="wv-aitask-drawer__group">
            <h3>대기 중 0</h3>
            <p className="wv-aitask-drawer__empty">대기 중인 작업이 없습니다.</p>
          </section>

          <section className="wv-aitask-drawer__group">
            <h3>최근 완료 {completedRows.length}</h3>
            {completedRows.length === 0 ? (
              <p className="wv-aitask-drawer__empty">최종 승인 완료된 작업이 없습니다.</p>
            ) : (
              completedRows.map((row) => renderCard(row, '기록', 'logs'))
            )}
          </section>
        </div>

        <footer className="wv-aitask-drawer__foot">
          <button
            type="button"
            className="wv-aitask__btn is-secondary is-size-40 is-full"
            onClick={() => {
              onClose()
              onOpenAllRuns()
            }}
          >
            전체 실행 목록
          </button>
          <p className="wv-aitask-drawer__footnote">
            선택된 프로젝트({projectName})의 실제 변경 요청별 Supervisor 실행 상태를 표시합니다.
          </p>
        </footer>
      </aside>
    </div>
  )
}
