import type { BillingRecord } from './data'

export type BillingTab = 'records' | 'pending' | 'unpaid'
export const BILLING_TABS: { id: BillingTab; label: string }[] = [{ id: 'records', label: '청구 기록' }, { id: 'pending', label: '청구 전' }, { id: 'unpaid', label: '미입금' }]
export const isBillingTab = (value?: string): value is BillingTab => BILLING_TABS.some((tab) => tab.id === value)
export const NO_DECISION = '없음'

export type BillingSort = 'latest' | 'oldest'
export type BillingFilter = { projects: string[]; decisions: string[] }
export const emptyBillingFilter: BillingFilter = { projects: [], decisions: [] }

export const md = (iso: string) => { const [, month, day] = iso.split('-').map(Number); return `${month}. ${day}.` }

/** 청구 전: 정산은 확정됐지만 청구 기록이 없다. 미입금: 청구 기록은 있지만 입금 기록이 없다 */
export type BillingStage = 'open' | 'pending' | 'unpaid' | 'paid'
const STAGE_LABEL: Record<BillingStage, string> = { open: '정산 전', pending: '청구 전', unpaid: '미입금', paid: '입금 확인' }
export const billingStage = (record: BillingRecord): BillingStage =>
  record.billedAt ? (record.paidAt ? 'paid' : 'unpaid') : record.settledAt ? 'pending' : 'open'
export const inTab = (record: BillingRecord, tab: BillingTab) =>
  tab === 'records' ? record.billedAt !== null : billingStage(record) === tab
export const stageLabel = (record: BillingRecord) => STAGE_LABEL[billingStage(record)]

/** 청구 전 탭은 정산일, 나머지는 청구일로 줄 세운다 */
export const sortKey = (tab: BillingTab) => tab === 'pending' ? 'settledAt' : 'billedAt'
export const sortLabel = (tab: BillingTab, sort: BillingSort) => `${tab === 'pending' ? '정산일' : '청구일'} ${sort === 'latest' ? '최신 순' : '오래된 순'}`

export const billingRows = (records: BillingRecord[], tab: BillingTab, filter: BillingFilter, sort: BillingSort) => {
  const key = sortKey(tab)
  return records
    .filter((record) => inTab(record, tab))
    .filter((record) => !filter.projects.length || filter.projects.includes(record.projectId))
    .filter((record) => !filter.decisions.length || filter.decisions.includes(record.decision || NO_DECISION))
    .sort((a, b) => (sort === 'latest' ? -1 : 1) * (a[key] || '').localeCompare(b[key] || ''))
}
export const tabCounts = (records: BillingRecord[]) =>
  Object.fromEntries(BILLING_TABS.map((tab) => [tab.id, records.filter((record) => inTab(record, tab.id)).length])) as Record<BillingTab, number>
