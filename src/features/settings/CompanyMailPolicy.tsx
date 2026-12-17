import { MailComparison } from '../requests/MailComparison'
import { useEffect, useState } from 'react'
import { getMailPolicy, updateMailPolicy, type MailPolicy } from './api/mail'

export function CompanyMailPolicy({ companyId }: { companyId: string }) {
  const [policy, setPolicy] = useState<MailPolicy>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getMailPolicy(controller.signal).then(value => {
      if (controller.signal.aborted) return
      if (value.companyId !== companyId) throw new Error()
      setPolicy(value)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [companyId, retry])

  async function save(mode: 'ALLOW' | 'BLOCK') {
    if (!policy || saving || policy.companyId !== companyId) return
    const message = mode === 'ALLOW'
      ? '이 회사의 모든 기존·신규 프로젝트에서 새로 수집한 메일을 검사한 뒤 외부 AI로 분류하도록 허용할까요?'
      : '개별 승인된 프로젝트를 포함해 이 회사 전체의 새 메일 외부 AI 분류와 자동 분석 시작을 차단할까요?'
    if (!window.confirm(message)) return
    setSaving(true)
    try {
      const next = await updateMailPolicy(policy, mode)
      if (next.companyId !== companyId || next.mode !== mode) throw new Error()
      setPolicy(next)
    } catch {
      setPolicy(undefined)
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const allowed = policy?.mode === 'ALLOW'
  return <section className="wv-int-service" aria-label="회사 메일 AI 정책">
    <div className="wv-int-service-body">
      <div>
        <strong>회사 전체 · Gmail 외부 AI 분류</strong>
        <p>기존·신규 프로젝트에 적용됩니다. 허용해도 개인정보 검사는 필수이며 검사 실패 시 전송을 보류합니다.</p>
        <p>수집 시 분류와 자동 분석 시작을 제어합니다. 수동 분석과 문서 처리에는 적용되지 않습니다.</p>
        <div><MailComparison demo /></div>
        <small role="status">{failed ? '현재 정책을 확인할 수 없습니다. 다시 조회해 주세요.' :
          saving ? '저장 중…' : !policy ? '조회 중…' : policy.mode === 'PROJECT' ? '회사 미설정 · 기존 승인 프로젝트만 허용' :
          allowed ? '회사 전체 허용' : '회사 전체 차단'}</small>
      </div>
      {failed ? <button type="button" onClick={() => { setFailed(false); setRetry(v => v + 1) }}>다시 조회</button>
        : policy?.mode === 'PROJECT' ? <div className="wv-mail-policy-actions">
          <button type="button" disabled={saving} onClick={() => save('BLOCK')}>전체 차단</button>
          <button type="button" disabled={saving} onClick={() => save('ALLOW')}>전체 허용</button>
        </div> : policy && <button type="button" role="switch" aria-label="회사 전체 Gmail 외부 AI 분류 허용"
          aria-checked={allowed} disabled={saving} className="wv-mail-policy-switch"
          onClick={() => save(allowed ? 'BLOCK' : 'ALLOW')}>{allowed ? 'ON' : 'OFF'}</button>}
    </div>
  </section>
}
