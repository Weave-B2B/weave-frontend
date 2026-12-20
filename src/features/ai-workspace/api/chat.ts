import { brandDeep, brandText } from '../../../shared/lib/brandText'
import { api, jsonBody } from '../../../shared/api/client'

export interface ChatCitationDto {
  sourceType: 'DOCUMENT' | 'ANALYSIS' | 'ESTIMATE' | 'JUDGMENT' | string
  documentId: string | null
  documentTitle: string | null
  documentVersionId: string | null
  documentVersionNo: number | null
  baselineVersionNo?: number | null
  pageNumber: number | null
  sectionId: string | null
  documentChunkId: string | null
  quote: string | null
  explanation?: string | null
  verified: boolean | null
  referenceId: string | null
  label: string | null
  url?: string | null
  status?: string | null
  assignee?: string | null
  updatedAt?: string | null
  issueType?: string | null
  repo?: string | null
  repositoryId?: number | null
  mergedAt?: string | null
  issueKeys?: string[] | null
}

export type ChatPresentationType =
  | 'issue_progress'
  | 'issue_table'
  | 'effort_summary'
  | 'effort_breakdown'
  | 'issue_timeline'
  | 'github_activity_summary'
  | 'github_pr_table'
  | 'github_pr_progress'
  | 'github_commit_timeline'
  | 'github_change_footprint'
  | 'github_contributor_activity'
  | 'combined_feature_activity'

export interface ChatPresentationItem {
  type: ChatPresentationType
  data: Record<string, unknown>
}

export interface ChatMessageDto {
  messageId: string
  role: 'USER' | 'ASSISTANT' | string
  content: string
  reviewVersionId: string | null
  baselineId: string | null
  citations: ChatCitationDto[]
  presentation?: ChatPresentationItem[] | null
  route: string | null
  groundingStatus: string | null
  status: string
  clientMessageId: string | null
  replyToMessageId?: string | null
  createdAt: string
}

export interface ChatMessagesResponse {
  threadId: string | null
  projectId: string
  changeRequestId: string
  messages: ChatMessageDto[]
}

export interface SendChatMessageResponse {
  threadId: string
  userMessage: ChatMessageDto
  assistantMessage: ChatMessageDto
}

const chatPath = (projectId: string, requestId: string) =>
  `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests/${encodeURIComponent(requestId)}/chat/messages`

/** AI 답변 본문과 표시 카드에 남은 옛 제품명 표기만 바로잡는다. 사용자가 쓴 질문은 건드리지 않는다 */
const brandMessage = (message: ChatMessageDto): ChatMessageDto => message.role === 'ASSISTANT'
  ? { ...message, content: brandText(message.content), presentation: message.presentation ? brandDeep(message.presentation) : message.presentation } : message
function brandAssistant<T>(response: T): T {
  const walk = (value: unknown): unknown => Array.isArray(value) ? value.map(walk)
    : value && typeof value === 'object'
      ? ('messageId' in value && 'role' in value && 'content' in value ? brandMessage(value as ChatMessageDto)
        : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)])))
      : value
  return walk(response) as T
}

export function getChatMessages(projectId: string, requestId: string, signal?: AbortSignal) {
  return api<ChatMessagesResponse>(chatPath(projectId, requestId), { signal }).then(brandAssistant)
}

export function sendChatMessage(
  projectId: string,
  requestId: string,
  payload: { question: string; clientMessageId?: string },
) {
  return api<SendChatMessageResponse>(chatPath(projectId, requestId), jsonBody(payload)).then(brandAssistant)
}
