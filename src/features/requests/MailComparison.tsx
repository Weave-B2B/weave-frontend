import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, X } from 'lucide-react'
import { Modal } from '../../components/Modal'
import type { SourceDto } from '../ai-workspace/api/workflow'

const token = /(\[(?:PERSON|EMAIL|PHONE|ADDRESS|PRIVATE|ORGANIZATION|AMOUNT_\d+|UNIT_PRICE_\d+)\])/g
const example = {
  originalText: '안녕하세요.\n검색 필터 추가를 요청드립니다.\n예산 300만원 12월 납품\n\n담당자: 가상회사 기획팀 가상인 매니저\n메일: demo@example.test\n연락처: 010-0000-0000\n\n감사합니다.\n가상인 드림',
  mailMaskedBody: '안녕하세요.\n검색 필터 추가를 요청드립니다.\n예산 [AMOUNT_1] 12월 납품\n\n담당자: [PERSON]\n메일: [EMAIL]\n연락처: [PHONE]',
}

export function savedMaskedBody(source?: SourceDto) {
  return source?.mailMaskingStatus === 'MASKED' && source.mailMaskedBody?.trim()
    ? source.mailMaskedBody : null
}

export function MaskedText({ text }: { text: string }) {
  return text.split(token).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part)
}

export function ComparisonContent({ original, masked, demo }: { original: string; masked: string; demo: boolean }) {
  return <>
    <b className="wv-compare-kind">{demo ? '합성 메일 · 시연 예시' : '수집 시 메일 분류 · 저장된 결과'}</b>
    <h2>마스킹 전후 비교</h2>
    <div className="wv-compare-columns">
      <section><h3>수집 원문</h3><pre>{original}</pre></section>
      <section><h3>분류용 본문</h3><pre><MaskedText text={masked} /></pre></section>
    </div>
    <p>초록색은 치환된 값입니다. 서명은 분류용 본문에서 제외될 수 있습니다.</p>
    <small>{demo ? '예시 데이터로만 구성했으며 실제 메일을 전송하지 않습니다.' : '제목과 첨부파일은 비교 대상에서 제외됩니다. 후속 AI 분석은 별도 단계입니다.'}</small>
  </>
}

export function MailComparison({ source, demo = false }: { source?: SourceDto; demo?: boolean }) {
  const [open, setOpen] = useState(false)
  const data = demo ? example : source
  if (!data?.mailMaskedBody || (!demo && !savedMaskedBody(source))) return null
  return <>
    <button className="wv-compare-open" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Columns2 size={15} />{demo ? '마스킹 예시 보기' : '마스킹 전후 보기'}
    </button>
    {open && createPortal(<Modal label="마스킹 전후 비교" className="wv-mail-compare" onClose={() => setOpen(false)}>
      <button type="button" className="wv-compare-close" aria-label="비교 닫기" onClick={() => setOpen(false)}><X size={20} /></button>
      <ComparisonContent original={data.originalText} masked={data.mailMaskedBody} demo={demo} />
    </Modal>, document.body)}
  </>
}
