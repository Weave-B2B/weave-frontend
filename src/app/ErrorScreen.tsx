/* 공통 전체 페이지 오류 (Figma ZR 04 E2 2115:54434 · E3 2115:54654 · E4 2115:54874). E1 잘못된 주소는 NotFound.
 * 새 셸: GNB·사이드바는 그대로, 흰 본문 가운데에 아이콘 32·제목·설명 두 줄·주 버튼 하나. 로그인 전이면 셸 없이 같은 본문만 그린다. */
import { Lock, OctagonAlert, UserRound, type LucideIcon } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AppFrame } from '../layouts/AppLayout'
import { AppGnb } from '../layouts/ProjectLayout'
import type { SidebarMenu } from '../components/Sidebar/Sidebar'

export type ErrorKind = 'forbidden' | 'server' | 'expired' | 'crash'

const COPY: Record<ErrorKind, { icon: LucideIcon; title: string; lines: [string, string]; action: string }> = {
  forbidden: { icon: Lock, title: '이 화면을 볼 권한이 없어요', lines: ['프로젝트 담당자나 관리자에게 권한을 요청해 주세요.', '권한이 없는 항목의 내용과 건수는 보여 주지 않아요.'], action: '프로젝트 목록으로' },
  server: { icon: OctagonAlert, title: '서버에 연결하지 못했어요', lines: ['잠시 뒤 다시 시도해 주세요. 입력하던 내용과 데이터는 그대로예요.', '계속되면 도움말의 문의하기로 알려 주세요.'], action: '다시 시도' },
  crash: { icon: OctagonAlert, title: '화면을 표시하지 못했어요', lines: ['받은 데이터를 그리다 문제가 생겼어요. 저장된 데이터는 그대로예요.', '다시 불러와도 같으면 도움말의 문의하기로 알려 주세요.'], action: '다시 불러오기' },
  expired: { icon: UserRound, title: '로그인이 만료됐어요', lines: ['보안을 위해 일정 시간이 지나 로그아웃됐어요.', '다시 로그인하면 보던 화면으로 돌아와요.'], action: '다시 로그인' },
}

export function ErrorScreen({ kind, shell, signedIn, onAction, active, detail, extra }: {
  kind: ErrorKind; shell: boolean; signedIn: boolean; onAction: () => void
  /** 사이드바에서 선택해 둘 메뉴 (오류가 난 화면의 메뉴) */
  active?: SidebarMenu
  /** 서버가 준 실패 사유 (비밀값·개인정보가 없는 화면용 문구만) */
  detail?: string
  /** 기존 화면에 있던 보조 행동 (예: 프로젝트 홈으로) */
  extra?: ReactNode
}) {
  const copy = COPY[kind]
  const Icon = copy.icon
  const body = <div className="ut-state zr-error-state" role="alert">
    <Icon size={32} strokeWidth={1.5} aria-hidden="true" />
    <h1>{copy.title}</h1>
    <p>{copy.lines[0]}<br />{copy.lines[1]}</p>
    {detail && <p className="zr-error-detail">{detail}</p>}
    <div className="zr-error-actions">
      <button type="button" className="ut-button primary" onClick={onAction}>{copy.action}</button>
      {extra}
    </div>
  </div>
  if (signedIn && shell) return <AppFrame sidebar={active ? { active } : {}}>
    <div className="wv-pd utp-live-frame">
      <main className="wv-pd-main">
        <AppGnb onBack={() => window.history.back()} />
        <div className="ut56 utp-live"><div className="ut-main"><section className="ut-workspace zr-error-surface">{body}</section></div></div>
      </main>
    </div>
  </AppFrame>
  return <main className="ut56 zr-error-page"><section className="ut-workspace zr-error-surface">{body}</section></main>
}

/** 화면 하나가 그리다 멈춰도 앱 전체가 흰 화면이 되지 않게 막는다. 주소가 바뀌면(resetKey) 다시 그려 본다 */
export class ScreenBoundary extends Component<{ resetKey: string; shell: boolean; signedIn: boolean; children: ReactNode }, { failed: boolean; key: string }> {
  state = { failed: false, key: this.props.resetKey }
  static getDerivedStateFromError() { return { failed: true } }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { failed: boolean; key: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null
  }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.error('screen render failed', error, info.componentStack) }
  render() {
    if (!this.state.failed) return this.props.children
    return <ErrorScreen kind="crash" shell={this.props.shell} signedIn={this.props.signedIn} onAction={() => window.location.reload()} />
  }
}
