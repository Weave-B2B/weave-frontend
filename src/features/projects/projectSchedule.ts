import { today as seoulToday } from '../../shared/lib/format'

/** Calendar-day calculations in the business timezone; not a measure of task completion. */
export function dateDay(value: string | null | undefined): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year,month,day]=value.split('-').map(Number)
  const ms=Date.UTC(year,month-1,day);const parsed=new Date(ms)
  return parsed.getUTCFullYear()===year && parsed.getUTCMonth()===month-1 && parsed.getUTCDate()===day ? ms/86400000 : null
}
export function projectSchedule(start: string | null | undefined,end: string | null | undefined,today=seoulToday()) {
  const first=dateDay(start),last=dateDay(end),now=dateDay(today)
  const remaining=last!==null && now!==null ? last-now : null
  const elapsedPercent=first!==null && last!==null && now!==null && last>=first
    ? Math.min(100,Math.max(0,last===first ? (now>=last?100:0) : (now-first)/(last-first)*100)) : null
  return { remaining,elapsedPercent }
}
export function deadlineLabel(remaining: number | null) {
  return remaining===null?'마감 미정':remaining===0?'마감 오늘':remaining>0?`마감까지 ${remaining}일`:`마감 ${-remaining}일 지남`
}
