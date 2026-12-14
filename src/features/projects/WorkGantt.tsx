import { useState, type CSSProperties } from 'react'
import { today } from '../../shared/lib/format'
import { workTone, type WorkItem } from './api/linkedWork'
import { ganttDay, visibleNodes, workGantt, workTree } from './api/workGantt'

/** 업무 진행 현황 타임라인. 상위 업무(에픽) 아래에 하위 업무를 묶어 접고 펼 수 있다. 행을 누르면 업무 상세를 연다 */
export function WorkGantt({items, onOpen}: {items: WorkItem[]; onOpen: (key: string) => void}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const now = today(), nodes = workTree(items), rows = visibleNodes(nodes, collapsed)
  // 기간은 접힌 행까지 포함한 전체 기준으로 잡아 접고 펼 때 날짜 축이 움직이지 않게 한다
  const plan = workGantt(nodes, now), index = new Map(nodes.map((node, i) => [node.key, i]))
  const width = plan.days * plan.dayWidth
  const px = (n: number) => `${n * plan.dayWidth}px`
  const showDays = plan.dayWidth >= 16
  const toggle = (key: string) => setCollapsed(old => { const next = new Set(old); if (next.has(key)) next.delete(key); else next.add(key); return next })
  return <div className="wv-work-gantt" style={{'--gantt-width': `${width}px`} as CSSProperties}>
    <div className="wv-work-gantt__row wv-work-gantt__head">
      <div className="wv-work-gantt__name">업무</div>
      <div className="wv-work-gantt__track">
        <div className="wv-work-gantt__months">{plan.months.map(m => <span key={m.offset} style={{left: px(m.offset), width: px(m.length)}}>{m.label}</span>)}</div>
        {showDays && <div className="wv-work-gantt__days">{Array.from({length: plan.days}, (_, i) => { const day = ganttDay(plan, i); return <span key={i} className={i === plan.todayOffset ? 'is-today' : ''} style={{left: px(i), width: px(1)}}>{Number(day.slice(8))}</span> })}</div>}
      </div>
    </div>
    {rows.map(node => {
      const mark = plan.marks[index.get(node.key)!], item = node.item, open = !collapsed.has(node.key)
      const title = item?.issue.title ?? node.key, tone = item ? workTone(item, now) : 'neutral'
      const period = `${node.startDate || '시작일 미정'} ~ ${node.dueDate || '마감일 미정'}`
      return <div key={node.key} className={`wv-work-gantt__row${node.childCount ? ' is-group' : ''}`}>
        <div className="wv-work-gantt__name" style={{paddingLeft: `${8 + node.depth * 20}px`}}>
          {node.childCount
            ? <button type="button" className="wv-work-gantt__toggle" aria-expanded={open} aria-label={`${node.key} 하위 업무 ${node.childCount}건 ${open ? '접기' : '펼치기'}`} onClick={() => toggle(node.key)}><span aria-hidden="true">{open ? '▾' : '▸'}</span></button>
            : <span className="wv-work-gantt__toggle" aria-hidden="true" />}
          <button type="button" className="wv-work-gantt__open" onClick={() => onOpen(node.key)} title={item ? `${node.key} · ${title}` : node.key}><b>{node.key}</b>{item && <span>{title}</span>}{node.childCount > 0 && <small>{node.childCount}</small>}</button>
        </div>
        <div className="wv-work-gantt__track">
          {plan.months.map(m => m.offset > 0 && <i key={m.offset} className="wv-work-gantt__month-line" style={{left: px(m.offset)}} />)}
          {plan.todayOffset !== null && <i className="wv-work-gantt__today" style={{left: px(plan.todayOffset + 0.5)}} />}
          {mark.kind === 'bar' && <button type="button" className={`wv-work-gantt__bar is-${tone}${node.rollup ? ' is-rollup' : ''}`} style={{left: px(mark.offset), width: px(mark.length)}} title={`${title} · ${period}`} onClick={() => onOpen(node.key)}><span>{title}</span></button>}
          {mark.kind === 'dot' && <button type="button" className={`wv-work-gantt__dot is-${tone}`} style={{left: px(mark.offset + 0.5)}} title={`${title} · ${period}`} aria-label={`${title} · ${period}`} onClick={() => onOpen(node.key)} />}
        </div>
      </div>
    })}
  </div>
}
