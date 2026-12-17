import { MailComparison, MaskedText, savedMaskedBody } from '../../requests/MailComparison'
import { MailMaskingBadge } from '../../requests/MailMaskingBadge'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { RequestDetailDto, SourceDto } from '../api/workflow'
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

function stripDuplicateTitleLine(text: string, title: string): string {
  if (!text) return text
  const normalizedTitle = title.replace(/^제목\s*:\s*/i, '').trim()
  if (!normalizedTitle) return text
  const lines = text.split(/\r?\n/)
  const first = lines[0]?.trim() || ''
  const firstBody = first.replace(/^제목\s*:\s*/i, '').trim()
  if (firstBody && firstBody === normalizedTitle) {
    return lines.slice(1).join('\n').replace(/^\s*\n+/, '')
  }
  return text
}

function MaskingSwitch({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="wv-mail-view-switch" onClick={onChange}>
      <span aria-hidden="true" />마스킹 보기
    </button>
  )
}

export function WorkspaceSourceCard(props: WorkspaceSourceCardProps) {
  return <SourceCard key={props.requestDetail?.sources[0]?.requestSourceId} {...props} />
}

function SourceCard({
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
  const isMail = (channel: string | null | undefined) => ['EMAIL', 'GMAIL_AUTO'].includes((channel || '').toUpperCase())
  const displayTitle = requestDetail?.title || crTitle
  const cleanedOriginalText = stripDuplicateTitleLine(fullOriginalText, displayTitle)
  const primarySource = requestDetail?.sources?.[0]
  const [showMasked, setShowMasked] = useState(false)
  const maskedBody = savedMaskedBody(primarySource)
  const displayedMask = showMasked && maskedBody
  // 첫 원문 이후에 붙은 원문: 메일 회신(수집 순)·직접 추가한 원문
  const replies = (requestDetail?.sources ?? []).slice(1)

  useEffect(() => {
    if (expandOriginalSignal > 0) setOriginalExpanded(true)
  }, [expandOriginalSignal])

  // 원문은 3줄까지 보이고, 넘칠 때만 '본문 전체 보기'를 보인다
  useEffect(() => {
    const el = originalRef.current
    if (!el || originalExpanded) return
    const check = () => setOriginalOverflow(el.scrollHeight > el.clientHeight + 1)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [cleanedOriginalText, displayedMask, originalExpanded])

  return (
    <section className="wv-aitask__card wv-aitask-ws__source-card" aria-label="고객 요청 원문">
      <div className="wv-aitask-ws__source-main">
        <span className="wv-aitask-ws__avatar" aria-hidden="true">
          {(primarySource?.requester || customerName || '고객').slice(0, 1)}
        </span>
        <div className="wv-aitask-ws__source-box">
          <strong>{displayTitle}</strong>
          {(requestDetail?.intake || isMail(primarySource?.channel)) && (
            <div className="wv-pd-row gap8" style={{ flexWrap: 'wrap' }}>
              <MailMaskingBadge status={primarySource?.mailMaskingStatus ?? requestDetail?.intake?.maskingStatus} reason={requestDetail?.intake?.reason} />
              {maskedBody && <MaskingSwitch checked={showMasked} onChange={() => setShowMasked(!showMasked)} />}
              <MailComparison source={primarySource} />
              <small>수집 시 메일 분류에만 해당합니다. {displayedMask ? '분류용 본문을 표시합니다. 제목과 발신자는 그대로입니다.' : '아래에는 원문이 표시됩니다.'}</small>
            </div>
          )}
          {sourceSummary && (
            <div className="wv-aitask-ws__source-summary">
              <span>AI 요약</span>
              <div>{sourceSummary}</div>
            </div>
          )}
          <p ref={originalRef} className={originalExpanded ? undefined : 'is-clamped'}>
            {displayedMask ? <MaskedText text={displayedMask} /> : cleanedOriginalText || '원문을 불러오는 중이거나 등록된 원문이 없습니다.'}
          </p>
          {replies.map((reply) => (
            <article key={reply.requestSourceId} className="wv-aitask-ws__reply">
              <header>
                <strong>{isMail(reply.channel) ? '회신' : '추가 원문'}</strong>
                <span>{reply.requester || '미지정'} · {(reply.receivedAt || '').slice(0, 10) || '미지정'}</span>
              </header>
              <ReplyBody reply={reply} expanded={originalExpanded} />
            </article>
          ))}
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

      {(originalOverflow || originalExpanded || replies.length > 0) && (
        <button
          type="button"
          className="wv-aitask-ws__expand-btn"
          aria-expanded={originalExpanded}
          onClick={() => setOriginalExpanded((prev) => !prev)}
        >
          <span>{originalExpanded ? '본문 접기' : '본문 전체 보기'}</span>
          {originalExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
    </section>
  )
}

function ReplyBody({ reply, expanded }: { reply: SourceDto; expanded: boolean }) {
  const [showMasked, setShowMasked] = useState(false)
  const maskedBody = savedMaskedBody(reply)
  return <>
    {reply.mailMaskingStatus && <div className="wv-pd-row gap8" style={{ flexWrap: 'wrap' }}>
      <MailMaskingBadge status={reply.mailMaskingStatus} />
      {maskedBody && <MaskingSwitch checked={showMasked} onChange={() => setShowMasked(!showMasked)} />}
      <MailComparison source={reply} />
    </div>}
    {reply.summary && (
      <div className="wv-aitask-ws__source-summary">
        <span>AI 요약</span>
        <div>{reply.summary.replace(/([.!?])[ \t]+/g, '$1\n').trim()}</div>
      </div>
    )}
    <p className={expanded ? undefined : 'is-clamped short'}>{showMasked && maskedBody ? <MaskedText text={maskedBody} /> : reply.originalText}</p>
  </>
}
