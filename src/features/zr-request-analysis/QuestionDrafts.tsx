/* 고객 확인 질문 초안 (실서비스). 기존 영향·견적 화면의 '확인 질문 초안 작성'을 새 화면에 옮겼다.
 * 검토 버전에 내부 초안으로만 저장하고 고객에게 보내지 않는다 */
import { useState } from 'react'
import { CircleAlert, Plus } from 'lucide-react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { saveReviewQuestions, type ReviewDto } from '../ai-workspace/api/workflow'

export function QuestionDrafts({ projectId, requestId, review, onSaved, onMail }: { projectId: string; requestId: string; review: ReviewDto; onSaved: () => void
  /** 질문 초안을 고객 회신 메일 본문에 넣어 연다 */ onMail?: (text: string) => void }) {
  const questions = (review.questions ?? []).filter((q) => !q.retired)
  const [draft, setDraft] = useState('')
  const [composing, setComposing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canEdit = review.reviewStatus === 'DRAFT' && review.questionRevision != null
  const save = async () => {
    if (!canEdit || !draft.trim()) return
    setSaving(true); setError('')
    try {
      await saveReviewQuestions(projectId, requestId, review.reviewVersionId, {
        expectedItemRevision: review.itemRevision, expectedQuestionRevision: review.questionRevision!, reason: '요청 분석 화면에서 질문 초안 추가',
        questions: [...(review.questions ?? []).map(({ questionAnswerId, requestItemId, question, answer }) => ({ questionAnswerId, requestItemId, question, answer })),
          { questionAnswerId: null, requestItemId: null, question: draft.trim(), answer: null }],
      })
      setDraft(''); setComposing(false); onSaved()
    } catch (e) { setError(e instanceof ApiError && e.status === 409 ? '다른 곳에서 먼저 질문이나 항목을 바꿨어요. 화면을 새로 불러온 뒤 다시 저장해 주세요.' : errorMessage(e)) }
    finally { setSaving(false) }
  }
  return <section className="lra-section" aria-labelledby="lra-drafts">
    <div className="lra-section-head">
      <h2 id="lra-drafts">고객 확인 질문 초안 <span>{questions.length || ''}</span></h2>
      {canEdit && !composing && <button type="button" className="ut-button secondary sm" onClick={() => { setError(''); setComposing(true) }}><Plus size={16} strokeWidth={1.5} />초안 작성</button>}
      {onMail && questions.some((q) => !q.answer) && <button type="button" className="ut-button secondary sm" onClick={() => onMail(`아래 내용을 확인 부탁드립니다.\n${questions.filter((q) => !q.answer).map((q) => `- ${q.question}`).join('\n')}`)}>답 없는 질문으로 메일 쓰기</button>}
      <p>고객에게 물어볼 내용을 내부 초안으로 남겨요. 저장만으로는 고객에게 보내지 않고, 메일은 회신 메일 창에서 담당자가 보내요.</p>
    </div>
    {questions.length > 0 ? <ul className="lra-drafts">{questions.map((q) => <li key={q.questionAnswerId}>
      <strong>{q.question}</strong><span>{q.answer ? `답 · ${q.answer}` : '답 없음'}</span>
    </li>)}</ul> : !composing && <p className="lra-note">저장한 질문 초안이 없어요.</p>}
    {!canEdit && <p className="lra-note">확정된 검토 버전이라 질문 초안을 더할 수 없어요.</p>}
    {composing && <div className="lra-answer">
      <textarea rows={2} value={draft} disabled={saving} placeholder="고객에게 확인할 질문" aria-label="질문 초안" onChange={(e) => setDraft(e.target.value)} />
      <div className="lra-final-actions">
        <button type="button" className="ut-button secondary sm" disabled={saving} onClick={() => { setComposing(false); setDraft('') }}>취소</button>
        <button type="button" className="ut-button primary sm" disabled={saving || !draft.trim()} aria-busy={saving} onClick={() => void save()}>{saving ? '저장 중' : '초안 저장'}</button>
      </div>
    </div>}
    {error && <p className="lra-error" role="alert"><CircleAlert size={16} strokeWidth={1.5} aria-hidden />{error} 적은 질문은 그대로 있어요.</p>}
  </section>
}
