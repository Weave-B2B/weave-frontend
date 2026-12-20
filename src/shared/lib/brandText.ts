/* 서버가 내려 주는 문구에 남아 있는 옛 제품명 표기를 화면에 그리기 전에 바로잡는다.
 * 이미 저장된 진행 기록은 서버 코드를 고쳐도 바뀌지 않으므로 표시 계층에서 맞춘다 */
export const brandText = (text: string): string => text.replace(/Zipper/g, 'Ziper')

/** 객체 안의 문자열 값을 모두 brandText 로 바꾼 사본. 키와 문자열이 아닌 값은 그대로 둔다 */
export function brandDeep<T>(value: T): T {
  if (typeof value === 'string') return brandText(value) as T
  if (Array.isArray(value)) return value.map((item) => brandDeep(item)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, brandDeep(item)])) as T
  return value
}
