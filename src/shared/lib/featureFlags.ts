/* 화면별 전환 스위치 — 새 디자인(ZR) 화면을 실서비스 경로에 화면 단위로 켜고 끈다.
 * - 기본값은 DEFAULT_ON 에 넣은 묶음만 켜짐이다. 브라우저에 저장된 개별 스위치가 기본값보다 우선한다.
 * - 켜기·끄기: 주소 해시 쿼리 `zrFlag=<이름>:on|off` (여러 개는 쉼표). 읽은 뒤 이 브라우저의 localStorage에만 저장한다.
 * - screenCatalog: 개발용 '화면 목록' 버튼. 로컬 개발 서버에서만 보인다 (배포본에서는 이 스위치를 켜도 보이지 않는다, 12-21 정상 메뉴 접근 원칙)
 *   예) #/home?zrFlag=requestAnalysis:on   전부 끄기) #/home?zrFlag=all:off   이 브라우저 저장값 지우고 기본값 따르기) #/home?zrFlag=all:reset
 * - 스위치는 화면 선택만 바꾼다. 권한·데이터·API 경로는 바꾸지 않는다 (로그인과 프로젝트 권한 검사는 기존 그대로).
 * - 전체 사용자 전환은 DEFAULT_ON 에 이름을 넣는 PR로만 한다 (검증 결과와 복구 방법 확인 뒤). 되돌리기는 그 이름을 빼는 PR이다.
 * - 전환 단계: 1) shell·home·projects  2) requestAnalysis  3) billing·opportunities·agreements  4) auth·settings
 * - shell·auth·home·projects·opportunities·billing·settings: 실서비스 적용 순서대로 여는 화면 묶음 (공통 틀, 로그인·인증, 업무 현황, 프로젝트, 제안 기회·제안·견적·합의, 실행·청구, 계정·설정)
 * - analytics: 사용 분석(Amplitude) 전송. 화면은 바꾸지 않는다. 빌드에 키가 없으면 켜도 아무 일도 없다 (shared/lib/analytics.ts). */
export const FLAG_NAMES = ['requestAnalysis', 'shell', 'auth', 'home', 'projects', 'opportunities', 'billing', 'agreements', 'settings', 'analytics', 'screenCatalog'] as const
export type FlagName = (typeof FLAG_NAMES)[number]

const STORAGE_KEY = 'zr.flags.v1'
/** 1단계 (12-21): 공통 GNB·사이드바 + 업무 현황 + 프로젝트 · 2단계: 요청 분석·AI · 3단계: 청구·제안 기회·제안·합의 · 4단계: 인증 v3. 되돌리기는 이 줄에서 이름을 빼는 PR */
const DEFAULT_ON: readonly FlagName[] = ['shell', 'home', 'projects', 'requestAnalysis', 'billing', 'opportunities', 'agreements', 'auth']

type Overrides = Partial<Record<FlagName, boolean>>
const isFlagName = (value: string): value is FlagName => (FLAG_NAMES as readonly string[]).includes(value)

export function parseOverrides(raw: string | null | undefined): Overrides {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Overrides = {}
    for (const [key, value] of Object.entries(parsed)) if (isFlagName(key) && typeof value === 'boolean') result[key] = value
    return result
  } catch { return {} }
}

/** `zrFlag` 값(`requestAnalysis:on,…` 또는 `all:off`)을 기존 설정에 반영한 결과. 모르는 이름과 값은 무시한다 */
export function applyFlagParam(current: Overrides, param: string | null | undefined): Overrides {
  // all:off 는 기본값으로 켜진 묶음까지 이 브라우저에서 끈다. all:reset 은 저장값을 지워 기본값을 따른다
  if (!param) return current
  let next: Overrides = { ...current }
  for (const part of param.split(',')) {
    const [name, state] = part.trim().split(':')
    if (name === 'all' && state === 'reset') { next = {}; continue }
    if (state !== 'on' && state !== 'off') continue
    if (name === 'all') { next = Object.fromEntries(FLAG_NAMES.map((flag) => [flag, state === 'on'])); continue }
    if (isFlagName(name)) next[name] = state === 'on'
  }
  return next
}

export function resolveFlag(name: FlagName, overrides: Overrides, defaults: readonly FlagName[] = DEFAULT_ON): boolean {
  return overrides[name] ?? defaults.includes(name)
}

/** 해시에서 zrFlag 를 뗀 주소. 없으면 그대로 돌려준다 */
export function stripFlagParam(hash: string): string {
  const [path, query = ''] = hash.split('?')
  const params = new URLSearchParams(query)
  if (!params.has('zrFlag')) return hash
  params.delete('zrFlag')
  const rest = params.toString()
  return rest ? `${path}?${rest}` : path
}

function readStored(): Overrides {
  try { return parseOverrides(localStorage.getItem(STORAGE_KEY)) } catch { return {} }
}

/** 앱 시작과 해시 변경 때 호출한다. 주소의 zrFlag 를 저장하고 주소에서 지운다. 설정이 바뀌었으면 true */
export function syncFlagsFromHash(): boolean {
  const hash = window.location.hash
  const param = new URLSearchParams(hash.split('?')[1] || '').get('zrFlag')
  if (param === null) return false
  const before = readStored()
  const after = applyFlagParam(before, param)
  try {
    if (Object.keys(after).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(after))
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* 저장 불가 시 기본값(꺼짐) 유지 */ }
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${stripFlagParam(hash)}`)
  return JSON.stringify(before) !== JSON.stringify(readStored())
}

export function flagOn(name: FlagName): boolean {
  return resolveFlag(name, readStored())
}

/** 이 브라우저에서 직접 켜거나 끈 값. 건드리지 않았으면 undefined */
export function flagOverride(name: FlagName): boolean | undefined {
  return readStored()[name]
}
