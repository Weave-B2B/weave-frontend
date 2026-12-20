/* 잘못된 주소 안내 (Figma ZR 04 E1 2115:54204) — 로그인 화면으로 바꾸지 않는다.
 * 새 셸: GNB·사이드바는 그대로, 흰 본문 가운데에 경고 아이콘·제목·설명 두 줄·업무 현황으로(주)·이전 화면으로(보조). 사이드바는 선택된 메뉴 없음 */
import { TriangleAlert } from 'lucide-react'
import { AppFrame } from '../layouts/AppLayout'
import { AppGnb } from '../layouts/ProjectLayout'

export function NotFound({ signedIn, shell, onHome }: { signedIn: boolean; shell: boolean; onHome: () => void }) {
  const back = () => { if (window.history.length > 1) window.history.back(); else onHome() }
  const body = <div className="ut-state zr-error-state" role="alert">
    <TriangleAlert size={32} strokeWidth={1.5} aria-hidden="true" />
    <h1>이 주소의 화면을 찾을 수 없어요</h1>
    <p>주소가 바뀌었거나 항목이 지워졌을 수 있어요.<br />이전 화면이나 {signedIn ? '업무 현황' : '로그인 화면'}에서 다시 찾아 주세요.</p>
    <div className="zr-error-actions">
      <button type="button" className="ut-button primary" onClick={onHome}>{signedIn ? '업무 현황으로' : '로그인하기'}</button>
      <button type="button" className="ut-button secondary" onClick={back}>이전 화면으로</button>
    </div>
  </div>
  if (signedIn && shell) return <AppFrame sidebar={{}}>
    <div className="wv-pd utp-live-frame">
      <main className="wv-pd-main">
        <AppGnb onBack={back} />
        <div className="ut56 utp-live"><div className="ut-main"><section className="ut-workspace zr-error-surface">{body}</section></div></div>
      </main>
    </div>
  </AppFrame>
  const page = <main className="ut56 zr-error-page"><section className="ut-workspace zr-error-surface">{body}</section></main>
  // 로그인 전 (Figma ZR 04 E1s 2215:251368): 위에 Ziper 글자 바(56, 흰 바탕, 아래 선), 아래는 회색 바탕 가운데 안내
  if (!signedIn) return <div className="zr-anon-frame">
    <header className="zr-anon-bar"><a href="#/login" className="zr-anon-wordmark">Ziper</a></header>
    {page}
  </div>
  return <AppFrame sidebar={{}}>{page}</AppFrame>
}
