/* 무상 지원으로 확정한 항목의 영향 메모(L1)와 최소 협의 기록(L2). 상세 산정·견적·청구를 만들지 않고, 고객에게 보내지 않는다.
 * UT 모의 저장: snapshot.local에만 두어 진행자 초기화로 함께 지워진다 */
import { useState } from 'react'
import { Info } from 'lucide-react'
import type { UtAction, UtRequest, UtRequestItem, UtSnapshot } from '../contract'
import { UtButton, UtModal } from '../ui'
import { takeFault, virtualNow } from './actions'

const LOCAL_KEY = 'requests.free'
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const IMPACT_SIZES = [
  { id: '거의 없음', description: '기존 작업 안에서 처리해요' },
  { id: '작음', description: '반나절 안쪽의 추가 작업이 있어요' },
  { id: '확인 필요', description: '크기를 아직 모르면 상세 산정으로 바꿔요' },
] as const
export type ImpactSize = (typeof IMPACT_SIZES)[number]['id']
export type FreeImpact = { size: ImpactSize; note: string; at: string }
export type FreeAgreement = { method: string; scope: string; at: string }
export type FreeRecord = { impact?: FreeImpact; agreement?: FreeAgreement }

const records = (snapshot: UtSnapshot) => (snapshot.local[LOCAL_KEY] || {}) as Record<string, FreeRecord>
const key = (requestId: string, itemId: string) => `${requestId}/${itemId}`
export const freeRecord = (snapshot: UtSnapshot, requestId: string, itemId: string): FreeRecord => records(snapshot)[key(requestId, itemId)] || {}

/** 고객 확인 근거. 실제 메일·메모가 연결되기 전까지 요청 원문 수신 경로와 직접 적는 메모를 고른다 */
const methodsFor = (request: UtRequest) => [
  { id: 'mail', label: `${request.requester} ${request.channel === 'mail' ? '메일' : '메시지'}`, quote: request.id === 'CR-042' ? 'VIP SMS는 문구 1종으로 무상 진행 좋습니다' : '' },
  { id: 'memo', label: '통화 · 회의 메모', quote: '' },
]

async function save(snapshot: UtSnapshot, dispatch: (action: UtAction) => void, requestId: string, itemId: string, fault: string, patch: (current: FreeRecord) => FreeRecord) {
  await wait(800)
  if (takeFault(fault)) return false
  const all = records(snapshot)
  dispatch({ type: 'setLocal', key: LOCAL_KEY, value: { ...all, [key(requestId, itemId)]: patch(all[key(requestId, itemId)] || {}) } })
  return true
}

type DialogProps = { request: UtRequest; item: UtRequestItem; snapshot: UtSnapshot; dispatch: (action: UtAction) => void; onClose: () => void }

function useSaving(onClose: () => void) {
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (task: () => Promise<boolean>) => {
    if (saving) return
    setSaving(true); setFailed(false)
    const ok = await task()
    setSaving(false)
    if (ok) onClose(); else setFailed(true)
  }
  return { saving, failed, run, close: () => { if (!saving) onClose() } }
}

function Notice({ title, text }: { title: string; text: string }) {
  return <div className="ute-notice info"><Info size={20} strokeWidth={1.5} aria-hidden /><div><strong>{title}</strong><p>{text}</p></div></div>
}
function Failed({ show, title }: { show: boolean; title: string }) {
  return show ? <div className="ute-notice danger" role="alert"><Info size={20} strokeWidth={1.5} aria-hidden /><div><strong>{title}</strong><p>적은 내용은 그대로 있어요. 다시 저장해 주세요.</p></div></div> : null
}

export function ImpactMemoDialog({ request, item, snapshot, dispatch, onClose }: DialogProps) {
  const current = freeRecord(snapshot, request.id, item.id).impact
  const [size, setSize] = useState<ImpactSize | undefined>(current?.size)
  const [note, setNote] = useState(current?.note || '')
  const { saving, failed, run, close } = useSaving(onClose)
  return <UtModal title={`${item.id} 영향 메모`} width={560} onClose={close} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={close}>취소</UtButton>
    <UtButton variant="primary" disabled={!size || !note.trim() || saving} aria-busy={saving}
      onClick={() => size && run(() => save(snapshot, dispatch, request.id, item.id, 'freeImpact', (r) => ({ ...r, impact: { size, note: note.trim(), at: virtualNow() } })))}>{saving ? '저장 중' : failed ? '다시 저장' : '메모 저장'}</UtButton>
  </>}><div className="ute-dialog">
    <p className="ute-dialog-sub">무상 지원이라 상세 산정은 하지 않아요. 실제로 드는 영향만 짧게 남겨요.</p>
    <Failed show={failed} title="영향 메모를 저장하지 못했어요" />
    <fieldset className="ute-radios" disabled={saving}>
      <legend>영향 크기</legend>
      {IMPACT_SIZES.map((option) => <label key={option.id}>
        <input type="radio" name="utr-impact-size" checked={size === option.id} onChange={() => setSize(option.id)} />
        <span><strong>{option.id}</strong><small>{option.description}</small></span>
      </label>)}
    </fieldset>
    <label className="ute-field"><span>영향 메모</span>
      <textarea rows={3} value={note} disabled={saving} placeholder="예) 템플릿 1종 추가 · 약 3시간 예상" onChange={(e) => setNote(e.target.value)} /></label>
    <Notice title="금액·공수 산정이 아니에요" text="메모는 판단 이력에 남고 예산·청구에 더하지 않아요. 크기가 커지면 상세 산정을 시작해요." />
  </div></UtModal>
}

export function MinimalAgreementDialog({ request, item, snapshot, dispatch, onClose }: DialogProps) {
  const methods = methodsFor(request)
  const current = freeRecord(snapshot, request.id, item.id).agreement
  const [method, setMethod] = useState(methods.find((m) => current?.method.startsWith(m.label))?.id)
  const [scope, setScope] = useState(current?.scope || '')
  const picked = methods.find((m) => m.id === method)
  const { saving, failed, run, close } = useSaving(onClose)
  return <UtModal title={`${item.id} 최소 협의 기록`} width={560} onClose={close} footer={<>
    <UtButton variant="secondary" disabled={saving} onClick={close}>취소</UtButton>
    <UtButton variant="primary" disabled={!picked || !scope.trim() || saving} aria-busy={saving}
      onClick={() => picked && run(() => save(snapshot, dispatch, request.id, item.id, 'freeAgreement', (r) => ({ ...r, agreement: { method: picked.quote ? `${picked.label} "${picked.quote}"` : picked.label, scope: scope.trim(), at: virtualNow() } })))}>{saving ? '저장 중' : failed ? '다시 저장' : '협의 기록 저장'}</UtButton>
  </>}><div className="ute-dialog">
    <p className="ute-dialog-sub">견적 없이 무상 지원 범위만 고객과 확인한 사실을 남겨요. Ziper에서 고객에게 보내지 않아요.</p>
    <Failed show={failed} title="협의 기록을 저장하지 못했어요" />
    <fieldset className="ute-radios" disabled={saving}>
      <legend>확인한 방법</legend>
      {methods.map((m) => <label key={m.id}>
        <input type="radio" name="utr-free-method" checked={method === m.id} onChange={() => setMethod(m.id)} />
        <span><strong>{m.label}</strong>{m.quote && <small>"{m.quote}"</small>}</span>
      </label>)}
    </fieldset>
    <label className="ute-field"><span>확인한 범위</span>
      <textarea rows={3} value={scope} disabled={saving} placeholder="무상으로 하는 범위와, 다시 협의할 조건을 적어요" onChange={(e) => setScope(e.target.value)} /></label>
    <Notice title="합의서·청구를 만들지 않아요" text={`${item.id}만 기록해요. 요청 전체나 다른 항목은 무상으로 바뀌지 않아요.`} />
  </div></UtModal>
}
