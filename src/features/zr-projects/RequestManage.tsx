/* 프로젝트 상세 · 요청 탭의 관리 기능 (기존 FE 편입).
 * 직접 등록(RequestCreateModal), 휴지통으로 옮기기·복원·완전 삭제(RequestTrash), 제외된 메일 확인·되돌리기(RequestDismissed)를
 * 기존 컴포넌트와 API 그대로 쓴다. 화면 틀만 새 디자인 탭 안으로 옮겼다 */
import { useMemo } from 'react'
import { acceptIntake, channelLabel, deleteChangeRequest, listDismissedRequests, listRequestTrash, purgeChangeRequest, restoreChangeRequest } from '../requests/api/changeRequests'
import { RequestDismissed, RequestTrash, type RequestDismissedSource, type RequestTrashSource } from '../requests/projectRequests'

const settle = async (ids: string[], call: (id: string) => Promise<unknown>) => {
  const results = await Promise.allSettled(ids.map(call))
  return ids.filter((_, index) => results[index].status === 'fulfilled')
}

/** 요청 삭제 = 휴지통으로 옮기기. 성공한 id만 돌려준다 (기존 상세와 같은 동작) */
export const moveRequestsToTrash = (projectId: string, ids: string[]) => settle(ids, (id) => deleteChangeRequest(projectId, id))

export function TrashPanel({ projectId, canPurge, onBack, onChanged }: { projectId: string; canPurge: boolean; onBack: () => void; onChanged: () => void }) {
  const source = useMemo<RequestTrashSource>(() => ({
    list: async () => (await listRequestTrash(projectId)).map((item) => ({
      id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, channel: channelLabel(item.channel || undefined),
      requester: item.requester || '', deletedAt: item.deletedAt, locked: item.usedInProposal,
    })),
    restore: (ids) => settle(ids, (id) => restoreChangeRequest(projectId, id)),
    purge: (ids) => settle(ids, (id) => purgeChangeRequest(projectId, id)),
  }), [projectId])
  return <div className="utp-legacy wv-pd-content"><RequestTrash source={source} canPurge={canPurge} onBack={onBack} onChanged={onChanged} /></div>
}

export function DismissedPanel({ projectId, onBack, onChanged }: { projectId: string; onBack: () => void; onChanged: () => void }) {
  const source = useMemo<RequestDismissedSource>(() => ({
    list: async () => (await listDismissedRequests(projectId)).map((item) => ({
      id: item.changeRequestId, number: item.crNumber, title: item.aiTitle || item.title, channel: channelLabel(item.channel || undefined),
      requester: item.requester || '', receivedAt: item.receivedAt || item.createdAt, reason: item.intake?.reason ?? null,
    })),
    accept: async (ids) => {
      const rows = await listDismissedRequests(projectId)
      return settle(ids, (id) => {
        const row = rows.find((item) => item.changeRequestId === id)
        return acceptIntake(projectId, { id, reviewVersionId: row?.reviewVersionId, itemCount: row?.scopeSummary?.totalItems ?? 0 })
      })
    },
  }), [projectId])
  return <div className="utp-legacy wv-pd-content"><RequestDismissed source={source} onBack={onBack} onChanged={onChanged} /></div>
}
