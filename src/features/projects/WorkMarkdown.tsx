import Markdown, { type Components, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'

// singleTilde를 끄면 "$0.03 ~ $0.04" 같은 범위 표기가 취소선으로 바뀌지 않는다
const plugins: Options['remarkPlugins'] = [[remarkGfm, {singleTilde: false}]]
const components: Components = {
  a: ({node: _node, ...props}) => <a {...props} target="_blank" rel="noopener noreferrer"/>,
  table: ({node: _node, ...props}) => <div className="wv-project-work-md-table"><table {...props}/></div>,
}

/** Jira 설명·댓글(BE가 ADF를 GFM 마크다운으로 변환)을 그린다. 원문 HTML은 그리지 않는다 */
export function WorkMarkdown({text, card = false}: {text: string; card?: boolean}) {
  return <div className={card ? 'wv-project-work-md wv-project-work-md--card' : 'wv-project-work-md'}><Markdown remarkPlugins={plugins} skipHtml components={components}>{text}</Markdown></div>
}
