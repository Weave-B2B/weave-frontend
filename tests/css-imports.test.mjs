import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// CSS는 src/app/styles.ts에서만 import한다 (그 파일의 순서가 cascade 순서). CSS 파일 안의 @import는 검사하지 않는다
test('src/app/styles.ts 외에는 .css를 import하지 않는다', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(file) : /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [file] : []
  })
  const offenders = walk('src')
    .filter((file) => file.split(path.sep).join('/') !== 'src/app/styles.ts')
    .flatMap((file) => fs.readFileSync(file, 'utf8').split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /(?:^\s*import\b[^'"]*|\bimport\s*\(\s*)['"][^'"]+\.css(?:\?[^'"]*)?['"]/.test(line))
      .map(({ index }) => `${file}:${index + 1}`))
  assert.deepEqual(offenders, [])
})
