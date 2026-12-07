/** 초대 메일의 표식만 확인한다. 회사·역할·수락 권한은 이 값으로 결정하지 않는다. */
export function hasInvitationEntry(search: string): boolean {
  return new URLSearchParams(search).get('invitation') === '1'
}
