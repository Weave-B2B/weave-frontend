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

await scenario('N01', '진입 즉시 지금 단계·핵심 업무(항목 이름)·주 행동 하나가 보이고 진행 수치·분석 설명은 없다 (CR-02 실데이터 모양)', async () => {
  const { page, external } = await open('cr02')
  await next(page).getByText('담당자 판단 필요 · 1건').waitFor()
  const text = await next(page).innerText()
  assert.match(text, /검색 필터의 계약 범위를 확인해 주세요\./)
  assert.doesNotMatch(text, /R\d|전체 3개|AI가 요청을|다음 단계/)
  assert.equal(await next(page).locator('button.primary').count(), 1)
  assert.equal(await next(page).locator('button').count(), 2)
  await next(page).getByRole('button', { name: '확인 질문 1건' }).waitFor()
  assert.deepEqual(external, [])
  await page.close()
})

await scenario('S01', '같은 요청이 수신함·상세 맨 위·AI 분석에서 서로 다른 상태로 보이지 않는다', async () => {
  const { page } = await open('cr02')
  const row = page.locator('.utr-inbox-row[aria-current="true"]')
  await row.getByText('담당자 판단 필요').waitFor()
  assert.match(await row.innerText(), /항목 3개/)
  await page.getByRole('tab', { name: /내 확인 필요 2/ }).waitFor()
  const run = page.locator('section[aria-labelledby="lra-run"]')
  assert.match(await run.locator('.lra-section-head .ut-badge').innerText(), /분석 완료/)
  const body = await page.locator('.lra-main').innerText()
  assert.doesNotMatch(body, /분석을 보류했어요|Agent [123]|총괄|실행 ID|작업 보류/)
  assert.match(body, /최종 확정 대기/)
  // 상세 응답에 AI 제목이 없어도 수신함 카드와 같은 제목을 보인다
  await page.locator('.utr-title h1').getByText('검색 필터·영문 번역 확인').waitFor({ timeout: 3000 })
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

await scenario('E13', '계약 범위 판단하기를 누르면 검색 필터 판단 선택지로 바로 이동하고 초점이 간다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '계약 범위 판단하기' }).click()
  await page.waitForTimeout(400)
  const focused = await page.evaluate(() => ({ field: document.activeElement?.closest('fieldset')?.id || '', row: document.activeElement?.closest('tr.utr-detail-row')?.previousElementSibling?.textContent || '' }))
  assert.ok(focused.field.startsWith('lra-judge-'), JSON.stringify(focused))
  assert.match(focused.row, /검색 필터/)
  assert.equal(await page.locator('fieldset.lra-judge').count(), 1)
  await page.close()
})

await scenario('E10', '범위 밖 판단을 저장하면 검색 필터 항목으로 저장되고, 상세와 수신함 카드가 함께 다음 단계로 바뀐다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '계약 범위 판단하기' }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('범위 밖').check()
  await field.getByLabel('판단 이유').fill('기존 범위에 없는 동시 적용 조건')
  await field.getByRole('button', { name: '판단 저장' }).click()
  await page.waitForTimeout(800)
  const w = (await writes(page)).filter((x) => x.path.includes('/judgments'))
  assert.equal(w.length, 1)
  assert.match(w[0].path, /\/request-items\/ri-1\/judgments$/)
  assert.equal(w[0].body.scopeStatus, 'OUT_OF_SCOPE')
  await next(page).getByText('확인 질문 남음 · 1건').waitFor({ timeout: 5000 })
  assert.match(await next(page).innerText(), /영문 상세 번역 문의에 회신할 내용을 적어 주세요/)
  await page.locator('.utr-inbox-row[aria-current="true"]').getByText('확인 질문 남음').waitFor({ timeout: 3000 })
  await page.close()
})

await scenario('E11', '불명확으로 저장하면 다시 판단할 항목으로 남는다', async () => {
  const { page } = await open('cr02')
  await next(page).getByRole('button', { name: '계약 범위 판단하기' }).click()
  const field = page.locator('fieldset.lra-judge').first()
  await field.getByLabel('불명확').check()
  await field.getByRole('button', { name: '판단 저장' }).click()
  await next(page).getByText('담당자 판단 필요 · 불명확 1건').waitFor({ timeout: 5000 })
  await next(page).getByRole('button', { name: '다시 판단하기' }).waitFor()
  await page.close()
})

await scenario('E07', '분석을 멈춘 질문은 먼저 펼쳐 보이고, 선택지가 직접 입력보다 앞선다', async () => {
  const { page } = await open('blocking')
  await next(page).getByText('답변 필요 · 1건').waitFor()
  assert.match(await next(page).innerText(), /검색 필터 관련 질문에 답해 주세요/)
  const card = page.locator('.lra-q').first()
  assert.match(await card.getAttribute('class'), /is-priority/)
  await card.getByRole('radio', { name: '있음' }).waitFor()
  assert.equal(await card.getByRole('button', { name: '답변 저장' }).isDisabled(), true)
  await card.getByRole('textbox').fill('기능명세서 3.2')
  assert.equal(await card.getByRole('button', { name: '답변 저장' }).isDisabled(), false)
  assert.equal(await page.locator('.lra-q.open').count(), 1)
  await page.close()
})

await scenario('E08', '선택지를 고르고 저장하면 확인 뒤 해당 질문 ID로 한 번만 저장된다', async () => {
  const { page } = await open('blocking')
  const card = page.locator('.lra-q').first()
  await card.getByRole('radio', { name: '있음' }).check()
  await card.getByRole('button', { name: '답변 저장' }).click()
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

await scenario('E09', '모름으로 저장은 미확인(unknown)으로 저장되고, 가정의 성격이 안내된다', async () => {
  const { page } = await open('blocking')
  const card = page.locator('.lra-q').first()
  await card.getByText(/참고 가정\(필수 확인을 대신하지 않아요\)/).waitFor()
  await card.getByRole('button', { name: '모름으로 저장' }).click()
  await page.getByRole('dialog').getByText(/미확인\(모름\)으로 저장해요/).waitFor()
  await page.getByRole('dialog').getByRole('button', { name: /저장/ }).last().click()
  await page.waitForTimeout(800)
  const w = (await writes(page)).filter((x) => x.path.endsWith('/answers'))
  assert.equal(w[0]?.body.disposition, 'unknown')
  await page.close()
})

await scenario('Q02', '모름으로 넘긴 질문은 접힌 묶음에서 보완할 수 있고, 최종 확정 전 질문은 먼저 답할 질문으로 구분된다', async () => {
  const { page } = await open('supplement')
  const priority = page.locator('.lra-q.is-priority')
  await priority.getByText('최종 확정 전').waitFor()
  assert.equal(await page.locator('.lra-q.open').count(), 1)
  await page.getByRole('button', { name: /모름·나중에로 저장한 질문 1건/ }).click()
  const sup = page.locator('.lra-q').filter({ hasText: '보완 필요' })
  await sup.locator('.lra-q-toggle').click()
  await sup.getByRole('button', { name: '보완 답변 저장' }).waitFor()
  assert.doesNotMatch(await next(page).innerText(), /답변 필요/)
  await page.close()
})

await scenario('Q01', '회신 질문은 R 번호 없이 대상 항목 이름과 연결되고, 항목 이름을 누르면 그 항목으로 간다', async () => {
  const { page } = await open('cr02')
  const card = page.locator('.lra-q').first()
  const text = await card.innerText()
  assert.doesNotMatch(text, /R\d 확인문의|R\d/)
  assert.match(text, /번역 제공 주체 확인/)
  assert.match(text, /담당자 확인/)
  assert.match(text, /회신/)
  await card.getByRole('button', { name: '영문 상세 번역' }).click()
  await page.waitForTimeout(400)
  assert.match(await page.evaluate(() => document.activeElement?.closest('tr.utr-detail-row')?.previousElementSibling?.textContent || ''), /영문 상세 번역/)
  await page.close()
})

await scenario('Q03', '확인 질문 1건 버튼은 그 질문을 펼치고 그 자리로 보낸다', async () => {
  const { page } = await open('cr02')
  await page.locator('.lra-q .lra-q-toggle').first().click()
  assert.equal(await page.locator('.lra-q.open').count(), 0)
  await next(page).getByRole('button', { name: '확인 질문 1건' }).click()
  await page.locator('.lra-q.open').waitFor({ timeout: 3000 })
  await page.close()
})

await scenario('N02', '실행 중·실패·산정 확인 상태마다 맞는 주 행동을 보인다', async () => {
  for (const [kase, label] of [['running', '진행 상황 보기'], ['error', '오류 확인'], ['estimate', '영향 산정 보기']]) {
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
