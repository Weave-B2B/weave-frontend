// 요청 분석 신규 화면 로컬 E2E — tests/fixtures/request-analysis-live.html(가상 응답)을 실제 Chrome으로 조작한다.
//   npm run dev 로 띄운 뒤: node scripts/e2e-request-analysis.mjs [baseURL]
// 운영 API로 나가는 요청이 하나라도 있으면 실패로 본다. 쓰기 요청은 화면 안 가상 응답이 받는다.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] || 'http://127.0.0.1:5173'
const results = []
const browser = await chromium.launch({ channel: 'chrome' })

async function open(kase, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport })
  const external = []
  page.on('request', (r) => { const host = new URL(r.url()).hostname; if (host !== '127.0.0.1' && host !== 'localhost') external.push(host) })
  await page.goto(`${base}/tests/fixtures/request-analysis-live.html?case=${kase}`)
  await page.locator('.lra-next').waitFor({ timeout: 15000 })
  return { page, external }
}
const writes = (page) => page.evaluate(() => window.__writes)
const next = (page) => page.locator('.lra-next')

async function scenario(id, name, fn) {
  try { await fn(); results.push({ id, name, result: '통과' }) }
  catch (error) { results.push({ id, name, result: '실패', detail: String(error.message || error).split('\n')[0].slice(0, 200) }) }
}

await scenario('N01', '진입 즉시 지금 해야 할 일과 주 행동 하나가 보인다 (CR-02 모양)', async () => {
  const { page, external } = await open('cr02')
  await assert.doesNotReject(next(page).getByText('담당자 판단 필요').waitFor())
  assert.match(await next(page).innerText(), /R1 항목의 계약 범위를 판단해 주세요/)
  assert.equal(await next(page).locator('button.primary').count(), 1)
  assert.deepEqual(external, [])
  await page.close()
})

await scenario('E04', '수신함에서 현재 요청이 선택돼 보인다', async () => {
  const { page } = await open('cr02')
  await page.getByRole('button', { name: /검색 필터·영문 번역 확인/ }).first().waitFor()
  await page.close()
})

await scenario('L01', '기존 화면에 있던 요청 요약과 항목 편집을 신규 화면에서 바로 찾을 수 있다', async () => {
  const { page } = await open('cr02')
  await page.locator('.lra-summary').getByText(/검색 필터의 동시 적용 범위/).waitFor()
  await page.getByRole('region', { name: '요청 항목' }).getByRole('button', { name: '항목 편집' }).waitFor()
  await page.close()
})

await scenario('E05', '첨부 파일을 원문에서 열면 미리보기가 열린다', async () => {
  const { page } = await open('cr02')
  await page.getByRole('button', { name: /Ziper_QA_scope\.pdf · 3 KB/ }).click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.close()
})

await scenario('E13', '판단하기를 누르면 R1 판단 선택지로 바로 이동하고 초점이 간다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '판단하기' }).click()
  await page.waitForTimeout(400)
  const focused = await page.evaluate(() => ({ field: document.activeElement?.closest('fieldset')?.id || '', row: document.activeElement?.closest('tr')?.previousElementSibling?.textContent || document.activeElement?.closest('tbody')?.textContent?.slice(0, 40) || '' }))
  assert.ok(focused.field.startsWith('lra-judge-'), JSON.stringify(focused))
  assert.equal(await page.locator('fieldset.lra-judge').count(), 1)
  await page.close()
})

await scenario('E10', '범위 밖 판단을 저장하면 R1 항목으로 저장되고 다음 할 일이 바뀐다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '판단하기' }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('범위 밖').check()
  await field.getByLabel('판단 이유').fill('기존 범위에 없는 동시 적용 조건')
  await field.getByRole('button', { name: '판단 저장' }).click()
  await page.waitForTimeout(800)
  const w = (await writes(page)).filter((x) => x.path.includes('/judgments'))
  assert.equal(w.length, 1)
  assert.match(w[0].path, /\/request-items\/ri-1\/judgments$/)
  assert.equal(w[0].body.scopeStatus, 'OUT_OF_SCOPE')
  await next(page).getByText('회신 내용 확인').waitFor({ timeout: 5000 })
  await page.close()
})

await scenario('E11', '불명확으로 저장하면 다시 검토할 항목으로 남는다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '판단하기' }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('불명확').check()
  await field.getByRole('button', { name: '판단 저장' }).click()
  await next(page).getByText('불명확한 판단 있음').waitFor({ timeout: 5000 })
  await page.close()
})

await scenario('E07', '분석을 멈춘 질문은 선택지와 직접 입력을 보이고 먼저 안내된다', async () => {
  const { page } = await open('blocking')
  await next(page).getByText('확인 질문 답변 필요').waitFor()
  const card = page.locator('.lra-question').first()
  await card.getByRole('button', { name: '있음' }).waitFor()
  assert.equal(await card.getByRole('button', { name: '답변 저장' }).isDisabled(), true)
  await card.getByRole('textbox').fill('기능명세서 3.2')
  assert.equal(await card.getByRole('button', { name: '답변 저장' }).isDisabled(), false)
  await page.close()
})

await scenario('E08', '질문 답변은 확인 뒤 해당 질문 ID로 한 번만 저장된다', async () => {
  const { page } = await open('blocking')
  const card = page.locator('.lra-question').first()
  await card.getByRole('button', { name: '있음' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await dialog.getByRole('button', { name: /저장하고 이어서 분석/ }).click()
  await page.waitForTimeout(800)
  const w = (await writes(page)).filter((x) => x.path.endsWith('/answers'))
  assert.equal(w.length, 1)
  assert.equal(w[0].body.questionId, 'q-scope-1')
  assert.equal(w[0].body.answer, '있음')
  await page.close()
})

await scenario('E09', '모름을 고르면 가정이 안내되고 unknown으로 저장된다', async () => {
  const { page } = await open('blocking')
  const card = page.locator('.lra-question').first()
  await card.getByText(/참고 가정 · 필수 확인을 대신하지 않아요/).waitFor()
  await card.getByRole('button', { name: '모름 · 확인 보류' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /저장/ }).last().click()
  await page.waitForTimeout(800)
  const w = (await writes(page)).filter((x) => x.path.endsWith('/answers'))
  assert.equal(w[0]?.body.disposition, 'unknown')
  await page.close()
})

await scenario('Q02', '모름으로 넘긴 질문은 답변 보완 상태로 보이고, 최종 확정 전 질문은 분석을 멈추지 않는다고 안내한다', async () => {
  const { page } = await open('supplement')
  const cards = page.locator('.lra-question')
  await cards.filter({ hasText: '미확인 · 답변 보완 필요' }).getByRole('button', { name: '보완 답변 저장' }).waitFor()
  await cards.filter({ hasText: '최종 확정 전 확인' }).getByText('분석은 계속돼요. 최종 검토를 확정하기 전에 답해 주세요.').waitFor()
  assert.doesNotMatch(await next(page).innerText(), /확인 질문 답변 필요/)
  await page.close()
})

await scenario('Q01', '회신 질문은 제목에 R 번호 없이 보이고, 분석을 멈춘 질문이 아니라고 안내한다', async () => {
  const { page } = await open('cr02')
  const card = page.locator('.lra-question').first()
  const text = await card.innerText()
  assert.doesNotMatch(text, /R2 확인문의/)
  assert.match(text, /담당자 확인/)
  assert.match(text, /이 질문 때문에 분석이 멈춘 것은 아니에요/)
  await page.close()
})

await scenario('N02', '실행 중·실패·견적 가능 상태마다 맞는 주 행동을 보인다', async () => {
  for (const [kase, label] of [['running', '진행 상황 보기'], ['error', '오류 확인'], ['estimate', '영향 산정 확인']]) {
    const { page } = await open(kase)
    await next(page).getByRole('button', { name: label }).waitFor({ timeout: 8000 })
    await page.close()
  }
})

await scenario('E22', '1280·1440·1920에서 지금 할 일 영역과 하단 버튼이 잘리지 않는다', async () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    const { page } = await open('cr02', viewport)
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect()
      return { scroll: document.documentElement.scrollWidth > innerWidth, panelRight: r('.lra-next')?.right ?? 0, bar: [...document.querySelectorAll('button')].find((b) => b.textContent.includes('처리 방법 선택'))?.getBoundingClientRect().right ?? 0, w: innerWidth }
    })
    assert.equal(m.scroll, false, `${viewport.width} 가로 스크롤`)
    assert.ok(m.panelRight <= m.w && m.bar <= m.w && m.bar > 0, `${viewport.width} ${JSON.stringify(m)}`)
    await page.close()
  }
})

await browser.close()
for (const r of results) console.log(`${r.result === '통과' ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
const failed = results.filter((r) => r.result !== '통과').length
console.log(`\n${results.length - failed}/${results.length} 통과`)
process.exit(failed ? 1 : 0)
