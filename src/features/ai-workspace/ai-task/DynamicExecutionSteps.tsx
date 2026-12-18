import type { BadgeVariant, ExecutionStepItem, ExecutionStepTone } from './orchestrationTypes'

export interface DynamicExecutionStepsProps {
  steps: ExecutionStepItem[]
  headerTitle?: string
  headerNote?: string
  emptyMessage?: string
  /** 제목·안내 줄을 숨긴다 (작업 화면 사이드바) */
  hideHeader?: boolean
}

function StepGlyph({ tone }: { tone: ExecutionStepTone }) {
  if (tone === 'completed') {
    return (
      <span className="wv-aitask__step-circle is-completed" aria-label="완료">
        ✓
      </span>
    )
  }
  if (tone === 'error') {
    return (
      <span className="wv-aitask__step-circle is-error" aria-label="실패">
        !
      </span>
    )
  }
  if (tone === 'delayed' || tone === 'warning') {
    return (
      <span className="wv-aitask__step-circle is-warning" aria-label="확인 또는 지연">
        <span className="wv-aitask__step-dot is-warning" aria-hidden="true" />
      </span>
    )
  }
  if (tone === 'cancelled') {
    return (
      <span className="wv-aitask__step-circle is-cancelled" aria-label="중단됨">
        —
      </span>
    )
  }
  return (
    <span className="wv-aitask__step-circle is-running" aria-label="진행 중">
      <span className="wv-aitask__step-spinner" aria-hidden="true" />
    </span>
  )
}

function StepBadge({ label, variant }: { label: string; variant: BadgeVariant }) {
  return <span className={`wv-aitask__badge is-${variant}`}>{label}</span>
}

function stepCategoryLabel(key: string): string | null {
  if (key === 'accepted') return '접수 · 초기화'
  if (key === 'analyze_request') return '1단계 · 요청 분석 (Agent 1)'
  if (key === 'assess_scope' || key.startsWith('assess_scope_retry')) return '2단계 · 계약 근거·범위 (Agent 2)'
  if (key === 'estimate_impact') return '3단계 · 영향·공수·일정 (Agent 3)'
  if (key === 'draft_documents') return '4단계 · 안내·합의 초안'
  if (key === 'waiting_input') return '일시 정지 · 추가 확인 필요'
  if (key === 'waiting_hold') return '보류 · 담당자 확인 필요'
  if (key === 'waiting_final_review') return '검토 대기 · PM 승인 전'
  if (key === 'completed') return '최종 완료'
  if (key === 'run_error') return '오류 중단'
  return null
}

/**
 * 디자이너 검토 후 단독 교체가 가능하도록 완전히 분리된 동적 실행 단계 전용 컴포넌트.
 * - 단계 번호(1~7)를 사용하지 않고 체크(✓)·진행·지연·정보필요·실패(!)·취소 인디케이터만 렌더링한다.
 * - 미실행 대기 항목을 미리 깔지 않고 서버 실행 이벤트에 따라 전달된 steps 배열만 순서대로 그린다.
 */
export function DynamicExecutionSteps({
  steps,
  headerTitle = '실행 단계',
  headerNote = '확인된 실행 단계만 순서대로 표시합니다',
  emptyMessage = '아직 시작된 실행 단계가 없습니다. AI 분석을 시작하면 진행 단계가 순서대로 표시됩니다.',
  hideHeader = false,
}: DynamicExecutionStepsProps) {
  return (
    <section className="wv-aitask__card wv-aitask__steps-card" aria-label={headerTitle}>
      {!hideHeader && (
        <header className="wv-aitask__card-head">
          <h2 className="wv-aitask__card-title">{headerTitle}</h2>
          <span className="wv-aitask__card-caption">{headerNote}</span>
        </header>
      )}

      {steps.length === 0 ? (
        <p className="wv-aitask__steps-empty" role="status">
          {emptyMessage}
        </p>
      ) : (
        <ul className="wv-aitask__steps-list">
          {steps.map((step) => {
            const category = !hideHeader ? stepCategoryLabel(step.key) : null
            return (
              <li
                key={step.key}
                className={`wv-aitask__step-row tone-${step.tone}`}
                data-step-key={step.key}
                data-step-tone={step.tone}
              >
                <StepGlyph tone={step.tone} />
                <div className="wv-aitask__step-body">
                  <div className="wv-aitask__step-title-row">
                    <strong className="wv-aitask__step-title">{step.title}</strong>
                    {category && <span className="wv-aitask__step-tag">{category}</span>}
                  </div>
                  <p className="wv-aitask__step-summary">{step.summary}</p>
                </div>
                <div className="wv-aitask__step-meta">
                  <StepBadge label={step.badgeLabel} variant={step.badgeVariant} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
