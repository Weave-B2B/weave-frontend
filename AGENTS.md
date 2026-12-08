# 저장소 작업 지침

- 작업 전 현재 브랜치·HEAD·기존 변경과 저장소의 템플릿·규칙을 확인하고 다른 작업의 소스·프로세스·데이터를 보존한다.
- [공통 개발·검증 절차](../weave-infra/docs/agent-development-loop.md)에 따라 **관련 테스트 → 작업 코드 반영 → 기동 확인·E2E → 결함 수정·재검증**을 진행한다. 로컬 Vite의 실행 소스가 실제 작업 경로인지 확인하고 신규 가상 데이터로 관련 UI/API·상태 전이를 검증한다.
- FE 소스만 바뀌면 AI·MSA 이미지를 불필요하게 교체하지 않는다. API/worker 변경도 검증할 때는 동일 작업 소스가 반영된 환경을 사용한다.
- AI·MSA 미커밋 코드까지 반영해야 한다면 인프라의 `bash scripts/msa-local.sh dev`에 해당 소스 경로와 필요시 `--root PATH`를 명시하고 먼저 `--dry-run`으로 확인한다. `--frontend-repo PATH`는 소스 식별만 하며 Vite 실행 경로를 바꾸지 않는다. FE만 수정했으면 기존 로컬 Vite에서 검증한다. `update`/`update --no-pull`은 깨끗한 checkout 전용이므로 임시 커밋·stash/reset으로 우회하지 않는다. 안전한 실행 경로가 없으면 E2E 미실행 범위를 보고한다.
- sibling 문서가 없으면 실제 인프라 checkout과 검증 환경을 먼저 확인한다. 문서만 바뀌면 서식·링크만 확인하고 서버를 교체하지 않는다. 별도 요청 없이 커밋·push·PR·병합·운영 배포는 하지 않는다.
