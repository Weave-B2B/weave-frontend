import type { ChangeRequest, Project, ProjectDoc } from '../shared/types/domain'
import { demoRequests } from './requestDemoData'

export const initialProjects = (): Project[] => {
  const docs: ProjectDoc[] = [
    { id: 'd1', title: '모노마켓 기능명세서', type: '기능명세', version: 'V1.2', role: '기준 적용', registered: '10.24' },
    { id: 'd2', title: '모노마켓 구축 SOW', type: '과업범위', version: 'V1.1', role: '검토 중', registered: '09.15' },
    { id: 'd3', title: '모노마켓 견적서', type: '견적서', version: 'V1.0', role: '참고', registered: '09.01' },
    { id: 'd4', title: '고객 검수 회신.eml', type: '승인 증빙', version: '-', role: '참고', registered: '8.31' },
  ]
  const base = { role: 'SI 업체', manager: '김민준', amount: 0, impactMd: '+24MD', status: '진행 중' as const, baselineNo: 4, docs, requests: [] as ChangeRequest[] }
  return [
    { ...base, id: 'p1', name: '모노마켓 커머스 플랫폼 구축', client: '모노마켓', start: '2026-09-10', end: '2026-12-28', delay: '+78D지연 예상', impactAmount: '+000,000,000', mine: true, requests: demoRequests.monomarket() },
    { ...base, id: 'p2', name: '달빛구독 프로젝트', client: '달빛구독', start: '2026-09-01', end: '2026-11-27', impactAmount: '+000,000,000', mine: true, requests: demoRequests.dalbit() },
    { ...base, id: 'p3', name: '루트픽 구축', client: '루비콘', start: '2026-09-01', end: '2026-11-27', delay: '+78D지연 예상', impactAmount: '+000,000,000', mine: false },
    { ...base, id: 'p4', name: '오브리빙 구축', client: '오브젝트', start: '2026-09-01', end: '2026-11-27', impactAmount: '-000,000,000', mine: false },
    { ...base, id: 'p5', name: '산타리아 구축', client: '산타바바라', start: '2026-09-01', end: '2026-11-27', delay: '+78D지연 예상', impactAmount: '-000,000,000', mine: false },
  ]
}
