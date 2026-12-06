/* settings 공개 API — app/에서만 import한다. 다른 feature·layouts는 이번 리팩터링(#87)에서 파일 경로로 직접 import한다 */
export { getMailAuthorizeUrl, getMailConnection, mailAuthorizeTarget } from './api/mail'
export type { MailConnection } from './api/mail'
export { CompanyEmailVerification, CompanyVerificationNotice } from './CompanyEmailVerification'
export { Settings } from './settings'
