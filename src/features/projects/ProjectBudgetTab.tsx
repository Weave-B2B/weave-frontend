import { useEffect, useState, type ComponentProps } from 'react'
import { ProjectFinancialView } from '../billing/ProjectFinancialView'
import { getProjectDetail, type ProjectDetailData } from './api/projects'
import { errorMessage } from '../../shared/api/client'
import { useProjectAccess } from './ProjectAccessNotice'
export function ProjectBudgetTab({projectId,live,canManage,onOverview,onRequests,onDocs,PlanDialog}:{projectId:string;live:boolean;canManage:boolean;onOverview:()=>void;onRequests:()=>void;onDocs:()=>void;PlanDialog?:ComponentProps<typeof ProjectFinancialView>['PlanDialog']}) {
  const [project,setProject]=useState<{data:ProjectDetailData|null;loading:boolean;error:string}>({data:null,loading:true,error:''})
  const [view,setView]=useState<'budget'|'settlement'>('budget'),[retry,setRetry]=useState(0)
  const access=useProjectAccess()
  useEffect(()=>{const abort=new AbortController();setProject({data:null,loading:true,error:''});if(!live)return;getProjectDetail(projectId,abort.signal).then(data=>{if(!abort.signal.aborted)setProject({data,loading:false,error:''})}).catch(error=>{if(!abort.signal.aborted)setProject({data:null,loading:false,error:errorMessage(error)})});return()=>abort.abort()},[projectId,live,retry])
  if(!live)return <p>로그인한 프로젝트에서 예산과 정산 정보를 조회할 수 있습니다.</p>
  if(project.error)return <div role="alert"><p>{project.error}</p><button onClick={()=>setRetry(n=>n+1)}>다시 시도</button></div>
  return <div className="wv-final-impact wv-project-financial"><ProjectFinancialView projectId={projectId} requestId="" embedded canManage={canManage && access?.projectId===projectId && !access.readOnly} project={project} view={view} setView={setView} onProjectBack={onOverview} onRequestInbox={onRequests} onDocuments={onDocs} PlanDialog={PlanDialog}/></div>
}
