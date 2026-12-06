import type { ReactNode } from 'react'

/* 상태 뱃지 — ai(Info)·warn(Warning)·neutral(Neutral)·success(Success)·danger(Error) */
export type BadgeTone = 'ai' | 'warn' | 'neutral' | 'success' | 'danger'
export function StatusBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`wv-pd-tag ${tone}`}>{children}</span>
}
