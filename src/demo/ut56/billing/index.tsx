/* 청구 (64) — 화면은 개발 2가 채운다. 채워지기 전에는 메뉴에 노출하지 않는다 */
import type { UtScreenProps } from '../contract'

export function UtBilling({ navigate }: UtScreenProps) {
  return <main className="ut-page">
    <h1>청구</h1>
    <p>청구 화면을 준비하고 있어요.</p>
    <button type="button" className="ut-btn" onClick={() => navigate({ screen: 'home' })}>업무 현황으로</button>
  </main>
}
