import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { errorMessage } from '../../shared/api/client'
import { today } from '../../shared/lib/format'
import { saveMarginBasis, type MarginPreview } from './api/projectMargin'
export function budgetIncluded(preview: MarginPreview | null, agreementIds: string[]) {
  return !!preview?.basis && preview.status !== 'BASIS_STALE' && agreementIds.length > 0 && agreementIds.every(id=>preview.basis!.includedAgreementIds.includes(id))
}
export function BudgetBasisSettings({projectId,current,contractAmount,onSaved}:{projectId:string;current:MarginPreview;contractAmount:number|null;onSaved:()=>void}) {
  const [open,setOpen]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('')
  if(current.status==='UNSUPPORTED_CONTRACT')return <p>예상 원가·마진 기준은 현재 원화 도급 계약에서 등록할 수 있습니다.</p>
  return <><button className="wv-pd-button" onClick={()=>{setError('');setOpen(true)}}>{current.basis?'예산 기준 수정':'예산 기준 등록'}</button>{open&&<Modal label="예산 기준 등록" className="wv-final-impact-dialog" onClose={()=>{if(!saving)setOpen(false)}}><h2>예산 기준 등록</h2><p>확정된 고객 합의를 모두 포함한 계약 매출과 예상 총원가를 입력합니다. 실제 집행 원가나 AI 추정값이 자동으로 저장되지는 않습니다.</p><form onSubmit={event=>{
    event.preventDefault();const form=new FormData(event.currentTarget);const revenue=String(form.get('revenue')).trim(),cost=String(form.get('cost')).trim()
    if(!/^\d{1,16}(\.\d{1,2})?$/.test(revenue)||!/^\d{1,16}(\.\d{1,2})?$/.test(cost)){setError('금액은 소수점 두 자리 이하의 0 이상 숫자로 입력해 주세요.');return}
    setSaving(true);setError('');void saveMarginBasis(projectId,{expectedRevision:current.basis?.revision??0,asOf:String(form.get('date')),contractRevenue:revenue,expectedDirectCost:cost,includedAgreementIds:current.agreements.map(a=>a.agreementId)}).then(()=>{setOpen(false);onSaved()}).catch(reason=>setError(errorMessage(reason))).finally(()=>setSaving(false))
  }}><fieldset disabled={saving}><label>기준일<input name="date" type="date" required min={current.basis?.asOf} max={today()} defaultValue={today()}/></label><label>유효 계약 매출 (KRW · VAT 별도)<input name="revenue" inputMode="decimal" required defaultValue={current.basis?.contractRevenue??contractAmount??''}/></label><label>예상 총원가 (KRW)<input name="cost" inputMode="decimal" required defaultValue={current.basis?.expectedDirectCost??''}/></label>{current.agreements.length>0&&<label><input type="checkbox" required/>확정 합의 {current.agreements.length}건을 입력한 매출·원가와 기준일에 모두 반영했습니다.</label>}</fieldset>{error&&<p role="alert">{error}</p>}<div className="wv-final-impact-dialog__actions"><button type="button" disabled={saving} onClick={()=>setOpen(false)}>취소</button><button disabled={saving}>{saving?'저장 중…':'예산 기준 저장'}</button></div></form></Modal>}</>
}
