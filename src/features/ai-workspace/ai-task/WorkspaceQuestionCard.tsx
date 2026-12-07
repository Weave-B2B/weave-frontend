import { useRef, useState } from 'react'
import type { OrchestrationQuestionDto } from '../api/workflow'

export function WorkspaceQuestionCard({
  question,
  canAnswer,
  onAnswer,
}: {
  question: OrchestrationQuestionDto
  canAnswer: boolean
  onAnswer: (answer: string, disposition: 'provided' | 'unknown') => Promise<void>
}) {
  const supplement = question.status === 'resolved' && question.disposition === 'unknown'
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const submitLock = useRef(false)
  const isOther = choice === 'other'
  const value = isOther || !(question.choices?.length) ? other.trim() : choice
  const disabled = !canAnswer || submitting

  const handleSubmit = async (unknown = false) => {
    if (disabled || submitLock.current || (!unknown && !value)) return
    submitLock.current = true
    setSubmitError(null)
    setSubmitting(true)
    try {
      await onAnswer(unknown ? '모름' : value, unknown ? 'unknown' : 'provided')
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '답변을 저장하지 못했습니다. 상태를 확인한 뒤 다시 시도해 주세요.')
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  const choices = question.choices ?? []

  return (
    <div
      className="wv-aitask-ws__question-card"
      role="group"
      aria-label={`질문: ${question.text}`}
      style={{
        padding: '12px',
        border: '1px solid var(--wv-color-border-default, #e5e7eb)',
        borderRadius: 8,
        background: 'var(--wv-color-bg-card, #fff)',
      }}
    >
      <p style={{ margin: '0 0 4px', fontSize: '13px', lineHeight: 1.4 }}>
        <strong>Q. {question.text}</strong>
      </p>
      <p className="wv-aitask__muted-caption">
        {question.blocking === false ? '권장 확인 · 답변 저장 후 AI 재분석에 반영됩니다.' : '필수 확인 · 답변을 반영한 분석이 완료되어야 최종 검토할 수 있습니다.'}
      </p>
      {question.reason && (
        <p style={{ margin: '0 0 6px', fontSize: '12px', color: 'var(--wv-color-text-secondary, #666)' }}>
          사유: {question.reason}
        </p>
      )}
      {question.assumption_if_unknown && (
        <div
          style={{
            padding: '6px 10px',
            background: 'var(--wv-color-bg-subtle, #f8f9fa)',
            borderRadius: 4,
            margin: '6px 0',
            fontSize: '12px',
            color: 'var(--wv-color-text-body, #333)',
          }}
        >
          <span>{question.blocking === false ? 'ℹ️ 미확인 시 가정' : '참고 가정 · 필수 확인을 대신하지 않음'}: <strong>{question.assumption_if_unknown}</strong></span>
        </div>
      )}

      {supplement && <div>
        <p role="status">미확인 · 답변 보완 필요</p>
        <p>이전 답변: {question.answer || '모름'}</p>
        <p>확인한 내용을 보완하면 해당 질문에 필요한 분석을 이어갑니다.</p>
        {!editing && <button type="button" className="wv-aitask__btn is-primary" disabled={disabled} onClick={() => setEditing(true)}>답변 보완</button>}
      </div>}
      {(!supplement || editing) && <>
      {choices.length > 0 && (
        <fieldset style={{ border: 'none', padding: 0, margin: '8px 0' }}>
          <legend style={{ fontSize: '12px', color: 'var(--wv-color-text-secondary, #666)', marginBottom: 4 }}>
            답변 선택
          </legend>
          {choices.map((c) => {
            const evList = question.choice_evidence?.[c] ?? []
            return (
              <label key={c} style={{ display: 'block', margin: '6px 0', cursor: disabled ? 'default' : 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                  <input
                    type="radio"
                    name={`q-${question.question_id}`}
                    value={c}
                    checked={choice === c}
                    disabled={disabled}
                    onChange={() => setChoice(c)}
                    style={{ marginTop: 2 }}
                  />
                  <div style={{ marginLeft: 6 }}>
                    <span style={{ fontSize: '13px' }}>{c}</span>
                    {evList.length > 0 && (
                      <div style={{ fontSize: '11px', color: 'var(--wv-color-text-tertiary, #888)', marginTop: 2 }}>
                        근거: {evList.map((e) => `${e.source_type === 'contract' ? '계약문서' : e.source_type === 'activity' ? '진행자료' : '원문'} ${e.title || e.ref}`).join(' / ')}
                      </div>
                    )}
                  </div>
                </div>
              </label>
            )
          })}
          {question.allow_other !== false && (
            <label style={{ display: 'block', margin: '6px 0', cursor: disabled ? 'default' : 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <input
                  type="radio"
                  name={`q-${question.question_id}`}
                  value="other"
                  checked={isOther}
                  disabled={disabled}
                  onChange={() => setChoice('other')}
                />
                <span style={{ marginLeft: 6, fontSize: '13px' }}>기타 내용 직접 입력</span>
              </div>
            </label>
          )}
        </fieldset>
      )}

      {(isOther || choices.length === 0) && (
        <div style={{ margin: '6px 0' }}>
          <textarea
            rows={2}
            placeholder="확인한 내용을 입력해 주세요."
            value={other}
            disabled={disabled}
            onChange={(e) => setOther(e.target.value)}
            style={{
              width: '100%',
              padding: '6px',
              fontSize: '12px',
              borderRadius: 4,
              border: '1px solid var(--wv-color-border-default, #ccc)',
              boxSizing: 'border-box',
            }}
          />
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="wv-aitask__btn is-primary"
          disabled={disabled || !value}
          onClick={() => void handleSubmit()}
        >
          {submitting ? '저장 중...' : supplement ? question.blocking === false ? '보완 답변 저장' : '저장하고 분석 계속' : question.blocking === false ? '답변 저장' : '답변하고 계속'}
        </button>
        {supplement
          ? <button type="button" className="wv-aitask__btn is-secondary" disabled={disabled} onClick={() => { setEditing(false); setChoice(''); setOther(''); setSubmitError(null) }}>나중에 답변</button>
          : <button type="button" className="wv-aitask__btn is-secondary" disabled={disabled} onClick={() => void handleSubmit(true)}>모름 · 확인 보류</button>}

      </div>
      </>}
      {submitError && <p role="alert">{submitError}</p>}
    </div>
  )
}


export function QuestionAnswerHistory({ questions }: { questions: OrchestrationQuestionDto[] }) {
  const answered = questions.filter((q) => (q.answer_history?.length ?? 0) > 0)
  if (!answered.length) return null
  return <details className="wv-aitask-ws__doc-detail">
    <summary>답변 이력 ({answered.length}개 질문)</summary>
    {answered.map((q) => <div key={q.question_id}>
      <p><strong>{q.text}</strong></p>
      <ol>{q.answer_history?.map((event, index) => <li key={event.answer_id || index}>
        <span>{event.disposition === 'unknown' ? '미확인' : '답변 제공'} · {event.answer}</span>
        {event.answered_at && <time dateTime={event.answered_at}> · {new Date(event.answered_at).toLocaleString('ko-KR')}</time>}
      </li>)}</ol>
    </div>)}
  </details>
}
