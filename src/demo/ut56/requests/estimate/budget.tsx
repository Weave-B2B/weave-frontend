/* 합의 금액 예산 기록 (05-B1·B1b·B1f). 예산·정산에 변경 합의 금액으로 기록만 하고 청구·발송은 하지 않는다.
 * 대외 금액이 정해지기 전이면 기록할 수 없고, 확정 전 금액을 0원으로 기록하지 않는다 */
import { CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { UtButton, UtModal } from '../../ui'
import type { QuoteVersion } from './model'

type Props = {
  quote: QuoteVersion; item: string; agreedAt: string; amount: number | null; projectName: string
  saving: boolean; failed: boolean; onClose: () => void; onSubmit: () => void
}

export const budgetAmountLabel = (amount: number | null) => amount == null ? '확정 전' : `${amount.toLocaleString('ko-KR')}원`

export function BudgetDialog({ quote, item, agreedAt, amount, projectName, saving, failed, onClose, onSubmit }: Props) {
  const ready = amount != null
  return <UtModal title="합의 금액을 프로젝트 예산에 기록할까요?" width={560} onClose={onClose}
    footer={<>
      <UtButton variant="secondary" disabled={saving} onClick={onClose}>{ready ? '취소' : '닫기'}</UtButton>
      <UtButton variant="primary" disabled={!ready || saving} aria-busy={saving} onClick={onSubmit}>{saving ? '기록 중' : failed ? '다시 기록' : '예산에 기록'}</UtButton>
    </>}>
    <p className="ute-dialog-sub">예산·정산에 변경 합의 금액으로 기록만 해요. 청구를 만들거나 고객에게 보내지 않아요.</p>
    <dl className="ute-budget">
      <div><dt>합의 <span className="ut-badge">합의</span></dt><dd>견적 v{quote.version} · {item} · {agreedAt} 합의</dd></div>
      <div><dt>금액 <span className="ut-badge">{budgetAmountLabel(amount)}</span></dt>
        <dd>{ready ? `대외 금액 · VAT 포함 · 견적 v${quote.version} 기준` : '대외 금액이 아직 계산되지 않았어요 · 통화, VAT, 산식이 정해지면 채워져요'}</dd></div>
      <div><dt>기록할 곳 <span className="ut-badge">예산</span></dt><dd>{projectName} · 예산·정산 · 변경 합의 금액</dd></div>
    </dl>
    {!ready ? <div className="ute-notice warning" role="status"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden /><div>
      <strong>금액이 정해지지 않아 아직 기록할 수 없어요</strong><p>확정 전 금액을 0원으로 기록하지 않아요. 견적에서 대외 금액이 정해지면 다시 열어 주세요.</p></div></div>
      : failed ? <div className="ute-notice danger" role="alert"><CircleAlert size={20} strokeWidth={1.5} aria-hidden /><div>
        <strong>기록하지 못했어요</strong><p>예산은 바뀌지 않았어요. 고른 내용은 그대로예요. 다시 기록해 주세요.</p></div></div>
      : <div className="ute-notice info"><Info size={20} strokeWidth={1.5} aria-hidden /><div>
        <strong>기록은 되돌리지 않아요</strong><p>잘못 기록했으면 새 기록으로 바로잡아요. 기록한 사람과 시각이 남아요.</p></div></div>}
  </UtModal>
}
