/* 금액·날짜 표시 */
export const won = (value: number) => value.toLocaleString('ko-KR')
export const today = () => new Date().toISOString().slice(0, 10)
export const shortDate = (value: string) => value ? value.slice(2).replace(/-/g, '.') : '00.00.00'
