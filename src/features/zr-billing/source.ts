/* 새 디자인 청구 화면의 데이터 입구 (실서비스). 기존 billing 조회 API만 읽는다.
 * 회사 단위 청구 목록 API가 없어 볼 수 있는 프로젝트마다 정산 계획·청구서를 한 번씩 읽는다 (동시 4건, 자동 반복 조회 없음).
 * 청구서 발행·입금 기록 같은 쓰기는 여기서 하지 않는다. 그 기능은 프로젝트 예산·정산 화면에 그대로 있다 */
import { api, ApiError, errorMessage } from '../../shared/api/client'
import { getSettlementPlan, type SettlementPlan } from '../billing/api/settlement'

export type LiveInvoice = { id: string; status: 'DRAFT' | 'ISSUED'; description: string | null; subtotal: number; tax: number; total: number; billingDate: string | null; dueDate: string | null }
export type BillingProject = { id: string; name: string; customer: string }

/** 정산 대상 한 건. 정산 회차(계획 행) 또는 회차에 묶이지 않은 청구서 */
export type LiveBillingRecord = {
  id: string; projectId: string; title: string; basis: string; currency: string
  /** 정산 회차 금액 (VAT 별도). 회차에 묶이지 않은 청구서면 null */ planAmount: number | null
  plannedDate: string | null
  invoice: LiveInvoice | null
  receipt: { receivedAt: string; note: string; actor: string } | null
}
export type LiveBillingStage = 'pending' | 'draft' | 'unpaid' | 'paid'
export const liveStage = (record: LiveBillingRecord): LiveBillingStage =>
  !record.invoice ? 'pending' : record.invoice.status === 'DRAFT' ? 'draft' : record.receipt ? 'paid' : 'unpaid'

export type ProjectFailure = { projectId: string; denied: boolean; message: string }
export type BillingLoad = { records: LiveBillingRecord[]; failures: ProjectFailure[]; fetchedAt: Date }

const path = (projectId: string) => `/api/v1/billing/projects/${encodeURIComponent(projectId)}`

export function toRecords(projectId: string, plan: SettlementPlan, invoices: LiveInvoice[]): LiveBillingRecord[] {
  const receiptOf = (invoiceId: string | null) => (invoiceId && plan.receipts.find((item) => item.invoiceId === invoiceId)) || null
  const invoiceOf = (invoiceId: string | null) => (invoiceId && invoices.find((item) => item.id === invoiceId)) || null
  const linked = new Set(plan.rows.map((row) => row.invoiceId).filter(Boolean))
  const fromPlan = plan.rows.map((row): LiveBillingRecord => ({
    id: `${projectId}:${row.id}`, projectId, title: [row.installment, row.name].filter(Boolean).join(' '), basis: row.basis || '계약 정산 회차', currency: plan.currency,
    planAmount: row.amount, plannedDate: row.billingDate, invoice: invoiceOf(row.invoiceId), receipt: receiptOf(row.invoiceId),
  }))
  const loose = invoices.filter((invoice) => !linked.has(invoice.id)).map((invoice): LiveBillingRecord => ({
    id: `${projectId}:${invoice.id}`, projectId, title: invoice.description || '청구서', basis: '정산 회차에 묶이지 않은 청구서', currency: plan.currency,
    planAmount: null, plannedDate: null, invoice, receipt: receiptOf(invoice.id),
  }))
  return [...fromPlan, ...loose]
}

async function loadProject(projectId: string, signal: AbortSignal) {
  const [plan, invoices] = await Promise.all([
    getSettlementPlan(projectId, signal),
    api<LiveInvoice[]>(`${path(projectId)}/invoices`, { signal }),
  ])
  return toRecords(projectId, plan, invoices)
}

export const liveBillingSource = {
  async load(projectIds: string[], signal: AbortSignal): Promise<BillingLoad> {
    const records: LiveBillingRecord[] = [], failures: ProjectFailure[] = []
    for (let index = 0; index < projectIds.length && !signal.aborted; index += 4) {
      await Promise.all(projectIds.slice(index, index + 4).map(async (projectId) => {
        try { records.push(...await loadProject(projectId, signal)) }
        catch (error) {
          if (signal.aborted) return
          failures.push({ projectId, denied: error instanceof ApiError && (error.status === 403 || error.status === 401), message: errorMessage(error) })
        }
      }))
    }
    if (signal.aborted) throw new DOMException('aborted', 'AbortError')
    return { records, failures, fetchedAt: new Date() }
  },
}
