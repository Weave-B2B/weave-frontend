import type { ProjectOverviewDetail, ProjectUpdateInput } from './api/projects'
import { dateDay } from './projectSchedule'

export type ProjectEditValues = { projectName: string; customerName: string; companyRoleName: string; contractAmount: string; contractType: 'FIXED_PRICE' | 'TIME_AND_MATERIAL'; startDate: string; endDate: string; projectCurrency: string }
export function projectEditValues(detail: ProjectOverviewDetail): ProjectEditValues {
  return { projectName: detail.projectName, customerName: detail.customerName, companyRoleName: detail.companyRoleName || '',
    contractAmount: detail.contractAmount == null ? '' : String(detail.contractAmount), contractType: detail.contractType,
    startDate: detail.startDate || '', endDate: detail.endDate || '', projectCurrency: detail.projectCurrency }
}
/** 어느 칸의 오류인지 함께 알려 칸 아래에 표시할 수 있게 한다(08-13-3). */
export class ProjectEditError extends Error {
  constructor(readonly field: keyof ProjectEditValues, message: string) { super(message) }
}
const fail = (field: keyof ProjectEditValues, message: string): never => { throw new ProjectEditError(field, message) }
/** null은 삭제가 아니라 유지이므로, 기존 금액·날짜를 빈 값으로 지운 것처럼 저장하지 않는다. */
export function projectEditPatch(detail: ProjectOverviewDetail, values: ProjectEditValues): ProjectUpdateInput {
  const initial = projectEditValues(detail)
  const next = { ...values, projectName: values.projectName.trim(), customerName: values.customerName.trim(), companyRoleName: values.companyRoleName.trim(), projectCurrency: values.projectCurrency.trim().toUpperCase(), contractAmount: values.contractAmount.trim() }
  if (!next.projectName || next.projectName.length > 255) fail('projectName', '프로젝트명은 1~255자로 입력해 주세요.')
  if (!next.customerName || next.customerName.length > 255) fail('customerName', '고객사명은 1~255자로 입력해 주세요.')
  if (next.companyRoleName.length > 50) fail('companyRoleName', '회사 역할은 50자 이내로 입력해 주세요.')
  if (!/^[A-Z]{3}$/.test(next.projectCurrency)) fail('projectCurrency', '통화는 KRW처럼 영문 3자로 입력해 주세요.')
  if (detail.projectStatus !== 'PREPARING' && next.projectCurrency !== initial.projectCurrency) fail('projectCurrency', '통화는 준비 중일 때만 바꿀 수 있어요.')
  if (next.contractAmount !== initial.contractAmount && !/^\d{1,16}(?:\.\d{1,2})?$/.test(next.contractAmount)) fail('contractAmount', next.contractAmount ? '숫자만 입력해 주세요. 정수 16자리, 소수 2자리까지 쓸 수 있어요.' : '등록된 계약 금액은 비울 수 없어요. 바꿀 금액을 입력해 주세요.')
  for (const key of ['startDate', 'endDate'] as const) {
    if (initial[key] && !next[key]) fail(key, '등록된 날짜는 삭제할 수 없어요. 바꿀 날짜를 입력해 주세요.')
    if (next[key] && dateDay(next[key]) === null) fail(key, '올바른 날짜를 입력해 주세요.')
  }
  if (next.startDate && next.endDate && next.startDate > next.endDate) fail('endDate', '종료일은 시작일과 같거나 이후여야 해요.')
  const changes: Record<string, string> = {}
  for (const key of Object.keys(next) as (keyof ProjectEditValues)[]) if (next[key] !== initial[key]) changes[key] = next[key]
  return changes as ProjectUpdateInput
}
