import type { AgreementDoc } from './data'
import { useProjects } from './state'
import { docAgreement } from './execution'
import { SectionHead } from './ui'

/** 12. 21. 11:05 (KST) */
const stamp = (iso: string) => { const at = new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString(); return `${+at.slice(5, 7)}. ${+at.slice(8, 10)}. ${at.slice(11, 16)}` }

/** 견적 상세의 합의 결과와 변경 이력. 기록은 견적 화면에서 하고 여기서는 결과만 보인다 */
export function AgreementSection({ doc }: { doc: AgreementDoc }) {
  const { execution } = useProjects()
  if (!doc.history) return null
  const record = docAgreement(execution, doc)
  const history = record ? [{ at: stamp(record.at), label: `합의 결과 기록 · ${record.docId.slice(record.docId.lastIndexOf('-') + 1)} · ${record.result}${record.note ? ` · ${record.note}` : ''}`, actor: '김하늘 PM' }, ...doc.history] : doc.history
  return <section className="ut-section utp-section" aria-label="합의 결과와 변경 이력">
    <SectionHead title="합의 결과와 변경 이력" count={history.length} desc={record ? '기록한 결과는 고치지 않아요 · 바꾸려면 새 버전으로 다시 합의해요' : '합의 결과는 견적에서 고객 응답을 근거로 담당자가 기록해요'} />
    <div className="ut-table-wrap"><div className="utp-table-scroll"><table className="ut-table utp-table">
      <thead><tr><th style={{ width: 140 }}>날짜</th><th>변경</th><th style={{ width: 160 }}>기록한 사람</th></tr></thead>
      <tbody>{history.map((event) => <tr key={`${event.at}-${event.label}`}><td className="nowrap">{event.at}</td><td>{event.label}</td><td className="nowrap">{event.actor}</td></tr>)}</tbody>
    </table></div></div>
  </section>
}
