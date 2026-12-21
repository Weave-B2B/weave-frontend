/* 항목 [처리] 메뉴 (실서비스). 지금 실행할 수 있는 동작만 둔다:
 * 계약 범위 판단(고르면 바로 저장) · 이유를 적어 판단 · AI 제안과 계약 근거 보기 · 연결된 확인 질문 · 판단 이력.
 * 항목별 대응(단순 이행·무상 지원 등)은 서버가 저장하지 않아 메뉴에 두지 않는다. 요청 전체의 대응 전략은 최종 검토에서 정한다 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check } from 'lucide-react'
import { PM_SCOPE_LABELS, type PmScopeChoice } from '../ai-workspace/ai-task/AiTaskOverlays'

export type ProcessMenuState = { key: string; from: 'bar' | 'row'; trigger: HTMLElement }
export const SCOPE_CHOICES: PmScopeChoice[] = ['IN_SCOPE', 'OUT_OF_SCOPE', 'UNCLEAR']
export const STRATEGY_NOTE = '요청 전체의 대응 전략(유상 변경 합의·맞교환·무상 지원)은 최종 검토에서 정해요.'
/** 확정(동결)된 검토 버전은 서버가 판단 저장을 받지 않는다 */
export const FROZEN_JUDGE_BLOCK = '확정된 검토 버전이라 판단을 바꿀 수 없어요.'
export const UNSAVED_ITEM_BLOCK = '항목 저장이 끝나면 판단할 수 있어요.'

export type ItemMenuModel = {
  /** 번호와 항목 이름 */
  title: string
  /** 마지막 담당자 판단. 없으면 null */
  current: PmScopeChoice | null
  /** 판단을 저장할 수 없는 이유. 저장할 수 있으면 빈 문자열 */
  judgeBlock: string
  /** 이 항목에 연결된 열린 확인 질문 수 */
  questions: number
  hasHistory: boolean
}
export type ItemMenuAction = { id: 'pick'; choice: PmScopeChoice; label: string; current: boolean } | { id: 'reason' | 'detail' | 'question' | 'history' | 'ask-customer'; label: string }

/** 메뉴에 보일 동작. 실행할 수 없는 동작은 넣지 않는다 (비활성 버튼을 나열하지 않는다) */
export function itemMenuActions(model: ItemMenuModel): ItemMenuAction[] {
  const actions: ItemMenuAction[] = []
  if (!model.judgeBlock) {
    for (const choice of SCOPE_CHOICES) actions.push({ id: 'pick', choice, label: PM_SCOPE_LABELS[choice], current: model.current === choice })
    actions.push({ id: 'reason', label: model.current ? '이유를 적어 판단 바꾸기' : '이유를 적어 판단하기' })
  }
  actions.push({ id: 'detail', label: 'AI 제안·계약 근거 보기' })
  if (model.questions) actions.push({ id: 'question', label: `확인 질문 ${model.questions}건 보기` })
  if (model.hasHistory) actions.push({ id: 'history', label: '판단 이력 보기' })
  // 범위를 정하려면 고객 답이 필요할 때: 이 항목을 묻는 회신 메일을 바로 쓴다 (보내기는 메일 창에서 담당자가 확인)
  actions.push({ id: 'ask-customer', label: '고객에게 문의 메일 쓰기' })
  return actions
}

export function ItemActionMenu({ menu, model, onAction, onClose }: {
  menu: ProcessMenuState; model: ItemMenuModel; onAction: (action: ItemMenuAction) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 })
  const actions = itemMenuActions(model)
  const picks = actions.filter((a) => a.id === 'pick')
  const reason = actions.find((a) => a.id === 'reason')
  const views = actions.filter((a) => a.id !== 'pick' && a.id !== 'reason')
  useLayoutEffect(() => {
    const rect = menu.trigger.getBoundingClientRect()
    const right = Math.max(8, window.innerWidth - rect.right)
    const height = ref.current?.offsetHeight ?? 0
    // 아래에 안 들어가면 위로, 위에도 안 들어가면 화면 안에 맞춘다
    setPos(menu.from !== 'bar' && rect.bottom + 4 + height <= window.innerHeight - 8 ? { top: rect.bottom + 4, right }
      : rect.top - 8 - height >= 8 ? { bottom: window.innerHeight - rect.top + 8, right } : { top: Math.max(8, window.innerHeight - 8 - height), right })
    ;(ref.current?.querySelector<HTMLButtonElement>('button') ?? ref.current)?.focus()
  }, [menu.trigger, menu.from])
  useEffect(() => {
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node) && !menu.trigger.contains(event.target as Node)) onClose() }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [menu.trigger, onClose])
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus()
  }
  return <div ref={ref} className="utr-process lra-process" role="menu" aria-label={`${model.title} 처리`} tabIndex={-1} style={pos} onKeyDown={onKey}>
    <p className="utr-process-target">{model.title}</p>
    {picks.length > 0 ? <>
      <p className="lra-process-group" id="lra-process-scope">{model.current ? '계약 범위 판단 바꾸기' : '계약 범위 판단'} · 고르면 바로 저장돼요</p>
      {picks.map((a) => a.id === 'pick' && <button key={a.choice} type="button" role="menuitemradio" aria-checked={a.current} aria-describedby="lra-process-scope" onClick={() => onAction(a)}>
        <span className="lra-process-check" aria-hidden>{a.current && <Check size={16} strokeWidth={1.5} />}</span>{a.label}{a.current && <small>지금 판단</small>}</button>)}
    </> : <p className="lra-process-note">{model.judgeBlock}</p>}
    {reason && <button type="button" role="menuitem" onClick={() => onAction(reason)}>{reason.label}</button>}
    <hr />
    {views.map((a) => <button key={a.id} type="button" role="menuitem" onClick={() => onAction(a)}>{a.label}</button>)}
    <p className="lra-process-note lra-process-foot">{STRATEGY_NOTE}</p>
  </div>
}
