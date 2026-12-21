/** 화면 문구에서 확인용 코드([CODE · 상태])를 뺀다. 코드는 서버 로그·개발 도구에서 확인한다 */
export const plainError = (message: string) => message.replace(/\s*\[[A-Z0-9_]+(?: · \d+)?\]/g, '').trim()
