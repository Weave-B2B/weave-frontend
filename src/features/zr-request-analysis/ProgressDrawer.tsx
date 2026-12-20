/* AI 진행 기록 (05-F9, 실서비스). 실행기의 단계 목록을 순서대로 펼쳐 본다. 호출 기록·오류 원문·실행 진단은 기존 AI 작업 화면에 남긴다 */
import { Info } from 'lucide-react'
import type { ExecutionStepItem } from '../ai-workspace/ai-task/orchestrationTypes'
import { Drawer } from './Drawer'

const BADGE: Record<ExecutionStepItem['badgeVariant'], string> = { success: 'success', info: 'brand', warning: 'warning', error: 'danger', neutral: 'neutral' }

export function ProgressDrawer({ crNumber, state, steps, reason, onOpenWorkspace, onClose }: {
  crNumber: string; state: string; steps: ExecutionStepItem[]; reason: (step: ExecutionStepItem) => string; onOpenWorkspace?: () => void; onClose: () => void
}) {
  return <Drawer title="AI 진행 기록" description={`${crNumber} · ${state}`} onClose={onClose}
    footer={<button type="button" className="ut-button secondary" onClick={onClose}>닫기</button>}>
    {steps.length ? <ol className="lra-progress">{steps.map((step, i) => <li key={step.key}>
      <div><strong>{i + 1}. {step.title}</strong><span className={`ut-badge ${BADGE[step.badgeVariant]}`}>{step.badgeLabel}</span>{step.updatedAt && <time>{step.updatedAt}</time>}</div>
      <p>{reason(step)}</p>
    </li>)}</ol> : <p className="lra-note">아직 기록된 단계가 없어요.</p>}
    <div className="lra-notice" role="note"><Info size={20} strokeWidth={1.5} aria-hidden />
      <div><strong>호출 기록과 오류 원문은 기존 AI 작업 화면에서 봐요</strong><p>개발자용 실행 진단은 새 화면에 옮기지 않았어요. 기능은 기존 화면에서 그대로 쓸 수 있어요.</p></div>
      {onOpenWorkspace && <button type="button" className="ut-button ghost sm" onClick={onOpenWorkspace}>기존 AI 작업 화면 열기</button>}</div>
  </Drawer>
}
