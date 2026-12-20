/* 10-6-9 Jira 연동 · 10-6-10~13 GitHub 연동 새 디자인.
 * 상태·동작은 IntegrationSettings가 그대로 갖고 여기서는 그리기만 한다 (같은 API, 같은 확인 창, 같은 안내 문구 기준) */
import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { UtBadge, UtButton, type UtTone } from '../../demo/ut56/ui'
import type { JiraConnection, JiraMapping, JiraProjectOption, JiraSite } from './api/jira'
import type { GithubConnection, GithubRepositoryMapping, GithubRepositoryOption } from './api/github'

type ProjectOption = { projectId: string; projectName: string }
type Status = string | undefined

function statusBadge(loading: boolean, status: Status, active: boolean, connected: boolean): { tone: UtTone; label: string } {
  if (loading) return { tone: 'neutral', label: '확인 중' }
  if (status === 'ERROR') return { tone: 'danger', label: '연결 오류' }
  if (status === 'EXPIRED') return { tone: 'warning', label: '재인증 필요' }
  if (active) return { tone: 'success', label: '계정 연결됨' }
  if (connected) return { tone: 'neutral', label: '일시 중지' }
  return { tone: 'neutral', label: '연결 안 됨' }
}

function Head({ title, badge, desc, extra, actions }: { title: string; badge: { tone: UtTone; label: string }; desc: string; extra?: ReactNode; actions: ReactNode }) {
  return <div className="zi-head">
    <div className="zi-head-text"><h3>{title} <span role="status"><UtBadge tone={badge.tone}>{badge.label}</UtBadge></span></h3><p>{desc}</p>{extra}</div>
    <div className="zi-head-actions">{actions}</div>
  </div>
}

export type JiraZrProps = {
  companyId?: string; loading: boolean; available: boolean; busy: boolean; canAdminCompany: boolean
  connection: JiraConnection | null; active: boolean; connected: boolean
  projects: ProjectOption[]; mappings: JiraMapping[]; shared: JiraMapping[]; sites: JiraSite[]; siteProjects: JiraProjectOption[]
  expandedId: string | null; cloudId: string; projectKey: string; loadingProjects: boolean; selected?: JiraProjectOption
  onConnect: (projectId?: string) => void; onDisconnect: () => void; onToggle: (projectId: string) => void; onClose: () => void
  onCloudId: (value: string) => void; onProjectKey: (value: string) => void
  onSave: (project: ProjectOption) => void; onTest: (project: ProjectOption) => void; onShare: (project: ProjectOption, mapping: JiraMapping) => void; onDelete: (project: ProjectOption) => void
}

export function JiraZr(p: JiraZrProps) {
  const badge = statusBadge(p.loading, p.connection?.connectionStatus, p.active, p.connected)
  return <section className="zi-service" aria-label="Jira 연동">
    <Head title="Jira 연동" badge={badge} desc="AI 분석을 위한 작업 진행 자료 조회 (개인 또는 프로젝트 공용 연결) · 접근 범위 읽기 전용"
      extra={<>
        {p.active && <p className="zi-sub">{p.connection?.accountLabel ? `${p.connection.accountLabel} · ` : ''}연결된 프로젝트 {p.mappings.length}건 · 연결된 Jira 사이트 {p.sites.length}개</p>}
        {p.connection?.connectionStatus === 'EXPIRED' && <p className="zi-callout warning" role="status">Jira 인증이 만료됐어요. 다시 연결해 주세요.</p>}
        {p.connection?.connectionStatus === 'ERROR' && <p className="zi-callout danger" role="status">Jira 연결에 오류가 있어요. 상태를 새로고침하거나 다시 연결해 주세요.</p>}
      </>}
      actions={<>
        {!p.active && <UtButton variant="primary" size="sm" disabled={!p.available} onClick={() => p.onConnect()}>{p.connected ? '다시 연결' : 'Jira 연결'}</UtButton>}
        {p.connected && <button type="button" className="zi-text" disabled={!p.available} onClick={p.onDisconnect}>연결 해제</button>}
      </>} />
    {p.companyId && p.connected && <div className="zi-table-wrap"><table className="zi-table">
      <colgroup><col className="c1" /><col className="c2" /><col className="c3" /><col className="c4" /></colgroup>
      <thead><tr><th>Ziper 프로젝트</th><th>Jira 프로젝트</th><th>연결</th><th>관리</th></tr></thead>
      <tbody>{!p.projects.length ? <tr><td colSpan={4} className="zi-empty">{p.loading ? '불러오는 중…' : '접근 가능한 Ziper 프로젝트가 없어요.'}</td></tr> : p.projects.map((project) => {
        const mapping = p.mappings.find((m) => m.projectId === project.projectId)
        const shared = p.shared.find((m) => m.projectId === project.projectId)
        const open = p.expandedId === project.projectId
        return [<tr key={project.projectId} className={open ? 'is-open' : ''}>
          <td><strong>{project.projectName}</strong></td>
          <td>{mapping ? <><span>{mapping.jiraProjectKey}{mapping.jiraProjectName ? ` · ${mapping.jiraProjectName}` : ''}</span><small>{mapping.siteUrl.replace(/^https?:\/\//, '')}{mapping.lastTestedAt ? ` · 마지막 테스트 ${new Date(mapping.lastTestedAt).toLocaleString('ko-KR')}` : ''}</small></>
            : shared ? <><span>{shared.jiraProjectKey}</span><small>공용 Jira · 조회 전용</small></> : <span className="zi-muted">연결된 Jira 프로젝트 없음</span>}</td>
          <td>{mapping ? <UtBadge tone="brand">{mapping.sharedWithProject ? '공용 연결' : '개인 연결'}</UtBadge> : shared ? <UtBadge tone="brand">공용 연결</UtBadge> : <UtBadge>연결 전</UtBadge>}</td>
          <td>{!p.active ? <button type="button" className="zi-text" disabled={!p.available} onClick={() => p.onConnect(project.projectId)}>Jira 연결</button>
            : <button type="button" className="zi-text" aria-expanded={open} disabled={!p.available} onClick={() => p.onToggle(project.projectId)}>{mapping ? '매핑 변경' : '개인 연동 설정'}</button>}</td>
        </tr>,
        p.active && open && <tr key={project.projectId + ':detail'} className="zi-detail"><td colSpan={4}>
          <form onSubmit={(event) => { event.preventDefault(); if (p.cloudId && p.projectKey) p.onSave(project) }}>
            <div className="zi-pair">
              <label className="zi-field"><span>Jira 사이트</span><select value={p.cloudId} onChange={(event) => p.onCloudId(event.target.value)} required>
                <option value="">사이트 선택</option>{p.sites.map((site) => <option key={site.cloudId} value={site.cloudId}>{site.name} ({site.url.replace(/^https?:\/\//, '')})</option>)}</select>
                <small>찾는 사이트가 없으면 새 Jira 사이트를 연결해 주세요.</small></label>
              <label className="zi-field"><span>연동할 Jira 프로젝트</span><select value={p.projectKey} onChange={(event) => p.onProjectKey(event.target.value)} disabled={p.loadingProjects || !p.cloudId} required>
                <option value="">{p.loadingProjects ? '불러오는 중…' : 'Jira 프로젝트 선택'}</option>{p.siteProjects.map((item) => <option key={item.projectId} value={item.projectKey}>{item.name} ({item.projectKey})</option>)}</select></label>
            </div>
            {p.selected && <dl className="zi-meta"><dt>Project Key</dt><dd>{p.selected.projectKey}</dd><dt>Project ID</dt><dd>{p.selected.projectId}</dd><dt>접근 범위</dt><dd>읽기 전용</dd><dt>인증 방식</dt><dd>개인 OAuth 2.0</dd></dl>}
            <div className="zi-detail-actions">
              <div><UtButton type="submit" variant="primary" size="sm" disabled={!p.available || !p.cloudId || !p.projectKey}>저장</UtButton><UtButton size="sm" disabled={p.busy} onClick={p.onClose}>취소</UtButton></div>
              <div><button type="button" className="zi-text" disabled={!p.available} onClick={() => p.onConnect(project.projectId)}>새 Jira 사이트 연결</button>
                {mapping && <>
                  <UtButton size="sm" disabled={!p.available} onClick={() => p.onTest(project)}>연결 테스트</UtButton>
                  {p.canAdminCompany && <UtButton size="sm" disabled={!p.available || (!mapping.sharedWithProject && !!shared && shared.mappingId !== mapping.mappingId)} onClick={() => p.onShare(project, mapping)}>{mapping.sharedWithProject ? '공유 중단' : '팀원에게 조회 공유'}</UtButton>}
                  <UtButton variant="danger" size="sm" disabled={!p.available} onClick={() => p.onDelete(project)}>해제</UtButton></>}
              </div>
            </div>
          </form>
        </td></tr>]
      })}</tbody></table></div>}
  </section>
}

export type GithubZrProps = {
  companyId?: string; loading: boolean; available: boolean; busy: boolean
  connection: GithubConnection | null; active: boolean; connected: boolean
  projects: ProjectOption[]; mappings: GithubRepositoryMapping[]; repos: GithubRepositoryOption[]
  expandedId: string | null; selectedIds: number[]; search: string
  onConnect: (projectId?: string) => void; onDisconnect: () => void; onToggle: (projectId: string) => void; onClose: () => void
  onSearch: (value: string) => void; onPick: (repoId: number) => void
  onSave: (project: ProjectOption) => void; onTest: (project: ProjectOption) => void; onDelete: (project: ProjectOption) => void
}

export function GithubZr(p: GithubZrProps) {
  const badge = statusBadge(p.loading, p.connection?.connectionStatus, p.active, p.connected)
  const noAccess = p.active && (!p.connection?.appInstalled || p.repos.length === 0)
  const installs = (p.connection?.installations || []).map((item) => item.accountLogin).filter(Boolean).join(', ')
  const account = p.connection?.accountLabel || p.connection?.accountLogin
  const status = p.connection?.connectionStatus
  const q = p.search.trim().toLowerCase()
  const filtered = p.repos.filter((repo) => !q || repo.fullName.toLowerCase().includes(q) || (repo.description || '').toLowerCase().includes(q))
  return <section className="zi-service" aria-label="GitHub 연동">
    <Head title="GitHub 연동" badge={badge} desc="선택한 GitHub 저장소의 PR, 커밋, 리뷰 및 개발 작업 이력을 AI 변경 요청 분석과 Ziper AI에서 활용해요."
      extra={<>
        {p.active && <p className="zi-sub">{account ? `${account} 계정 · ` : ''}매핑된 저장소 {p.mappings.length}건 · 접근 가능 저장소 {p.repos.length}개{installs ? ` · 설치된 조직/계정 ${installs}` : ''}</p>}
        {noAccess && <p className="zi-callout warning" role="status">GitHub App이 설치된 조직이나 저장소가 아직 없어요. GitHub에서 저장소 접근을 허용하면 여기에서 고를 수 있어요.</p>}
        {status === 'EXPIRED' && <p className="zi-callout warning" role="status">GitHub 인증이 만료됐어요. 다시 연결해 주세요.</p>}
        {status === 'ERROR' && <p className="zi-callout danger" role="status">GitHub 연결에 오류가 있어요. 다시 연결해 주세요.</p>}
      </>}
      actions={<>
        {!p.active ? <UtButton variant="primary" size="sm" disabled={!p.available} onClick={() => p.onConnect()}>{p.connected ? '다시 연결' : 'GitHub 연결'}</UtButton>
          : p.connection?.installUrl && <a className={noAccess ? 'ut-button secondary sm' : 'zi-text'} href={p.connection.installUrl} target="_blank" rel="noopener noreferrer">{noAccess ? '저장소 접근 허용' : 'GitHub 연동 관리'}</a>}
        {p.connected && <button type="button" className="zi-text" disabled={!p.available} onClick={p.onDisconnect}>연결 해제</button>}
      </>} />
    {p.companyId && p.connected && <div className="zi-table-wrap"><table className="zi-table">
      <colgroup><col className="c1" /><col className="c2" /><col className="c3" /><col className="c4" /></colgroup>
      <thead><tr><th>Ziper 프로젝트</th><th>연결된 저장소</th><th>연결</th><th>관리</th></tr></thead>
      <tbody>{!p.projects.length ? <tr><td colSpan={4} className="zi-empty">{p.loading ? '불러오는 중…' : '접근 가능한 Ziper 프로젝트가 없어요.'}</td></tr> : p.projects.map((project) => {
        const mapped = p.mappings.filter((m) => m.projectId === project.projectId)
        const open = p.expandedId === project.projectId
        return [<tr key={project.projectId} className={open ? 'is-open' : ''}>
          <td><strong>{project.projectName}</strong></td>
          <td>{mapped.length ? <span>{mapped[0].fullName}{mapped.length > 1 ? ` 외 ${mapped.length - 1}` : ''}</span> : <span className="zi-muted">연결된 저장소 없음</span>}</td>
          <td>{mapped.length ? <UtBadge tone="brand">{mapped.length}개 연결</UtBadge> : <UtBadge>연결 전</UtBadge>}</td>
          <td>{!p.active ? <button type="button" className="zi-text" disabled={!p.available} onClick={() => p.onConnect(project.projectId)}>GitHub 연결</button>
            : <button type="button" className="zi-text" aria-expanded={open} disabled={!p.available} onClick={() => p.onToggle(project.projectId)}>{mapped.length ? '저장소 변경' : '저장소 선택'}</button>}</td>
        </tr>,
        p.active && open && <tr key={project.projectId + ':detail'} className="zi-detail"><td colSpan={4}>
          <div className="zi-repo-toolbar"><label className="zi-search"><Search size={16} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={p.search} onChange={(event) => p.onSearch(event.target.value)} placeholder="저장소 검색 (예: ziper-api)" aria-label="GitHub 저장소 검색" /></label>
            <span className="zi-muted">선택 {p.selectedIds.length}개 · 직접 선택한 저장소만 AI가 조회해요.</span></div>
          {filtered.length === 0 ? <p className="zi-callout info" role="status">{p.repos.length === 0 ? '접근 가능한 저장소가 없어요. GitHub App 설치 대상을 확인해 주세요.' : '검색어와 일치하는 저장소가 없어요.'}</p>
            : <div className="zi-repo-list">{filtered.map((repo) => <label key={repo.githubRepoId} className="zi-repo">
              <input type="checkbox" checked={p.selectedIds.includes(repo.githubRepoId)} onChange={() => p.onPick(repo.githubRepoId)} />
              <span><strong>{repo.fullName}</strong><small>{repo.isPrivate ? 'Private' : 'Public'} · 기본 브랜치 {repo.defaultBranch || 'main'}{repo.description ? ` · ${repo.description}` : ''}</small></span></label>)}</div>}
          <div className="zi-detail-actions">
            <div><UtButton variant="primary" size="sm" disabled={!p.available || p.repos.length === 0} onClick={() => p.onSave(project)}>저장</UtButton><UtButton size="sm" disabled={p.busy} onClick={p.onClose}>닫기</UtButton></div>
            {mapped.length > 0 && <div>{p.repos.length > 0 && <UtButton size="sm" disabled={!p.available} onClick={() => p.onTest(project)}>연결 테스트</UtButton>}<UtButton variant="danger" size="sm" disabled={!p.available} onClick={() => p.onDelete(project)}>해제</UtButton></div>}
          </div>
        </td></tr>]
      })}</tbody></table></div>}
  </section>
}
