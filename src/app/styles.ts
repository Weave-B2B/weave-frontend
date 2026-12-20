/* 전역 CSS 진입점 — CSS는 이 파일에서만 import한다. 아래 순서가 곧 cascade 순서다.
 * 토큰 → 전역 → 공용 컴포넌트 → 기능 순서로 둔다. 새 CSS는 해당 구역의 끝에 넣는다. */
// 토큰·전역
import '../shared/styles/tokens.css'
import '../shared/styles/design.css'
// 공용 컴포넌트
import '../components/Sidebar/app-sidebar.css'
// 기능
import '../features/projects/project-timeline.css'
import '../features/settings/company-verification.css'
import '../features/documents/baseline-docs.css'
import '../features/requests/request-attachments.css'
import '../features/projects/project-edit.css'
import '../features/projects/project-creation.css'
import '../features/projects/project-detail.css'
import '../features/requests/mail-masking.css'
import '../features/protection/protection.css'
import '../features/projects/project-overview.css'
import '../features/projects/project-list.css'
import '../features/ai-workspace/live-request.css'
import '../features/ai-workspace/final-impact-estimate.css'
import '../features/ai-workspace/ai-task/ai-task-judgment.css'
import '../features/ai-workspace/ai-task/ai-task-steps.css'
import '../features/ai-workspace/ai-task/ai-task-workspace.css'
import '../features/ai-workspace/ai-task/ai-task-orchestration.css'
import '../features/ai-workspace/ai-task/ai-task-subviews.css'
import '../features/ai-workspace/ai-task/ai-task-overlays.css'
import '../features/ai-workspace/ai-task/ai-task-workspace-overrides.css'
import '../features/ai-workspace/ai-task/workspace-question-card.css'
import '../features/ai-workspace/ai-task/run-diagnostics.css'
import '../features/ai-workspace/reply-mail/reply-mail.css'
import '../features/billing/rate-card.css'
import '../features/settings/integration.css'
import '../features/auth/components/account-departure.css'

import '../features/projects/project-work.css'

import '../features/projects/project-members.css'
// UT(56) 데모 — 토큰·공통 틀 뒤에 화면 전용 스타일
import '../demo/ut56/zr-tokens.css'
import '../demo/ut56/ut56.css'
import '../demo/ut56/projects/ut-projects.css'
import '../demo/ut56/requests/ut-requests.css'
import '../demo/ut56/opportunities/ut-opportunities.css'
