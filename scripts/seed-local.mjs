import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
const macDocker = '/Applications/Docker.app/Contents/Resources/bin/docker'
const docker = existsSync(macDocker) ? macDocker : 'docker'
// Fixed local container/database; never accepts a production database URL.
execFileSync(docker, ['exec', '-i', 'weave-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'weave', '-d', 'weave'], {
  input: readFileSync(new URL('./seed-local.sql', import.meta.url)), stdio: ['pipe', 'inherit', 'inherit'],
})
console.log('로컬 테스트 회사·PM·프로젝트 생성 완료. 회사 ID: 10000000-0000-4000-8000-000000000001 / 구성원 ID: 10000000-0000-4000-8000-000000000002')
