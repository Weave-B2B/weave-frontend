/* 새 디자인 제안 기회 (실서비스, 전환 스위치 opportunities). 제안 기회 API가 아직 없어 06-O1u 미지원 상태로 그린다.
 * 예시 후보를 보여 주지 않고, 검색·필터는 숨기고, PM 직접 등록은 비활성으로 둔다. 메뉴와 표 구성은 UT 화면과 같다 */
import { Inbox } from 'lucide-react'
import { ZrPage } from '../../layouts/ZrPage'

export const OPPORTUNITY_COLUMNS = ['기회', '프로젝트', '발견 근거', '검토 상태', '금액', '담당·갱신'] as const
const COLUMN_CLASS = ['c-title', 'c-project', 'c-evidence', 'c-status', 'c-amount', 'c-owner']

export function ZrOpportunities({ onBack }: { onBack: () => void }) {
  return <ZrPage active="제안 기회" onBack={onBack} className="uto-live">
    <header className="ut-page-header">
      <div>
        <h1 className="ut-page-title">제안 기회</h1>
        <p className="ut-page-desc">실제 서비스 연결 준비 중 · 후보는 고객 요청이나 확정 매출이 아니에요</p>
      </div>
      <button type="button" className="ut-button secondary" disabled title="제안 기회 서버가 준비되면 쓸 수 있어요">PM 직접 등록</button>
    </header>
    <div className="ut-table-wrap"><table className="ut-table uto-table">
      <colgroup>{COLUMN_CLASS.map((name) => <col key={name} className={name} />)}</colgroup>
      <thead><tr>{OPPORTUNITY_COLUMNS.map((column) => <th key={column}>{column}</th>)}</tr></thead>
      <tbody><tr><td colSpan={OPPORTUNITY_COLUMNS.length}>
        <div className="ut-state empty uto-live-empty" role="status">
          <span className="uto-live-icon" aria-hidden><Inbox size={20} strokeWidth={1.5} /></span>
          <strong>제안 기회는 아직 실제 서비스에 연결되지 않았어요</strong>
          <p>AI가 찾은 기회 후보와 PM 직접 등록은 서버가 준비되면 열려요. 그전에는 예시 데이터를 보여 주지 않아요. 변경 요청 검토는 요청 분석에서 계속할 수 있어요.</p>
        </div>
      </td></tr></tbody>
    </table></div>
  </ZrPage>
}
