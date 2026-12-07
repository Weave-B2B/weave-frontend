import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
const server=await createServer({optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const {projectSchedule,dateDay}=await server.ssrLoadModule('/src/features/projects/projectSchedule.ts')
test('schedule is based on Korean calendar dates and clamps elapsed time',()=>{
 assert.deepEqual(projectSchedule('2026-11-01','2026-12-31','2026-12-01'),{remaining:30,elapsedPercent:50})
 assert.deepEqual(projectSchedule('2026-12-10','2026-12-20','2026-12-01'),{remaining:19,elapsedPercent:0})
 assert.deepEqual(projectSchedule('2026-11-01','2026-11-11','2026-12-01'),{remaining:-20,elapsedPercent:100})
})
test('unknown or inverted periods never render fake progress',()=>{
 assert.equal(projectSchedule(null,'2026-12-31','2026-12-01').elapsedPercent,null)
 assert.equal(projectSchedule('2026-12-31','2026-12-01','2026-12-10').elapsedPercent,null)
 assert.equal(dateDay('2026-02-30'),null)
 assert.equal(projectSchedule('2026-12-01','2026-12-01','2026-12-01').elapsedPercent,100)
})
