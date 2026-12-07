// UI 모양 비교 도구 — 공용 UI 작업 전후로 화면이 바뀌었는지 확인한다.
//   node scripts/ui-snapshot.mjs capture <baseURL> <outDir>   로그인 전 화면을 돌며 스크린샷과 요소별 스타일을 저장
//   node scripts/ui-snapshot.mjs compare <beforeDir> <afterDir> 두 결과를 비교해 다른 화면과 요소를 출력
// PC에 설치된 Chrome을 쓴다. capture는 `npm run dev`로 띄운 서버를 대상으로 한다 (fixture 화면이 dev 서버에만 있다).
import fs from 'node:fs'
import path from 'node:path'

const [command, a, b] = process.argv.slice(2)

const SCREENS = ['login', 'signup-profile', 'signup-verify', 'signup-password', 'password-reset', 'password-reset-sent', 'password-new',
  'onboarding', 'onboarding-workspace', 'onboarding-profile', 'onboarding-invite', 'onboarding-projects', 'onboarding-invitation',
  'home', 'project', 'requests', 'ai-analysis', 'impact-estimate', 'ai-task-judgment', 'baseline-docs']
const DOC_VIEWS = ['archive', 'trash', 'baselineTrash', 'history', 'reviews', 'draft', 'detail:d1', 'compare:draft', 'compare:b1', 'baseline:b1', 'ai:', 'review:x']
const URLS = [
  ...SCREENS.map((screen) => [`s-${screen}`, `/#/${screen}`]),
  ['q-project-overview', '/#/project?tab=overview'], ['q-project-requests', '/#/project?tab=requests'], ['q-ai-step-impact', '/#/ai-analysis?step=impact'],
  ...DOC_VIEWS.map((view) => [`bd-${view.replace(/:/g, '_')}`, `/#/baseline-docs?view=${encodeURIComponent(view)}`]),
  ['f-impact-final-preview', '/tests/fixtures/impact-final-preview.html'],
]
// 스타일을 잴 요소와 항목
const SELECTOR = 'button, a[href], input:not([type=hidden]), select, textarea, table, th, td, [role=tab], [role=tablist], [role=dialog], [role=alertdialog], [role=switch]'
const PROPS = ['height', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'backgroundColor', 'color', 'borderTopWidth', 'borderTopStyle', 'borderTopColor',
  'borderTopLeftRadius', 'fontSize', 'fontWeight', 'lineHeight', 'outlineColor', 'boxShadow', 'opacity']

async function capture(base, out) {
  const { chromium } = await import('playwright-core')
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const consoleLines = []; let current = ''
  page.on('console', (m) => { if (m.type() === 'error') consoleLines.push(`${current}\t${m.text().replace(/127\.0\.0\.1:\d+|localhost:\d+/g, 'HOST')}`) })
  page.on('pageerror', (e) => consoleLines.push(`${current}\tPAGEERROR ${e.message}`))
  const styles = {}, index = []
  const shoot = async (name) => {
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true })
    styles[name] = await page.evaluate(({ selector, props }) => [...document.querySelectorAll(selector)]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('.wv-index-panel') })
      .map((el) => {
        const cs = getComputedStyle(el)
        return { tag: el.tagName.toLowerCase(), cls: typeof el.className === 'string' ? el.className : '', text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 30),
          ...Object.fromEntries(props.map((p) => [p, cs[p]])) }
      }), { selector: SELECTOR, props: PROPS })
    index.push(`${name}\t${page.url().replace(base, '')}`)
  }
  for (const [name, url] of URLS) {
    current = name
    await page.goto('about:blank'); await page.goto(base + url); await page.waitForTimeout(1200)
    await shoot(name)
  }
  // 왼쪽 아래 '화면 목록'의 버튼 하나하나 (데모 데이터로 그린 화면)
  const openCatalog = async () => {
    await page.goto('about:blank'); await page.goto(base + '/#/login'); await page.waitForTimeout(600)
    await page.getByRole('button', { name: '화면 목록' }).click()
  }
  await openCatalog()
  const labels = await page.locator('nav.wv-index-panel button').allInnerTexts()
  for (const [i, label] of labels.entries()) {
    const name = `c${String(i + 1).padStart(2, '0')}`
    current = `${name} ${label}`
    await openCatalog()
    await page.locator('nav.wv-index-panel button').nth(i).click(); await page.waitForTimeout(1000)
    if (!page.url().startsWith(base)) continue // 앱 밖 개발용 페이지(localhost:8000 prototype)는 건너뛴다
    await shoot(name)
    index[index.length - 1] += `\t${label}`
  }
  fs.writeFileSync(path.join(out, 'styles.json'), JSON.stringify(styles))
  fs.writeFileSync(path.join(out, 'index.txt'), index.join('\n') + '\n')
  fs.writeFileSync(path.join(out, 'console.txt'), consoleLines.join('\n') + '\n')
  await browser.close()
  console.log(`${out}: 화면 ${index.length}개, 요소 ${Object.values(styles).reduce((n, list) => n + list.length, 0)}개, 페이지 에러 ${consoleLines.filter((l) => l.includes('PAGEERROR')).length}개`)
}

async function compare(before, after) {
  const { PNG } = await import('pngjs')
  const pixelmatch = (await import('pixelmatch')).default
  const names = fs.readFileSync(path.join(before, 'index.txt'), 'utf8').trim().split('\n').map((line) => line.split('\t'))
  const sa = JSON.parse(fs.readFileSync(path.join(before, 'styles.json'), 'utf8'))
  const sb = JSON.parse(fs.readFileSync(path.join(after, 'styles.json'), 'utf8'))
  let same = 0; const changed = []
  for (const [name, , label = ''] of names) {
    const fa = path.join(before, `${name}.png`), fb = path.join(after, `${name}.png`)
    if (!fs.existsSync(fb)) { changed.push(`${name} ${label}: 비교 대상 없음`); continue }
    const ia = PNG.sync.read(fs.readFileSync(fa)), ib = PNG.sync.read(fs.readFileSync(fb))
    const notes = []
    if (ia.width !== ib.width || ia.height !== ib.height) notes.push(`크기 ${ia.width}x${ia.height} → ${ib.width}x${ib.height}`)
    else { const px = pixelmatch(ia.data, ib.data, null, ia.width, ia.height, { threshold: 0 }); if (px) notes.push(`픽셀 ${px}개 다름`) }
    const ea = sa[name] || [], eb = sb[name] || []
    if (ea.length !== eb.length) notes.push(`요소 수 ${ea.length} → ${eb.length}`)
    else {
      const diffs = ea.flatMap((x, i) => Object.keys(x).filter((k) => x[k] !== eb[i][k]).map((k) => `${x.tag}${x.cls ? '.' + x.cls.split(' ')[0] : ''} "${x.text}" ${k}: ${x[k]} → ${eb[i][k]}`))
      if (diffs.length) notes.push(`스타일 ${diffs.length}건 다름\n${diffs.slice(0, 5).map((d) => `    ${d}`).join('\n')}`)
    }
    if (notes.length) changed.push(`${name}${label ? ` (${label})` : ''}: ${notes.join(', ')}`); else same++
  }
  console.log(`같음 ${same}개, 다름 ${changed.length}개`)
  for (const line of changed) console.log(`- ${line}`)
  process.exitCode = changed.length ? 1 : 0
}

if (command === 'capture' && a && b) await capture(a.replace(/\/$/, ''), b)
else if (command === 'compare' && a && b) await compare(a, b)
else { console.error('사용법: node scripts/ui-snapshot.mjs capture <baseURL> <outDir> | compare <beforeDir> <afterDir>'); process.exitCode = 2 }
