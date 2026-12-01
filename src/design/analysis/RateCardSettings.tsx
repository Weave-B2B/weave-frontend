import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '../../api/client'
import { getEstimateRateCard, listRateCards, type EstimateRateCard, type RateCardSummary } from '../../api/projects'
import { RateCardViews, type RateCardRow } from './RateCardViews'
import { RateCardImport } from './RateCardImport'

const todayInSeoul = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const gradeLabels = { UNSPECIFIED: '등급 미구분', JUNIOR: '초급', MID: '중급', SENIOR: '고급' }
const displayRate = (rate: number | null | undefined, hours: number | null) => rate == null || !hours ? '—' : (Number(rate) / hours).toLocaleString('ko-KR', { maximumFractionDigits: 2 })

export function RateCardSettings({ project, canEdit, onChooseProject }: { project?: { id: string; name: string }; canEdit: boolean; onChooseProject: () => void }) {
  const [list, setList] = useState<RateCardSummary[] | null>(null)
  const [detail, setDetail] = useState<EstimateRateCard | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draftRows, setDraftRows] = useState<RateCardRow[]>([])
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const reload = useCallback(() => setRetry(v => v + 1), [])
  useEffect(() => {
    setList(null); setDetail(null); setSelected(null); setError('')
  }, [project?.id])
  useEffect(() => {
    if (!project) return
    const controller = new AbortController(); setLoading(true); setError('')
    const request = selected ? getEstimateRateCard(project.id, selected, controller.signal).then(value => { if (!controller.signal.aborted) setDetail(value) }) : listRateCards(project.id, controller.signal).then(value => { if (!controller.signal.aborted) setList(value) })
    request.catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [project?.id, selected, retry])
  if (!project) return <><h2>단가표 및 내부 산정 템플릿</h2><p className="wv-empty">프로젝트를 먼저 선택해 주세요. 프로젝트 홈에서 프로젝트를 연 뒤 다시 단가·산정에 들어오세요.</p><button type="button" className="wv-outline" onClick={onChooseProject}>프로젝트 선택</button></>
  const rows: RateCardRow[] = (detail?.roleRates ?? []).map(rate => ({ id: rate.roleRateId, role: rate.jobRoleName, grade: gradeLabels[rate.grade ?? 'UNSPECIFIED'], cost: displayRate(rate.internalRate, detail?.hoursPerMd ?? null), price: displayRate(rate.sellingRate, detail?.hoursPerMd ?? null), margin: '—', source: '프로젝트' }))
  return <>
    <p className="wv-rate-card-project">프로젝트 · {project.name}</p>
    {loading && <p role="status">단가표를 불러오는 중입니다…</p>}
    {error && <p role="alert">단가표 조회 실패 · {error} <button type="button" onClick={reload}>다시 시도</button></p>}
    {(!loading || uploadOpen) && !error && <RateCardViews view={editing ? 'edit' : selected ? 'detail' : 'list'} title={`프로젝트 단가표 v${detail?.rateCardVersionNo ?? ''}`} status={list?.find(item => item.rateCardVersionId === selected)?.isCurrent ? '적용 중' : undefined}
      details={detail ? [['적용 범위', project.name], ['버전 · 적용일', `v${detail.rateCardVersionNo} · ${detail.rateEffectiveDate ?? '—'}`], ['기준 시간', detail.hoursPerMd ? `${detail.hoursPerMd}시간 / MD` : '—'], ['통화', detail.rateCurrency ?? '—']] : []}
      items={(list ?? []).map(item => ({ id: item.rateCardVersionId, title: `프로젝트 단가표 v${item.rateCardVersionNo}`, status: item.isCurrent ? '적용 중' : item.rateEffectiveDate > todayInSeoul() ? '적용 예정' : '이전 버전', description: `적용일 ${item.rateEffectiveDate} · ${item.rateCurrency}`, summary: `직군 ${item.roleCount}개` }))} rows={editing ? draftRows : rows} date={date} reason={reason} onDateChange={setDate} onReasonChange={setReason}
      onRowChange={(id, field, value) => setDraftRows(current => current.map(row => row.id === id ? { ...row, [field]: value } : row))}
      onNew={canEdit ? () => setUploadOpen(true) : undefined} onDetail={id => { setDetail(null); setSelected(id) }} onEdit={canEdit && detail ? () => { setDraftRows(rows); setDate(detail.rateEffectiveDate ?? ''); setReason(''); setEditing(true) } : undefined}
      onBack={() => { if (editing) setEditing(false); else { setDetail(null); setSelected(null) } }} />}
    {!loading && !error && editing && <p role="status">직접 입력 저장과 초안 저장은 아직 지원되지 않습니다. 입력 내용은 저장되지 않습니다.</p>}
    {uploadOpen && canEdit && <RateCardImport projectId={project.id} canEdit={canEdit} onRegistered={reload} onClose={() => setUploadOpen(false)} />}
    {!loading && !error && !selected && list?.length === 0 && <p className="wv-empty">등록된 단가표가 없습니다.</p>}
  </>
}
