import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// CSS는 src/app/styles.ts에서만 import한다 (그 파일의 순서가 cascade 순서)
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(dir, entry.name)
  return entry.isDirectory() ? walk(file) : [file]
})

test('src/app/styles.ts 외에는 .css를 import하지 않는다', () => {
  const offenders = walk('src').filter((file) => /\.(ts|tsx|js|jsx|mjs)$/.test(file))
    .filter((file) => file.split(path.sep).join('/') !== 'src/app/styles.ts')
    .flatMap((file) => fs.readFileSync(file, 'utf8').split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /(?:^\s*import\b[^'"]*|\bimport\s*\(\s*)['"][^'"]+\.css(?:\?[^'"]*)?['"]/.test(line))
      .map(({ index }) => `${file}:${index + 1}`))
  assert.deepEqual(offenders, [])
})

// CSS 파일이 다른 로컬 CSS를 @import하면 styles.ts 순서와 실제 번들 순서가 어긋난다. 외부 URL(폰트 등)만 허용
test('CSS 파일 안에서 로컬 CSS를 @import하지 않는다', () => {
  const offenders = walk('src').filter((file) => file.endsWith('.css'))
    .flatMap((file) => fs.readFileSync(file, 'utf8').split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /@import\b/.test(line) && !/@import\s*(?:url\(\s*)?['"]?https?:\/\//.test(line))
      .map(({ index }) => `${file}:${index + 1}`))
  assert.deepEqual(offenders, [])
})

// styles.ts는 토큰·전역(shared) → 공용 컴포넌트(components) → 레이아웃(layouts) → 기능(features) → 데모(demo) 순서로 둔다
test('styles.ts의 CSS import는 shared → components → layouts → features → demo 순서다', () => {
  const rank = { shared: 0, components: 1, layouts: 2, features: 3, demo: 4 }
  const folders = fs.readFileSync('src/app/styles.ts', 'utf8').split('\n')
    .map((line) => line.match(/^import '\.\.\/([^/]+)\/.+\.css'/)?.[1]).filter(Boolean)
  assert.ok(folders.every((folder) => folder in rank), `알 수 없는 폴더: ${folders.join(', ')}`)
  assert.deepEqual(folders, [...folders].sort((a, b) => rank[a] - rank[b]))
})
