import type { ReactNode } from 'react'

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return <label className="wv-field"><span className="wv-field-label">{label}</span>{children}{hint && <small className="wv-field-hint">{hint}</small>}{error && <small className="wv-field-error">{error}</small>}</label>
}
