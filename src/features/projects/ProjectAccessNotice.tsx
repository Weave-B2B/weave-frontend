import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../../shared/api/client'

type Access = { projectId: string; projectRole: string; readOnly: boolean }
const ProjectAccessContext = createContext<Access | null>(null)
export const useProjectAccess = () => useContext(ProjectAccessContext)
/** Project-local notice, from actual server membership. Email status never determines this banner. */
export function ProjectAccessNotice({ projectId, children, inline = false }: { projectId: string | null; children: ReactNode; inline?: boolean }) {
  const [access, setAccess] = useState<Access | null>(null)
  useEffect(() => {
    setAccess(null)
    if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) return
    const controller=new AbortController()
    const load=() => { void api<Access>(`/api/v1/projects/${encodeURIComponent(projectId)}/access`,{signal:controller.signal})
      .then(value => { if (!controller.signal.aborted) setAccess(value) })
      .catch(() => { if (!controller.signal.aborted) setAccess(null) }) }
    load();window.addEventListener('focus',load)
    return () => {controller.abort();window.removeEventListener('focus',load)}
  },[projectId])
  const currentAccess = access?.projectId === projectId ? access : null
  return <ProjectAccessContext.Provider value={currentAccess}>{!inline && currentAccess?.readOnly && <aside className="cv-readonly-banner pa-readonly-notice" aria-label="프로젝트 읽기 전용 안내"><strong>읽기 전용</strong><span>이 프로젝트에서는 조회만 할 수 있습니다. 변경이 필요하면 프로젝트 관리자에게 권한을 요청해 주세요.</span></aside>}{children}</ProjectAccessContext.Provider>
}
