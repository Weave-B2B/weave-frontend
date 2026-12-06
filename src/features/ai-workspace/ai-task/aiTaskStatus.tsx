/* AI 작업 화면 공통: subview 이름과 상태 배지 (AiTaskSharedShell·Overlays·aiActivity가 함께 쓰는 leaf 모듈) */
import type { BadgeVariant } from './orchestrationRunner'

export type AiTaskSubview = 'workspace' | 'orchestration' | 'runs' | 'logs' | 'chat'

export function AiStatusBadge({ label, variant = 'neutral' }: { label: string; variant?: BadgeVariant }) {
  return <span className={`wv-aitask__badge is-${variant}`}>{label}</span>
}
