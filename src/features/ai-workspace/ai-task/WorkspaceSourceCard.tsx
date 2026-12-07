import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { RequestDetailDto } from '../api/workflow'
import { RequestAttachments } from '../../requests/requestAttachments'
import { channelKorean } from './workspaceItem'

export interface WorkspaceSourceCardProps {
  projectId: string
  customerName: string
  crTitle: string
  requestDetail: RequestDetailDto | null
  sourceSummary: string
  fullOriginalText: string
  expandOriginalSignal: number
}

export function WorkspaceSourceCard({
  projectId,
  customerName,
  crTitle,
  requestDetail,
  sourceSummary,
  fullOriginalText,
  expandOriginalSignal,
}: WorkspaceSourceCardProps) {
  const [originalExpanded, setOriginalExpanded] = useState(false)
  const [originalOverflow, setOriginalOverflow] = useState(false)
  const originalRef = useRef<HTMLParagraphElement>(null)
  const primarySource = requestDetail?.sources?.[0]

  useEffect(() => {
    if (expandOriginalSignal > 0) setOriginalExpanded(true)
  }, [expandOriginalSignal])

  // 원문은 5줄까지 보이고, 넘칠 때만 '원문 전체 보기'를 보인다
  useEffect(() => {
    const el = originalRef.current
    if (!el || originalExpanded) return
    const check = () => setOriginalOverflow(el.scrollHeight > el.clientHeight + 1)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fullOriginalText, originalExpanded])

  return (
    <section className="wv-aitask__card wv-aitask-ws__source-card" aria-label="고객 요청 원문">
      <div className="wv-aitask-ws__source-main">
        <span className="wv-aitask-ws__avatar" aria-hidden="true">
          {(primarySource?.requester || customerName || '고객').slice(0, 1)}
        </span>
        <div className="wv-aitask-ws__source-box">
          <strong>{requestDetail?.title || crTitle}</strong>
          {sourceSummary && (
            <div className="wv-aitask-ws__source-summary">
              <span>AI 요약</span>
              <div>{sourceSummary}</div>
            </div>
          )}
          <p ref={originalRef} className={originalExpanded ? undefined : 'is-clamped'}>
            {fullOriginalText || '원문을 불러오는 중이거나 등록된 원문이 없습니다.'}
          </p>
          {projectId && (
            <RequestAttachments
              projectId={projectId}
              files={(requestDetail?.sources ?? []).flatMap((s) => s.attachments ?? [])}
            />
          )}

          {(originalExpanded || !originalOverflow) && (
            <div className="wv-aitask-ws__source-expanded">
              <dl className="wv-aitask-ws__meta-grid">
                <div>
                  <dt>채널 · 발신자</dt>
                  <dd>
                    {channelKorean(primarySource?.channel)} · {primarySource?.requester || '미지정'}
                  </dd>
                </div>
                <div>
                  <dt>접수일</dt>
                  <dd>{(primarySource?.receivedAt || requestDetail?.createdAt || '').slice(0, 10) || '미지정'}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </div>

      {(originalOverflow || originalExpanded) && (
        <button
          type="button"
          className="wv-aitask-ws__expand-btn"
          aria-expanded={originalExpanded}
          onClick={() => setOriginalExpanded((prev) => !prev)}
        >
          <span>{originalExpanded ? '원문 상세 접기' : '원문 전체 보기'}</span>
          {originalExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
    </section>
  )
}
