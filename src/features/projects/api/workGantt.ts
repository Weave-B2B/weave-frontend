import { dateDay } from '../projectSchedule'
import type { WorkItem } from './linkedWork'

export type GanttMark = { kind: 'bar' | 'dot' | 'none'; offset: number; length: number }
export type GanttMonth = { label: string; offset: number; length: number }
export type GanttPlan = { from: string; days: number; dayWidth: number; todayOffset: number | null; months: GanttMonth[]; marks: GanttMark[] }

const MAX_DAYS = 730
const isoDay = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)

/**
 * 업무 타임라인: 막대는 시작일(Jira 시작일 필드, 없으면 생성일)~마감일.
 * 마감일이 없으면 시작일에 동그라미, 날짜가 하나도 없으면 표시하지 않는다.
 * 기간은 업무 날짜와 오늘을 모두 담고 앞 3일·뒤 7일 여유를 둔다(최대 730일).
 */
export function workGantt(items: {startDate?: string | null; dueDate: string | null}[], today: string): GanttPlan {
  const now = dateDay(today)
  const spans = items.map(item => {
    const due = dateDay(item.dueDate), start = dateDay(item.startDate)
    if (due !== null) return {kind: 'bar' as const, from: start !== null && start <= due ? start : due, to: due}
    if (start !== null) return {kind: 'dot' as const, from: start, to: start}
    return null
  })
  const points = [...spans.flatMap(s => s ? [s.from, s.to] : []), ...(now !== null ? [now] : [])]
  const first = points.length ? Math.min(...points) - 3 : (now ?? 0)
  const days = points.length ? Math.min(MAX_DAYS, Math.max(...points) + 7 - first + 1) : 30
  const dayWidth = days <= 45 ? 32 : days <= 120 ? 16 : days <= 365 ? 8 : 4
  const marks = spans.map((s): GanttMark => {
    if (!s) return {kind: 'none', offset: 0, length: 0}
    const offset = Math.max(0, s.from - first), end = Math.min(days - 1, s.to - first)
    if (end < 0 || offset > days - 1) return {kind: 'none', offset: 0, length: 0}
    return {kind: s.kind, offset, length: end - offset + 1}
  })
  const months: GanttMonth[] = []
  for (let i = 0; i < days; i++) {
    const day = isoDay(first + i)
    if (i === 0 || day.endsWith('-01')) months.push({label: `${day.slice(0, 4)}.${day.slice(5, 7)}`, offset: i, length: 0})
    months[months.length - 1].length++
  }
  const todayOffset = now !== null && now >= first && now < first + days ? now - first : null
  return {from: isoDay(first), days, dayWidth, todayOffset, months, marks}
}

/** 타임라인 날짜 칸 i의 yyyy-MM-dd */
export const ganttDay = (plan: GanttPlan, index: number) => isoDay((dateDay(plan.from) ?? 0) + index)

/** 타임라인 행. item이 없으면 목록에 없는 상위 업무(에픽)를 키로만 보여 주는 묶음 행이다 */
export type GanttNode = {
  key: string; item: WorkItem | null; depth: number; parentKey: string | null; childCount: number
  startDate: string | null; dueDate: string | null
  /** 자기 날짜가 없어 하위 업무 기간으로 그린 막대 */ rollup: boolean
}

/**
 * Jira 타임라인처럼 상위 업무(에픽) 아래에 하위 업무를 묶는다. 순서는 목록 순서를 따른다.
 * 상위 업무가 목록에 없으면 그 키로 묶음 행을 만든다. 자기 마감일이 없는 상위 행은 하위 업무 전체 기간으로 그린다.
 */
export function workTree(items: WorkItem[]): GanttNode[] {
  const byKey = new Map(items.map(item => [item.issue.key, item]))
  const children = new Map<string, WorkItem[]>(), roots: string[] = []
  for (const item of items) {
    const parent = item.issue.parent_key
    if (parent && parent !== item.issue.key) {
      if (!children.has(parent)) { children.set(parent, []); if (!byKey.has(parent)) roots.push(parent) }
      children.get(parent)!.push(item)
    } else roots.push(item.issue.key)
  }
  const nodes: GanttNode[] = [], seen = new Set<string>()
  const span = (key: string, guard = new Set<string>()): {start: string | null; due: string | null} => {
    if (guard.has(key)) return {start: null, due: null}
    guard.add(key)
    let start: string | null = null, due: string | null = null
    for (const child of children.get(key) || []) {
      const own = {start: child.startDate || null, due: child.dueDate || null}
      const sub = children.has(child.issue.key) ? span(child.issue.key, guard) : {start: null, due: null}
      for (const d of [own.start, sub.start, own.due, sub.due]) if (d && (!start || d < start)) start = d
      for (const d of [own.due, sub.due, own.start, sub.start]) if (d && (!due || d > due)) due = d
    }
    return {start, due}
  }
  const visit = (key: string, depth: number, parentKey: string | null) => {
    if (seen.has(key)) return
    seen.add(key)
    const item = byKey.get(key) ?? null, kids = (children.get(key) || []).filter(child => !seen.has(child.issue.key))
    const rolled = kids.length && !item?.dueDate ? span(key) : null
    nodes.push({key, item, depth, parentKey, childCount: kids.length,
      startDate: rolled ? rolled.start : item?.startDate ?? null, dueDate: rolled ? rolled.due : item?.dueDate ?? null, rollup: !!rolled})
    for (const kid of kids) visit(kid.issue.key, depth + 1, key)
  }
  for (const key of roots) visit(key, 0, null)
  for (const item of items) visit(item.issue.key, 0, null)
  return nodes
}

/** 접힌 행의 하위 행을 뺀다 */
export function visibleNodes(nodes: GanttNode[], collapsed: Set<string>): GanttNode[] {
  const hidden = new Set<string>()
  return nodes.filter(node => {
    if (node.parentKey && (hidden.has(node.parentKey) || collapsed.has(node.parentKey))) { hidden.add(node.key); return false }
    return true
  })
}
