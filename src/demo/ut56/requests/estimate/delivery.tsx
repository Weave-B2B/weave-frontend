/* 고객 전달 기록 — 이미 고객에게 전달한 사실만 남긴다. Ziper는 아무것도 보내지 않고, 기록해도 합의가 아니다 */
import { useEffect, useRef, useState } from 'react'
import { Info, TriangleAlert, X } from 'lucide-react'
import { UtButton } from '../../ui'
import { DELIVERY_METHODS, type DeliveryInput } from './model'

type Props<M extends string> = { quoteVersion: number; saving: boolean; failed: boolean; onClose: () => void; onSubmit: (input: DeliveryInput<M>) => void
  /** 실서비스는 서버 채널 목록과 날짜·시각 입력을 쓴다 */
  methods?: readonly { id: M; description: string }[]; timeInput?: boolean; nextStep?: string
  /** 제목 아래 안내 (실서비스는 메일 보내기가 따로 있어 '기록만' 남긴다고 알린다) */ intro?: string; title?: string }

export function DeliveryDrawer<M extends string>({ quoteVersion, saving, failed, onClose, onSubmit, methods = DELIVERY_METHODS as unknown as readonly { id: M; description: string }[], timeInput, nextStep = '합의 결과 기록', intro, title = '고객 전달 기록' }: Props<M>) {
  const panel = useRef<HTMLDivElement>(null)
  const [method, setMethod] = useState<M>()
  const [to, setTo] = useState('')
  const [at, setAt] = useState('')
  const [note, setNote] = useState('')
  const ready = !!method && !!to.trim() && !!at.trim()
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    return () => previous?.focus?.()
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return <div className="ute-drawer-dim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div ref={panel} className="ute-drawer" role="dialog" aria-modal="true" aria-labelledby="ute-delivery-title" tabIndex={-1}>
      <header>
        <div><h2 id="ute-delivery-title">{title}</h2><p>{intro ?? `Ziper는 고객에게 보내지 않아요. 이미 전달한 사실만 견적 v${quoteVersion}에 남겨요.`}</p></div>
        <button type="button" className="ut-icon-button" aria-label="닫기" disabled={saving} onClick={onClose}><X size={20} strokeWidth={1.5} /></button>
      </header>
      <div className="ute-drawer-body ute-form">
        {failed && <div className="ute-notice danger" role="alert"><TriangleAlert size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>전달 기록을 저장하지 못했어요</strong><p>적은 내용은 그대로 있어요. 견적 v{quoteVersion}는 바뀌지 않았어요. 다시 저장해 주세요.</p></div></div>}
        <fieldset className="ute-radios" disabled={saving}>
          <legend>전달 방법</legend>
          {methods.map((option) => <label key={option.id}>
            <input type="radio" name="ute-delivery" checked={method === option.id} onChange={() => setMethod(option.id)} />
            <span><strong>{option.id}</strong><small>{option.description}</small></span>
          </label>)}
        </fieldset>
        <label className="ute-field"><span>받은 사람</span>
          <input value={to} disabled={saving} placeholder="누구에게 전달했는지 적어 주세요" onChange={(e) => setTo(e.target.value)} /></label>
        <label className="ute-field"><span>전달 시각</span>
          <input type={timeInput ? 'datetime-local' : undefined} value={at} disabled={saving} placeholder="예: 12. 21. 10:52" onChange={(e) => setAt(e.target.value)} /></label>
        <label className="ute-field"><span>메모 (선택)</span>
          <textarea rows={4} value={note} disabled={saving} placeholder="고객 반응이나 다음 연락 일정을 적어 주세요" onChange={(e) => setNote(e.target.value)} /></label>
        <div className="ute-notice info"><Info size={20} strokeWidth={1.5} aria-hidden />
          <div><strong>기록해도 합의가 아니에요</strong><p>고객 응답과 합의는 '{nextStep}'에서 따로 남겨요. 견적 v{quoteVersion} 내용은 바뀌지 않아요.</p></div></div>
      </div>
      <footer>
        <UtButton variant="secondary" disabled={saving} onClick={onClose}>취소</UtButton>
        <UtButton variant="primary" disabled={!ready || saving} aria-busy={saving} onClick={() => method && onSubmit({ quoteVersion, method, to, at, note })}>
          {saving ? '저장 중' : failed ? '다시 저장' : '전달 기록 저장'}</UtButton>
      </footer>
    </div>
  </div>
}
