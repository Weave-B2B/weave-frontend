/* 사용 분석(Amplitude) — 이벤트 설계: docs/analytics/amplitude-events.md
 * - 기본은 꺼짐이다. 아래 두 조건을 모두 만족할 때만 SDK를 불러온다. 하나라도 아니면 아무것도 하지 않는다 (네트워크·저장소 사용 없음).
 *   ① 빌드 값 VITE_AMPLITUDE_API_KEY 가 있다
 *   ② 이 브라우저의 스위치(zrFlag=analytics:on|off)가 켜져 있다. 스위치를 건드리지 않았으면 빌드 값 VITE_AMPLITUDE_ENABLED=true 일 때만 켜진다
 * - 이메일·이름·전화번호·토큰·주소창 URL·프로젝트/요청 ID는 보내지 않는다. 정해 둔 속성 이름과 짧은 값만 통과시킨다.
 * - #/ut/… 데모에서 난 이벤트는 app_area=ut, 실서비스는 app_area=service 로 나눈다.
 * - 분석이 실패해도 화면 동작은 그대로다 (모든 호출은 예외를 밖으로 내보내지 않는다). */
import { flagOverride } from './featureFlags'

export const ANALYTICS_EVENTS = ['screen_viewed', 'login_completed', 'signup_completed', 'logout_completed', 'request_viewed', 'analysis_started', 'rate_card_registered', 'project_created'] as const
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number]
type Value = string | number | boolean
export type AnalyticsProps = Record<string, Value | null | undefined>

/** 보낼 수 있는 속성 이름. 여기에 없는 이름은 버린다 */
export const ALLOWED_PROPS = ['app_area', 'screen', 'method', 'source', 'kind', 'scope', 'zero_rates_confirmed', 'replayed'] as const
const MAX_TEXT = 40
/** 값이 이메일·URL·긴 식별자처럼 보이면 버린다 (속성 이름이 허용돼도 값으로 개인정보가 새지 않게) */
const unsafeText = (value: string) => value.length > MAX_TEXT || /[@/?=#\s]/.test(value) || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(value)

export function sanitizeProps(props: AnalyticsProps | undefined): Record<string, Value> {
  const result: Record<string, Value> = {}
  if (!props) return result
  for (const key of ALLOWED_PROPS) {
    const value = props[key]
    if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) result[key] = value
    else if (typeof value === 'string' && value && !unsafeText(value)) result[key] = value
  }
  return result
}

export const appAreaOf = (hash: string): 'ut' | 'service' => /^#\/?ut(\/|\?|$)/.test(hash) ? 'ut' : 'service'

/** 켜짐 판단: 키가 없으면 무조건 꺼짐. 브라우저 스위치가 있으면 그 값, 없으면 빌드 값 */
export function analyticsEnabled(input: { apiKey?: string; envEnabled?: string; override?: boolean }): boolean {
  if (!input.apiKey?.trim()) return false
  return input.override ?? input.envEnabled?.trim().toLowerCase() === 'true'
}

type Sdk = typeof import('@amplitude/analytics-browser')
type Queued = { name: AnalyticsEvent; props: Record<string, Value> }
const QUEUE_LIMIT = 50
let sdk: Sdk | null = null
let loading: Promise<void> | null = null
let active = false
const queue: Queued[] = []

const env = () => ({ apiKey: import.meta.env.VITE_AMPLITUDE_API_KEY as string | undefined, envEnabled: import.meta.env.VITE_AMPLITUDE_ENABLED as string | undefined })
const browser = () => typeof window !== 'undefined'

/** 앱 시작과 스위치 변경 때 부른다. 켜지면 SDK를 한 번만 불러오고, 꺼지면 전송을 멈춘다 */
export function refreshAnalytics(): void {
  if (!browser()) return
  const { apiKey, envEnabled } = env()
  active = analyticsEnabled({ apiKey, envEnabled, override: flagOverride('analytics') })
  if (!active) { queue.length = 0; try { sdk?.setOptOut(true) } catch { /* 분석 실패는 무시 */ } return }
  if (sdk) { try { sdk.setOptOut(false) } catch { /* 분석 실패는 무시 */ } return }
  if (loading) return
  loading = import('@amplitude/analytics-browser').then((loaded) => {
    loaded.add({ name: 'weave-props-guard', type: 'enrichment', execute: async (event) => {
      event.event_properties = sanitizeProps(event.event_properties as AnalyticsProps | undefined)
      delete event.user_properties
      return event
    } })
    loaded.init(apiKey!.trim(), undefined, {
      autocapture: { sessions: true, pageViews: false, attribution: false, formInteractions: false, fileDownloads: false, elementInteractions: false, frustrationInteractions: false, networkTracking: false, webVitals: false, performanceTracking: false, engagedTimeTracking: false, pageUrlEnrichment: false },
      remoteConfig: { fetchRemoteConfig: false },
      trackingOptions: { ipAddress: false },
    })
    sdk = loaded
    if (!active) loaded.setOptOut(true)
    for (const item of queue.splice(0)) loaded.track(item.name, item.props)
  }).catch(() => { loading = null })
}

/** 이벤트 기록. 꺼져 있으면 아무것도 하지 않는다 */
export function track(name: AnalyticsEvent, props?: AnalyticsProps): void {
  if (!active || !browser()) return
  try {
    const clean = sanitizeProps({ ...props, app_area: appAreaOf(window.location.hash) })
    if (sdk) sdk.track(name, clean)
    else if (queue.length < QUEUE_LIMIT) queue.push({ name, props: clean })
  } catch { /* 분석 실패는 화면 동작에 영향을 주지 않는다 */ }
}
