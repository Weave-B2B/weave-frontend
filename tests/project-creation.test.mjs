import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const server = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const originalFetch = globalThis.fetch
after(async () => { globalThis.fetch = originalFetch; await server.close() })
test('project creation sends the selected contract and optional description to the existing API', async () => {
 const { createProject } = await server.ssrLoadModule('/src/features/projects/api/projects.ts')
 let calls = 0
 globalThis.fetch = async (path, init) => {
  calls++; assert.equal(path, '/api/v1/projects'); assert.equal(init.method, 'POST')
  const body = JSON.parse(init.body)
  assert.equal(body.contractType, 'TIME_AND_MATERIAL')
  assert.equal(body.projectDescription, '프로젝트 목적과 범위')
  return new Response(JSON.stringify({ projectId: 'server-issued-id', projectStatus: 'PREPARING' }), { status: 201 })
 }
 const result = await createProject({ projectName: '프로젝트', customerName: '고객사', contractType: 'TIME_AND_MATERIAL', projectDescription: '  프로젝트 목적과 범위  ' })
 assert.equal(calls, 1); assert.equal(result.projectId, 'server-issued-id')
})
test('processing view announces a pending save without fabricating a percent or completed result', async () => {
 const { ProjectCreationProcessing } = await server.ssrLoadModule('/src/features/projects/ProjectCreationFlow.tsx')
 const html = renderToStaticMarkup(React.createElement(ProjectCreationProcessing, { name: '검증 프로젝트' }))
 assert.match(html, /aria-busy="true"/); assert.match(html, /처리 중/)
 assert.doesNotMatch(html, /role="progressbar"/); assert.doesNotMatch(html, /생성 완료/)
})
