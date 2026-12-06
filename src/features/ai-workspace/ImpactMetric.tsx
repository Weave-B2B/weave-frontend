import type { ReactNode } from 'react'

export function ImpactMetric({ title, value, detail }: { title: string; value: ReactNode; detail?: string }) {
  return <div className="wv-final-impact__metric"><dt>{title}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>
}
