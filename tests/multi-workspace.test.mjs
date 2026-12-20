import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

function createMemoryStorage() {
  const store = new Map()
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    removeItem(key) { store.delete(key) },
    clear() { store.clear() },
  }
}

const savedFetch = globalThis.fetch
const savedLocalStorage = globalThis.localStorage
globalThis.localStorage = createMemoryStorage()

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const auth = await server.ssrLoadModule('/src/features/auth/api/auth.ts')
const client = await server.ssrLoadModule('/src/shared/api/client.ts')
const projectsApi = await server.ssrLoadModule('/src/features/projects/api/projects.ts')
const requestsApi = await server.ssrLoadModule('/src/features/requests/api/changeRequests.ts')
const mailApi = await server.ssrLoadModule('/src/features/settings/api/mail.ts')
const flags = await server.ssrLoadModule('/src/shared/lib/featureFlags.ts')
const jiraApi = await server.ssrLoadModule('/src/features/settings/api/jira.ts')
const { AppSidebar, SidebarContext } = await server.ssrLoadModule('/src/components/Sidebar/Sidebar.tsx')

after(async () => {
  globalThis.fetch = savedFetch
  globalThis.localStorage = savedLocalStorage
  await server.close()
})

beforeEach(() => {
  globalThis.localStorage.clear()
})

const membership = (companyId, companyName, memberRole = 'MEMBER', memberStatus = 'ACTIVE') => ({
  companyId,
  companyName,
  companyMemberId: `cm-${companyId}`,
  memberName: '홍길동',
  memberEmail: 'user@example.invalid',
  memberRole,
  memberStatus,
  canApprove: memberRole === 'OWNER' || memberRole === 'ADMIN',
  projects: [{ projectId: `proj-${companyId}`, projectRole: memberRole === 'OWNER' ? 'PM' : 'MEMBER' }],
})

test('1. 기존 단일 워크스페이스 사용자 정상 로그인', async () => {
  const companies = [membership('ws-single', '단일 워크스페이스', 'OWNER', 'ACTIVE')]
  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login') {
      return new Response(JSON.stringify({
        accessToken: 'tok-single',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'u-single', name: '단일사용자', email: 'single@example.invalid' },
        companies,
      }), { status: 200 })
    }
    assert.equal(init.headers.get('X-Company-Id'), 'ws-single')
    return new Response(JSON.stringify({ content: [], totalPages: 1 }), { status: 200 })
  }

  const res = await auth.loginWithPassword('single@example.invalid', 'pw')
  assert.equal(auth.resolveActiveCompany(res.companies)?.companyId, 'ws-single')
  await projectsApi.listProjects()
})

test('2. 기존 워크스페이스 보유 사용자의 신규 초대 수락 후 초대 워크스페이스로 전환', async () => {
  const existing = membership('ws-own', '내 워크스페이스', 'OWNER', 'ACTIVE')
  const invited = membership('ws-shared', '공용 테스트 워크스페이스', 'MEMBER', 'ACTIVE')

  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login') {
      return new Response(JSON.stringify({
        accessToken: 'tok-u1',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'u-1', name: '테스터', email: 'u1@example.invalid' },
        companies: [existing],
      }), { status: 200 })
    }
    if (path === '/api/v1/users/me/invitations/cm-ws-shared/accept') {
      assert.equal(init.method, 'POST')
      return new Response(JSON.stringify(invited), { status: 200 })
    }
    assert.equal(init.headers.get('X-Company-Id'), 'ws-shared')
    return new Response(JSON.stringify({ content: [], totalPages: 1 }), { status: 200 })
  }

  await auth.loginWithPassword('u1@example.invalid', 'pw')
  const accepted = await auth.acceptInvitation('cm-ws-shared')
  assert.equal(accepted.companyId, 'ws-shared')
  assert.equal(auth.getSavedCompanyId('u-1'), 'ws-shared')
  await projectsApi.listProjects()
})

test('3. 두 ACTIVE 워크스페이스 간 양방향 전환 및 INVITED 제외', async () => {
  const wsA = membership('ws-a', '워크스페이스 A', 'OWNER', 'ACTIVE')
  const wsB = membership('ws-b', '워크스페이스 B', 'MEMBER', 'ACTIVE')
  const wsInvited = membership('ws-inv', '대기 워크스페이스', 'MEMBER', 'INVITED')

  assert.deepEqual(
    auth.activeCompaniesOf([wsA, wsInvited, wsB]).map((item) => item.companyId),
    ['ws-a', 'ws-b'],
  )

  const seenHeaders = []
  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login') {
      return new Response(JSON.stringify({
        accessToken: 'tok-ab',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'u-ab', name: '양방향', email: 'ab@example.invalid' },
        companies: [wsA, wsInvited, wsB],
      }), { status: 200 })
    }
    seenHeaders.push(init.headers.get('X-Company-Id'))
    return new Response(JSON.stringify({ count: 0 }), { status: 200 })
  }

  await auth.loginWithPassword('ab@example.invalid', 'pw')
  await requestsApi.getNewChangeRequestCount()
  auth.selectCompany('ws-b')
  await requestsApi.getNewChangeRequestCount()
  auth.selectCompany('ws-a')
  await requestsApi.getNewChangeRequestCount()

  assert.deepEqual(seenHeaders, ['ws-a', 'ws-b', 'ws-a'])
})

test('4. 새로고침 및 재로그인 후 마지막 선택 워크스페이스 복원', async () => {
  const wsA = membership('ws-a', '워크스페이스 A', 'OWNER', 'ACTIVE')
  const wsB = membership('ws-b', '워크스페이스 B', 'MEMBER', 'ACTIVE')

  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login' || path === '/api/v1/users/me') {
      return new Response(JSON.stringify({
        accessToken: 'tok-restore',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'u-restore', name: '복원', email: 'r@example.invalid' },
        companies: [wsA, wsB],
      }), { status: 200 })
    }
    if (path === '/api/v1/auth/refresh') {
      return new Response(JSON.stringify({ accessToken: 'tok-refreshed', tokenType: 'Bearer', expiresInSeconds: 3600 }), { status: 200 })
    }
    if (path === '/api/v1/auth/logout') {
      return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify({ receivedCompanyId: init.headers.get('X-Company-Id') }), { status: 200 })
  }

  await auth.loginWithPassword('r@example.invalid', 'pw')
  auth.selectCompany('ws-b')
  assert.equal(auth.getSavedCompanyId('u-restore'), 'ws-b')

  // 새로고침 시뮬레이션
  await auth.restoreSession()
  const afterRefresh = await client.api('/api/v1/projects')
  assert.equal(afterRefresh.receivedCompanyId, 'ws-b')

  // 로그아웃 후 재로그인 시뮬레이션
  await auth.logout()
  await auth.loginWithPassword('r@example.invalid', 'pw')
  const afterRelogin = await client.api('/api/v1/projects')
  assert.equal(afterRelogin.receivedCompanyId, 'ws-b')
})

test('5. 워크스페이스별 프로젝트, 요청, 단가표, 외부 연동 헤더 분리 및 9. 개인/공용 연동 동작', async () => {
  const calls = []
  globalThis.fetch = async (path, init) => {
    calls.push({ path, companyId: init.headers.get('X-Company-Id'), auth: init.headers.get('Authorization') })
    if (path.includes('/projects/proj-1/estimate/rate-card')) {
      return new Response(JSON.stringify({ rateCardVersionId: 'rc-1', rateCardVersionNo: 1, hoursPerMd: 8, roleRates: [] }), { status: 200 })
    }
    if (path.includes('/integrations/mail')) {
      return new Response(JSON.stringify({ connectionStatus: 'ACTIVE', accountEmail: 'me@example.invalid' }), { status: 200 })
    }
    if (path.includes('/integrations/jira/projects/proj-1/shared-mapping')) {
      return new Response(JSON.stringify({ mappingId: 'jm-1', projectId: 'proj-1', shared: true }), { status: 200 })
    }
    if (path.includes('/integrations/jira')) {
      return new Response(JSON.stringify({ connectionStatus: 'ACTIVE' }), { status: 200 })
    }
    if (path.includes('/change-requests/new-count')) {
      return new Response(JSON.stringify({ count: 3 }), { status: 200 })
    }
    return new Response(JSON.stringify({ content: [], totalPages: 1 }), { status: 200 })
  }

  client.setApiSession('tok-iso', 'ws-a')
  await projectsApi.listProjects()
  await requestsApi.getNewChangeRequestCount()
  await projectsApi.getEstimateRateCard('proj-1')
  await mailApi.getMailConnection()
  await jiraApi.getJiraConnection()
  await jiraApi.getSharedJiraMapping('proj-1')

  client.setApiSession('tok-iso', 'ws-b')
  await projectsApi.listProjects()
  await requestsApi.getNewChangeRequestCount()
  await mailApi.getMailConnection()
  await jiraApi.getSharedJiraMapping('proj-1')

  assert.equal(calls.slice(0, 6).every((c) => c.companyId === 'ws-a' && c.auth === 'Bearer tok-iso'), true)
  assert.equal(calls.slice(6).every((c) => c.companyId === 'ws-b' && c.auth === 'Bearer tok-iso'), true)
})

test('6. 전환 직전 AbortController 취소 시 지연 응답이 무시된다', async () => {
  client.setApiSession('tok-abort', 'ws-a')
  const controller = new AbortController()
  globalThis.fetch = (_path, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

  const pending = projectsApi.listProjects(controller.signal)
  controller.abort()
  await assert.rejects(pending, (err) => err?.name === 'AbortError')
})

test('7. 선택된 워크스페이스 탈퇴 또는 권한 상실 시 다른 ACTIVE 워크스페이스로 전환', async () => {
  const wsA = membership('ws-a', '워크스페이스 A', 'MEMBER', 'ACTIVE')
  const wsB = membership('ws-b', '워크스페이스 B', 'OWNER', 'ACTIVE')

  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login') {
      return new Response(JSON.stringify({
        accessToken: 'tok-leave',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'u-leave', name: '탈퇴', email: 'leave@example.invalid' },
        companies: [wsA, wsB],
      }), { status: 200 })
    }
    if (path === '/api/v1/companies/ws-a/leave') {
      return new Response(null, { status: 204 })
    }
    if (path === '/api/v1/users/me') {
      return new Response(JSON.stringify({
        user: { userId: 'u-leave', name: '탈퇴', email: 'leave@example.invalid' },
        companies: [wsB],
      }), { status: 200 })
    }
    return new Response(JSON.stringify({ companyId: init.headers.get('X-Company-Id') }), { status: 200 })
  }

  await auth.loginWithPassword('leave@example.invalid', 'pw')
  auth.selectCompany('ws-a')
  await auth.leaveCompany('ws-a', { currentPassword: 'pw', confirmation: 'LEAVE_COMPANY' })
  assert.equal(auth.getSavedCompanyId('u-leave'), 'ws-b')
  const check = await client.api('/api/v1/projects')
  assert.equal(check.companyId, 'ws-b')
})

test('8. 다른 계정 로그인 시 이전 계정의 선택 정보가 적용되지 않는다', async () => {
  const wsA1 = membership('ws-a1', 'A1', 'OWNER', 'ACTIVE')
  const wsA2 = membership('ws-a2', 'A2', 'MEMBER', 'ACTIVE')
  const wsB1 = membership('ws-b1', 'B1', 'OWNER', 'ACTIVE')

  globalThis.fetch = async (path, init) => {
    if (path === '/api/v1/auth/login') {
      const { email } = JSON.parse(init.body)
      if (email === 'a@example.invalid') {
        return new Response(JSON.stringify({
          accessToken: 'tok-a',
          tokenType: 'Bearer',
          expiresInSeconds: 3600,
          user: { userId: 'user-a', name: 'A', email },
          companies: [wsA1, wsA2],
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        accessToken: 'tok-b',
        tokenType: 'Bearer',
        expiresInSeconds: 3600,
        user: { userId: 'user-b', name: 'B', email },
        companies: [wsB1],
      }), { status: 200 })
    }
    if (path === '/api/v1/auth/logout') return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ companyId: init.headers.get('X-Company-Id') }), { status: 200 })
  }

  await auth.loginWithPassword('a@example.invalid', 'pw')
  auth.selectCompany('ws-a2')
  await auth.logout()

  await auth.loginWithPassword('b@example.invalid', 'pw')
  const check = await client.api('/api/v1/projects')
  assert.equal(check.companyId, 'ws-b1')
  assert.equal(auth.getSavedCompanyId('user-a'), 'ws-a2')
  assert.equal(auth.getSavedCompanyId('user-b'), 'ws-b1')
})

test('Sidebar 워크스페이스 전환 버튼 렌더링 확인', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      SidebarContext.Provider,
      {
        value: {
          workspace: '공용 테스트',
          role: '멤버',
          workspaces: [
            { id: 'ws-1', name: '내 워크스페이스', role: '관리자' },
            { id: 'ws-2', name: '공용 테스트', role: '멤버' },
          ],
          selectedWorkspaceId: 'ws-2',
          onSelectWorkspace: () => {},
        },
      },
      React.createElement(AppSidebar, { active: '프로젝트' }),
    ),
  )
  // 새 셸(shell)에서는 회사 전환·역할 표시가 GNB 내 정보 메뉴로 옮겨 간다 (사이드바에는 없다)
  if (flags.flagOn('shell')) { assert.doesNotMatch(html, /wv-sb-workspace-btn/); return }
  assert.match(html, /wv-sb-workspace-btn/)
  assert.match(html, /공용 테스트/)
  assert.match(html, /멤버/)
})
