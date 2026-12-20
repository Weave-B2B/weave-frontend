/* G9 AI 실행 기록 목록 · G10 실행 상세 Drawer (Figma ZR 04 2138:59128 · 2150:113545).
 * 데이터는 기존과 같다: 볼 수 있는 프로젝트의 요청 목록 + 요청별 최근 실행 상태(getOrchestrationStatus). 새 API 없음.
 * 실행 기록은 요청마다 최근 실행 1건이다(서버가 실행 이력 목록을 주지 않음). 실행 로그·대화 기록은 기존 AI 작업 화면에서 본다 */
import { Fragment, useContext, useEffect, useMemo, useState } from 'react'
import { listChangeRequests, type ChangeRequestListItem } from '../requests/api/changeRequests'
import { getOrchestrationStatus, type OrchestrationView } from '../ai-workspace/api/workflow'
import { AiActivityContext } from '../ai-workspace/aiActivity'
import { hydrateStepsFromView } from '../ai-workspace/ai-task/orchestrationSteps'
import { ZrPage } from '../../layouts/ZrPage'
import { UtButton, UtState } from '../../demo/ut56/ui'
import { Drawer } from '../zr-request-analysis/Drawer'
import { formatSeoulTimestamp } from '../../shared/lib/format'

type Row = { request: ChangeRequestListItem; projectName: string; view: OrchestrationView }
type Filter = 'all' | 'running' | 'done' | 'failed' | 'mine'
type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: Row[] }

const RUNNING = ['running', 'ready', 'queued', 'waiting', 'waiting_input', 'waiting_final_review']
export const runBucket = (status: string): 'running' | 'done' | 'failed' | 'other' =>
  status === 'completed' ? 'done' : status === 'error' || status === 'failed' ? 'failed' : RUNNING.includes(status) ? 'running' : 'other'
const BADGE: Record<ReturnType<typeof runBucket>, [string, string]> = { running: ['실행 중', 'brand'], done: ['완료', 'success'], failed: ['실패', 'danger'], other: ['보류', 'neutral'] }

/** 시작부터 마지막 진행 기록까지. 실행 중이거나 기록이 없으면 null */
export function runDuration(view: Pick<OrchestrationView, 'status' | 'runCreatedAt' | 'latestProgressByStage'>): string | null {
  if (runBucket(view.status) === 'running') return null
  const start = Date.parse(view.runCreatedAt || '')
  const end = Math.max(...Object.values(view.latestProgressByStage || {}).map((event) => Date.parse(event.occurredAt)).filter(Number.isFinite))
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null
  const seconds = Math.round((end - start) / 1000)
  return seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, '0')}초`
}

function resultText(view: OrchestrationView) {
  const bucket = runBucket(view.status)
  if (bucket === 'running') return '아직 결과 없음 · 이전 결과는 그대로'
  if (bucket === 'failed') return '실패 · 반영 없음'
  const items = view.items?.length
  return items ? `항목 ${items}개 · 반영은 담당자가 정해요` : '결과 있음 · 반영은 담당자가 정해요'
}

export function AiRunsPage({ meName, onBack, onOpenRequest, onOpenLogs }: {
  meName?: string; onBack: () => void
  onOpenRequest: (projectId: string, requestId: string) => void
  onOpenLogs: (projectId: string, requestId: string) => void
}) {
  const { projects } = useContext(AiActivityContext)
  const key = projects.map((project) => project.id).join(',')
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<Row | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ status: 'loading' })
    const nameOf = (id: string) => projects.find((project) => project.id === id)?.name || ''
    Promise.all(projects.map((project) => listChangeRequests(project.id)))
      .then((lists) => Promise.all(lists.flat().filter((request) => request.analysisRunStatus !== null).map(async (request) => {
        const view = await getOrchestrationStatus(request.projectId, request.changeRequestId, controller.signal).catch(() => null)
        return view ? { request, projectName: nameOf(request.projectId), view } : null
      })))
      .then((rows) => {
        if (controller.signal.aborted) return
        const ready = rows.filter((row): row is Row => !!row)
          .sort((a, b) => (Date.parse(b.view.runCreatedAt || '') || 0) - (Date.parse(a.view.runCreatedAt || '') || 0))
        setLoad({ status: 'ready', rows: ready })
      })
      .catch(() => { if (!controller.signal.aborted) setLoad({ status: 'error' }) })
    return () => controller.abort()
  }, [key, attempt])

  const rows = load.status === 'ready' ? load.rows : []
  const counts = useMemo(() => ({
    all: rows.length,
    running: rows.filter((row) => runBucket(row.view.status) === 'running').length,
    done: rows.filter((row) => runBucket(row.view.status) === 'done').length,
    failed: rows.filter((row) => runBucket(row.view.status) === 'failed').length,
    mine: rows.filter((row) => meName && row.view.runRequesterName === meName).length,
  }), [rows, meName])
  const shown = rows.filter((row) => filter === 'all' ? true : filter === 'mine' ? !!meName && row.view.runRequesterName === meName : runBucket(row.view.status) === filter)
  const chips: [Filter, string][] = [['all', `전체 ${counts.all}`], ['running', `실행 중 ${counts.running}`], ['done', `완료 ${counts.done}`], ['failed', `실패 ${counts.failed}`], ['mine', `내가 실행 ${counts.mine}`]]

  return <ZrPage active="변경 요청" onBack={onBack} className="zr-runs-page">
    <header className="ut-page-header"><div>
      <h1 className="ut-page-title">AI 실행 기록</h1>
      <p className="ut-page-desc">볼 수 있는 프로젝트의 요청별 최근 실행만 보여요. 결과를 업무에 반영할지는 담당자가 정해요</p>
    </div></header>
    {load.status === 'loading' ? <UtState kind="loading" title="실행 기록을 불러오고 있어요" />
      : load.status === 'error' ? <UtState kind="error" title="실행 기록을 불러오지 못했어요" description="잠시 뒤 다시 시도해 주세요. 불러오기 전에는 실행이 없다고 보지 않아요."
        action={<UtButton variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>다시 불러오기</UtButton>} />
      : <>
        <div className="zr-search-chips" role="tablist" aria-label="실행 상태">
          {chips.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{label}</button>)}
        </div>
        {!shown.length ? <UtState kind="empty" title={rows.length ? '이 조건의 실행이 없어요' : '아직 실행 기록이 없어요'}
          description={rows.length ? '다른 상태를 고르면 다른 실행을 볼 수 있어요.' : '요청 분석에서 AI 분석을 실행하면 여기에 남아요.'} />
          : <div className="ut-table-wrap"><table className="ut-table zr-runs-table">
            <thead><tr><th>실행</th><th>대상</th><th>상태</th><th>시작</th><th>걸린 시간</th><th>결과</th></tr></thead>
            <tbody>{shown.map((row) => {
              const [label, tone] = BADGE[runBucket(row.view.status)]
              return <tr key={row.request.changeRequestId} tabIndex={0} onClick={() => setOpen(row)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(row) } }}>
                <td><strong>요청 분석</strong><small>{row.view.runRequesterName || '실행한 사람 확인 불가'}</small></td>
                <td><strong>{row.request.crNumber} {row.request.aiTitle || row.request.title}</strong><small>{row.projectName}</small></td>
                <td><span className={`ut-badge ${tone}`}>{label}</span></td>
                <td>{formatSeoulTimestamp(row.view.runCreatedAt, true)}</td>
                <td>{runDuration(row.view) ?? '–'}</td>
                <td>{resultText(row.view)}</td>
              </tr>
            })}</tbody>
          </table></div>}
        <p className="zr-runs-foot">행을 누르면 실행 상세가 열려요 · 실행 기록은 고치거나 지울 수 없어요 · 실행 중인 요청은 같은 범위로 다시 실행할 수 없어요</p>
      </>}
    {open && <RunDrawer row={open} onClose={() => setOpen(null)}
      onOpenRequest={() => onOpenRequest(open.request.projectId, open.request.changeRequestId)}
      onOpenLogs={() => onOpenLogs(open.request.projectId, open.request.changeRequestId)} />}
  </ZrPage>
}

function RunDrawer({ row, onClose, onOpenRequest, onOpenLogs }: { row: Row; onClose: () => void; onOpenRequest: () => void; onOpenLogs: () => void }) {
  const { view, request } = row
  const steps = hydrateStepsFromView(view, '')
  const [label] = BADGE[runBucket(view.status)]
  const duration = runDuration(view)
  return <Drawer title={`${request.crNumber} 요청 분석`} description={[formatSeoulTimestamp(view.runCreatedAt, true) + ' ' + label, duration, view.runRequesterName ? `${view.runRequesterName} 실행` : null, '기록은 고치거나 지울 수 없어요'].filter(Boolean).join(' · ')}
    onClose={onClose} footer={<><button type="button" className="ut-button secondary" onClick={onOpenLogs}>실행 로그</button><button type="button" className="ut-button primary" onClick={onOpenRequest}>요청 분석에서 보기</button></>}>
    <section className="zr-runs-sec"><h3>실행 정보</h3><dl>
      <dt>대상</dt><dd>{request.crNumber} {request.aiTitle || request.title}</dd>
      <dt>프로젝트</dt><dd>{row.projectName || '확인 불가'}</dd>
      <dt>실행</dt><dd>{view.runRequesterName || '확인 불가'} · 요청 분석에서 시작</dd>
    </dl></section>
    <section className="zr-runs-sec"><h3>단계</h3>{steps.length ? <dl>{steps.map((step, index) => <Fragment key={step.key}><dt>{index + 1}. {step.title}</dt><dd>{step.badgeLabel}{step.updatedAt ? ` · ${step.updatedAt}` : ''}</dd></Fragment>)}</dl> : <p className="lra-note">아직 기록된 단계가 없어요.</p>}</section>
    <section className="zr-runs-sec"><h3>결과와 반영</h3><dl>
      <dt>AI 결과</dt><dd>{resultText(view)}</dd>
      <dt>안내</dt><dd>AI 결과는 제안이에요. 업무에 반영한 것만 판단 기록에 남아요</dd>
    </dl></section>
  </Drawer>
}
