import { ExternalLink } from 'lucide-react'
import type { OrchestrationView } from '../api/workflow'
import type { ImpactDisplaySummary } from './workspaceViewModel'

export interface WorkspaceImpactResultProps {
  view: OrchestrationView | null
  overallScopeStatus: string
  impact: ImpactDisplaySummary
  onOpenImpactEstimate?: () => void
}

/** 영향 분석 결과 — 요청 항목 아래 중앙 패널에 상태·공수·납기·원가를 가로 4칸으로 보여 준다 */
export function WorkspaceImpactResult({ view, overallScopeStatus, impact, onOpenImpactEstimate }: WorkspaceImpactResultProps) {
  return (
    <section
      className="wv-aitask__card wv-aitask-ws__impact-card"
      aria-label="영향 분석 결과"
      data-spotlight-target="estimate"
    >
      <header className="wv-aitask-ws__impact-card-head">
        <h2>영향 분석 결과</h2>
        {onOpenImpactEstimate && (
          <button
            type="button"
            className="wv-aitask__icon-btn is-small"
            aria-label="영향·견적 상세 화면 열기"
            title="영향·견적 · 최종 디자인 화면으로 이동"
            onClick={onOpenImpactEstimate}
          >
            <ExternalLink size={15} />
          </button>
        )}
      </header>

      <dl className="wv-aitask-ws__impact-dl is-row">
        <div>
          <dt>상태</dt>
          <dd>
            <strong>{overallScopeStatus}</strong>
            <small>{view?.reason || '원문 및 계약 근거 대조 기준'}</small>
          </dd>
        </div>
        <div>
          <dt>공수 계산</dt>
          <dd>
            <strong>{impact.totalHoursText}</strong>
            {impact.groupLinesSummary.length > 0 ? (
              <ul className="wv-aitask-ws__sublines">
                {impact.groupLinesSummary.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : (
              <small>서버 공식 단가·공수 산정 값</small>
            )}
          </dd>
        </div>
        <div>
          <dt>납기 영향</dt>
          <dd>
            <strong>{impact.scheduleText}</strong>
            <small>{impact.scheduleSubText}</small>
          </dd>
        </div>
        <div>
          <dt>원가 영향</dt>
          <dd>
            <strong>{impact.costText}</strong>
            <small>{impact.canViewCosts ? `제안 공급가액 ${impact.supplyText}` : 'PM·승인권자만 내부 원가 열람 가능'}</small>
          </dd>
        </div>
      </dl>
    </section>
  )
}
