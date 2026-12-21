// 요청 분석 신규 화면 로컬 E2E — tests/fixtures/request-analysis-live.html(가상 응답)을 실제 Chrome으로 조작한다.
//   npm run dev 로 띄운 뒤: node scripts/e2e-request-analysis.mjs [baseURL]
// 운영 API로 나가는 요청이 하나라도 있으면 실패로 본다. 쓰기 요청은 화면 안 가상 응답이 받는다.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] || 'http://127.0.0.1:5173'
const results = []
const browser = await chromium.launch({ channel: 'chrome' })
const external = []

async function open(kase, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport })   // 시나리오마다 새 저장소
  const page = await context.newPage()
  page.on('request', (r) => { const host = new URL(r.url()).hostname; if (host !== '127.0.0.1' && host !== 'localhost') external.push(host) })
  await page.goto(`${base}/tests/fixtures/request-analysis-live.html?case=${kase}`)
  await page.locator('.lra-next').waitFor({ timeout: 15000 })
  return page
}
const writes = (page, part) => page.evaluate((p) => window.__writes.filter((w) => w.path.includes(p)), part)
const next = (page) => page.locator('.lra-next')
const ai = (page) => page.locator('aside.lra-chat')
const bar = (page) => page.locator('.utr-bar')
const focusedRow = (page) => page.evaluate(() => document.activeElement?.closest('tr.utr-detail-row')?.previousElementSibling?.textContent || '')
async function scenario(id, name, fn) {
  let page
  try { page = await fn(); results.push({ id, name, result: '통과' }) }
  catch (error) { results.push({ id, name, result: '실패', detail: String(error.message || error).split('\n')[0].slice(0, 220) }) }
  finally { await page?.context().close().catch(() => undefined) }
}

await scenario('N01', '진입 즉시 지금 단계·핵심 업무(항목 이름)·주 행동이 보이고, 본문에는 확인 질문 섹션이 없다', async () => {
  const page = await open('cr02')
  await next(page).getByText('담당자 판단 필요 · 1건').waitFor()
  assert.match(await next(page).innerText(), /검색 필터의 계약 범위를 확인해 주세요\./)
  assert.equal(await next(page).locator('button.primary').count(), 1)
  assert.equal(await page.locator('.lra-main section[aria-labelledby="lra-questions"]').count(), 0)
  assert.match(await page.locator('.utr-ai-toggle').innerText(), /AI\s*1/)
  assert.equal(await ai(page).count(), 0)
  return page
})

await scenario('S01', '같은 요청이 수신함·상세 맨 위·AI 분석에서 서로 다른 상태로 보이지 않고, 내부 실행 용어가 없다', async () => {
  const page = await open('cr02')
  await page.locator('.utr-inbox-row[aria-current="true"]').getByText('담당자 판단 필요').waitFor()
  const run = page.locator('section[aria-labelledby="lra-run"]')
  assert.match(await run.innerText(), /AI 검토 완료/)
  const body = await page.locator('.lra-main').innerText()
  assert.doesNotMatch(body, /분석을 보류했어요|Agent [123]|총괄|실행 ID|작업 보류|5개 중 3개/)
  await page.locator('.utr-title h1').getByText('검색 필터·영문 번역 확인').waitFor({ timeout: 3000 })
  return page
})

await scenario('A01', 'AI 질문 버튼: AI 어시스턴트가 열리고 대상 항목 맥락·질문 펼침·답변 입력 초점까지 간다', async () => {
  const page = await open('cr02')
  await next(page).getByRole('button', { name: 'AI 질문 1건' }).click()
  await ai(page).getByRole('tab', { name: /대화/ }).waitFor()
  assert.equal(await ai(page).getByRole('tab', { name: /대화/ }).getAttribute('aria-selected'), 'true')
  assert.match(await ai(page).locator('.lra-chat-context').innerText(), /영문 상세 번역/)
  const card = ai(page).locator('.lra-aq').first()
  assert.match(await card.innerText(), /담당자 확인 질문 1\/1/)
  assert.doesNotMatch(await card.innerText(), /R\d 확인문의/)
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA')
  assert.equal(await page.locator('.utr-inbox').count(), 0)   // AI가 열리면 수신함은 접힌다 (Figma 05-R6)
  return page
})

await scenario('A02', '답변 저장: 확인 뒤 해당 질문 ID로 한 번 저장되고 본문 상태가 갱신된다', async () => {
  const page = await open('blocking')
  await next(page).getByText('추가 확인 필요 · 1건').waitFor()
  await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
  const card = ai(page).locator('.lra-aq').first()
  assert.match(await card.getAttribute('class'), /is-priority/)
  assert.equal(await card.getByRole('button', { name: '답변 저장' }).isDisabled(), true)
  await card.getByText('선택지를 고르거나 직접 입력하면 저장할 수 있어요.').waitFor()
  await card.getByRole('radio', { name: '있음' }).check()
  await card.getByRole('button', { name: '답변 저장' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '저장하고 이어서 분석' }).click()
  await page.waitForTimeout(900)
  const w = await writes(page, '/answers')
  assert.equal(w.length, 1); assert.equal(w[0].body.questionId, 'q-scope-1'); assert.equal(w[0].body.answer, '있음')
  await next(page).getByText('담당자 판단 필요 · 1건').waitFor({ timeout: 5000 })   // 멈춘 질문이 풀려 다음 할 일로 바뀐다
  assert.match(await page.locator('.utr-ai-toggle').innerText(), /AI\s*1/)
  return page
})

await scenario('A03', '질문 여러 건: 고른 항목의 질문 → 요청 전체 질문 → 다른 항목의 질문. 항목을 바꾸면 맥락과 묶음이 바뀐다', async () => {
  const page = await open('many')
  await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
  assert.match(await ai(page).locator('.lra-chat-context').innerText(), /R1 · 검색 필터/)
  assert.equal(await ai(page).locator('.lra-aq').count(), 5)
  assert.equal(await ai(page).locator('.lra-aq.open').count(), 1)
  const mine = ai(page).getByRole('list', { name: '검색 필터 확인 질문' })
  assert.equal(await mine.locator('.lra-aq').count(), 2)
  // 여러 항목에 걸린 질문은 대상 항목을 모두 보인다
  assert.match(await mine.locator('.lra-aq').nth(1).locator('.lra-aq-items').innerText(), /검색 필터[\s\S]*영문 상세 번역/)
  await ai(page).getByText('요청 전체 질문 1건').waitFor()
  assert.match(await ai(page).getByRole('list', { name: '요청 전체 확인 질문' }).innerText(), /요청 전체/)
  await ai(page).getByText('다른 항목의 질문 2건').waitFor()
  // 본문에서 다른 항목을 고르면 AI 어시스턴트 맥락이 따라 바뀐다
  await page.getByRole('button', { name: '영문 상세 번역 — 번역 제공 주체 확인' }).click()
  await ai(page).locator('.lra-chat-context').getByText('영문 상세 번역').waitFor()
  assert.equal(await ai(page).getByRole('list', { name: '영문 상세 번역 확인 질문' }).locator('.lra-aq').count(), 3)
  return page
})

await scenario('A04', '입력 중인 답은 AI 어시스턴트를 닫았다 열어도 남고, 질문의 항목 이름을 누르면 본문 그 항목으로 간다', async () => {
  const page = await open('cr02')
  await next(page).getByRole('button', { name: 'AI 질문 1건' }).click()
  await ai(page).locator('.lra-aq textarea').first().fill('번역본은 고객이 제공')
  await ai(page).getByRole('button', { name: 'AI 어시스턴트 닫기' }).click()
  assert.equal(await ai(page).count(), 0)
  await page.locator('.utr-ai-toggle').click()
  assert.equal(await ai(page).locator('.lra-aq textarea').first().inputValue(), '번역본은 고객이 제공')
  await ai(page).locator('.lra-aq .lra-q-item').first().click()
  await page.locator('#lra-row-' + await page.evaluate(() => document.querySelector('.lra-aq .lra-q-item') && [...document.querySelectorAll('tr[id^="lra-row-"]')].find((r) => /영문 상세 번역/.test(r.textContent))?.id.replace('lra-row-', ''))).waitFor()
  assert.equal(await page.getByRole('button', { name: /R3 상세 접기/ }).count(), 1)
  return page
})

await scenario('A05', '모름으로 두기는 미확인(unknown)으로 저장되고, 모름으로 넘긴 질문은 보완할 수 있다', async () => {
  const page = await open('many')
  await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
  const first = ai(page).locator('.lra-aq').first()
  assert.equal(await ai(page).getByRole('button', { name: '나중에 답하기' }).count(), 0)
  await first.getByRole('button', { name: '모름으로 두기' }).click()
  await page.getByRole('dialog').getByText('미확인(모름)으로 저장해요.').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: /저장/ }).last().click()
  await page.waitForTimeout(800)
  assert.equal((await writes(page, '/answers'))[0]?.body.disposition, 'unknown')
  const sup = ai(page).locator('.lra-aq').filter({ hasText: '번역 검수 담당' })
  await sup.getByText('보완 필요').waitFor()
  await sup.getByRole('button', { name: '답변 보완하기' }).click()
  await sup.getByRole('button', { name: '보완 답변 저장' }).waitFor()
  return page
})

await scenario('A06', '답변 저장 실패: 입력을 지키고 다시 저장할 수 있다', async () => {
  const page = await open('fail')
  await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
  const card = ai(page).locator('.lra-aq').first()
  await card.getByRole('radio', { name: '없음' }).check()
  await card.getByRole('button', { name: '답변 저장' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /저장/ }).last().click()
  await card.getByText(/답을 저장하지 못했어요/).waitFor({ timeout: 5000 })
  assert.equal(await card.getByRole('radio', { name: '없음' }).isChecked(), true)
  await card.getByRole('button', { name: '다시 저장' }).click()
  await page.waitForTimeout(900)
  assert.equal((await writes(page, '/answers')).length, 2)
  assert.equal(await ai(page).locator('.lra-aq').filter({ hasText: '기준선 문서가 있나요' }).count(), 0)
  return page
})

await scenario('A07', '실행 기록은 AI 어시스턴트의 실행 기록 탭에 있고, AI 대화는 요청 단위로 이어진다', async () => {
  const page = await open('cr02')
  await page.locator('section[aria-labelledby="lra-run"]').getByRole('button', { name: '실행 기록 보기' }).click()
  assert.equal(await ai(page).getByRole('tab', { name: '실행 기록' }).getAttribute('aria-selected'), 'true')
  assert.ok(await ai(page).locator('.lra-progress > li').count() >= 4)
  assert.match(await ai(page).innerText(), /근거 없음/)
  await ai(page).getByRole('tab', { name: /대화/ }).click()
  await ai(page).getByLabel('AI에게 질문').fill('범위 밖으로 본 근거를 보여 줘')
  await ai(page).getByRole('button', { name: '보내기' }).click()
  await ai(page).getByText('가상 응답이에요').waitFor({ timeout: 5000 })
  assert.equal((await writes(page, '/chat/messages')).length, 1)
  return page
})

await scenario('J01', '판단 저장: 고르기 전에는 이유를 안내하며 비활성, 고르면 활성(이유 미입력 포함), 저장하면 항목 ID로 한 번 저장되고 이력·상태·다음 행동이 바뀐다', async () => {
  const page = await open('cr02')
  await next(page).getByRole('button', { name: '계약 범위 판단하기' }).click()
  await page.waitForTimeout(400)
  assert.match(await focusedRow(page), /검색 필터/)
  const field = page.locator('fieldset.lra-judge').first()
  assert.equal(await field.getByRole('button', { name: '판단 저장' }).isDisabled(), true)
  await field.getByText('범위 내·범위 밖·불명확 중 하나를 고르면 저장할 수 있어요.').waitFor()
  for (const label of ['범위 내', '불명확', '범위 밖']) { await field.getByLabel(label).check(); assert.equal(await field.getByRole('button', { name: '판단 저장' }).isDisabled(), false, label) }
  await field.getByRole('button', { name: '판단 저장' }).click()
  await field.getByText('저장했어요 · 범위 밖').waitFor({ timeout: 5000 })
  const w = await writes(page, '/judgments')
  assert.equal(w.length, 1); assert.match(w[0].path, /\/request-items\/ri-1\/judgments$/); assert.equal(w[0].body.scopeStatus, 'OUT_OF_SCOPE'); assert.equal(w[0].body.judgmentReason, null)
  await page.locator('#lra-history').getByText(/R1 · 범위 밖/).waitFor()
  await page.locator('tr[id^="lra-row-"]').first().getByText('확정 · 범위 밖').waitFor()
  await next(page).getByText('확인 질문 남음 · 1건').waitFor()
  await next(page).getByRole('button', { name: '다시 분석하기' }).waitFor()   // 회신 답을 몰라도 다시 분석으로 갈 수 있다
  await page.locator('.utr-inbox-row[aria-current="true"]').getByText('확인 질문 남음').waitFor({ timeout: 3000 })
  // 새로고침 뒤에도 판단이 남는다
  await page.reload(); await next(page).getByText('확인 질문 남음 · 1건').waitFor({ timeout: 15000 })
  await page.locator('tr[id^="lra-row-"]').first().getByText('확정 · 범위 밖').waitFor()
  return page
})

await scenario('J02', '판단 뒤 흐름: 다시 분석을 안내하고, 확인 뒤 실행하면 최종 검토로 넘어간다 (검토 완료로 끝나지 않는다)', async () => {
  const page = await open('cr02')
  await next(page).getByRole('button', { name: '계약 범위 판단하기' }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('범위 밖').check(); await field.getByRole('button', { name: '판단 저장' }).click()
  await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
  await ai(page).locator('.lra-aq textarea').first().fill('번역본은 고객이 제공합니다.')
  await ai(page).locator('.lra-aq').first().getByRole('button', { name: '답변 저장' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^저장/ }).click()
  await next(page).getByText('다시 분석 필요').waitFor({ timeout: 6000 })
  assert.match(await next(page).innerText(), /저장한 판단을 반영해 다시 분석해 주세요/)
  assert.doesNotMatch(await next(page).innerText(), /검토 완료/)
  await next(page).getByRole('button', { name: '다시 분석하기' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('실제 AI를 호출해 사용량이 들어요.').waitFor()
  assert.equal((await writes(page, '/reanalyze')).length, 0)   // 확인 전에는 실행하지 않는다
  await dialog.getByRole('button', { name: '다시 분석' }).click()
  await next(page).getByText('최종 검토 필요').waitFor({ timeout: 15000 })
  assert.equal((await writes(page, '/reanalyze')).length, 1)
  return page
})

await scenario('J03', '불명확으로 저장하면 다시 판단하도록 남고, 고객에게 문의 메일(불명확 항목 포함)로 이어갈 수 있다', async () => {
  const page = await open('judged')
  // 이미 판단한 항목: 판단 바꾸기
  await page.getByRole('button', { name: /R1 상세 펼치기/ }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByText('담당자 범위 판단 바꾸기 · 지금 범위 밖').waitFor()
  await field.getByLabel('불명확').check()
  await field.getByRole('button', { name: '바꾼 판단 저장' }).click()
  await next(page).getByText('담당자 판단 필요 · 불명확 1건').waitFor({ timeout: 5000 })
  assert.equal(await page.locator('#lra-history li').count(), 2)   // 이전 판단은 이력에 남는다
  await next(page).getByRole('button', { name: '고객에게 문의하기' }).click()
  const drawer = page.getByRole('dialog', { name: '고객 회신 메일' })
  await drawer.waitFor()
  assert.match(await drawer.getByLabel('본문').inputValue(), /R1 검색 필터: /)
  assert.equal(await drawer.getByRole('radio', { name: /일반 회신/ }).isChecked(), true)
  return page
})

await scenario('J04', '판단 저장 실패: 사유를 보이고 고른 값을 지킨다. 확정된 검토 버전은 판단 영역 대신 이유를 보인다', async () => {
  let page = await open('fail')
  await page.getByRole('button', { name: /R1 상세 펼치기/ }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('범위 내').check(); await field.getByRole('button', { name: '판단 저장' }).click()
  await field.getByText(/판단을 저장하지 못했어요/).waitFor({ timeout: 5000 })
  assert.equal(await field.getByLabel('범위 내').isChecked(), true)
  await page.context().close()
  page = await open('frozen')
  await page.getByRole('button', { name: /R1 상세 펼치기/ }).click()
  await page.getByText('확정된 검토 버전이라 판단을 바꿀 수 없어요.').first().waitFor()
  assert.equal(await page.locator('fieldset.lra-judge').count(), 0)
  await page.locator('tr[id^="lra-row-"]').first().getByRole('button', { name: /^처리/ }).click()
  assert.equal(await page.getByRole('menuitemradio').count(), 0)
  return page
})

await scenario('M01', '항목 처리 메뉴: 실행할 수 있는 동작만 있고, 범위 판단을 고르면 그 항목으로 바로 저장된다', async () => {
  const page = await open('cr02')
  await page.locator('tr[id^="lra-row-"]').first().getByRole('button', { name: /^처리/ }).click()
  const menu = page.getByRole('menu')
  assert.deepEqual(await menu.getByRole('menuitemradio').allInnerTexts(), ['범위 내', '범위 밖', '불명확'])
  assert.equal(await menu.locator('button:disabled').count(), 0)
  assert.doesNotMatch(await menu.innerText(), /준비 중/)
  await menu.getByRole('menuitemradio', { name: '범위 밖' }).click()
  await bar(page).getByText('저장했어요 · 검색 필터 · 범위 밖').waitFor({ timeout: 5000 })
  const w = await writes(page, '/judgments')
  assert.equal(w.length, 1); assert.match(w[0].path, /ri-1\/judgments$/); assert.equal(w[0].body.scopeStatus, 'OUT_OF_SCOPE')
  await page.locator('tr[id^="lra-row-"]').first().getByText('확정 · 범위 밖').waitFor()
  // 하단 바: 처리 방법 선택은 같은 메뉴, 파란 버튼은 지금 할 다음 행동
  await bar(page).getByRole('button', { name: '처리 방법 선택' }).click()
  await page.getByRole('menu').getByRole('menuitem', { name: '판단 이력 보기' }).waitFor()
  await page.keyboard.press('Escape')
  await bar(page).getByRole('button', { name: 'AI 질문 확인하기' }).waitFor()
  return page
})

await scenario('M02', '여러 항목 선택: 전부 비활성인 메뉴 대신 순서대로 판단한다. 저장은 항목마다 직접 한다', async () => {
  const page = await open('cr02')
  await page.getByRole('checkbox', { name: '모든 항목 선택' }).check()
  await bar(page).getByRole('button', { name: '3개 순서대로 판단하기' }).click()
  await bar(page).getByText('순서대로 판단 중 · 1/3').waitFor()
  assert.equal((await writes(page, '/judgments')).length, 0)   // 자동으로 저장하지 않는다
  await page.waitForTimeout(300)
  assert.match(await focusedRow(page), /검색 필터/)
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('범위 밖').check(); await field.getByRole('button', { name: '판단 저장' }).click()
  await bar(page).getByText('순서대로 판단 중 · 2/3').waitFor({ timeout: 5000 })
  await bar(page).getByRole('button', { name: '건너뛰기' }).click()
  await bar(page).getByText('순서대로 판단 중 · 3/3').waitFor()
  await bar(page).getByRole('button', { name: '끝내기' }).click()
  await bar(page).getByRole('button', { name: '처리 방법 선택' }).waitFor()
  assert.equal((await writes(page, '/judgments')).length, 1)
  return page
})

await scenario('L01', '기존 기능 접근: 요청 요약·항목 편집·첨부 미리보기·고객 확인 질문 초안·회신 메일 초안·기존 화면 이동이 그대로 있다', async () => {
  const page = await open('cr02')
  await page.locator('.lra-summary').getByText(/검색 필터의 동시 적용 범위/).waitFor()
  await page.getByRole('region', { name: '요청 항목' }).getByRole('button', { name: '항목 편집' }).waitFor()
  await page.getByRole('button', { name: /Ziper_QA_scope\.pdf · 3 KB/ }).click()
  await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape')
  await page.locator('section[aria-labelledby="lra-drafts"]').getByRole('button', { name: '초안 작성' }).waitFor()
  await page.getByRole('button', { name: '요청 메뉴' }).click()
  for (const name of ['기존 요청 상세로 보기', '회신 메일 초안', '휴지통 보기']) await page.getByRole('menuitem', { name }).waitFor()
  return page
})

await scenario('N02', '실행 중·실패·최종 검토 대기·확정 뒤 상태마다 맞는 주 행동을 보인다', async () => {
  let page
  for (const [kase, label] of [['running', '진행 상황 보기'], ['error', '오류 확인'], ['estimate', '최종 검토 열기'], ['frozen', '판단 이력 보기']]) {
    await page?.context().close()
    page = await open(kase)
    await next(page).getByRole('button', { name: label }).waitFor({ timeout: 8000 })
  }
  return page
})

await scenario('E22', '1280·1440·1920에서 AI 어시스턴트를 연 상태까지 잘리지 않는다', async () => {
  let page
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    await page?.context().close()
    page = await open('many', viewport)
    await next(page).getByRole('button', { name: 'AI 질문 확인하기' }).click()
    await ai(page).waitFor()
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect()
      return { scroll: document.documentElement.scrollWidth > innerWidth, ai: r('aside.lra-chat')?.right ?? 0, next: r('.lra-next')?.right ?? 0, aiLeft: r('aside.lra-chat')?.left ?? 0, bar: r('.utr-bar .ut-button.primary')?.right ?? 0, w: innerWidth }
    })
    assert.equal(m.scroll, false, `${viewport.width} 가로 스크롤`)
    assert.ok(m.ai <= m.w && m.next <= m.aiLeft && m.bar <= m.aiLeft && m.bar > 0, `${viewport.width} ${JSON.stringify(m)}`)
  }
  return page
})

await browser.close()
if (external.length) results.push({ id: 'X00', name: '운영 API로 나간 요청이 없다', result: '실패', detail: [...new Set(external)].join(', ') })
else results.push({ id: 'X00', name: '운영 API로 나간 요청이 없다', result: '통과' })
for (const r of results) console.log(`${r.result === '통과' ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
const failed = results.filter((r) => r.result !== '통과').length
console.log(`\n${results.length - failed}/${results.length} 통과`)
process.exit(failed ? 1 : 0)
