export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryable = false) {
    super(message)
    this.name = 'ApiError'
  }
}

export type DevelopmentContext = { companyId: string; memberId: string; role: 'ADMIN' | 'PM' | 'MEMBER' }
let context: DevelopmentContext | null = null
let accessToken: string | null = null
let companyId: string | null = null

/** Google 로그인 연결 시 access token은 메모리에만 보관한다. */
export function setApiSession(token: string | null, selectedCompanyId: string | null) {
  accessToken = token
  companyId = selectedCompanyId
}
export function setDevelopmentContext(value: DevelopmentContext | null) {
  context = import.meta.env.DEV ? value : null
}
/** 로그인 상태에서 401이 오면 access token을 한 번 재발급하고 다시 요청한다 (api/auth.ts가 등록) */
let refreshHandler: (() => Promise<string | null>) | null = null
export function setRefreshHandler(handler: (() => Promise<string | null>) | null) { refreshHandler = handler }
/** 로그인 상태였는데 재발급까지 거절되면(세션 만료) 알린다. 앱이 로그인 만료 화면(E4)을 띄운다 */
let sessionExpiredHandler: (() => void) | null = null
export function setSessionExpiredHandler(handler: (() => void) | null) { sessionExpiredHandler = handler }

export type RequestOptions = RequestInit & { timeoutMs?: number }

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await request<T>(path, options)
  } catch (error) {
    // auth API 자체(로그인·재발급 등)는 재시도하지 않는다. 로그인 전(토큰 없음)이면 그대로 401
    if (!(error instanceof ApiError) || error.status !== 401 || !accessToken || !refreshHandler || path.startsWith('/api/v1/auth/')) throw error
    // 재발급이 거절(null)되면 세션 만료. 네트워크 실패(reject)는 만료로 보지 않는다
    const token = await refreshHandler().catch(() => undefined)
    if (token === null) sessionExpiredHandler?.()
    if (!token) throw error
    return request<T>(path, options)
  }
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  if (!path.startsWith('/api/v1/')) throw new Error('API 경로가 올바르지 않습니다.')
  const { timeoutMs = 30_000, ...fetchOptions } = options
  const headers = new Headers(fetchOptions.headers)
  headers.set('Accept', 'application/json')
  if (fetchOptions.body && !(fetchOptions.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (companyId) headers.set('X-Company-Id', companyId)
  if (import.meta.env.DEV && context) {
    headers.set('X-Dev-Company-Id', context.companyId)
    headers.set('X-Dev-Member-Id', context.memberId)
    headers.set('X-Dev-Member-Role', context.role)
  }
  const controller = new AbortController()
  const abort = () => controller.abort(fetchOptions.signal?.reason)
  fetchOptions.signal?.addEventListener('abort', abort, { once: true })
  if (fetchOptions.signal?.aborted) abort()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(path, { ...fetchOptions, headers, credentials: 'include', signal: controller.signal })
    const body = response.status === 204 ? null : await response.text()
    let value: unknown = null
    try { value = body ? JSON.parse(body) : null } catch { /* proxy/HTML errors are handled below */ }
    if (!response.ok) {
      const error = value as { code?: string; message?: string; retryable?: boolean } | null
      throw new ApiError(response.status, error?.code || 'HTTP_ERROR', error?.message || `서버 요청에 실패했습니다. (HTTP ${response.status})`, error?.retryable)
    }
    if (body && value === null) throw new ApiError(response.status, 'INVALID_RESPONSE', '서버가 JSON 형식이 아닌 응답을 반환했습니다. API 프록시를 확인해 주세요.')
    return value as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (options.signal?.aborted) throw error
    if (controller.signal.aborted) throw new ApiError(0, 'TIMEOUT', '응답 시간이 초과되었습니다. 저장 여부를 확인한 뒤 다시 시도해 주세요.')
    throw new ApiError(0, 'NETWORK_ERROR', '서버에 연결할 수 없습니다. 백엔드 실행 상태를 확인해 주세요.')
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
}

export const jsonBody = (value: unknown) => ({ method: 'POST', body: JSON.stringify(value) })
/** 사용자에게 보여 줄 오류 문구. 서버 내부 오류(5xx)나 연결 실패는 알아듣기 쉬운 말로 바꾼다 (QA G-2).
 * 확인용 코드([CODE · 상태])는 화면에 두지 않고 개발 환경 콘솔에만 남긴다 (C 시각 검수 3차) */
export const errorMessage = (error: unknown) => {
  if (error instanceof ApiError) {
    if (import.meta.env?.DEV) console.warn(`[api] ${error.code}${error.status ? ` · ${error.status}` : ''}`, error.message)
    return error.code === 'INVALID_RESPONSE' ? '서버 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.'
      : error.status >= 500 && (error.code === 'HTTP_ERROR' || /서버 요청에 실패/.test(error.message)) ? '서버에 일시적인 문제가 있어 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.' : error.message
  }
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message) ? '서버에 연결하지 못했어요. 인터넷 연결이나 서버 상태를 확인한 뒤 다시 시도해 주세요.'
    : error instanceof Error ? error.message : '처리 중 오류가 발생했어요.'
}

/** 화면 안내용: 개발 코드([CODE · 상태])를 빼고 사람이 읽는 문장만 */
export const userMessage = (error: unknown) => errorMessage(error).replace(/\s*\[[A-Z0-9_]+(?: · \d+)?\]$/, '')

export type Page<T> = { content: T[]; totalPages: number }
export async function allPages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const result: T[] = []
  for (let page = 0; ; page++) {
    const response = await api<Page<T>>(`${path}${path.includes('?') ? '&' : '?'}page=${page}&size=100`, { signal })
    result.push(...response.content)
    if (page + 1 >= response.totalPages) return result
  }
}
/**
 * 파일 다운로드(CSV 등) — JSON api()와 같은 인증·회사 헤더와 401 재발급 흐름을 쓴다.
 * 성공하면 파일 본문과 서버가 준 파일 이름을 돌려주고, 실패는 api()와 같은 ApiError로 알린다.
 */
export async function apiDownload(path: string, signal?: AbortSignal): Promise<{ blob: Blob; filename: string | null }> {
  const run = async () => {
    const headers = new Headers({ Accept: '*/*' })
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    if (companyId) headers.set('X-Company-Id', companyId)
    if (import.meta.env.DEV && context) {
      headers.set('X-Dev-Company-Id', context.companyId)
      headers.set('X-Dev-Member-Id', context.memberId)
      headers.set('X-Dev-Member-Role', context.role)
    }
    const response = await fetch(path, { headers, credentials: 'include', signal })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      let error: { code?: string; message?: string; retryable?: boolean } | null = null
      try { error = text ? JSON.parse(text) : null } catch { /* HTML 오류 페이지는 아래 기본 문구로 처리 */ }
      throw new ApiError(response.status, error?.code || 'HTTP_ERROR', error?.message || `다운로드에 실패했습니다. (HTTP ${response.status})`, error?.retryable)
    }
    return { blob: await response.blob(), filename: filenameOf(response.headers.get('Content-Disposition')) }
  }
  try {
    return await run()
  } catch (error) {
    // auth API 자체(로그인·재발급 등)는 재시도하지 않는다. 로그인 전(토큰 없음)이면 그대로 돌려준다
    if (!(error instanceof ApiError) || error.status !== 401 || !accessToken || !refreshHandler || path.startsWith('/api/v1/auth/')) throw error
    const token = await refreshHandler().catch(() => null)
    if (!token || signal?.aborted) throw error
    return run()
  }
}
/** Content-Disposition의 filename* (RFC 5987) 또는 filename에서 파일 이름만 꺼낸다 */
function filenameOf(header: string | null): string | null {
  if (!header) return null
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1]
  if (encoded) { try { return decodeURIComponent(encoded.trim()) } catch { /* 깨진 값은 아래 filename으로 대체 */ } }
  const plain = /filename="?([^";]+)"?/i.exec(header)?.[1]
  return plain ? plain.trim() : null
}
/** 다운로드한 파일을 브라우저 기본 다운로드로 저장한다 */
export function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // 클릭 직후에 바로 해지하면 일부 브라우저에서 다운로드가 시작되지 않아 다음 작업으로 미룬다
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
