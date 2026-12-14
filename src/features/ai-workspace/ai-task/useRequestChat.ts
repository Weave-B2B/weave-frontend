import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../../../shared/api/client'
import type { BaselineDetail } from '../../documents/api/documents'
import { getChatMessages, sendChatMessage, type ChatCitationDto, type ChatMessageDto } from '../api/chat'
import { friendlyDocumentLabel, type ResolvedContractEvidence } from './contractEvidence'

function newClientMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function citationToResolvedEvidence(
  citation: ChatCitationDto,
  baseline: BaselineDetail | null,
  messageBaselineId?: string | null,
): ResolvedContractEvidence {
  const versionLabel = citation.documentVersionNo != null ? `v${citation.documentVersionNo}.0` : '기준선 문서'
  const baselineVersionNo =
    citation.baselineVersionNo ??
    (baseline && (!messageBaselineId || baseline.baselineId === messageBaselineId) ? baseline.baselineVersionNo : null)
  const baselineLabel = baselineVersionNo != null ? `기준선 v${baselineVersionNo}.0` : '연결된 기준선'
  const matchedDoc = baseline?.documents?.find(
    (d) =>
      (citation.documentId && d.documentId === citation.documentId) ||
      (citation.documentVersionId && d.documentVersionId === citation.documentVersionId),
  )
  const documentLabel = friendlyDocumentLabel(
    matchedDoc?.documentType,
    matchedDoc?.documentCode,
    citation.documentTitle,
    citation.label,
  )
  return {
    id: citation.documentChunkId || citation.referenceId || citation.documentId || 'chat-citation',
    itemId: citation.referenceId || '',
    documentId: citation.documentId,
    documentVersionId: citation.documentVersionId,
    documentTitle: citation.documentTitle || '계약·요구사항 문서',
    documentLabel,
    documentCode: matchedDoc?.documentCode || null,
    versionLabel,
    baselineLabel,
    pageNumber: citation.pageNumber,
    sectionLabel: citation.sectionId,
    quote: citation.quote || '',
    verified: Boolean(citation.verified),
  }
}

export function resolveParentUserMessage(
  messages: ChatMessageDto[],
  assistantMessage: ChatMessageDto,
): ChatMessageDto | null {
  if (assistantMessage.replyToMessageId) {
    return (
      messages.find((m) => m.role === 'USER' && m.messageId === assistantMessage.replyToMessageId) || null
    )
  }
  const idx = messages.findIndex((m) => m.messageId === assistantMessage.messageId)
  if (idx <= 0) return null
  for (let i = idx - 1; i >= 0; i--) {
    if (messages[i].role === 'USER') return messages[i]
  }
  return null
}

export function applyRetryTurnState(
  current: ChatMessageDto[],
  clientMessageId: string,
  optimisticUser: ChatMessageDto,
): ChatMessageDto[] {
  const existingUser = current.find((m) => m.role === 'USER' && m.clientMessageId === clientMessageId)
  if (existingUser) {
    return current.filter(
      (m) => !(m.role === 'ASSISTANT' && m.status === 'FAILED' && m.replyToMessageId === existingUser.messageId),
    )
  }
  return [...current.filter((m) => m.messageId !== optimisticUser.messageId), optimisticUser]
}

export function useRequestChat(projectId: string, requestId: string) {
  const activeKey = `${projectId}:${requestId}`
  const [messagesByKey, setMessagesByKey] = useState<Record<string, ChatMessageDto[]>>({})
  const [loadingByKey, setLoadingByKey] = useState<Record<string, boolean>>({})
  const [sendingByKey, setSendingByKey] = useState<Record<string, boolean>>({})
  const [errorByKey, setErrorByKey] = useState<Record<string, string | null>>({})
  const [failedTurnByKey, setFailedTurnByKey] = useState<
    Record<string, { question: string; clientMessageId: string } | null>
  >({})
  const activeKeyRef = useRef(activeKey)
  activeKeyRef.current = activeKey

  useEffect(() => {
    if (!projectId || !requestId) return
    const key = `${projectId}:${requestId}`
    const controller = new AbortController()

    setLoadingByKey((prev) => ({ ...prev, [key]: true }))
    setErrorByKey((prev) => ({ ...prev, [key]: null }))

    getChatMessages(projectId, requestId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        setMessagesByKey((prev) => ({ ...prev, [key]: res.messages || [] }))
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setErrorByKey((prev) => ({ ...prev, [key]: errorMessage(err) }))
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingByKey((prev) => ({ ...prev, [key]: false }))
        }
      })

    return () => controller.abort()
  }, [projectId, requestId])

  const send = useCallback(
    async (rawQuestion: string, retryClientMessageId?: string) => {
      const question = rawQuestion.trim()
      const targetProjectId = projectId
      const targetRequestId = requestId
      const key = `${targetProjectId}:${targetRequestId}`
      if (!question || !targetProjectId || !targetRequestId) return
      if (loadingByKey[key] || sendingByKey[key]) return

      const clientMessageId = retryClientMessageId || newClientMessageId()
      setErrorByKey((prev) => ({ ...prev, [key]: null }))
      setFailedTurnByKey((prev) => ({ ...prev, [key]: null }))
      setSendingByKey((prev) => ({ ...prev, [key]: true }))

      const optimisticId = `optimistic-${clientMessageId}`
      const optimisticUser: ChatMessageDto = {
        messageId: optimisticId,
        role: 'USER',
        content: question,
        reviewVersionId: null,
        baselineId: null,
        citations: [],
        route: null,
        groundingStatus: null,
        status: 'PENDING',
        clientMessageId,
        replyToMessageId: null,
        createdAt: new Date().toISOString(),
      }
      setMessagesByKey((prev) => ({
        ...prev,
        [key]: applyRetryTurnState(prev[key] || [], clientMessageId, optimisticUser),
      }))

      try {
        const res = await sendChatMessage(targetProjectId, targetRequestId, { question, clientMessageId })
        setMessagesByKey((prev) => {
          const current = prev[key] || []
          const base = current.filter(
            (m) =>
              m.messageId !== optimisticId &&
              m.clientMessageId !== clientMessageId &&
              m.messageId !== res.userMessage.messageId &&
              m.messageId !== res.assistantMessage.messageId,
          )
          return { ...prev, [key]: [...base, res.userMessage, res.assistantMessage] }
        })
      } catch (err) {
        setErrorByKey((prev) => ({ ...prev, [key]: errorMessage(err) }))
        setFailedTurnByKey((prev) => ({ ...prev, [key]: { question, clientMessageId } }))
      } finally {
        setSendingByKey((prev) => ({ ...prev, [key]: false }))
      }
    },
    [projectId, requestId, loadingByKey, sendingByKey],
  )

  const failedTurn = failedTurnByKey[activeKey] || null
  const retry = useCallback(() => {
    if (!failedTurn) return
    void send(failedTurn.question, failedTurn.clientMessageId)
  }, [failedTurn, send])

  return {
    messages: messagesByKey[activeKey] || [],
    loading: Boolean(loadingByKey[activeKey]),
    sending: Boolean(sendingByKey[activeKey]),
    error: errorByKey[activeKey] || null,
    canRetry: Boolean(failedTurn),
    send,
    retry,
  }
}
