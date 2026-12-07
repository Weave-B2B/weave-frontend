import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// 공통 색 토큰은 src/shared/styles/tokens.css 한 곳에 둔다. 기능별 변수는 같은 값을 다시 적지 않고 토큰을 가리킨다
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(dir, entry.name)
  return entry.isDirectory() ? walk(file) : [file]
})
const TOKENS = 'src/shared/styles/tokens.css'
const tokenValues = new Map([...fs.readFileSync(TOKENS, 'utf8').matchAll(/(--wv-[\w-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)].map((m) => [m[2].toLowerCase(), m[1]]))
const cssFiles = () => walk('src').filter((file) => file.endsWith('.css') && file.split(path.sep).join('/') !== TOKENS)

test('CSS 변수 정의에 공통 토큰과 같은 색을 다시 적지 않는다', () => {
  const offenders = cssFiles().flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})(?=[\s;}])/g)]
    .filter((m) => tokenValues.has(m[2].toLowerCase()))
    .map((m) => `${file}: ${m[1]} ${m[2]} → var(${tokenValues.get(m[2].toLowerCase())})`))
  assert.deepEqual(offenders, [])
})

// TSX 인라인 스타일이 var(--wv-color-*, 기본값)으로 쓰고 있어, CSS에서 정의하면 기본값이 무시되어 화면이 바뀐다
test('--wv-color-* 변수는 CSS에서 정의하지 않는다', () => {
  const offenders = [TOKENS, ...cssFiles()].flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/(--wv-color-[\w-]+)\s*:/g)].map((m) => `${file}: ${m[1]}`))
  assert.deepEqual(offenders, [])
})
