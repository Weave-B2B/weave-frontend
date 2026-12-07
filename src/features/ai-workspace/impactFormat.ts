/* 영향·견적 금액·수치 표시 (KRW 기본) — FinalImpactEstimateScreen·Panels·billing/ProjectFinancialView가 함께 쓴다 */
export const numeric = (value?: number | string | null) => value != null && String(value).trim() && Number.isFinite(Number(value)) ? Number(value) : null
export const amount = (value?: number | string | null, currency = 'KRW') => {
  const parsed = numeric(value)
  return parsed === null ? '—' : `${parsed.toLocaleString('ko-KR', { maximumFractionDigits: 4 })}${currency === 'KRW' ? '원' : ` ${currency}`}`
}
export const percent = (value?: number | string | null) => {
  const parsed = numeric(value)
  return parsed === null ? '—' : parsed.toLocaleString('ko-KR', { style: 'percent', maximumFractionDigits: 2 })
}
