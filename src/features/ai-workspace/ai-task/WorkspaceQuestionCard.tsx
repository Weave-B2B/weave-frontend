import { useState } from 'react'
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
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const isOther = choice === 'other'
  const value = isOther || !(question.choices?.length) ? other.trim() : choice
  const disabled = !canAnswer || submitting

  // 선택지(최대 3개)나 '기타 · 직접 입력'으로만 답한다. 답을 모르면 답하지 않고 두면 분석이 대기한다.
  const handleSubmit = async () => {
    if (disabled || !value) return
    setSubmitting(true)
    try {
      await onAnswer(value, 'provided')
    } finally {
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
          <span>ℹ️ 미확인 시 가정: <strong>{question.assumption_if_unknown}</strong></span>
        </div>
      )}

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
          {submitting ? '저장 중...' : '답변하고 계속'}
        </button>
      </div>
    </div>
  )
}
