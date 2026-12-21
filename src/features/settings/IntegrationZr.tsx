/* 10-6-1~4·18·19 Gmail 연동 · 10-6-9 Jira 연동 · 10-6-10~13 GitHub 연동 새 디자인.
 * 상태·동작은 IntegrationSettings가 그대로 갖고 여기서는 그리기만 한다 (같은 API, 같은 확인 창, 같은 안내 문구 기준) */
import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Search, XCircle } from 'lucide-react'
import { UtBadge, UtButton, UtModal, type UtTone } from '../../demo/ut56/ui'
import type { MailConnection, SenderRule } from './api/mail'
import type { JiraConnection, JiraMapping, JiraProjectOption, JiraSite } from './api/jira'
import type { GithubConnection, GithubRepositoryMapping, GithubRepositoryOption } from './api/github'

/** 12. 21. 06:00 */
const shortTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : `${d.getMonth() + 1}. ${d.getDate()}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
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
  /** 10-6-20·21: 연결 테스트 진행 중인 프로젝트와 마지막 결과(행 아래 Inline) */
  testing?: string | null; testResult?: { projectId: string; ok: boolean; message: string } | null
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
                  <UtButton size="sm" disabled={!p.available} onClick={() => p.onTest(project)}>{p.testing === project.projectId ? '연결 테스트 중…' : '연결 테스트'}</UtButton>
                  {p.canAdminCompany && <UtButton size="sm" disabled={!p.available || (!mapping.sharedWithProject && !!shared && shared.mappingId !== mapping.mappingId)} onClick={() => p.onShare(project, mapping)}>{mapping.sharedWithProject ? '공유 중단' : '팀원에게 조회 공유'}</UtButton>}
                  <UtButton variant="danger" size="sm" disabled={!p.available} onClick={() => p.onDelete(project)}>해제</UtButton></>}
              </div>
            </div>
          </form>
        </td></tr>,
        p.testResult?.projectId === project.projectId && <tr key={project.projectId + ':test'} className="zi-test"><td colSpan={4}>
          <p className={`zr-inline-note ${p.testResult.ok ? 'success' : 'danger'}`} role="status">{p.testResult.ok ? <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />}
            {p.testResult.ok ? '연결 테스트 성공' : '연결 테스트 실패'} · {p.testResult.message}</p></td></tr>]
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

export type GmailZrProps = {
  loading: boolean; available: boolean; syncing: boolean; redirecting: boolean
  connection: MailConnection | null; active: boolean; connected: boolean; delayed: boolean
  rules: SenderRule[]; projects: ProjectOption[]
  onConnect: () => void; onSync: () => void; onDisconnect: () => void; onAddRule: () => void; onToggleRule: (rule: SenderRule) => void
}

/** 10-6-1~4 Gmail 연동 · 10-6-19 인증 대기. 상태 판정과 동작은 기존 Gmail 구획 그대로 */
export function GmailZr(p: GmailZrProps) {
  const status = p.connection?.connectionStatus
  const badge: { tone: UtTone; label: string } = p.redirecting ? { tone: 'brand', label: '연결 중' } : p.loading ? { tone: 'neutral', label: '확인 중' } : p.syncing ? { tone: 'brand', label: '동기화 중' }
    : status === 'ERROR' ? { tone: 'danger', label: '연결 오류' } : status === 'EXPIRED' ? { tone: 'warning', label: '재인증 필요' } : p.delayed ? { tone: 'warning', label: '동기화 지연' }
    : p.active ? { tone: 'success', label: '연결됨' } : p.connected ? { tone: 'neutral', label: '일시 중지' } : { tone: 'neutral', label: '연결 안 됨' }
  return <section className="zi-service" aria-label="Gmail 연동">
    <Head title="Gmail 연동" badge={badge} desc="이메일 수집과 고객 회신·견적서 메일 임시저장 및 발송에 사용해요. 만든 메일은 Gmail에 임시저장되며 자동 발송되지 않아요."
      extra={<>
        {p.connected && <p className="zi-sub">{p.connection?.emailAddress}{p.active ? ` · ${p.connection?.canCompose ? '메일 임시저장·발송 가능' : '메일 임시저장·발송 추가 동의 필요'}` : ''}{p.connection?.lastSyncedAt ? ` · 마지막 동기화 ${shortTime(p.connection.lastSyncedAt)}` : ''}</p>}
        {p.redirecting && <div className="zi-callout info" role="status"><strong>Google 인증 창이 열렸어요</strong><span>인증 창에서 권한을 허용하면 이 화면으로 돌아와요. 창을 닫으면 연결되지 않고 지금 설정은 그대로예요.</span></div>}
        {status === 'EXPIRED' && <p className="zr-inline-note warning" role="status"><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />Google 인증이 만료됐어요. Gmail을 다시 연결해 주세요.</p>}
        {status === 'ERROR' && <p className="zr-inline-note danger" role="status"><XCircle size={16} strokeWidth={1.5} aria-hidden="true" />연결에 오류가 있어요. 상태를 새로고침하거나 다시 연결해 주세요.</p>}
        {p.delayed && <p className="zr-inline-note warning" role="status"><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />마지막 동기화 후 24시간이 지나 새로운 메일을 확인하지 못했을 수 있어요.</p>}
        {p.active && p.connection?.tokenExpiresAt && <p className="zi-sub">인증 만료 예정 · {new Date(p.connection.tokenExpiresAt).toLocaleString('ko-KR')} · Google 인증을 다시 요청할 수 있어요.</p>}
        {p.active && !p.connection?.watching && <p className="zi-sub">실시간 알림이 꺼져 있어요. 수동 동기화를 쓸 수 있어요.</p>}
      </>}
      actions={p.active ? <>
        {!p.connection?.canCompose && <UtButton size="sm" disabled={!p.available} onClick={p.onConnect}>임시저장·발송 권한 연결</UtButton>}
        <UtButton size="sm" disabled={!p.available || p.syncing} onClick={p.onSync}>동기화</UtButton>
        <button type="button" className="zi-text" disabled={!p.available} onClick={p.onDisconnect}>연결 해제</button>
      </> : <>
        <UtButton variant="primary" size="sm" disabled={!p.available || p.redirecting} onClick={p.onConnect}>{p.connected ? '다시 연결' : 'Gmail 연결'}</UtButton>
        {p.connected && <button type="button" className="zi-text" disabled={!p.available} onClick={p.onDisconnect}>연결 해제</button>}
      </>} />
    <div className="zi-subhead"><div><h4>수집 대상 설정</h4><p>발신자 이메일과 수집할 프로젝트를 연결하세요.</p></div><UtButton size="sm" disabled={!p.active || !p.available} onClick={p.onAddRule}>수집 대상 추가</UtButton></div>
    <div className="zi-table-wrap"><table className="zi-table">
      <colgroup><col className="c1" /><col className="c2" /><col className="c3" /><col className="c4" /></colgroup>
      <thead><tr><th>발신자 이메일</th><th>프로젝트</th><th>수집 상태</th><th>관리</th></tr></thead>
      <tbody>{!p.rules.length ? <tr><td colSpan={4} className="zi-empty">{p.loading ? '불러오는 중…' : <><strong>등록된 수집 대상이 없어요</strong><span>Gmail을 연결한 뒤 수집할 발신자를 추가해 주세요.</span></>}</td></tr>
        : p.rules.map((rule) => <tr key={rule.mailSenderRuleId}>
          <td>{rule.senderEmail}</td>
          <td>{p.projects.find((project) => project.projectId === rule.projectId)?.projectName || <span className="zi-muted">접근할 수 없는 프로젝트</span>}</td>
          <td>{!rule.enabled ? <UtBadge>수집 중지</UtBadge> : p.active ? <UtBadge tone="success">수집 중</UtBadge> : <UtBadge tone="warning">연결 후 재개</UtBadge>}</td>
          <td><button type="button" className="zi-text" disabled={!p.available || (!rule.enabled && !p.active)} aria-label={`${rule.senderEmail} ${rule.enabled ? '수집 중지' : '수집 재개'}`} onClick={() => p.onToggleRule(rule)}>{rule.enabled ? '수집 중지' : '수집 재개'}</button></td>
        </tr>)}</tbody>
    </table></div>
  </section>
}

/** 10-6-18 Gmail 연결 전 권한 안내. 'Google에서 계속'은 기존 연결 동작(인증 주소로 이동)을 그대로 부른다 */
export function GmailConsent({ busy, onCancel, onContinue }: { busy: boolean; onCancel: () => void; onContinue: () => void }) {
  return <UtModal title="Gmail 연결 전에 확인해 주세요" onClose={() => { if (!busy) onCancel() }} width={480}
    footer={<><UtButton disabled={busy} onClick={onCancel}>취소</UtButton><UtButton variant="primary" disabled={busy} onClick={onContinue}>{busy ? '이동하는 중…' : 'Google에서 계속'}</UtButton></>}>
    <div className="utp-modal-stack zi-consent">
      <p className="utp-muted">Google 화면에서 아래 권한을 요청해요.</p>
      <div><strong>메일 읽기</strong><p>등록된 발신자의 메일만 요청으로 모아요. 다른 메일은 저장하지 않아요.</p></div>
      <div><strong>임시저장</strong><p>고객 회신·견적서 초안을 Gmail 임시보관함에 넣어요.</p></div>
      <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />Google은 임시저장 권한에 보내기 기능을 함께 묶어요. Ziper는 담당자가 Gmail에서 직접 보내기 전에는 메일을 보내지 않아요.</p>
    </div>
  </UtModal>
}

type RuleMove = { kind: 'move' | 'blocked'; from: string } | null
/** 10-6-5 수집 대상 추가 · 메일 동기화 · 10-6-6 Gmail 연결 해제 확인. 저장 동작은 IntegrationSettings가 넘긴 그대로 */
export function MailDialogZr(p: { kind: 'rule' | 'sync' | 'disconnect'; busy: boolean; error: string; projects: ProjectOption[]; projectId: string; sender: string; days: number; ruleMove: RuleMove
  onProjectId: (value: string) => void; onSender: (value: string) => void; onDays: (value: number) => void; onClose: () => void; onAdd: () => void; onSync: () => void; onDisconnect: () => void }) {
  const errorLine = p.error && <p className="zr-inline-note danger" role="alert">{p.error}</p>
  if (p.kind === 'disconnect') return <UtModal title="Gmail 연결을 해제할까요?" onClose={p.onClose} width={400}
    footer={<><UtButton disabled={p.busy} onClick={p.onClose}>취소</UtButton><UtButton variant="danger" disabled={p.busy} onClick={p.onDisconnect}>연결 해제</UtButton></>}>
    <div className="utp-modal-stack"><p className="utp-muted">이 계정의 메일 수집이 멈춰요. 이미 수집된 변경 요청과 원문은 그대로 남아요.</p>{errorLine}</div>
  </UtModal>
  if (p.kind === 'sync') return <UtModal title="메일 동기화" onClose={p.onClose} width={480}
    footer={<><UtButton disabled={p.busy} onClick={p.onClose}>취소</UtButton><UtButton variant="primary" disabled={p.busy} onClick={p.onSync}>{p.busy ? '동기화 중…' : '동기화하기'}</UtButton></>}>
    <div className="utp-modal-stack">
      <p className="utp-muted">등록된 발신자의 메일을 다시 확인해요. 이미 수집한 메일은 중복 등록하지 않아요.</p>
      <label className="utp-field"><span>재수집 기간</span><select className="utp-select-field" value={p.days} onChange={(event) => p.onDays(Number(event.target.value))}><option value={0}>마지막 동기화 이후</option>{[1, 7, 14, 30].map((day) => <option key={day} value={day}>최근 {day}일</option>)}</select>
        <small>기간 재수집은 최근 메일 최대 200건을 확인하고, 마지막 동기화 시각은 바꾸지 않아요.</small></label>
      {errorLine}
    </div>
  </UtModal>
  const blocked = p.ruleMove?.kind === 'blocked'
  return <UtModal title="수집 대상 추가" onClose={p.onClose} width={480}
    footer={<><UtButton disabled={p.busy} onClick={p.onClose}>취소</UtButton><UtButton variant="primary" disabled={p.busy || !p.projects.length || blocked || !p.projectId || !p.sender.trim()} onClick={() => { const form = document.getElementById('zi-rule-form') as HTMLFormElement | null; if (!form || form.reportValidity()) p.onAdd() }}>{p.ruleMove?.kind === 'move' ? '옮기기' : '추가하기'}</UtButton></>}>
    <form id="zi-rule-form" className="utp-modal-stack" onSubmit={(event) => { event.preventDefault(); if (!blocked) p.onAdd() }}>
      <p className="utp-muted">등록된 발신자의 메일만 지정한 프로젝트로 수집해요.</p>
      <label className="utp-field"><span>발신자 이메일</span><input className="utp-select-field" required type="email" value={p.sender} onChange={(event) => p.onSender(event.target.value)} placeholder="name@customer.com" /></label>
      <label className="utp-field"><span>프로젝트</span><select className="utp-select-field" required value={p.projectId} onChange={(event) => p.onProjectId(event.target.value)}><option value="">프로젝트 선택</option>{p.projects.map((project) => <option key={project.projectId} value={project.projectId}>{project.projectName}</option>)}</select></label>
      {p.ruleMove && <p className={`zr-inline-note ${blocked ? 'warning' : 'info'}`} role="status"><Info size={16} strokeWidth={1.5} aria-hidden="true" />{blocked ? `이 발신자는 ${p.ruleMove.from}에서 수집 중이에요. 먼저 목록에서 수집 중지를 눌러 주세요.` : `이 발신자는 ${p.ruleMove.from}에서 수집 중지된 상태예요. 추가하면 선택한 프로젝트로 옮겨지고 수집이 다시 시작돼요.`}</p>}
      {!p.projects.length && <p className="zr-inline-note warning" role="status">선택할 프로젝트가 없어요. 프로젝트를 먼저 만들거나 접근 권한을 요청해 주세요.</p>}
      <p className="zr-inline-note info"><Info size={16} strokeWidth={1.5} aria-hidden="true" />발신자 한 명은 하나의 프로젝트에만 연결할 수 있어요. 프로젝트의 변경 요청 등록 권한이 필요해요.</p>
      {errorLine}
    </form>
  </UtModal>
}
