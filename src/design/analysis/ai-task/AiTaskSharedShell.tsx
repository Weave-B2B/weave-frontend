import { createContext, type ReactNode } from 'react'
import { Bell, ChevronRight, Clock3, Copy, Link2, MoreHorizontal, Plus, Search, Share2, Star, Users } from 'lucide-react'
import backIcon from '../impact-assets/navigate-back.svg'
import type { BadgeVariant } from './orchestrationRunner'
import { AppFrame } from '../../appSidebar'

/** 작업 화면 본문이 경로·액션 바를 직접 그릴 때 쓴다 (그 외 화면은 null) */
export const AiTaskLnbContext = createContext<ReactNode>(null)

export type AiTaskSubview = 'workspace' | 'orchestration' | 'runs' | 'logs' | 'chat'

export type AiTaskToastState =
  | { kind: 'saving'; message: string }
  | { kind: 'notice'; message: string; isError?: boolean; onRetry?: () => void }
  | null

export function AiStatusBadge({ label, variant = 'neutral' }: { label: string; variant?: BadgeVariant }) {
  return <span className={`wv-aitask__badge is-${variant}`}>{label}</span>
}

export function AiTaskToast({
  toast,
  onClose,
}: {
  toast: AiTaskToastState
  onClose: () => void
}) {
  if (!toast) return null
  if (toast.kind === 'saving') {
    return (
      <div className="wv-aitask__toast is-saving" role="status" aria-live="polite">
        <span className="wv-aitask__step-spinner" aria-hidden="true" />
        <span>{toast.message}</span>
      </div>
    )
  }
  return (
    <div className={`wv-aitask__toast is-notice${toast.isError ? ' is-error' : ''}`} role={toast.isError ? 'alert' : 'status'}>
      <p className="wv-aitask__toast-text">{toast.message}</p>
      <div className="wv-aitask__toast-actions">
        {toast.onRetry && (
          <button type="button" className="wv-aitask__btn is-secondary" onClick={toast.onRetry}>
            다시 시도
          </button>
        )}
        <button type="button" className="wv-aitask__btn is-secondary" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  )
}

export interface AiTaskSharedShellProps {
  subview: AiTaskSubview
  projectName: string
  customerName: string
  contractTypeLabel: string
  crNumber: string
  /** 현재 요청 즐겨찾기 (수신함과 같은 값) */
  favorite?: boolean
  onToggleFavorite?: () => void
  /** 공통 사이드바로 옮겨져 이 틀에서는 쓰지 않는다 (호출부 호환용) */
  memberName: string
  companyRole: string
  runningCount: number
  needsCheckCount: number
  onHome: () => void
  onBackToProject: () => void
  onSettings: () => void
  onNavigateSubview: (subview: AiTaskSubview) => void
  onOpenDrawer: () => void
  onOpenImpactEstimate?: () => void
  toast: AiTaskToastState
  onCloseToast: () => void
  children: ReactNode
}

export function AiTaskSharedShell({
  subview,
  projectName,
  customerName,
  contractTypeLabel,
  crNumber,
  favorite = false,
  onToggleFavorite,
  runningCount,
  needsCheckCount,
  onBackToProject,
  onNavigateSubview,
  onOpenDrawer,
  onOpenImpactEstimate,
  toast,
  onCloseToast,
  children,
}: AiTaskSharedShellProps) {
  const subviewContextLabel =
    subview === 'runs'
      ? 'AI 작업 · 실행 목록'
      : subview === 'logs'
        ? 'AI 작업 · 실행 기록'
        : subview === 'chat'
          ? 'AI 작업 · 대화 기록'
          : 'AI 작업'

  const copyLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(window.location.href)
    }
  }

  /** 경로·액션 바. 작업 화면에서는 Figma대로 가운데 본문 위에 놓이도록 본문에 넘긴다 */
  const lnb = (
    <div className={`wv-aitask__lnb${subview === 'workspace' ? ' is-workspace' : ''}`}>
      <div className="wv-aitask__lnb-left">
        <span className="wv-aitask__project-thumb" aria-hidden="true" />
        {subview === 'workspace' ? (
          <span className="wv-aitask__breadcrumb">
            {[customerName, projectName, crNumber, contractTypeLabel].filter(Boolean).join(' · ')}
          </span>
        ) : (
          <span className="wv-aitask__breadcrumb">
            {[customerName, projectName, subviewContextLabel].filter(Boolean).join(' · ')}
          </span>
        )}
        <button type="button" className="wv-aitask__icon-btn is-small" aria-label="주소 복사" onClick={copyLink}>
          <Copy size={14} />
        </button>
        {subview === 'workspace' && (
          <>
            <button
              type="button"
              className={`wv-aitask__icon-btn is-small wv-aitask__star${favorite ? ' is-on' : ''}`}
              aria-label="즐겨찾기"
              aria-pressed={favorite}
              disabled={!onToggleFavorite}
              onClick={onToggleFavorite}
            >
              <Star size={14} fill={favorite ? 'currentColor' : 'none'} />
            </button>
            <MoreHorizontal size={15} className="wv-aitask__muted-icon" aria-hidden="true" />
          </>
        )}
      </div>

      <div className="wv-aitask__lnb-right">
        {subview === 'workspace' ? (
          <>
            {onOpenImpactEstimate && (
              <button type="button" className="wv-aitask__btn is-secondary" onClick={onOpenImpactEstimate}>
                영향 산정 및 견적
              </button>
            )}
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('chat')}>
              AI 대화
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={() => onNavigateSubview('logs')}>
              실행 기록
            </button>
            <button type="button" className="wv-aitask__btn is-secondary" onClick={onBackToProject}>
              이전 화면
            </button>
          </>
        ) : (
          <>
            <Users size={16} className="wv-aitask__muted-icon" aria-hidden="true" />
            <button type="button" className="wv-aitask__btn is-plain" onClick={copyLink}>
              <Share2 size={14} />
              공유
            </button>
            <button type="button" className="wv-aitask__icon-btn is-small" aria-label="링크 복사" onClick={copyLink}>
              <Link2 size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  )

  return (
    <AppFrame sidebar={{ active: '변경 요청', favorite: projectName || '현재 프로젝트', onFavorite: onBackToProject, onAgreement: onOpenImpactEstimate, onInvoice: onOpenImpactEstimate }}>
    <div className="wv-aitask">

      <div className="wv-aitask__shell-main">
        <header className="wv-aitask__global-header">
          <div className="wv-aitask__header-left">
            <button
              type="button"
              className="wv-aitask__icon-btn"
              aria-label="이전 화면"
              onClick={() => {
                if (subview !== 'workspace') onNavigateSubview('workspace')
                else onBackToProject()
              }}
            >
              <img src={backIcon} alt="" />
            </button>
            <button
              type="button"
              className="wv-aitask__icon-btn"
              aria-label="앞으로"
              onClick={() => window.history.forward()}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="wv-aitask__header-right">
            <button
              type="button"
              className="wv-aitask__activity-trigger"
              onClick={onOpenDrawer}
              aria-label="AI 작업 현황 열기"
            >
              <Clock3 size={16} />
              <span className="wv-aitask__activity-label">AI 작업</span>
              {runningCount > 0 ? (
                <span className="wv-aitask__activity-pill is-running">진행 {runningCount}</span>
              ) : needsCheckCount > 0 ? (
                <span className="wv-aitask__activity-pill is-warning">확인 {needsCheckCount}</span>
              ) : (
                <span className="wv-aitask__activity-pill is-neutral">현황</span>
              )}
            </button>

            <button
              type="button"
              className="wv-aitask__ai-pill-btn"
              onClick={() => onNavigateSubview('chat')}
              title="AI 대화 화면으로 이동"
            >
              AI
            </button>
            <button
              type="button"
              className="wv-aitask__btn is-secondary"
              onClick={onBackToProject}
              title="프로젝트 상세에서 새 변경 요청을 등록할 수 있습니다"
            >
              <Plus size={14} />
              빠른 생성
            </button>
            <button type="button" className="wv-aitask__icon-btn" aria-label="작업 알림" onClick={onOpenDrawer}>
              <Bell size={17} />
            </button>
            <button type="button" className="wv-aitask__icon-btn" aria-label="실행 목록 검색" onClick={() => onNavigateSubview('runs')}>
              <Search size={17} />
            </button>
          </div>
        </header>

        {subview !== 'workspace' && lnb}

        <div className="wv-aitask__content-area">
          <AiTaskLnbContext.Provider value={subview === 'workspace' ? lnb : null}>{children}</AiTaskLnbContext.Provider>
        </div>
      </div>

      <AiTaskToast toast={toast} onClose={onCloseToast} />
    </div>
    </AppFrame>
  )
}
