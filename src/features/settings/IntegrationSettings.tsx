import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, RefreshCw, Unplug, X } from 'lucide-react'
import { errorMessage } from '../../shared/api/client'
import {
  deleteJiraMapping,
  disconnectJira,
  getJiraAuthorizeUrl,
  getJiraConnection,
  jiraAuthorizeTarget,
  jiraCallback,
  listJiraMappings,
  listJiraSiteProjects,
  listJiraSites,
  saveJiraMapping,
  testJiraMapping,
  type JiraConnection,
  type JiraMapping,
  type JiraProjectOption,
  type JiraSite,
} from './api/jira'
import { addSenderRule, disableSenderRule, disconnectMail, getMailAuthorizeUrl, getMailConnection, listSenderRules, mailAuthorizeTarget, mailCallback, syncMail, syncResultMessage, type MailConnection, type SenderRule } from './api/mail'
import { listProjects } from '../projects/api/projects'
import { Modal } from '../../components/Modal'

const JIRA_PENDING_PROJECT_KEY = 'weave.jira.pendingProjectId'

type ProjectOption = { projectId: string; projectName: string }
type ServiceLogoName = 'gmail' | 'jira' | 'slack'

function ServiceLogo({ name }: { name: ServiceLogoName }) {
  if (name === 'gmail') return <svg className={`wv-int-brand-logo wv-int-brand-logo--${name}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M7 13v23" fill="none" stroke="#4285F4" strokeWidth="5" strokeLinecap="round" />
    <path d="M41 13v23" fill="none" stroke="#34A853" strokeWidth="5" strokeLinecap="round" />
    <path d="M7 13 24 26 41 13" fill="none" stroke="#EA4335" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7 36h34" fill="none" stroke="#FBBC04" strokeWidth="5" strokeLinecap="round" />
  </svg>
  if (name === 'jira') return <svg className={`wv-int-brand-logo wv-int-brand-logo--${name}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M27.5 5H12.8c0 6.8 5.5 12.3 12.3 12.3h2.4v2.4c0 6.8 5.5 12.3 12.3 12.3V19.7C39.8 11.6 35.6 5 27.5 5Z" fill="#2684FF" />
    <path d="M20.5 18.5H8.2c0 6.8 5.5 12.3 12.3 12.3h2.4v2.4c0 6.8 5.5 12.3 12.3 12.3V33.2c0-8.1-6.6-14.7-14.7-14.7Z" fill="#0052CC" />
  </svg>
  return <svg className={`wv-int-brand-logo wv-int-brand-logo--${name}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path d="M18 7a4 4 0 1 1 8 0v12h-8V7Zm0 12h-7a4 4 0 1 0 0 8h7v-8Z" fill="#36C5F0" />
    <path d="M41 18a4 4 0 1 1 0 8H29v-8h12Zm-12 0v-7a4 4 0 1 0-8 0v7h8Z" fill="#2EB67D" />
    <path d="M30 41a4 4 0 1 1-8 0V29h8v12Zm0-12h7a4 4 0 1 0 0-8h-7v8Z" fill="#ECB22E" />
    <path d="M7 30a4 4 0 1 1 0-8h12v8H7Zm12 0v7a4 4 0 1 0 8 0v-7h-8Z" fill="#E01E5A" />
  </svg>
}

export function IntegrationSettings({ companyId }: { companyId?: string }) {
  const [connection, setConnection] = useState<MailConnection | null>(null)
  const [rules, setRules] = useState<SenderRule[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [jiraConnection, setJiraConnection] = useState<JiraConnection | null>(null)
  const [jiraSites, setJiraSites] = useState<JiraSite[]>([])
  const [jiraSiteProjects, setJiraSiteProjects] = useState<JiraProjectOption[]>([])
  const [jiraMappings, setJiraMappings] = useState<JiraMapping[]>([])
  const [jiraSectionOpen, setJiraSectionOpen] = useState(false)
  const [expandedJiraProjectId, setExpandedJiraProjectId] = useState<string | null>(null)
  const [jiraCloudId, setJiraCloudId] = useState('')
  const [jiraProjectKey, setJiraProjectKey] = useState('')
  const [jiraLoadingProjects, setJiraLoadingProjects] = useState(false)
  const [loading, setLoading] = useState(!!companyId)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<'rule' | 'disconnect' | 'sync' | 'jira-disconnect' | null>(null)
  const [projectId, setProjectId] = useState('')
  const [sender, setSender] = useState('')
  const [days, setDays] = useState(7)
  const [refresh, setRefresh] = useState(0)
  const actionLock = useRef(false)
  const active = connection?.connectionStatus === 'ACTIVE'
  const connected = !!connection && connection.connectionStatus !== 'REVOKED'
  const jiraActive = jiraConnection?.connectionStatus === 'ACTIVE'
  const jiraConnected = !!jiraConnection && jiraConnection.connectionStatus !== 'REVOKED'
  const mailStatus = connection?.connectionStatus
  const jiraStatus = jiraConnection?.connectionStatus
  const mailSyncDelayed = !!connection?.lastSyncedAt && Date.now() - new Date(connection.lastSyncedAt).getTime() > 24 * 60 * 60 * 1000
  const mailStatusTone = syncing ? 'syncing' : mailStatus === 'ERROR' ? 'error' : mailStatus === 'EXPIRED' ? 'reauth' : mailSyncDelayed ? 'delayed' : active ? 'connected' : connected ? 'paused' : ''
  const jiraStatusTone = jiraStatus === 'ERROR' ? 'error' : jiraStatus === 'EXPIRED' ? 'reauth' : jiraActive ? 'connected' : jiraConnected ? 'paused' : ''

  const reload = async () => {
    const [nextMail, nextJira] = await Promise.all([
      getMailConnection(),
      getJiraConnection().catch(() => null),
    ])
    setConnection(nextMail)
    setRules(nextMail ? await listSenderRules() : [])
    setJiraConnection(nextJira)
    if (nextJira?.connectionStatus === 'ACTIVE') {
      const [sites, mappings] = await Promise.all([
        listJiraSites().catch(() => []),
        listJiraMappings().catch(() => []),
      ])
      setJiraSites(sites)
      setJiraMappings(mappings)
    } else {
      setJiraSites([])
      setJiraMappings([])
      setJiraSiteProjects([])
      setExpandedJiraProjectId(null)
    }
  }

  useEffect(() => {
    if (!companyId) {
      setConnection(null); setRules([]); setProjects([])
      setJiraConnection(null); setJiraSites([]); setJiraSiteProjects([]); setJiraMappings([])
      setExpandedJiraProjectId(null)
      setLoading(false); return
    }
    const controller = new AbortController()
    setLoading(true); setError('')
    setConnection(null); setRules([]); setProjects([])
    setJiraConnection(null); setJiraSites([]); setJiraSiteProjects([]); setJiraMappings([])
    ;(async () => {
      try {
        const [nextMail, nextJira, nextProjects] = await Promise.all([
          getMailConnection(controller.signal),
          getJiraConnection(controller.signal).catch(() => null),
          listProjects(),
        ])
        const [nextRules, nextSites, nextMappings] = await Promise.all([
          nextMail ? listSenderRules(controller.signal) : Promise.resolve([]),
          nextJira?.connectionStatus === 'ACTIVE' ? listJiraSites(controller.signal).catch(() => []) : Promise.resolve([]),
          nextJira?.connectionStatus === 'ACTIVE' ? listJiraMappings(controller.signal).catch(() => []) : Promise.resolve([]),
        ])
        if (controller.signal.aborted) return
        setConnection(nextMail)
        setRules(nextRules)
        setProjects(nextProjects)
        setJiraConnection(nextJira)
        setJiraSites(nextSites)
        setJiraMappings(nextMappings)
        if (nextSites.length) {
          const pendingId = window.sessionStorage.getItem(JIRA_PENDING_PROJECT_KEY)
          if (pendingId && nextProjects.some(p => p.projectId === pendingId)) {
            window.sessionStorage.removeItem(JIRA_PENDING_PROJECT_KEY)
            setJiraSectionOpen(true)
            setExpandedJiraProjectId(pendingId)
            setJiraCloudId(nextSites[0].cloudId)
          } else if (!jiraCloudId) {
            setJiraCloudId(nextSites[0].cloudId)
          }
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(errorMessage(reason))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [companyId, refresh])

  useEffect(() => {
    if (!jiraActive || !jiraCloudId) {
      setJiraSiteProjects([])
      return
    }
    const controller = new AbortController()
    setJiraLoadingProjects(true)
    listJiraSiteProjects(jiraCloudId, controller.signal)
      .then(items => {
        if (controller.signal.aborted) return
        setJiraSiteProjects(items)
        setJiraProjectKey(prev => (items.some(i => i.projectKey === prev) ? prev : (items[0]?.projectKey || '')))
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setJiraSiteProjects([])
          setError(errorMessage(reason))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setJiraLoadingProjects(false)
      })
    return () => controller.abort()
  }, [jiraActive, jiraCloudId])

  const toggleProjectExpand = (weaveProjectId: string) => {
    if (expandedJiraProjectId === weaveProjectId) {
      setExpandedJiraProjectId(null)
      return
    }
    setExpandedJiraProjectId(weaveProjectId)
    const existing = jiraMappings.find(m => m.projectId === weaveProjectId)
    if (existing) {
      setJiraCloudId(existing.cloudId)
      setJiraProjectKey(existing.jiraProjectKey)
    } else if (jiraSites.length) {
      setJiraCloudId(prev => prev || jiraSites[0].cloudId)
      setJiraProjectKey(jiraSiteProjects[0]?.projectKey || '')
    }
  }

  useEffect(() => {
    const mCallback = mailCallback(window.location.search, window.location.hash)
    const jCallback = jiraCallback(window.location.search, window.location.hash)
    if (!mCallback && !jCallback) return
    if (mCallback) {
      if (mCallback.status === 'connected') setNotice('Gmail 계정이 연결되었습니다. 수집할 발신자와 프로젝트를 설정해 주세요.')
      else setError(`Gmail 연결을 완료하지 못했습니다. 다시 시도해 주세요. ${mCallback.reason}`)
    }
    if (jCallback) {
      if (jCallback.status === 'connected') {
        setJiraSectionOpen(true)
        setNotice('Jira 사이트가 연결되었습니다. 연동할 Jira 프로젝트를 선택하고 저장해 주세요.')
      } else {
        window.sessionStorage.removeItem(JIRA_PENDING_PROJECT_KEY)
        setError(`Jira 연결을 완료하지 못했습니다. 다시 시도해 주세요. ${jCallback.reason}`)
      }
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('gmail'); url.searchParams.delete('jira'); url.searchParams.delete('reason')
    const [route, query = ''] = url.hash.split('?')
    const hashQuery = new URLSearchParams(query)
    hashQuery.delete('gmail'); hashQuery.delete('jira'); hashQuery.delete('reason')
    url.hash = route + (hashQuery.size ? `?${hashQuery}` : '')
    window.history.replaceState(null, '', url)
  }, [])

  const run = async (action: () => Promise<void>, options: { sync?: boolean } = {}) => {
    if (actionLock.current || !companyId || loading) return
    actionLock.current = true
    setBusy(true); setError(''); setNotice('')
    if (options.sync) setSyncing(true)
    try { await action() } catch (reason) { setError(errorMessage(reason)) }
    finally {
      actionLock.current = false
      setBusy(false)
      if (options.sync) setSyncing(false)
    }
  }
  const connect = () => run(async () => {
    const { authorizeUrl } = await getMailAuthorizeUrl()
    window.location.assign(mailAuthorizeTarget(authorizeUrl))
  })
  const connectJira = (targetWeaveProjectId?: string) => run(async () => {
    if (targetWeaveProjectId) {
      window.sessionStorage.setItem(JIRA_PENDING_PROJECT_KEY, targetWeaveProjectId)
    } else {
      window.sessionStorage.removeItem(JIRA_PENDING_PROJECT_KEY)
    }
    const { authorizeUrl } = await getJiraAuthorizeUrl()
    window.location.assign(jiraAuthorizeTarget(authorizeUrl))
  })

  const selectedJiraProject = jiraSiteProjects.find(p => p.projectKey === jiraProjectKey)
  const available = !!companyId && !loading && !busy
  /* 같은 발신자의 기존 규칙: 다른 프로젝트에서 수집 중이면 막고, 중지된 규칙이면 선택한 프로젝트로 옮긴다고 미리 알린다 (msa #72) */
  const existingRule = rules.find(rule => rule.senderEmail === sender.trim().toLowerCase())
  const ruleMove = existingRule && projectId && existingRule.projectId !== projectId
    ? { kind: existingRule.enabled ? 'blocked' as const : 'move' as const, from: projects.find(project => project.projectId === existingRule.projectId)?.projectName || '다른 프로젝트' }
    : null
  return <div className="wv-integration">
    <header className="wv-int-heading"><div><h2>외부 연동</h2><p>외부 서비스의 고객 요청을 연결하고 프로젝트별로 데이터를 수집하세요.</p></div><button type="button" disabled={!available} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />상태 새로고침</button></header>
    <div className="wv-int-tabs"><span className="active">연동 관리 / 데이터 수집</span></div>
    {!companyId && <p className="wv-int-message" role="status">로그인 후 워크스페이스를 선택하면 외부 계정을 연결할 수 있습니다.</p>}
    {loading && <p role="status">연결 정보를 불러오는 중…</p>}
    {error && <div className="wv-int-message error" role="alert">{error}<button type="button" aria-label="오류 닫기" onClick={() => setError('')}><X size={16} /></button></div>}
    {notice && <p className="wv-int-message" role="status">{notice}</p>}
    <section className="wv-int-service" aria-label="Gmail 연동">
      <div className="wv-int-service-head"><span className="wv-int-icon wv-int-logo-shell"><ServiceLogo name="gmail" /></span><div><h3>Gmail</h3><p>이메일 수집과 고객 회신·견적서 메일 임시저장 및 발송에 사용합니다.</p></div><span className={`wv-int-status ${mailStatusTone}`} role="status">{loading ? '확인 중' : syncing ? <><RefreshCw size={12} className="wv-int-status-spinner" /> 동기화 중</> : mailStatus === 'ERROR' ? '연결 오류' : mailStatus === 'EXPIRED' ? '재인증 필요' : mailSyncDelayed ? '동기화 지연' : active ? <><Check size={13} /> 연결됨</> : connected ? '일시 중지' : '연결 안 됨'}</span></div>
      <div className="wv-int-service-body"><div><strong>{connected ? connection?.emailAddress : 'Gmail 계정 연결'}</strong><p>{active ? '등록된 발신자의 메일만 지정한 프로젝트로 수집합니다.' : '한 번의 Google 동의에서 메일 읽기, 임시저장 및 발송 권한을 요청합니다.'}</p>
        {active && <small>메일 읽기 연결됨 · {connection?.canCompose ? '메일 임시저장·발송 가능' : '메일 임시저장·발송 추가 동의 필요'}</small>}
        {connected && connection?.lastSyncedAt && <small>마지막 증분 동기화 · {new Date(connection.lastSyncedAt).toLocaleString('ko-KR')}</small>}
        {connection?.connectionStatus === 'EXPIRED' && <small className="wv-int-status-detail warn" role="status">Google 인증이 만료되었습니다. Gmail을 다시 연결해 주세요.</small>}
        {mailSyncDelayed && <small className="wv-int-status-detail warn" role="status">마지막 동기화 후 24시간이 지나 새로운 메일을 확인하지 못했을 수 있습니다.</small>}
        {connection?.connectionStatus === 'ERROR' && <small className="wv-int-status-detail error" role="status">연결에 오류가 있습니다. 상태를 새로고침하거나 다시 연결해 주세요.</small>}
        {active && connection?.tokenExpiresAt && <small>인증 만료 예정 · {new Date(connection.tokenExpiresAt).toLocaleString('ko-KR')} · Google 인증을 다시 요청할 수 있습니다.</small>}
        {active && !connection?.watching && <small>실시간 알림이 활성화되지 않았습니다. 수동 동기화를 사용할 수 있습니다.</small>}
      </div><div className="wv-int-actions">{active ? <>{!connection?.canCompose && <button type="button" disabled={!available} onClick={() => void connect()}>임시저장·발송 권한 연결</button>}<button type="button" disabled={!available || syncing} onClick={() => setDialog('sync')}><RefreshCw size={14} /> 동기화</button><button type="button" disabled={!available} onClick={() => setDialog('disconnect')}><Unplug size={14} /> 연결 해제</button></> : <button type="button" className="primary" disabled={!available} onClick={() => void connect()}>{connected ? '다시 연결' : '계정 연결'}<ChevronRight size={14} /></button>}</div></div>
    </section>
    <section className="wv-int-rules"><div className="wv-int-section-head"><div><h3>수집 대상 설정</h3><p>발신자 이메일과 수집할 프로젝트를 연결하세요.</p></div><button type="button" className="wv-outline" disabled={!active || !available} onClick={() => { setProjectId(''); setSender(''); setDialog('rule') }}>+ 수집 대상 추가</button></div>
      <div className="wv-int-table-scroll"><table><thead><tr><th>발신자 이메일</th><th>프로젝트</th><th>수집 상태</th><th><span className="wv-int-sr">관리</span></th></tr></thead><tbody>{rules.map(rule => <tr key={rule.mailSenderRuleId}><td>{rule.senderEmail}</td><td>{projects.find(project => project.projectId === rule.projectId)?.projectName || '접근할 수 없는 프로젝트'}</td><td><span className={`wv-int-rule-status${!active || !rule.enabled ? ' paused' : ''}`}>{!rule.enabled ? '수집 중지' : active ? '수집 중' : '연결 후 재개'}</span></td><td><button type="button" disabled={!available || (!rule.enabled && !active)} aria-label={`${rule.senderEmail} ${rule.enabled ? '수집 중지' : '수집 재개'}`} onClick={() => void run(async () => { if (rule.enabled) await disableSenderRule(rule.mailSenderRuleId); else await addSenderRule(rule.projectId, rule.senderEmail); await reload(); setNotice(rule.enabled ? '발신자 수집을 중지했습니다. 기존 원문은 유지됩니다.' : '발신자 수집을 재개했습니다.') })}>{rule.enabled ? '수집 중지' : '수집 재개'}</button></td></tr>)}
        {!rules.length && <tr><td colSpan={4} className="wv-int-empty">{loading ? '불러오는 중…' : '등록된 수집 대상이 없습니다.'}<small>Gmail을 연결한 뒤 수집할 발신자를 추가해 주세요.</small></td></tr>}</tbody></table></div>
    </section>

    <section className="wv-int-service" aria-label="Jira 연동">
      <div className="wv-int-service-head">
        <span className="wv-int-icon wv-int-logo-shell"><ServiceLogo name="jira" /></span>
        <div><h3>Jira</h3><p>AI 분석을 위한 작업 진행 자료 조회 (개인 OAuth 2.0)</p></div>
        <span className={`wv-int-status ${jiraStatusTone}`} role="status">
          {loading ? '확인 중' : jiraStatus === 'ERROR' ? '연결 오류' : jiraStatus === 'EXPIRED' ? '재인증 필요' : jiraActive ? <><Check size={13} /> 계정 연결됨</> : jiraConnected ? '일시 중지' : '연결 안 됨'}
        </span>
      </div>
      <div className="wv-int-service-body">
        <div>
          <strong>{jiraConnected ? (jiraConnection?.accountLabel || 'Jira 계정 연결됨') : 'Jira 연동 설정'}</strong>
          <p>
            {jiraActive
              ? `연결된 프로젝트 ${jiraMappings.length}건 · 연결된 Jira 사이트 ${jiraSites.length}개`
              : '프로젝트별 연동 설정을 열어 Jira 계정을 연결하세요.'}
          </p>
          {jiraConnection?.connectionStatus === 'EXPIRED' && <small className="wv-int-status-detail warn" role="status">Jira 인증이 만료되었습니다. 다시 연결해 주세요.</small>}
          {jiraConnection?.connectionStatus === 'ERROR' && <small className="wv-int-status-detail error" role="status">Jira 연결에 오류가 있습니다. 상태를 새로고침하거나 다시 연결해 주세요.</small>}
        </div>
        <div className="wv-int-actions">
          {companyId && (
            <button type="button" disabled={!available} onClick={() => setJiraSectionOpen(open => !open)}>
              {jiraSectionOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {jiraSectionOpen ? '프로젝트 접기' : '프로젝트 연동 설정'}
            </button>
          )}
          {jiraConnected && (
            <button type="button" disabled={!available} onClick={() => setDialog('jira-disconnect')}>
              <Unplug size={14} /> 연결 해제
            </button>
          )}
        </div>
      </div>

      {companyId && jiraSectionOpen && (
        <div className="wv-int-jira-panel">
          {!projects.length ? (
            <p className="wv-int-empty">{loading ? '불러오는 중…' : '접근 가능한 Weave 프로젝트가 없습니다.'}</p>
          ) : (
            <div className="wv-int-jira-list">
              {projects.map(project => {
                const mapping = jiraMappings.find(m => m.projectId === project.projectId)
                const isExpanded = expandedJiraProjectId === project.projectId
                return (
                  <div key={project.projectId} className="wv-int-jira-item">
                    <div className="wv-int-jira-item-head">
                      <div className="wv-int-jira-item-title">
                        <strong>{project.projectName}</strong>
                        {mapping ? (
                          <small>
                            {mapping.siteUrl.replace(/^https?:\/\//, '')} ·{' '}
                            {mapping.jiraProjectName ? `${mapping.jiraProjectName} (${mapping.jiraProjectKey})` : mapping.jiraProjectKey}
                            {mapping.lastTestedAt ? ` · 마지막 테스트 ${new Date(mapping.lastTestedAt).toLocaleString('ko-KR')}` : ''}
                          </small>
                        ) : (
                          <small>연결된 Jira 프로젝트 없음</small>
                        )}
                      </div>
                      <div className="wv-int-jira-item-actions">
                        <span className={`wv-int-status ${mapping ? 'connected' : ''}`}>
                          {mapping ? <><Check size={12} /> {mapping.jiraProjectKey}</> : '미연결'}
                        </span>
                        {!jiraActive ? (
                          <button
                            type="button"
                            className="primary"
                            disabled={!available}
                            onClick={() => void connectJira(project.projectId)}
                          >
                            Jira 연결 <ChevronRight size={14} />
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={!available}
                              onClick={() => toggleProjectExpand(project.projectId)}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              {mapping ? '매핑 변경' : '연동 설정'}
                            </button>
                            {mapping && (
                              <>
                                <button
                                  type="button"
                                  disabled={!available}
                                  onClick={() => void run(async () => {
                                    const res = await testJiraMapping(project.projectId)
                                    await reload()
                                    if (res.ok) setNotice(res.message)
                                    else setError(res.message)
                                  })}
                                >
                                  연결 테스트
                                </button>
                                <button
                                  type="button"
                                  disabled={!available}
                                  onClick={() => void run(async () => {
                                    await deleteJiraMapping(project.projectId)
                                    await reload()
                                    setNotice(`${project.projectName}의 Jira 매핑을 해제했습니다.`)
                                  })}
                                >
                                  해제
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {jiraActive && isExpanded && (
                      <div className="wv-int-jira-item-body">
                        <form
                          className="wv-int-jira-form"
                          onSubmit={event => {
                            event.preventDefault()
                            if (!jiraCloudId || !jiraProjectKey) return
                            void run(async () => {
                              await saveJiraMapping(project.projectId, jiraCloudId, jiraProjectKey)
                              await reload()
                              setExpandedJiraProjectId(null)
                              setNotice(`${project.projectName}에 Jira 프로젝트(${jiraProjectKey})를 연결했습니다.`)
                            })
                          }}
                        >
                          <label>
                            Jira 사이트
                            <select value={jiraCloudId} onChange={e => setJiraCloudId(e.target.value)} required>
                              <option value="">사이트 선택</option>
                              {jiraSites.map(s => (
                                <option key={s.cloudId} value={s.cloudId}>
                                  {s.name} ({s.url.replace(/^https?:\/\//, '')})
                                </option>
                              ))}
                            </select>
                            <span className="wv-int-jira-site-hint">
                              찾는 사이트가 없나요?{' '}
                              <button
                                type="button"
                                className="wv-int-jira-link-btn"
                                disabled={!available}
                                onClick={() => void connectJira(project.projectId)}
                              >
                                새 Jira 사이트 연결
                              </button>
                            </span>
                          </label>
                          <label>
                            연동할 Jira 프로젝트
                            <select
                              value={jiraProjectKey}
                              onChange={e => setJiraProjectKey(e.target.value)}
                              disabled={jiraLoadingProjects || !jiraCloudId}
                              required
                            >
                              <option value="">{jiraLoadingProjects ? '불러오는 중…' : 'Jira 프로젝트 선택'}</option>
                              {jiraSiteProjects.map(p => (
                                <option key={p.projectId} value={p.projectKey}>
                                  {p.name} ({p.projectKey})
                                </option>
                              ))}
                            </select>
                          </label>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              type="submit"
                              className="primary"
                              disabled={!available || !jiraCloudId || !jiraProjectKey}
                            >
                              저장
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setExpandedJiraProjectId(null)}
                            >
                              닫기
                            </button>
                          </div>
                        </form>

                        {selectedJiraProject && (
                          <div className="wv-int-jira-meta">
                            <div><span>Project Key</span><strong>{selectedJiraProject.projectKey}</strong></div>
                            <div><span>Project ID</span><strong>{selectedJiraProject.projectId}</strong></div>
                            <div><span>접근 범위</span><strong>읽기 전용</strong></div>
                            <div><span>인증 방식</span><strong>개인 OAuth 2.0</strong></div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>

    <section className="wv-int-service unavailable" aria-label="Slack 연동"><div className="wv-int-service-head"><span className="wv-int-icon wv-int-logo-shell"><ServiceLogo name="slack" /></span><div><h3>Slack</h3><p>Slack 채널의 고객 요청 수집</p></div><span className="wv-int-status">지원 준비 중</span></div><p>현재 서버에서 Slack 수집 API를 지원하지 않습니다. 연결 및 연결 테스트는 아직 사용할 수 없습니다.</p></section>
    <aside className="wv-int-help"><strong>Gmail 권한 안내</strong><ul><li>메일 읽기와 임시저장 권한을 요청합니다. Google은 임시저장 권한에 이메일 전송 기능도 포함해 표시합니다.</li><li>Weave에서 만드는 메일은 Gmail에 임시저장되며 자동 발송되지 않습니다.</li><li>수집 대상 등록 전 메일은 동기화에서 최근 1~30일 범위로 다시 수집할 수 있습니다.</li><li>연결을 해제해도 이미 수집된 변경 요청과 원문은 삭제되지 않습니다.</li></ul></aside>
    {dialog && <Modal label={dialog === 'rule' ? '수집 대상 추가' : dialog === 'sync' ? '메일 동기화' : dialog === 'jira-disconnect' ? 'Jira 연결 해제' : 'Gmail 연결 해제'} onClose={() => { if (!busy) setDialog(null) }} className="wv-int-modal">
      <h2>{dialog === 'rule' ? '수집 대상 추가' : dialog === 'sync' ? '메일 동기화' : dialog === 'jira-disconnect' ? 'Jira 연결을 해제할까요?' : 'Gmail 연결을 해제할까요?'}</h2>
      {dialog === 'rule' ? <form onSubmit={event => { event.preventDefault(); void run(async () => { await addSenderRule(projectId, sender); await reload(); setDialog(null); setNotice(ruleMove?.kind === 'move' ? `발신자를 이 프로젝트로 옮겼습니다. 이미 수집한 요청은 ${ruleMove.from}에 남습니다.` : '수집 대상을 추가했습니다.') }) }}>
        <label>프로젝트<select required value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">프로젝트 선택</option>{projects.map(project => <option key={project.projectId} value={project.projectId}>{project.projectName}</option>)}</select></label>
        <label>발신자 이메일<input required type="email" value={sender} onChange={event => setSender(event.target.value)} placeholder="customer@company.com" /></label><p>발신자 한 명은 하나의 프로젝트에만 연결할 수 있습니다. 다른 프로젝트로 옮기려면 기존 프로젝트에서 수집을 중지한 뒤 여기서 새 프로젝트를 골라 추가하세요. 프로젝트의 변경 요청 등록 권한이 필요합니다.</p>{ruleMove && <p role="status" className={ruleMove.kind === 'blocked' ? 'wv-int-rule-hint warn' : 'wv-int-rule-hint'}>{ruleMove.kind === 'blocked' ? `이 발신자는 ${ruleMove.from}에서 수집 중입니다. 먼저 목록에서 수집 중지를 눌러 주세요.` : `이 발신자는 ${ruleMove.from}에서 수집 중지된 상태입니다. 추가하면 선택한 프로젝트로 옮겨지고 수집이 다시 시작됩니다.`}</p>}{!projects.length && <p role="status">선택할 프로젝트가 없습니다. 프로젝트를 먼저 생성하거나 접근 권한을 요청해 주세요.</p>}
        {error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="submit" className="primary" disabled={busy || !projects.length || ruleMove?.kind === 'blocked'}>{ruleMove?.kind === 'move' ? '옮기기' : '추가하기'}</button></footer>
      </form> : dialog === 'sync' ? <><p>등록된 발신자의 메일을 다시 확인합니다. 이미 수집한 메일은 중복 등록하지 않습니다. 기간 재수집은 최근 메일 최대 200건을 확인하며 마지막 증분 동기화 시각은 변경하지 않습니다.</p><label>재수집 기간<select value={days} onChange={event => setDays(Number(event.target.value))}><option value={0}>마지막 동기화 이후</option>{[1, 7, 14, 30].map(day => <option key={day} value={day}>최근 {day}일</option>)}</select></label>{error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="button" className="primary" disabled={busy} onClick={() => void run(async () => {
        const result = await syncMail(days || undefined)
        await reload()
        const message = syncResultMessage(result)
        setDialog(null); setNotice(message)
      })}>{busy ? '동기화 중…' : '동기화하기'}</button></footer></> : dialog === 'jira-disconnect' ? <><p>연결된 모든 Jira 사이트와 프로젝트 매핑이 해제됩니다. 이후 AI 분석에서는 Jira 진행 자료를 조회하지 않습니다.</p>{error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="button" className="danger" disabled={busy} onClick={() => void run(async () => { await disconnectJira(); await reload(); setDialog(null); setNotice('Jira 연결을 해제했습니다.') })}>연결 해제</button></footer></> : <><p>이 계정의 메일 수집이 중단됩니다. 이미 수집된 변경 요청과 원문은 유지됩니다.</p>{error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="button" className="danger" disabled={busy} onClick={() => void run(async () => { await disconnectMail(); await reload(); setDialog(null); setNotice('Gmail 연결을 해제했습니다.') })}>연결 해제</button></footer></>}
    </Modal>}
  </div>
}
