import { useEffect, useRef, useState } from 'react'
import { Filter, RotateCcw, X } from 'lucide-react'
import { UtButton } from '../ui'
import { SCOPE_LABEL, type WorkRecord, type WorkScope } from './data'
import { hours, pageOf, shortDate, sumHours, WORK_PAGE_SIZE, WORK_SORTS, workRows } from './model'
import { ExecutionSection } from './ExecutionSection'
import { useProjects } from './state'
import { useItemNav } from './DetailTabs'
import { Metric, Pager, SectionHead, SortMenu, StateBox, usePopover } from './ui'

const scopes: WorkScope[] = ['base', 'extra', 'free']

function ScopeMenu({ value, onChange }: { value: WorkScope; onChange: (scope: WorkScope) => void }) {
  const { open, setOpen, ref } = usePopover()
  return <div className="utp-popover-wrap" ref={ref}>
    <UtButton aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Filter size={16} strokeWidth={1.5} aria-hidden="true" />귀속{value !== 'base' && <span className="utp-count">1</span>}
    </UtButton>
    {open && <div className="utp-popover" role="menu">{scopes.map((scope) =>
      <button key={scope} type="button" role="menuitemradio" aria-checked={scope === value} onClick={() => { onChange(scope); setOpen(false) }}>{SCOPE_LABEL[scope]}</button>)}</div>}
  </div>
}

function WorkTable({ rows, onOpen, focusId }: { rows: WorkRecord[]; onOpen: (row: WorkRecord) => void; focusId?: string }) {
  const refs = useRef<Record<string, HTMLTableRowElement | null>>({})
  useEffect(() => { if (focusId) refs.current[focusId]?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="utp-table-scroll"><table className="ut-table utp-table">
    <thead><tr><th>작업</th><th>작업일</th><th className="num">투입</th><th>기록한 사람</th><th>업무 마감일</th><th>관련 요청·결정</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id} ref={(node) => { refs.current[row.id] = node }} tabIndex={-1} className={`clickable${focusId === row.id ? ' selected' : ''}`} onClick={() => onOpen(row)}>
      <td style={{ minWidth: 240 }}><button type="button" className="utp-row-button" onClick={(event) => { event.stopPropagation(); onOpen(row) }}>{row.title}</button><small>{row.key} · {row.taskStatus}</small></td>
      <td className="nowrap">{shortDate(row.date)}</td>
      <td className="num">{hours(row.hours)}</td>
      <td className="nowrap">{row.author}</td>
      <td className="nowrap">{row.due ? shortDate(row.due) : '없음'}<small>{row.dueNote}</small></td>
      <td>{row.related}<small>{SCOPE_LABEL[row.scope]} 업무</small></td>
    </tr>)}</tbody>
  </table></div>
}

export function WorkTab() {
  const { route, projects, memory, update, faults, retry, retrying, scroller, records: { work: records, syncedAt } } = useProjects()
  const { openItem } = useItemNav()
  const project = projects.find((item) => item.id === route.projectId)!
  const { workView, workScope, workSort, workPage, focusId } = memory.detail
  const [loading, setLoading] = useState(false)
  const set = (patch: Partial<typeof memory.detail>) => update((current) => ({ ...current, detail: { ...current.detail, ...patch } }))

  if (faults.includes('work')) return <section className="ut-section utp-section"><SectionHead title="이 프로젝트 작업만" />
    <div className="ut-table-wrap"><StateBox kind="error" title="투입 기록 조회 실패" desc="실제 투입은 0h가 아니라 확인할 수 없는 값이에요. 다시 불러와 주세요." action={retrying === 'work' ? '불러오는 중…' : '다시 불러오기'} onAction={() => retry('work')} /></div></section>

  const openRecord = (row: WorkRecord) => openItem('work', row.id)
  const changeScope = (scope: WorkScope) => {
    set({ workScope: scope, workPage: 1, focusId: undefined })
    setLoading(true)
    setTimeout(() => setLoading(false), 350)
  }
  const base = sumHours(records, 'base')
  const summary = <div className="utp-metrics three">
    <Metric label="기준 범위 실제 투입" value={project.actualHours ?? '기록 없음'} muted={project.actualHours === null} unit="h" desc={project.actualNote} />
    <Metric label="기준 범위 계획 공수" value={project.plannedHours ?? '미확인'} muted={project.plannedHours === null} unit="h" desc={project.planNote} />
    <Metric label="계획 대비" value={project.ratio ?? (project.noCompare ? '비교 안 함' : '비교할 수 없음')} unit="%" muted={project.ratio === null}
      desc={project.ratio !== null ? `기록 기준 잔여 ${hours(project.plannedHours! - project.actualHours!)} · 12. 3. 기록 기준` : project.compareNote} />
  </div>

  if (workView === 'recent') {
    const recent = workRows(records, 'base', 'latest').slice(0, 4)
    return <>
      <section className="ut-section utp-section">
        <SectionHead title="이 프로젝트 작업만" desc={`기준 범위 · 계약 누적 ${shortDate(project.start)}부터 · 기준 12. 11. 09:00 · 연동 08:40 갱신`} />
        {summary}
      </section>
      <ExecutionSection />
      <section className="ut-section utp-section">
        <SectionHead title="최근 작업 기록" count={recent.length} desc={recent.length ? `귀속 기준 범위 · 작업일 최신 순 · 최근 4건 ${hours(recent.reduce((sum, row) => sum + row.hours, 0))}` : '귀속 기준 범위'}>
          {records.length > 0 && <button type="button" className="utp-link" onClick={() => set({ workView: 'all', workPage: 1, focusId: undefined })}>전체 기록 보기</button>}
        </SectionHead>
        <div className="ut-table-wrap">{recent.length ? <WorkTable rows={recent} onOpen={openRecord} focusId={focusId} />
          : <StateBox kind="empty" title="이 화면에서 볼 수 있는 작업 기록 예시가 없어요" desc="실제 투입이 0h라는 뜻이 아니에요. 합계는 위 지표의 값을 따라요." />}</div>
      </section>
    </>
  }

  const rows = workRows(records, workScope, workSort)
  const page = pageOf(rows, workPage)
  const scopeFailed = workScope !== 'base' && faults.includes('work-scope')
  const total = sumHours(records, workScope)
  const changePage = (next: number) => { set({ workPage: next, focusId: undefined }); scroller()?.scrollTo({ top: 0 }) }
  const first = (page.current - 1) * WORK_PAGE_SIZE + 1
  return <>
    <section className="ut-section utp-section">
      <SectionHead title="이 프로젝트 작업만" desc={`귀속 ${SCOPE_LABEL[workScope]} · 기간 계약 누적 ${shortDate(project.start)}부터 · 마지막 작업일 12. 3. · 연동 ${syncedAt} · 조회 12. 11. 09:00`} />
    </section>
    <section className="ut-section utp-section">
      <SectionHead title="작업 기록 전체" desc={scopeFailed ? `${SCOPE_LABEL[workScope]} 결과 확인 불가 · 기준 범위 ${hours(base)}는 그대로예요`
        : workScope === 'base' ? `귀속 기준 범위 · 계약 누적 합계 ${hours(total)}` : `귀속 ${SCOPE_LABEL[workScope]} · 합계 ${hours(total)} · 기준 범위 ${hours(base)}와 따로 세요`}>
        <button type="button" className="utp-link" onClick={() => set({ workView: 'recent', focusId: undefined })}>최근 4건만 보기</button>
      </SectionHead>
      <div className="utp-row">
        <ScopeMenu value={workScope} onChange={changeScope} />
        <span className="utp-grow" />
        <SortMenu value={workSort} options={WORK_SORTS} onChange={(sort) => set({ workSort: sort, workPage: 1, focusId: undefined })} />
      </div>
      {workScope !== 'base' && <div className="utp-row">
        <span className="utp-chip">귀속: {SCOPE_LABEL[workScope]}<button type="button" aria-label="귀속 필터 해제" onClick={() => changeScope('base')}><X size={14} strokeWidth={1.5} /></button></span>
        <span className="utp-grow" />
        <button type="button" className="utp-text-button" onClick={() => changeScope('base')}><RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />필터 해제</button>
      </div>}
      <div className="ut-table-wrap">
        {loading ? <StateBox kind="loading" title="작업 기록을 불러오는 중이에요" />
          : scopeFailed ? <StateBox kind="error" title="바꾼 귀속으로 다시 불러오지 못했어요" desc={`귀속을 ${SCOPE_LABEL[workScope]}로 바꾼 결과를 가져오지 못했어요. 기준 범위 ${hours(base)}와 범위 줄은 ${syncedAt} 연동 값 그대로예요.`}
            action={retrying === 'work-scope' ? '불러오는 중…' : '다시 불러오기'} onAction={() => retry('work-scope')} />
            : page.rows.length ? <WorkTable rows={page.rows} onOpen={openRecord} focusId={focusId} />
              : <StateBox kind="empty" title={`${SCOPE_LABEL[workScope]}로 귀속된 작업 기록이 없어요`} desc="다시 불러온 결과 실제 0건이에요. 기준 범위 기록은 그대로예요." action="필터 해제" onAction={() => changeScope('base')} />}
      </div>
      {!loading && !scopeFailed && rows.length > 0 && <Pager current={page.current} pages={page.pages} total={`${rows.length}건 중 ${first}–${first + page.rows.length - 1} · ${page.current}/${page.pages}쪽`} onChange={changePage} />}
    </section>
  </>
}
