/* 산정·견적 화면 조각. UT 견적 화면과 실서비스 견적 화면이 같이 쓴다 */
import { Fragment, useState, type ReactNode } from 'react'
import { ChevronLeft, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { UtButton, UtModal } from '../../ui'

/** 뒤로 줄은 backLabel이 있을 때만 (실서비스 작업 화면은 GNB 경로로 돌아간다) */
export function Header({ backLabel, onBack, title, badge, badgeTone = 'brand', meta, action }: { backLabel?: string; onBack?: () => void; title: string; badge: string; badgeTone?: string; meta: string; action?: ReactNode }) {
  return <>
    {backLabel && onBack && <div className="ute-back"><UtButton variant="ghost" size="sm" onClick={onBack}><ChevronLeft size={16} strokeWidth={1.5} />{backLabel}</UtButton></div>}
    <header className="ute-header">
      <div>
        <h1>{title}<span className={`ut-badge ute-badge ${badgeTone}`}>{badge}</span></h1>
        <p>{meta}</p>
      </div>
      {action}
    </header>
  </>
}
export function Section({ id, title, desc, children }: { id: string; title: string; desc?: string; children: ReactNode }) {
  return <section className="ute-section" aria-labelledby={id}>
    <div className="ute-section-head"><h2 id={id}>{title}</h2>{desc && <p>{desc}</p>}</div>
    {children}
  </section>
}
export function Notice({ tone, title, children, role, actions }: { tone: 'positive' | 'warning' | 'danger' | 'info'; title: string; children?: ReactNode; role?: 'alert' | 'status'; actions?: ReactNode }) {
  const Icon = tone === 'positive' ? CircleCheck : tone === 'info' ? Info : TriangleAlert
  return <div className={`ute-notice ${tone}`} role={role}><Icon size={20} strokeWidth={1.5} aria-hidden /><div><strong>{title}</strong>{children && <p>{children}</p>}
    {actions && <div className="ute-notice-actions">{actions}</div>}</div></div>
}
export function Bar({ label, target, next, children }: { label: string; target: string; next: ReactNode; children: ReactNode }) {
  return <div className="ut-action-bar ute-bar">
    <div className="ute-bar-target"><span>{label}</span><strong>{target}</strong></div>
    <p className="ute-bar-next" role="status">{typeof next === 'string' ? next.split(' · ').map((part, i) => <Fragment key={i}>{i > 0 && ' · '}<span>{part}</span></Fragment>) : next}</p>
    {children}
  </div>
}

type ApprovalDialogBase = { version: number; title: string; savedLabel: string; amount: string; saving: boolean; failed: string; onClose: () => void }
const failedNotice = (title: string, message: string) => message ? <Notice tone="danger" role="alert" title={title}>{message} 적은 내용은 그대로 있어요.</Notice> : null

/** 견적 내부 확인 요청 (K13). 고객에게는 아무것도 보내지 않는다 */
export function ApprovalRequestDialog({ version, title, savedLabel, amount, approver, ready = true, saving, failed, onClose, onSubmit }: ApprovalDialogBase & { approver: ReactNode; ready?: boolean; onSubmit: (memo: string) => void }) {
  const [memo, setMemo] = useState('')
  return <UtModal title={`견적 v${version} 내부 확인을 요청할까요?`} width={560} onClose={onClose} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
    <UtButton variant="primary" disabled={!ready || saving} aria-busy={saving} onClick={() => onSubmit(memo.trim())}>{saving ? '요청 중' : failed ? '다시 요청' : '확인 요청'}</UtButton>
  </>}><div className="ute-dialog">
    <p className="ute-dialog-sub">승인되면 고객 전달 기록과 고객 응답 기록을 할 수 있어요. 고객에게는 아무것도 보내지 않아요.</p>
    {failedNotice('내부 확인을 요청하지 못했어요', failed)}
    <dl className="ute-dl ute-dl-tags">
      <dt>견적 <span className="ut-badge neutral">v{version}</span></dt><dd>{title} · 견적 v{version} · {savedLabel}</dd>
      <dt>금액 <span className="ut-badge neutral">대외 금액</span></dt><dd>{amount}</dd>
      <dt>확인하는 사람 <span className="ut-badge neutral">승인 권한</span></dt><dd>{approver}</dd>
    </dl>
    <label className="ute-field"><span>확인할 사람에게 남길 말 (선택)</span>
      <textarea rows={3} value={memo} disabled={saving} placeholder="예) 금액은 산정 기준이에요" onChange={(e) => setMemo(e.target.value)} />
      <small>변경 이력에 남아요.</small></label>
    <Notice tone="info" title="승인 전에는 전달·응답을 기록할 수 없어요">요청 뒤 견적을 고치면 다시 요청해야 해요.</Notice>
  </div></UtModal>
}

/** 견적 승인 (K13a). 반려 API가 없어 반려는 준비 중이다 */
export function ApproveDialog({ version, title, savedLabel, amount, requested, saving, failed, onClose, onSubmit }: ApprovalDialogBase & { requested: string; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return <UtModal title={`견적 v${version}${[2, 4, 5, 9].includes(version % 10) ? '를' : '을'} 승인할까요?`} width={560} onClose={onClose} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
    <UtButton variant="primary" disabled={!reason.trim() || saving} aria-busy={saving} onClick={() => onSubmit(reason.trim())}>{saving ? '승인 중' : failed ? '다시 승인' : '승인'}</UtButton>
  </>}><div className="ute-dialog">
    <p className="ute-dialog-sub">승인하면 담당자가 고객 전달과 고객 응답을 기록할 수 있어요. 고객에게는 아무것도 보내지 않아요.</p>
    {failedNotice('승인하지 못했어요', failed)}
    <dl className="ute-dl ute-dl-tags">
      <dt>견적 <span className="ut-badge neutral">v{version}</span></dt><dd>{title} · 견적 v{version} · {savedLabel}</dd>
      <dt>금액 <span className="ut-badge neutral">대외 금액</span></dt><dd>{amount}</dd>
      <dt>요청한 사람 <span className="ut-badge neutral">대기</span></dt><dd>{requested}</dd>
    </dl>
    <label className="ute-field"><span>승인 사유</span>
      <textarea rows={3} value={reason} disabled={saving} placeholder="예) 산정 기준 금액 확인" onChange={(e) => setReason(e.target.value)} />
      <small>승인 기록과 변경 이력에 남아요.</small></label>
    <Notice tone="info" title="반려는 아직 준비 중이에요">고칠 점이 있으면 요청한 사람에게 따로 알려 주세요. 승인하지 않으면 견적은 대기로 남아요.</Notice>
  </div></UtModal>
}
