// 고객 메일·견적 문서·이동 로컬 E2E — tests/fixtures/request-analysis-live.html(가상 응답)을 실제 Chrome으로 조작한다.
//   npm run dev 로 띄운 뒤: node scripts/e2e-mail-quote.mjs [baseURL]
// 메일 '보내기'는 가상 응답이 받고 실제로 보내지 않는다. 운영 API로 나가는 요청이 하나라도 있으면 실패로 본다.
//   A: 일반 회신(견적 없는 문의 포함) · B: 정식 견적서 전달 · C: 견적 ↔ 요청 이동·문서·화면 유지
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] || 'http://127.0.0.1:5173'
const only = process.argv[3] ? new RegExp(process.argv[3]) : null
const results = []
const browser = await chromium.launch({ channel: 'chrome' })
const external = []

async function open(kase, { gmail = 'on', hash = '', viewport = { width: 1440, height: 900 }, before } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') external.push(u.hostname) })
  if (before) await page.addInitScript(before)
  await page.goto(`${base}/tests/fixtures/request-analysis-live.html?case=${kase}&gmail=${gmail}${hash}`)
  await page.locator('.lra-next, .ute-quote').first().waitFor({ timeout: 15000 })
  return page
}
const writes = (page, part) => page.evaluate((p) => window.__writes.filter((w) => w.path.includes(p)), part)
// 메일 창 제목은 목적에 따라 바뀐다(고객 회신 메일 ↔ 견적서 메일 보내기). 이름을 주지 않으면 열린 메일 창 하나를 찾는다
const mailOf = (page, name) => name ? page.getByRole('dialog', { name }) : page.locator('.lra-drawer[role="dialog"]')
const openMail = async (page) => { await page.locator('.lra-mail-open').click(); const d = mailOf(page); await d.waitFor(); return d }
const ready = (d) => d.locator('.lra-attach-head span').filter({ hasNotText: '확인 중' }).waitFor({ timeout: 5000 })
const sendButton = (d) => d.getByRole('button', { name: '보내기', exact: true })
const quoteParam = (page) => page.evaluate(() => new URLSearchParams(location.hash.split('?')[1] || '').get('quote'))
const openQuoteFromSection = async (page, version = 'v2') => {
  await page.locator('section[aria-labelledby="lra-quote"] tr', { hasText: version }).getByRole('button', { name: '열기' }).click()
  await page.locator('.ute-quote').waitFor()
}
async function scenario(id, name, fn) {
  if (only && !only.test(id)) return
  let page
  try { page = await fn(); results.push({ id, name, result: '통과' }) }
  catch (error) { results.push({ id, name, result: '실패', detail: String(error.message || error).split('\n')[0].slice(0, 240) }) }
  finally { await page?.context().close().catch(() => undefined) }
}

// ── A. 일반 회신 ───────────────────────────────────────────
await scenario('A01', '요청 상세 맨 위에 메일 버튼이 있고(⋯ 메뉴에만 있지 않음), 누르면 일반 회신으로 열리고 AI 회신 초안을 불러온다', async () => {
  const page = await open('cr02')
  const d = await openMail(page)
  assert.equal(await d.getByRole('radio', { name: /일반 회신/ }).isChecked(), true)
  assert.match(await d.getByLabel('본문').inputValue(), /범위 확인 문의에 답변/)
  return page
})

await scenario('A02', '견적이 없는 문의(CR-02 실데이터와 같은 첨부 응답 required=false): 첨부 없음, 보내기 가능, 막는 안내 없음', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  assert.match(await d.locator('.lra-attach-head').innerText(), /없음 · 일반 회신은 견적서를 붙이지 않아요/)
  assert.equal(await sendButton(d).isEnabled(), true)
  assert.equal(await d.locator('.lra-drawer-hint, [class*="hint"]').filter({ hasText: /보낼 수 없어요/ }).count(), 0)
  return page
})

await scenario('A03', '원문에 메일 주소가 없으면 받는 사람을 적으라고 안내하고, 비워 두면 확인 창을 열지 않는다', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  assert.match(await d.getByText(/원문에 메일 주소가 없어요/).innerText(), /받는 사람 주소/)
  await sendButton(d).click()
  assert.equal(await page.getByRole('dialog', { name: /에게 보낼까요/ }).count(), 0)
  assert.equal((await writes(page, 'gmail-send')).length, 0)
  return page
})

await scenario('A04', '보내기 확인 창: 처리 완료로 바뀜과 판단·할 일·질문 불변을 알리고, 취소하면 아무것도 보내지 않는다', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  await d.getByLabel('받는 사람').fill('customer@example.test')
  await sendButton(d).click()
  const confirm = page.getByRole('dialog', { name: 'customer@example.test에게 보낼까요?' })
  const text = await confirm.innerText()
  assert.match(text, /처리 완료/); assert.match(text, /판단·AI 할 일·확인 질문은 바뀌지 않아요/); assert.match(text, /첨부\s*없음/)
  await confirm.getByRole('button', { name: '취소' }).click()
  assert.equal((await writes(page, 'gmail-send')).length, 0)
  return page
})

await scenario('A05', '확인 뒤 보내기: 한 번만 보내고 견적서를 붙이지 않는다. 보낸 결과·회신 기록·요청으로 돌아가기가 보인다', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  await d.getByLabel('받는 사람').fill('customer@example.test')
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  const done = mailOf(page, '메일을 보냈어요'); await done.waitFor()
  const sent = await writes(page, 'gmail-send')
  assert.equal(sent.length, 1); assert.equal(sent[0].body.quotation, undefined); assert.ok(sent[0].body.idempotencyKey)
  assert.match(await done.innerText(), /첨부: 없음/)
  await done.getByRole('button', { name: /회신 기록 1/ }).waitFor()
  await done.getByRole('button', { name: '요청으로 돌아가기' }).click()
  assert.equal(await mailOf(page, '메일을 보냈어요').count(), 0)
  return page
})

await scenario('A06', '일반 회신을 보내도 담당자 판단·AI 질문 답변·견적 전달 기록을 쓰지 않는다', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  await d.getByLabel('받는 사람').fill('customer@example.test')
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  await mailOf(page, '메일을 보냈어요').waitFor()
  const all = await page.evaluate(() => window.__writes.map((w) => `${w.method} ${w.path}`))
  assert.deepEqual(all.filter((w) => !/\/view$|gmail-send$/.test(w)), [])
  return page
})

await scenario('A07', 'Gmail 임시저장은 임시보관함에만 저장하고 보냈다고 하지 않는다', async () => {
  const page = await open('cr02')
  const d = await openMail(page); await ready(d)
  await d.getByLabel('받는 사람').fill('customer@example.test')
  await d.getByRole('button', { name: 'Gmail 임시저장' }).click()
  await d.getByText(/임시보관함에 저장했어요.*아직 보내지 않았어요/).waitFor()
  assert.equal((await writes(page, 'gmail-drafts')).length, 1); assert.equal((await writes(page, 'gmail-send')).length, 0)
  return page
})

await scenario('A08', 'Gmail 연결이 없으면 보내기·임시저장을 막고 이유와 연동 설정 길을 보인다. 복사는 된다', async () => {
  const page = await open('cr02', { gmail: 'off' })
  const d = await openMail(page); await ready(d)
  await d.getByText('Gmail 연결이 필요해요').waitFor()
  assert.equal(await sendButton(d).isDisabled(), true)
  assert.equal(await d.getByRole('button', { name: 'Gmail 임시저장' }).isDisabled(), true)
  assert.equal(await d.getByRole('button', { name: '메일 연동 설정' }).isVisible(), true)
  assert.equal(await d.getByRole('button', { name: '복사' }).isEnabled(), true)
  return page
})

await scenario('A09', '첨부 상태 조회가 실패해도 일반 회신은 막지 않고, 다시 확인할 수 있다', async () => {
  const page = await open('attach-error')
  const d = await openMail(page)
  await d.getByText(/견적서 상태를 확인하지 못했어요. 일반 회신은 보낼 수 있어요/).waitFor()
  await d.getByLabel('받는 사람').fill('customer@example.test')
  assert.equal(await sendButton(d).isEnabled(), true)
  await d.getByRole('button', { name: '다시 확인' }).waitFor()
  return page
})

await scenario('A10', '보내기 실패: 이유와 확인 방법을 보이고 입력을 지킨다. 다시 보내면 같은 발송 키로 한 번만 보낸다', async () => {
  const page = await open('sendfail')
  const d = await openMail(page); await ready(d)
  await d.getByLabel('받는 사람').fill('customer@example.test')
  await d.getByLabel('제목').fill('일정 안내')
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  await d.getByText(/Gmail에 잠시 연결하지 못했습니다.*회신 기록과 Gmail 보낸편지함/).waitFor()
  assert.equal(await d.getByLabel('제목').inputValue(), '일정 안내')
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  await mailOf(page, '메일을 보냈어요').waitFor()
  const sent = await writes(page, 'gmail-send')
  assert.equal(sent.length, 2); assert.equal(sent[0].body.idempotencyKey, sent[1].body.idempotencyKey)
  return page
})

await scenario('A11', '작성 중인 메일은 창을 닫아도 남고, 작성 내용 지우기로 AI 초안으로 돌아간다', async () => {
  const page = await open('cr02')
  let d = await openMail(page)
  await d.getByLabel('본문').fill('직접 쓴 회신')
  await d.getByRole('button', { name: '닫기' }).click()
  d = await openMail(page)
  assert.equal(await d.getByLabel('본문').inputValue(), '직접 쓴 회신')
  await d.getByRole('button', { name: '작성 내용 지우기' }).click()
  assert.match(await d.getByLabel('본문').inputValue(), /범위 확인 문의에 답변/)
  return page
})

await scenario('A12', '판단 중 고객 문의: 항목 처리 메뉴와 AI 고객 확인 질문에서 그 내용을 넣은 메일 초안을 연다', async () => {
  const page = await open('supplement')
  await page.locator('tr[id^="lra-row-"]').first().getByRole('button', { name: /^처리/ }).click()
  await page.getByRole('menuitem', { name: '고객에게 문의 메일 쓰기' }).click()
  let d = mailOf(page); await d.waitFor()
  assert.match(await d.getByLabel('본문').inputValue(), /- R1 검색 필터: /)
  await d.getByRole('button', { name: '닫기' }).click()
  await page.locator('.utr-ai-toggle').click()
  await page.locator('aside.lra-chat').getByRole('button', { name: '고객 확인 메일 초안' }).first().click()
  d = mailOf(page); await d.waitFor()
  assert.match(await d.getByLabel('본문').inputValue(), /상품 수 상한이 있나요\?/)
  return page
})

await scenario('A13', '메일 창에서 고객 원문을 보고, 이번 메일에서 빠지는 AI 할 일과 상태 불변을 확인한다. Gmail 연결은 그 자리에서 할 수 있다', async () => {
  const page = await open('cr02', { gmail: 'off' })
  const d = await openMail(page); await ready(d)
  await d.getByRole('button', { name: /고객 원문 보기/ }).click()
  await d.locator('.lra-mail-original p').getByText(/검색 필터 동시 적용 범위/).waitFor()
  assert.match(await d.locator('.lra-mail-todos summary').innerText(), /제외되는 AI 할 일 \d+건 · 상태는 바뀌지 않아요/)
  await d.getByRole('button', { name: 'Gmail 연결', exact: true }).waitFor()
  return page
})

// ── B. 정식 견적서 전달 ─────────────────────────────────────
await scenario('B01', '산정 결과가 있는 요청의 일반 회신: 서버 규칙을 알리고 보내기를 막으며 견적서 전달로 바꿀 길을 준다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await ready(d)
  await d.getByText(/서버 규칙상 견적서 없이 보낼 수 없어요/).first().waitFor()
  assert.equal(await sendButton(d).isDisabled(), true)
  await d.getByRole('button', { name: '견적서 전달로 바꾸기' }).click()
  assert.equal(await d.getByRole('radio', { name: /견적서 전달/ }).isChecked(), true)
  return page
})

await scenario('B02', '견적서 전달: 승인된 최신 견적 v2 PDF가 첨부로 보이고 보내기가 가능하다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  assert.match(await d.locator('.lra-attach-head').innerText(), /CR-02_변경견적서_v2\.pdf · 견적 v2/)
  assert.equal(await d.getByLabel('받는 사람').inputValue(), 'seojin@example.test')
  assert.equal(await sendButton(d).isEnabled(), true)
  return page
})

await scenario('B03', '메일 첨부를 보내기 전에 미리볼 수 있다 (업무 화면과 같은 견적 버전)', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  await d.getByRole('button', { name: '변경견적서 미리보기' }).click()
  await page.getByRole('dialog', { name: '변경견적서 미리보기' }).locator('iframe').waitFor()
  return page
})

await scenario('B04', '견적서 전달 확인 창: 첨부 파일·버전과 전달 기록 자동 생성을 알린다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  await sendButton(d).click()
  const text = await page.getByRole('dialog', { name: /에게 보낼까요/ }).innerText()
  assert.match(text, /CR-02_변경견적서_v2\.pdf · 견적 v2/); assert.match(text, /견적 v2 고객 전달 기록이 자동으로 남아요/)
  return page
})

await scenario('B05', '견적서 전달 보내기: 승인된 견적 참조(버전·내용·승인)를 그대로 보낸다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  const done = mailOf(page, '메일을 보냈어요'); await done.waitFor()
  const [sent] = await writes(page, 'gmail-send')
  assert.deepEqual(sent.body.quotation, { proposalId: 'pv-2', contentHash: 'h-2', approvalId: 'ap-2' })
  assert.match(await done.innerText(), /첨부: CR-02_변경견적서_v2\.pdf/)
  return page
})

await scenario('B06', '견적서를 보낸 뒤 견적 화면에 전달 기록이 생기고 고객 응답 기록으로 이어진다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  await mailOf(page, '메일을 보냈어요').getByRole('button', { name: '요청으로 돌아가기' }).click()
  await openQuoteFromSection(page)
  await page.locator('.ut-action-bar').getByRole('button', { name: '고객 응답 기록' }).waitFor({ timeout: 5000 })
  assert.match(await page.locator('section[aria-labelledby="ute-internal"]').innerText(), /seojin@example\.test에게 전달/)
  return page
})

await scenario('B07', '승인 전 견적: 견적서 전달을 막고 서버가 준 이유·견적 화면 열기를 보인다. 임시저장은 본문만 된다고 알린다', async () => {
  const page = await open('quote-pending')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  assert.equal(await sendButton(d).isDisabled(), true)
  await d.getByText('최신 변경견적서의 내부 확인(승인)을 완료해 주세요.').first().waitFor()
  await d.getByText(/승인 전이라 본문만/).waitFor()
  await d.getByRole('button', { name: '견적 화면 열기' }).click()
  await page.locator('.ute-quote').waitFor()
  assert.equal(await quoteParam(page), 'pv-2')
  return page
})

await scenario('B08', '승인 전 견적이 있는 요청의 일반 회신: 서버 규칙과 Gmail 임시저장 대안을 알리고 보내기를 막는다', async () => {
  const page = await open('quote-pending')
  const d = await openMail(page); await ready(d)
  await d.getByText(/승인된 견적서를 붙여야 보낼 수 있어요.*Gmail에 본문만 임시저장/).first().waitFor()
  assert.equal(await sendButton(d).isDisabled(), true)
  assert.equal(await d.getByRole('button', { name: 'Gmail 임시저장' }).isEnabled(), true)
  return page
})

await scenario('B09', '견적 화면의 견적서 메일 보내기는 견적서 전달 목적으로 메일 창을 연다 (견적 화면 위에서)', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  await page.locator('.ut-action-bar').getByRole('button', { name: '견적서 메일 보내기' }).click()
  const d = mailOf(page, '견적서 메일 보내기'); await d.waitFor()
  assert.equal(await d.getByRole('radio', { name: /견적서 전달/ }).isChecked(), true)
  assert.equal(await page.locator('.ute-quote').isVisible(), true)
  return page
})

await scenario('B10', '전달 기록만 남기기는 메일을 보내지 않는다고 분명히 알리고, 보내기와 다른 버튼이다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  const barText = await page.locator('.ut-action-bar').innerText()
  assert.match(barText, /전달 기록만 남기기/); assert.match(barText, /견적서 메일 보내기/); assert.doesNotMatch(barText, /^고객 전달 기록$/m)
  await page.locator('.ut-action-bar').getByRole('button', { name: '전달 기록만 남기기' }).click()
  assert.match(await page.locator('#ute-delivery-title').locator('..').innerText(), /메일을 보내지 않아요/)
  return page
})

await scenario('B11', '견적 화면 고객 문서: 승인된 v2는 미리보기·PDF 받기가 되고, 이전 v1은 서버 거절 사유를 보인다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  const doc = page.locator('section[aria-labelledby="ute-document"]')
  // 브라우저 저장 이름은 headless Chrome이 blob 다운로드에 'download'로 주므로, 앱이 붙인 파일 이름(a[download])을 따로 본다
  await page.evaluate(() => { const o = HTMLAnchorElement.prototype.click; window.__dl = []; HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download); return o.call(this) } })
  await Promise.all([page.waitForEvent('download', { timeout: 8000 }), doc.getByRole('button', { name: 'PDF 받기' }).click()])
  assert.deepEqual(await page.evaluate(() => window.__dl), ['CR-02_변경견적서_v2.pdf'])
  await page.locator('.ut-action-bar').getByRole('button', { name: '버전 기록' }).click()
  await page.getByRole('dialog', { name: '견적 버전 기록' }).getByRole('button', { name: /견적 v1/ }).click()
  await page.locator('section[aria-labelledby="ute-document"]').getByRole('button', { name: '변경견적서 미리보기' }).click()
  await page.locator('section[aria-labelledby="ute-document"]').getByText(/PDF를 만들지 못했어요 · 최신 산정을 견적서에 반영/).waitFor()
  return page
})

await scenario('B12', '승인 전 견적 화면: 미리보기는 되고 PDF 받기는 승인 뒤라고 알린다', async () => {
  const page = await open('quote-pending')
  await openQuoteFromSection(page)
  const doc = page.locator('section[aria-labelledby="ute-document"]')
  assert.equal(await doc.getByRole('button', { name: 'PDF 받기' }).isDisabled(), true)
  await doc.getByText('내부 확인(승인)을 마치면 PDF를 받을 수 있어요.').waitFor()
  await doc.getByRole('button', { name: '변경견적서 미리보기' }).click()
  await page.getByRole('dialog', { name: '변경견적서 미리보기' }).waitFor()
  return page
})

// ── C. 이동·복귀·문서 ──────────────────────────────────────
await scenario('C01', '견적을 열면 주소에 견적 버전이 남고, 위치 표시와 변경 요청으로 돌아가기가 보인다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  assert.equal(await quoteParam(page), 'pv-2')
  await page.getByRole('button', { name: 'CR-02 변경 요청으로 돌아가기' }).waitFor()
  return page
})

await scenario('C02', '변경 요청으로 돌아가기: 원본 요청 상세로 돌아오고 주소에서 견적이 빠진다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  await page.getByRole('button', { name: 'CR-02 변경 요청으로 돌아가기' }).click()
  await page.locator('.lra-next').waitFor()
  assert.equal(await quoteParam(page), null)
  return page
})

await scenario('C03', '브라우저 뒤로·앞으로 가기로 요청 ↔ 견적을 오간다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page)
  await page.goBack(); await page.locator('.lra-next').waitFor()
  await page.goForward(); await page.locator('.ute-quote').waitFor()
  assert.equal(await quoteParam(page), 'pv-2')
  return page
})

await scenario('C04', '견적 화면에서 새로고침해도 같은 견적 버전을 연다', async () => {
  const page = await open('quote')
  await openQuoteFromSection(page, 'v1')
  await page.reload(); await page.locator('.ute-quote').waitFor()
  assert.match(await page.locator('.ute-header h1').innerText(), /견적 v1/)
  return page
})

await scenario('C05', '수신함에서 요청을 고르면 언제나 원본 요청이 열린다 (예전에 열었던 견적 상태가 남아 있어도)', async () => {
  const page = await open('quote', { before: () => sessionStorage.setItem('zr.requestAnalysis.ui', JSON.stringify({ quote: { 'cr-2': 'pv-2' } })) })
  await page.locator('.lra-next').waitFor()
  assert.equal(await page.locator('.ute-quote').count(), 0)
  await openQuoteFromSection(page)
  await page.getByRole('button', { name: 'CR-02 변경 요청으로 돌아가기' }).click()
  await page.locator('.utr-inbox-row', { hasText: 'CR-02' }).first().click()
  await page.locator('.lra-next').waitFor()
  assert.equal(await page.locator('.ute-quote').count(), 0)
  return page
})

await scenario('C06', '주소의 견적 버전이 이 요청에 없으면 요청 화면을 열고 알린다', async () => {
  const page = await open('quote', { hash: '#/ai-analysis?project=p-1&request=cr-2&quote=pv-x' })
  await page.getByText('주소의 견적 버전을 이 요청에서 찾지 못해 요청 화면을 열었어요.').waitFor()
  return page
})

await scenario('C07', '메일을 쓰다 견적 화면에 다녀와도 쓰던 내용이 남는다', async () => {
  const page = await open('quote-pending')
  const d = await openMail(page)
  await d.getByLabel('본문').fill('견적 확인 뒤 다시 연락드리겠습니다.')
  await ready(d)
  await d.getByRole('radio', { name: /견적서 전달/ }).check()
  await d.getByRole('button', { name: '견적 화면 열기' }).click()
  await page.getByRole('button', { name: 'CR-02 변경 요청으로 돌아가기' }).click()
  const again = await openMail(page)
  assert.equal(await again.getByLabel('본문').inputValue(), '견적 확인 뒤 다시 연락드리겠습니다.')
  return page
})

await scenario('C08', '회신 기록을 열고 메일로 돌아올 수 있다', async () => {
  const page = await open('cr02')
  const d = await openMail(page)
  await d.getByRole('button', { name: /^회신 기록/ }).click()
  const h = mailOf(page, '회신 기록'); await h.getByText('아직 보낸 회신 메일이 없어요.').waitFor()
  await h.getByRole('button', { name: '메일로 돌아가기' }).click()
  await mailOf(page).waitFor()
  return page
})

await scenario('C09', '요청 메뉴(⋯)의 회신 메일도 같은 메일 창을 연다 (중복 화면 없음)', async () => {
  const page = await open('cr02')
  await page.getByRole('button', { name: /요청 메뉴|더 보기|CR-02 메뉴/ }).first().click()
  await page.getByRole('menuitem', { name: /회신 메일/ }).click()
  await mailOf(page).waitFor()
  assert.equal(await page.locator('.lra-drawer').count(), 1)
  return page
})

await scenario('C10', '견적·합의 목록 이력에 메일 전달이 고객 전달로 보인다', async () => {
  const page = await open('quote')
  const d = await openMail(page); await d.getByRole('radio', { name: /견적서 전달/ }).check(); await ready(d)
  await sendButton(d).click()
  await page.getByRole('dialog', { name: /에게 보낼까요/ }).getByRole('button', { name: '고객에게 보내기' }).click()
  await mailOf(page, '메일을 보냈어요').getByRole('button', { name: '요청으로 돌아가기' }).click()
  await page.locator('ol[aria-label="견적·합의 이력"]').getByText(/고객 전달 · seojin@example\.test/).waitFor({ timeout: 5000 })
  return page
})

for (const [id, size] of [['C11', { width: 1280, height: 720 }], ['C12', { width: 1440, height: 900 }]]) {
  await scenario(id, `${size.width}×${size.height}: 메일 창·견적 화면이 가로로 잘리지 않고 주요 버튼이 화면 안에 있다`, async () => {
    const page = await open('quote', { viewport: size })
    const d = await openMail(page); await ready(d)
    const box = await sendButton(d).boundingBox()
    assert.ok(box && box.x + box.width <= size.width && box.y + box.height <= size.height, `보내기 버튼 위치 ${JSON.stringify(box)}`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await d.getByRole('button', { name: '닫기' }).click()
    await openQuoteFromSection(page)
    const send = await page.locator('.ut-action-bar').getByRole('button', { name: '견적서 메일 보내기' }).boundingBox()
    assert.ok(send && send.x + send.width <= size.width && send.y + send.height <= size.height, `견적 보내기 버튼 위치 ${JSON.stringify(send)}`)
    return page
  })
}

results.push({ id: 'X00', name: '운영 API로 나간 요청이 없다', result: external.length ? '실패' : '통과', detail: external.join(', ') })
await browser.close()
for (const r of results) console.log(`${r.result === '통과' ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.detail ? `\n     → ${r.detail}` : ''}`)
const passed = results.filter((r) => r.result === '통과').length
console.log(`\n${passed}/${results.length} 통과`)
process.exit(passed === results.length ? 0 : 1)
