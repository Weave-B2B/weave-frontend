import { useEffect, useState, type ReactNode } from 'react'
import { Bell, ChevronRight, CircleHelp, Clock3, Copy, Link2, MoreHorizontal, Plus, Search, Share2, Star, Users } from 'lucide-react'
import brandIcon from '../impact-assets/brand.svg'
import homeIcon from '../impact-assets/home.svg'
import folderIcon from '../impact-assets/folder.svg'
import requestIcon from '../impact-assets/request.svg'
import opportunityIcon from '../impact-assets/opportunity.svg'
import agreementIcon from '../impact-assets/agreement.svg'
import invoiceIcon from '../impact-assets/invoice.svg'
import settingsIcon from '../impact-assets/settings.svg'
import sidebarIcon from '../impact-assets/sidebar.svg'
import backIcon from '../impact-assets/navigate-back.svg'
import type { BadgeVariant } from './orchestrationRunner'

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
  memberName,
  companyRole,
  runningCount,
  needsCheckCount,
  onHome,
  onBackToProject,
  onSettings,
  onNavigateSubview,
  onOpenDrawer,
  onOpenImpactEstimate,
  toast,
  onCloseToast,
  children,
}: AiTaskSharedShellProps) {
  const [collapsed, setCollapsed] = useState<boolean>(subview === 'workspace')

  useEffect(() => {
    setCollapsed(subview === 'workspace')
  }, [subview])

  const roleBadge =
    companyRole.toUpperCase() === 'OWNER' || companyRole.toUpperCase() === 'ADMIN'
      ? '관리자'
      : companyRole.toUpperCase() === 'PM'
        ? 'PM'
        : '구성원'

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

  return (
    <div className="wv-aitask">
      <aside
        className={`wv-aitask__sidebar${collapsed ? ' is-collapsed' : ''}`}
        aria-label="주 메뉴 탐색"
      >
        <div className="wv-aitask__brand">
          <img src={brandIcon} alt="" />
          <strong>Product</strong>
          <button
            type="button"
            className="wv-aitask__icon-btn"
            aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            <img src={sidebarIcon} alt="" />
          </button>
        </div>

        <nav className="wv-aitask__nav">
          <p className="wv-aitask__nav-group">내 할 일</p>
          <button type="button" onClick={onHome} title="홈">
            <img src={homeIcon} alt="" />
            <span>홈</span>
          </button>

          <p className="wv-aitask__nav-group">계약</p>
          <button type="button" onClick={onBackToProject} title="프로젝트">
            <img src={folderIcon} alt="" />
            <span>프로젝트</span>
          </button>
          <button
            type="button"
            className="is-selected"
            onClick={() => onNavigateSubview('workspace')}
            title="변경 요청 · AI 작업 및 판단"
          >
            <img src={requestIcon} alt="" />
            <span>변경 요청</span>
          </button>
          <button type="button" disabled title="제안 기회 화면은 후속 정책 보류 대상입니다.">
            <img src={opportunityIcon} alt="" />
            <span>제안 기회</span>
          </button>
          <button
            type="button"
            disabled={!onOpenImpactEstimate}
            onClick={onOpenImpactEstimate}
            title={onOpenImpactEstimate ? '영향·견적 및 제안 합의로 이동' : '영향·견적 화면'}
          >
            <img src={agreementIcon} alt="" />
            <span>제안 합의</span>
          </button>
          <button
            type="button"
            disabled={!onOpenImpactEstimate}
            onClick={onOpenImpactEstimate}
            title={onOpenImpactEstimate ? '청구·정산 확인으로 이동' : '청구 화면'}
          >
            <img src={invoiceIcon} alt="" />
            <span>청구</span>
          </button>

          <p className="wv-aitask__nav-group">즐겨찾기</p>
          <button type="button" onClick={onBackToProject} title={projectName || '현재 프로젝트'}>
            <img src={folderIcon} alt="" />
            <span>{projectName || '현재 프로젝트'}</span>
          </button>
        </nav>

        <div className="wv-aitask__sidebar-foot">
          <button type="button" onClick={onSettings} title="도움말">
            <CircleHelp size={18} />
            <span>도움말</span>
          </button>
          <button type="button" onClick={onSettings} title="설정">
            <img src={settingsIcon} alt="" />
            <span>설정</span>
          </button>
          <div className="wv-aitask__profile">
            <i aria-hidden="true" />
            <div className="wv-aitask__profile-meta">
              <strong>{memberName}님의 작업 공간</strong>
              <span className="wv-aitask__badge is-neutral">{roleBadge}</span>
            </div>
          </div>
        </div>
      </aside>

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
                <Star size={14} className="wv-aitask__muted-icon" aria-hidden="true" />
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

        <div className="wv-aitask__content-area">{children}</div>
      </div>

      <AiTaskToast toast={toast} onClose={onCloseToast} />
    </div>
  )
}
