/* 금액·날짜 표시 */
export const won = (value: number) => value.toLocaleString('ko-KR')
const seoulDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
const seoulTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** 오늘 날짜 YYYY-MM-DD (서울 기준). toISOString은 UTC라 한국 시간 0~9시에 어제 날짜가 된다 */
export const today = () => seoulDate.format(new Date())
export const shortDate = (value: string) => value ? value.slice(2).replace(/-/g, '.') : '00.00.00'

export function formatSeoulTimestamp(value: string | null | undefined, includeTime = false): string {
  const timestamp = Date.parse(value ?? '')
  if (!Number.isFinite(timestamp)) return '—'
  const date = seoulDate.format(timestamp).slice(5).replace('-', '.')
  return includeTime ? `${date} ${seoulTime.format(timestamp)}` : date
}
