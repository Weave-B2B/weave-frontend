import './project-timeline.css'
import { deadlineLabel, projectSchedule } from './projectSchedule'
export function ProjectTimeline({ start,end }: { start?: string | null;end?: string | null }) {
  const {remaining,elapsedPercent}=projectSchedule(start,end)
  const short=(value:string|null|undefined)=>value?value.slice(5).replace('-','.'):'미확인'
  return <div className="wv-project-timeline"><span>{short(start)} – {short(end)}</span>
    {elapsedPercent!==null && <div className="wv-project-time-track" role="progressbar" aria-label="프로젝트 기간 경과율" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(elapsedPercent)}><i style={{width:`${elapsedPercent}%`}} /></div>}
    <small className={remaining!==null && remaining<0?'late':''}>{deadlineLabel(remaining)}</small>
  </div>
}
