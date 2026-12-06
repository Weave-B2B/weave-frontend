/** Figma에서 아이콘 자리로 쓰인 흰 사각형 */
export function Slot({ size = 20, dark = false }: { size?: number; dark?: boolean }) {
  return <span className={`wv-slot${dark ? ' dark' : ''}`} style={{ width: size, height: size }} aria-hidden="true" />
}
