/* Figma 프로젝트 목록: 공통 GNB, 네 요약 카드, 가로 탭·필터, 실제 API 목록. */
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Search, Star } from 'lucide-react'
import { getProjectList,getCustomers,type ProjectListItem,type ProjectListResponse,type ProjectListTab,type ProjectScope } from '../api/projects'
import { errorMessage } from '../api/client'
import { AppFrame } from './appSidebar'
import { AppGnb } from './projectShell'
import { AiActivityPanel } from './aiActivity'
import { CreateProjectModal } from './projects'
import type { ProjectCreationResult } from './ProjectCreationFlow'
import { StatusBadge,type BadgeTone } from './projectRequests'
import { ProjectTimeline } from './ProjectTimeline'
import './project-list.css'

const statusTone:Record<string,BadgeTone>={PREPARING:'neutral',IN_PROGRESS:'ai',COMPLETED:'success',CANCELLED:'danger'}
const statusText:Record<string,string>={PREPARING:'준비 중',IN_PROGRESS:'진행 중',COMPLETED:'완료',CANCELLED:'취소'}
const contractText:Record<string,string>={FIXED_PRICE:'도급 계약',TIME_AND_MATERIAL:'준위임 계약'}
const tabs:[string,string,boolean][]=[['ALL','전체',true],['IN_PROGRESS','진행 중',true],['NEEDS_REVIEW','확인 필요',false],['COMPLETED','완료 및 보관',true],['FAVORITES','즐겨찾기',false]]
export function ProjectListScreen({onOpen,onCreate,onRequests,managers}:{
  onOpen:(projectId:string)=>void
  onCreate:(values:{name:string;client:string;role?:string;start?:string;end?:string;amount?:number;contractType?:'FIXED_PRICE'|'TIME_AND_MATERIAL';projectDescription?:string},pmCompanyMemberId?:string)=>Promise<ProjectCreationResult>
  onRequests:()=>void;onNeedsReview:()=>void;managers?:{id:string;name:string}[]
}) {
  const [creating,setCreating]=useState(false),[activity,setActivity]=useState(false)
  const [scope,setScope]=useState<ProjectScope>('ALL'),[tab,setTab]=useState<ProjectListTab>('ALL')
  const [customer,setCustomer]=useState(''),[search,setSearch]=useState(''),[keyword,setKeyword]=useState('')
  const [page,setPage]=useState(0),[retry,setRetry]=useState(0)
  const [result,setResult]=useState<ProjectListResponse|null>(null)
  const [customers,setCustomers]=useState<string[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true)
  useEffect(()=>{const timer=setTimeout(()=>setKeyword(search.trim()),300);return()=>clearTimeout(timer)},[search])
  useEffect(()=>setPage(0),[scope,tab,customer,keyword])
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('')
    getProjectList({scope,tab,customerName:customer||undefined,keyword:keyword||undefined,page},controller.signal)
      .then(value=>{if(!controller.signal.aborted){setResult(value);setLoading(false)}})
      .catch(reason=>{if(!controller.signal.aborted){setResult(null);setError(errorMessage(reason));setLoading(false)}})
    return()=>controller.abort()
  },[scope,tab,customer,keyword,page,retry])
  useEffect(()=>{const controller=new AbortController()
    getCustomers(scope,controller.signal).then(value=>{if(!controller.signal.aborted)setCustomers(value.customers.map(item=>item.customerName))}).catch(()=>{})
    return()=>controller.abort()
  },[scope,retry])
  if(creating)return <CreateProjectModal managers={managers} customers={customers} onClose={()=>{setCreating(false);setRetry(value=>value+1)}}
    onCreate={(project,pm)=>onCreate({name:project.name,client:project.client,start:project.start,end:project.end,contractType:project.contractType,projectDescription:project.projectDescription},pm)} />
  const rows=result?.content||[]
  return <AppFrame sidebar={{active:'프로젝트'}}><div className="wv-pl">
    <AppGnb onBack={()=>window.history.back()} />
    <main className="wv-pl-main"><header className="wv-pl-head"><h1>프로젝트</h1><div className="wv-pl-actions">
      <button type="button" className="wv-pl-button" onClick={onRequests}>변경 요청 보기</button>
      <button type="button" className="wv-pl-button primary" onClick={()=>setCreating(true)}>새 프로젝트 생성</button>
      <button type="button" className="wv-pl-icon" disabled aria-label="프로젝트 메뉴" title="추가 메뉴 준비 중"><Ellipsis size={18}/></button>
    </div></header>
    <div className="wv-pl-section-label"><strong>지금 확인할 일</strong><span>{scope==='MINE'?'내 프로젝트':'회사 프로젝트'} 기준 · 요청과 검토 항목은 구분해서 표시합니다.</span></div>
    <section className="wv-pl-metrics" aria-label="지금 확인할 일">
      <SummaryCard title="확인이 필요한 프로젝트" value="-" detail="확인 필요 현황은 아직 확인할 수 없습니다." action="확인 필요 프로젝트만 보기"/>
      <SummaryCard title="내가 검토할 요청" value="-" detail="담당자별 검토 현황은 아직 확인할 수 없습니다." action="검토할 일 열기"/>
      <SummaryCard title="문서 변경 후 재검토" value="-" detail="문서 변경 후 재검토 현황은 아직 확인할 수 없습니다." action="AI Workspace에서 확인"/>
      <SummaryCard title="AI 작업 확인" value="-" detail="실행 현황은 AI 작업 화면에서 확인할 수 있습니다." action="AI 작업 현황 열기" onClick={()=>setActivity(true)}/>
    </section>
    <p className="wv-pl-summary-note">요청 수와 검토 항목 수는 다른 기준입니다. 공수·비용·마진 지표는 이 목록에 표시하지 않습니다.</p>
    <section className="wv-pl-list" aria-label="프로젝트 목록"><div className="wv-pl-toolbar">
      <nav className="wv-pl-tabs" aria-label="프로젝트 상태">{tabs.map(([id,label,enabled])=><button key={id} type="button" disabled={!enabled} aria-current={tab===id?'page':undefined} className={tab===id?'active':''} onClick={()=>setTab(id as ProjectListTab)} title={!enabled?'집계·저장 기능 준비 중':undefined}>{label}</button>)}</nav>
      <label className="wv-pl-search-inline"><Search size={16}/><input aria-label="프로젝트 검색" type="search" placeholder="프로젝트 검색" value={search} onChange={event=>setSearch(event.target.value)}/></label>
      <button type="button" className="wv-pl-button" disabled title="현재 서버는 등록순으로 조회합니다">정렬<ChevronDown size={14}/></button>
      <div className="wv-pl-filters"><select aria-label="고객사" value={customer} onChange={event=>setCustomer(event.target.value)}><option value="">고객사</option>{customers.map(name=><option key={name}>{name}</option>)}</select>
        <select aria-label="계약 유형" disabled title="계약 유형 조회 조건 연결 준비 중"><option>계약 유형</option></select>
        <label className="wv-pl-mine">내 프로젝트<input role="switch" aria-label="내 프로젝트" type="checkbox" checked={scope==='MINE'} onChange={event=>setScope(event.target.checked?'MINE':'ALL')}/></label>
      </div></div>
      <p className="wv-pl-condition">표시 조건 · {tabs.find(([id])=>id===tab)?.[1]}{customer?` · ${customer}`:''} · 현재 등록순입니다.{tab==='COMPLETED'?' 현재는 완료 프로젝트만 표시합니다.':''}</p>
      {error?<p className="wv-pl-state" role="alert">프로젝트 목록을 불러오지 못했습니다. {error}<button className="wv-pl-link" onClick={()=>setRetry(value=>value+1)}>다시 시도</button></p>:
      <div className="wv-pl-scroll"><table className="wv-pl-table"><thead><tr><th>프로젝트</th><th>상태</th><th>기간·마감</th><th>미해결 변경 요청</th><th>현재 기준선</th><th>확인 사항</th><th>최근 갱신</th><th><span className="wv-sr-only">즐겨찾기·메뉴</span></th></tr></thead>
      <tbody>{rows.map(item=><ProjectRow key={item.projectId} item={item} onOpen={onOpen}/>)}</tbody></table></div>}
      {!error&&!rows.length&&<p className="wv-pl-state">{loading?'프로젝트를 불러오는 중입니다.':'조건에 맞는 프로젝트가 없습니다.'}</p>}
      {result&&result.totalPages>1&&<nav className="wv-pl-pager" aria-label="페이지"><button className="wv-pl-button" disabled={page===0} onClick={()=>setPage(value=>value-1)}><ChevronLeft size={16}/>이전</button><span>{page+1}/{result.totalPages} · 전체 {result.totalElements}개</span><button className="wv-pl-button" disabled={page+1>=result.totalPages} onClick={()=>setPage(value=>value+1)}>다음<ChevronRight size={16}/></button></nav>}
    </section></main>{activity&&<AiActivityPanel onClose={()=>setActivity(false)}/>}
  </div></AppFrame>
}
function SummaryCard({title,value,detail,action,onClick}:{title:string;value:string;detail:string;action:string;onClick?:()=>void}){
 return <article className="wv-pl-metric"><p>{title}</p><strong>{value}</strong><span>{detail}</span><button type="button" className="wv-pl-link" disabled={!onClick} onClick={onClick}>{action}<ChevronRight size={14}/></button></article>
}
function ProjectRow({item,onOpen}:{item:ProjectListItem;onOpen:(id:string)=>void}){
 return <tr tabIndex={0} onClick={()=>onOpen(item.projectId)} onKeyDown={event=>{if(event.target===event.currentTarget&&event.key==='Enter')onOpen(item.projectId)}}>
  <td className="wv-pl-name"><strong>{item.projectName}</strong><small>{item.customerName} · {item.contractType?contractText[item.contractType]:'계약 유형 미확인'}</small></td>
  <td><StatusBadge tone={statusTone[item.projectStatus]}>{statusText[item.projectStatus]}</StatusBadge></td>
  <td><ProjectTimeline start={item.startDate} end={item.endDate}/></td>
  <td>{item.openChangeRequestCount===undefined?'확인할 수 없음':`미해결 ${item.openChangeRequestCount}건`}</td>
  <td>{item.currentBaseline===undefined?'확인할 수 없음':item.currentBaseline===null?'기준선 없음':`V${item.currentBaseline.baselineVersionNo}`}</td>
  <td>{item.needsReviewCount==null?<small>확인 정보 없음</small>:item.needsReviewCount>0?<small className="attention">확인 필요 {item.needsReviewCount}건</small>:<small>확인 필요 없음</small>}</td>
  <td><small title="최근 갱신 시각 조회 기능 준비 중">—</small></td>
  <td><div className="wv-pl-row-actions" onClick={event=>event.stopPropagation()}><button className="wv-pl-icon" type="button" disabled aria-label={`${item.projectName} 즐겨찾기`} title="즐겨찾기 저장 기능 준비 중"><Star size={17}/></button><button className="wv-pl-icon" type="button" disabled aria-label={`${item.projectName} 더보기`} title="추가 메뉴 준비 중"><Ellipsis size={17}/></button></div></td>
 </tr>
}
