import { api, jsonBody } from '../../../shared/api/client'
export type CompanyVerificationStatus = {
 companyMemberId: string; verified: boolean; companyName: string; name: string; email: string;
 businessRegistrationNumber: string | null; verifiedAt: string | null;
 codeExpiresAt: string | null; resendAvailableAt: string | null
}
export type CompanyVerificationInput = { companyName: string; name: string; email: string; businessRegistrationNumber: string }
const path = '/api/v1/users/me/company-email-verification'
export const getCompanyVerification = (signal?: AbortSignal) => api<CompanyVerificationStatus>(path, { signal })
export const sendCompanyVerification = (input: CompanyVerificationInput) => api<CompanyVerificationStatus>(path, jsonBody(input))
export const confirmCompanyVerification = (code: string) => api<CompanyVerificationStatus>(`${path}/confirm`, jsonBody({ code }))
