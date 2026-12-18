import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const vite = await createServer({ server: { middlewareMode:true, hmr:false, ws:false }, appType:'custom' })
after(() => vite.close())
const { compare, AnalysisProtection } = await vite.ssrLoadModule('/src/features/protection/Protection.tsx')
const text = '😀\n홍길동 문의'
const digest = createHash('sha256').update(text).digest('hex')
test('서버 코드포인트와 NFC, CRLF가 같은 원문만 비교',async()=>{
  const sample = {digest,marks:[[2,5,'PERSON']]}
  const out = await compare(text.normalize('NFD').replace('\n','\r\n'),[sample])
  assert.equal(out.original,text)
  assert.equal(out.masked,'😀\n[이름] 문의')
  assert.equal(await compare(text+'!', [sample]),null)
})
test('잘못된 범위와 미지원 유형에서 원문 미노출',async()=>{
  for(const marks of [[[-1,1,'PERSON']],[[2,9,'PERSON']],[[2,5,'PERSON'],[4,6,'PHONE']],[[2,5,'BAD']]])
    assert.equal(await compare(text,[{digest,marks}]),null)
})
test('보류 이력, 오래된 이력과 미기록 구분',()=>{
  const view={runId:'test',agentStates:{
    agent1:{status:'FAILED',masking:{status:'HELD'}},
    agent2:{currentResultId:'b',stale:true,masking:{status:'MASKED'}},
    agent3:{currentResultId:'c'}}}
  const html=renderToStaticMarkup(createElement(AnalysisProtection,{view,original:text}))
  assert.match(html,/전송 보류/)
  assert.match(html,/기록 없음/)
  assert.doesNotMatch(html,/마스킹 완료|홍길동/)
})
test('치환 유형과 합계만 먼저 렌더링',()=>{
  const view={runId:'demo',agentStates:{agent1:{currentResultId:'a',masking:{status:'MASKED',counts:{EMAIL:2,PERSON:1}}}}}
  const html=renderToStaticMarkup(createElement(AnalysisProtection,{view,original:text}))
  assert.match(html,/총 3건/)
  assert.match(html,/마스킹 완료/)
  assert.doesNotMatch(html,/홍길동/)
})
