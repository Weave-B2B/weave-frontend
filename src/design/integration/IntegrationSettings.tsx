import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Mail, RefreshCw, Search, Unplug, X } from 'lucide-react'
import { errorMessage } from '../../api/client'
import { addSenderRule, disableSenderRule, disconnectMail, getMailAuthorizeUrl, getMailConnection, listSenderRules, mailAuthorizeTarget, mailCallback, syncMail, syncResultMessage, type MailConnection, type SenderRule } from '../../api/mail'
import { listProjects } from '../../api/projects'
import { Modal } from '../core'
import './integration.css'

type ProjectOption = { projectId: string; projectName: string }
export function IntegrationSettings({ companyId }: { companyId?: string }) {
  const [connection, setConnection] = useState<MailConnection | null>(null)
  const [rules, setRules] = useState<SenderRule[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [loading, setLoading] = useState(!!companyId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<'rule' | 'disconnect' | 'sync' | null>(null)
  const [projectId, setProjectId] = useState('')
  const [sender, setSender] = useState('')
  const [days, setDays] = useState(7)
  const [refresh, setRefresh] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('전체 상태')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const actionLock = useRef(false)
  const active = connection?.connectionStatus === 'ACTIVE'
  const connected = !!connection && connection.connectionStatus !== 'REVOKED'
  const syncing = busy && dialog === 'sync'
  const connectionStatusClass = syncing ? 'syncing' : active ? 'connected' : connection?.connectionStatus === 'EXPIRED' ? 'warning' : connection?.connectionStatus === 'ERROR' || error ? 'error' : ''
  const connectionStatusLabel = error && !connection ? '조회 실패' : syncing ? '동기화 중' : active ? '연결됨' : connection?.connectionStatus === 'EXPIRED' ? '재인증 필요' : connection?.connectionStatus === 'ERROR' ? '연결 오류' : connected ? '재연결 필요' : '연결 안 됨'
  const reload = async () => {
    const next = await getMailConnection()
    setConnection(next)
    setRules(next ? await listSenderRules() : [])
  }
  useEffect(() => {
    if (!companyId) { setConnection(null); setRules([]); setProjects([]); setLoading(false); return }
    const controller = new AbortController()
    setLoading(true); setError(''); setConnection(null); setRules([]); setProjects([])
      ; (async () => {
        try {
          const next = await getMailConnection(controller.signal)
          const [nextRules, nextProjects] = await Promise.all([next ? listSenderRules(controller.signal) : Promise.resolve([]), listProjects()])
          if (controller.signal.aborted) return
          setConnection(next); setRules(nextRules); setProjects(nextProjects)
        } catch (reason) { if (!controller.signal.aborted) setError(errorMessage(reason)) }
        finally { if (!controller.signal.aborted) setLoading(false) }
      })()
    return () => controller.abort()
  }, [companyId, refresh])
  useEffect(() => {
    const callback = mailCallback(window.location.search, window.location.hash)
    if (!callback) return
    if (callback.status === 'connected') setNotice('Gmail 계정이 연결되었습니다. 수집할 발신자와 프로젝트를 설정해 주세요.')
    else setError(`Gmail 연결을 완료하지 못했습니다. 다시 시도해 주세요. ${callback.reason}`)
    const url = new URL(window.location.href)
    url.searchParams.delete('gmail'); url.searchParams.delete('reason')
    const [route, query = ''] = url.hash.split('?')
    const hashQuery = new URLSearchParams(query)
    hashQuery.delete('gmail'); hashQuery.delete('reason')
    url.hash = route + (hashQuery.size ? `?${hashQuery}` : '')
    window.history.replaceState(null, '', url)
  }, [])
  const run = async (action: () => Promise<void>) => {
    if (actionLock.current || !companyId || loading) return
    actionLock.current = true
    setBusy(true); setError(''); setNotice('')
    try { await action() } catch (reason) { setError(errorMessage(reason)) }
    finally { actionLock.current = false; setBusy(false) }
  }
  const connect = () => run(async () => {
    const { authorizeUrl } = await getMailAuthorizeUrl()
    window.location.assign(mailAuthorizeTarget(authorizeUrl))
  })
  const available = !!companyId && !loading && !busy
  const services = [
    { name: 'Gmail', description: '고객 이메일에서 변경 요청을 수집합니다.', supported: true },
    { name: 'Slack', description: '채널 메시지와 스레드를 수집합니다.', supported: false },
    { name: 'Jira', description: '이슈와 프로젝트 데이터를 수집합니다.', supported: false },
  ] as const
  type IntegrationService = typeof services[number]
  const hasAttention = !!error || connection?.connectionStatus === 'EXPIRED' || connection?.connectionStatus === 'ERROR'
  const serviceState = (service: IntegrationService) => service.supported
    ? loading ? '확인 중' : syncing ? '동기화 중' : error ? '조회 실패' : connectionStatusLabel
    : '지원 준비 중'
  const visibleServices = services.filter(service => {
    const matchesSearch = `${service.name} ${service.description} ${service.name === 'Gmail' ? connection?.emailAddress || '' : ''}`.toLocaleLowerCase('ko-KR').includes(search.trim().toLocaleLowerCase('ko-KR'))
    const matchesStatus = statusFilter === '전체 상태' || serviceState(service) === statusFilter
    return matchesSearch && matchesStatus
  })
  return <div className="wv-integration">
    <header className="wv-int-heading"><div><h2>연동 관리</h2><p>외부 서비스에서 가져오는 데이터의 연결 상태와 최근 동기화 결과를 확인하고 관리합니다.</p></div><button type="button" disabled={!companyId || loading || busy} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />상태 새로고침</button></header>
    {!companyId && <p className="wv-int-message" role="status">로그인 후 워크스페이스를 선택하면 외부 계정을 연결할 수 있습니다.</p>}
    {error && <div className="wv-int-message error" role="alert">{error}<button type="button" aria-label="오류 닫기" onClick={() => setError('')}><X size={16} /></button></div>}
    {notice && <p className="wv-int-message" role="status">{notice}</p>}
    <section className="wv-int-list" aria-label="외부 연동 목록">
      <div className="wv-int-list-heading"><div><h3>연동 서비스</h3><p>현재 API 연결을 지원하는 서비스와 준비 중인 서비스를 구분해 표시합니다.</p></div><button type="button" className="primary" disabled={!available || !!error} onClick={() => { if (active) setDetailsOpen(true); else void connect() }}>{active ? 'Gmail 관리' : '새 연동 추가'}<ChevronRight size={14} /></button></div>
      {hasAttention && <div className="wv-int-attention" role="status"><strong>확인이 필요한 연동이 있습니다</strong><span>{error ? '연결 상태를 조회하지 못했습니다. 새로고침 후 다시 확인해 주세요.' : connection?.connectionStatus === 'EXPIRED' ? 'Gmail 인증이 만료되었습니다. 상세 화면에서 다시 인증해 주세요.' : 'Gmail 연결에 오류가 있습니다. 상세 화면에서 상태를 확인해 주세요.'}</span></div>}
      <div className="wv-int-toolbar"><label className="wv-int-search"><Search size={15} aria-hidden="true" /><span className="wv-int-sr">서비스 또는 계정 검색</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="서비스 또는 계정 검색" /></label><label className="wv-int-filter"><span className="wv-int-sr">상태 필터</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option>전체 상태</option><option>연결됨</option><option>재인증 필요</option><option>연결 오류</option><option>연결 안 됨</option><option>조회 실패</option><option>동기화 중</option><option>지원 준비 중</option></select></label><span className="wv-int-count">{loading ? '상태 확인 중' : `${visibleServices.length}개 서비스`}</span></div>
      <div className="wv-int-table-scroll"><table className="wv-int-service-table"><thead><tr><th>서비스</th><th>연결 계정</th><th>수집 범위</th><th>연결 상태</th><th>최근 동기화</th><th><span className="wv-int-sr">관리</span></th></tr></thead><tbody>
        {visibleServices.map(service => {
          const status = serviceState(service)
          const statusClass = service.supported ? status === '동기화 중' ? 'syncing' : error ? 'error' : connectionStatusClass : 'unavailable'
          return <tr key={service.name}>
            <td><span className={`wv-int-service-mark ${service.name === 'Gmail' ? 'gmail' : ''}`}>{service.name === 'Gmail' ? <Mail size={16} /> : service.name === 'Slack' ? '#' : '↗'}</span><span className="wv-int-service-name"><strong>{service.name}</strong><small>{service.name === 'Gmail' ? '메일 · OAuth' : service.name === 'Slack' ? '메시지 · API 미지원' : '이슈 관리 · API 미지원'}</small></span></td>
            <td>{service.supported ? (error ? '상태 확인 불가' : connected ? connection?.emailAddress : '연결된 계정 없음') : '아직 연결할 수 없음'}</td>
            <td>{service.supported ? (error ? '확인할 수 없음' : `${rules.length}개 발신자 · ${projects.length}개 프로젝트`) : '수집 API 미지원'}</td>
            <td><span className={`wv-int-status ${statusClass}`}>{status}</span></td>
            <td>{service.supported ? error ? '확인할 수 없음' : connection?.lastSyncedAt ? <><strong>완료</strong><small className="wv-int-last-sync">{new Date(connection.lastSyncedAt).toLocaleString('ko-KR')}</small></> : '기록 없음' : '—'}</td>
            <td>{service.supported ? <button type="button" onClick={() => setDetailsOpen(open => !open)}>{detailsOpen ? '상세 닫기' : '상세 보기'}</button> : <span className="wv-int-unavailable-note">지원 준비 중</span>}</td>
          </tr>
        })}
        {!visibleServices.length && <tr><td colSpan={6} className="wv-int-empty">검색 결과가 없습니다.<small>검색어 또는 상태 필터를 변경해 주세요.</small></td></tr>}
      </tbody></table></div>
      {detailsOpen && <div className="wv-int-detail">
        <section className="wv-int-service-body"><div><strong>{connected ? connection?.emailAddress : 'Gmail 계정 연결'}</strong><p>{active ? '등록된 발신자의 메일만 지정한 프로젝트로 수집합니다.' : 'Google 계정을 연결하여 이메일 수집을 시작하세요.'}</p>
          {connected && connection?.lastSyncedAt && <small>마지막 증분 동기화 · {new Date(connection.lastSyncedAt).toLocaleString('ko-KR')}</small>}
          {error && <small role="status">연결 상태를 조회하지 못했습니다. 확인이 끝날 때까지 연결 작업은 사용할 수 없습니다.</small>}
          {connection?.connectionStatus === 'EXPIRED' && <small role="status">Google 인증이 만료되었습니다. Gmail을 다시 연결해 주세요.</small>}
          {connection?.connectionStatus === 'ERROR' && <small role="status">연결에 오류가 있습니다. 상태를 새로고침하거나 다시 연결해 주세요.</small>}
          {active && connection?.tokenExpiresAt && <small>인증 만료 예정 · {new Date(connection.tokenExpiresAt).toLocaleString('ko-KR')} · Google 인증을 다시 요청할 수 있습니다.</small>}
          {active && !connection?.watching && <small>실시간 알림이 활성화되지 않았습니다. 수동 동기화를 사용할 수 있습니다.</small>}
        </div><div className="wv-int-actions">{active ? <><button type="button" disabled={!available} onClick={() => setDialog('sync')}><RefreshCw size={14} /> 동기화</button><button type="button" disabled={!available} onClick={() => setDialog('disconnect')}><Unplug size={14} /> 연결 해제</button></> : <button type="button" className="primary" disabled={!available || !!error} onClick={() => void connect()}>{connected ? '다시 연결' : '계정 연결'}<ChevronRight size={14} /></button>}</div></section>
        <section className="wv-int-rules"><div className="wv-int-section-head"><div><h3>수집 대상 설정</h3><p>발신자 이메일과 수집할 프로젝트를 연결하세요.</p></div><button type="button" className="wv-outline" disabled={!active || !available} onClick={() => { setProjectId(''); setSender(''); setDialog('rule') }}>+ 수집 대상 추가</button></div>
          <div className="wv-int-table-scroll"><table><thead><tr><th>발신자 이메일</th><th>프로젝트</th><th>수집 상태</th><th><span className="wv-int-sr">관리</span></th></tr></thead><tbody>{rules.map(rule => <tr key={rule.mailSenderRuleId}><td>{rule.senderEmail}</td><td>{projects.find(project => project.projectId === rule.projectId)?.projectName || '접근할 수 없는 프로젝트'}</td><td><span className={`wv-int-rule-status${!active || !rule.enabled ? ' paused' : ''}`}>{!rule.enabled ? '수집 중지' : active ? '수집 중' : '연결 후 재개'}</span></td><td><button type="button" disabled={!available || (!rule.enabled && !active)} aria-label={`${rule.senderEmail} ${rule.enabled ? '수집 중지' : '수집 재개'}`} onClick={() => void run(async () => { if (rule.enabled) await disableSenderRule(rule.mailSenderRuleId); else await addSenderRule(rule.projectId, rule.senderEmail); await reload(); setNotice(rule.enabled ? '발신자 수집을 중지했습니다. 기존 원문은 유지됩니다.' : '발신자 수집을 재개했습니다.') })}>{rule.enabled ? '수집 중지' : '수집 재개'}</button></td></tr>)}
            {!rules.length && <tr><td colSpan={4} className="wv-int-empty">{loading ? '불러오는 중…' : '등록된 수집 대상이 없습니다.'}<small>Gmail을 연결한 뒤 수집할 발신자를 추가해 주세요.</small></td></tr>}</tbody></table></div>
        </section>
        <aside className="wv-int-help"><strong>데이터 수집 안내</strong><ul><li>메일 읽기 권한만 요청하며, 메일을 발송하거나 삭제하지 않습니다.</li><li>수집 대상 등록 전 메일은 동기화에서 최근 1~30일 범위로 다시 수집할 수 있습니다.</li><li>연결을 해제해도 이미 수집된 변경 요청과 원문은 삭제되지 않습니다.</li></ul></aside>
      </div>}
    </section>
    {dialog && <Modal label={dialog === 'rule' ? '수집 대상 추가' : dialog === 'sync' ? '메일 동기화' : 'Gmail 연결 해제'} onClose={() => { if (!busy) setDialog(null) }} className="wv-int-modal">
      <h2>{dialog === 'rule' ? '수집 대상 추가' : dialog === 'sync' ? '메일 동기화' : 'Gmail 연결을 해제할까요?'}</h2>
      {dialog === 'rule' ? <form onSubmit={event => { event.preventDefault(); void run(async () => { await addSenderRule(projectId, sender); await reload(); setDialog(null); setNotice('수집 대상을 추가했습니다.') }) }}>
        <label>프로젝트<select required value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">프로젝트 선택</option>{projects.map(project => <option key={project.projectId} value={project.projectId}>{project.projectName}</option>)}</select></label>
        <label>발신자 이메일<input required type="email" value={sender} onChange={event => setSender(event.target.value)} placeholder="customer@company.com" /></label><p>발신자 한 명은 하나의 프로젝트에만 연결할 수 있습니다. 프로젝트의 변경 요청 등록 권한이 필요합니다.</p>{!projects.length && <p role="status">선택할 프로젝트가 없습니다. 프로젝트를 먼저 생성하거나 접근 권한을 요청해 주세요.</p>}
        {error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="submit" className="primary" disabled={busy || !projects.length}>추가하기</button></footer>
      </form> : dialog === 'sync' ? <><p>등록된 발신자의 메일을 다시 확인합니다. 이미 수집한 메일은 중복 등록하지 않습니다. 기간 재수집은 최근 메일 최대 200건을 확인하며 마지막 증분 동기화 시각은 변경하지 않습니다.</p><label>재수집 기간<select value={days} onChange={event => setDays(Number(event.target.value))}><option value={0}>마지막 동기화 이후</option>{[1, 7, 14, 30].map(day => <option key={day} value={day}>최근 {day}일</option>)}</select></label>{error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="button" className="primary" disabled={busy} onClick={() => void run(async () => {
        const result = await syncMail(days || undefined)
        await reload()
        const message = syncResultMessage(result)
        setDialog(null); setNotice(message)
      })}>{busy ? '동기화 중…' : '동기화하기'}</button></footer></> : <><p>이 계정의 메일 수집이 중단됩니다. 이미 수집된 변경 요청과 원문은 유지됩니다.</p>{error && <p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={() => setDialog(null)}>취소</button><button type="button" className="danger" disabled={busy} onClick={() => void run(async () => { await disconnectMail(); await reload(); setDialog(null); setNotice('Gmail 연결을 해제했습니다.') })}>연결 해제</button></footer></>}
    </Modal>}
  </div>
}
