import type { RateCardIssue } from '../../features/projects/api/projects'

export function rateCardIssueText(issue: RateCardIssue | null | undefined): string | null {
  return issue ? `${issue.message} [${issue.code}]` : null
}

export function rateCardNeedsAttention(issue: RateCardIssue | null | undefined, otherwiseMissing: boolean): boolean {
  return !!issue || otherwiseMissing
}
