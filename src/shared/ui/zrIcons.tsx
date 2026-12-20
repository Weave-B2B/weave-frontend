/* 새 디자인 셸 아이콘 — Figma ZR 02 원본 SVG(157:13669 계열)를 그대로 쓴다. stroke=currentColor 라 글자 색을 따르도록 마스크로 그린다 */
import questionMark from '../assets/icons/zr/question-mark.svg'
import listChecks from '../assets/icons/zr/list-checks.svg'
import chartLine from '../assets/icons/zr/chart-line.svg'
import creditCard from '../assets/icons/zr/credit-card.svg'
import bot from '../assets/icons/zr/bot.svg'

export type ZrIcon = (props: { size?: number; strokeWidth?: number }) => React.JSX.Element
const mask = (src: string): ZrIcon => function ZrMaskIcon({ size = 20 }) {
  return <span className="zr-mask-icon" aria-hidden="true" style={{ width: size, height: size, WebkitMaskImage: `url("${src}")`, maskImage: `url("${src}")` }} />
}
export const ZrQuestionMark = mask(questionMark)
export const ZrListChecks = mask(listChecks)
export const ZrChartLine = mask(chartLine)
export const ZrCreditCard = mask(creditCard)
export const ZrBot = mask(bot)
