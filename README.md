# weave-frontend

Weave 프론트엔드 저장소. React 19·TypeScript·Vite로 프로젝트와 계약 문서를 관리하고, 변경 요청을 접수해 AI 분석 결과를 검토한 뒤 공수 산정·합의·정산까지 처리하는 화면을 제공한다.

[프로젝트 소개](https://github.com/Weave-B2B) · [서비스](https://zipercent.cloud) · [Backend MSA](https://github.com/Weave-B2B/weave-msa) · [AI Agent](https://github.com/Weave-B2B/weave-ai-agent) · [Infra](https://github.com/Weave-B2B/weave-infra) · [문서 안내](#문서-찾기)

## 주요 화면

Weave QA 프로젝트의 영문 상세페이지 추가와 엑셀 다운로드 요청을 예시로, 계약 기준선 검토부터 견적 산정과 예산 확인까지의 흐름을 보여 준다.

| 01. 업무 현황 | 02. 프로젝트 개요 |
|:---:|:---:|
| [![업무 현황에서 확인이 필요한 프로젝트와 처리할 요청을 조회하는 화면](docs/images/home.png)](docs/images/home.png) | [![프로젝트 진행 상태와 요청별 처리할 일](docs/images/overview.png)](docs/images/overview.png) |

| 03. 계약 문서·기준선 | 04. 이메일 자동 접수와 요청 분석 |
|:---:|:---:|
| [![현재 적용 중인 기준선과 판단에 사용하는 계약 문서](docs/images/documents-preview.png)](docs/images/documents.png) | [![자동 접수한 메일의 개인정보 마스킹과 AI 검토 단계별 결과](docs/images/email-request.png)](docs/images/email-request.png) |

| 05. AI 분석 결과 검토 | 06. 공수·비용 산정 |
|:---:|:---:|
| [![요청 항목별 범위 판단과 AI 작업 진행 상황, 어시스턴트의 추천 질문](docs/images/ai-workspace.png)](docs/images/ai-workspace.png) | [![직군별 추가 공수와 예상 금액 산정 내역](docs/images/impact-preview.png)](docs/images/impact.png) |

| 07. 견적 상세 | 08. 변경 요청별 예산 영향 |
|:---:|:---:|
| [![추가 작업별 공수와 견적 금액 요약](docs/images/estimate.png)](docs/images/estimate.png) | [![요청별 협의 금액과 예산 반영 상태](docs/images/budget.png)](docs/images/budget.png) |

## 레포 구조

| 위치 | 역할 |
|---|---|
| [`index.html`](index.html), [`src/main.tsx`](src/main.tsx) | HTML에 React 앱을 연결하고 전역 스타일을 불러온다. |
| [`src/`](src/) | 앱과 화면별 기능, 공통 코드가 있는 소스 디렉터리다. |
| [`src/app/`](src/app/) | 로그인 상태, 회사·프로젝트 선택, 화면 전환과 오류 처리를 관리한다. |
| [`src/layouts/`](src/layouts/) | 사이드바와 본문, 프로젝트 헤더와 탭 등 화면의 공통 틀을 구성한다. |
| [`src/features/`](src/features/) | 업무별 화면, 상태 처리 로직과 API 호출을 모아 둔다. |
| [`src/components/`](src/components/) | 사이드바, 모달, 입력 필드, 배지 등 여러 화면에서 쓰는 컴포넌트를 관리한다. |
| [`src/shared/`](src/shared/) | 공통 API 클라이언트, 타입, 화면 이동 도구, UI, 스타일과 폰트를 관리한다. |
| [`src/demo/`](src/demo/) | 로그인 전 화면 미리보기와 사용자 테스트용 예시 데이터를 관리한다. |
| [`src/vite-env.d.ts`](src/vite-env.d.ts) | Google 로그인과 사용 분석에 쓰는 환경 변수의 타입을 선언한다. |
| [`public/`](public/) | 로고, 파비콘, 영향 산정용 엑셀 양식 등 정적 파일을 둔다. |
| [`tests/`](tests/) | 자동 테스트와 화면 비교용 데이터를 둔다. |
| [`scripts/`](scripts/) | 로컬 테스트 데이터 생성, 화면 비교, 요청 분석·메일·견적 흐름의 E2E 검증 스크립트를 둔다. |
| [`docs/`](docs/) | 화면 구조, 백엔드 연동, 기능별 설계·검증 기록과 [화면 캡처](docs/images/)를 둔다. |
| [`.github/`](.github/) | [`workflows/`](.github/workflows/)에서 테스트·빌드·배포와 PR 대상 브랜치 검사를 설정한다. |
| [`package.json`](package.json), [`package-lock.json`](package-lock.json) | npm 실행 명령과 의존성을 정의하고 설치 버전을 고정한다. |
| [`tsconfig.json`](tsconfig.json), [`vite.config.ts`](vite.config.ts) | TypeScript 컴파일 옵션과 Vite 서버·프록시를 설정한다. |
| [`.env.example`](.env.example), [`.env.msa.example`](.env.msa.example) | 단일 백엔드 연결과 서비스별 직접 연결에 필요한 환경 변수 예시다. |
| [`.gitignore`](.gitignore) | 로컬 환경 파일, 설치한 패키지와 빌드 결과 등을 Git 추적에서 제외한다. |
| [`AGENTS.md`](AGENTS.md) | 개발 에이전트의 작업 범위와 변경 유형별 검증 절차를 안내한다. |

## 기능별 코드 위치

화면을 수정할 때는 [`src/app/App.tsx`](src/app/App.tsx)에서 해당 화면이 어떤 컴포넌트를 렌더링하는지 먼저 확인한다. 같은 업무에 기존 화면과 `zr-`로 시작하는 화면이 함께 있는 경우가 있다.

| 업무 | 주요 기능 | [`src/features/`](src/features/) 하위 폴더 |
|---|---|---|
| 계정·회사 | 로그인, 회원가입, 초대 수락, 회사 전환과 설정 | [`auth/`](src/features/auth/), [`settings/`](src/features/settings/) |
| 홈·프로젝트 | 현황 확인, 프로젝트 생성·조회, 검색 | [`zr-home/`](src/features/zr-home/), [`projects/`](src/features/projects/), [`zr-projects/`](src/features/zr-projects/), [`zr-search/`](src/features/zr-search/) |
| 계약 문서 | 원본 문서 등록, 기준선 선택과 이력 확인 | [`documents/`](src/features/documents/) |
| 변경 요청 | 요청 접수, 원문과 분석 항목 검토 | [`requests/`](src/features/requests/), [`zr-request-analysis/`](src/features/zr-request-analysis/) |
| AI 분석 | 실행 상태 확인, 계약 근거와 범위 판단 검토, 영향·공수 산정 | [`ai-workspace/`](src/features/ai-workspace/), [`zr-ai-runs/`](src/features/zr-ai-runs/) |
| 정보 보호 | AI 전송 전 보호 처리 기록과 원문·마스킹 결과 비교 | [`protection/`](src/features/protection/) |
| 제안 기회 | 서버 연동 준비 중 안내와 제안 기회 목록의 표 구조 표시 | [`zr-opportunities/`](src/features/zr-opportunities/) |
| 합의·정산 | 합의 내역과 청구 현황 확인 | [`agreements/`](src/features/agreements/), [`zr-agreements/`](src/features/zr-agreements/), [`billing/`](src/features/billing/), [`zr-billing/`](src/features/zr-billing/) |

## 화면 전환과 상태 관리

[`src/app/routes.ts`](src/app/routes.ts)가 주소의 `#` 뒤에서 화면 이름과 조회 조건을 읽는다. [`App.tsx`](src/app/App.tsx)는 로그인 세션을 복원하고 선택한 회사·프로젝트와 주소를 바탕으로 화면을 결정한다.

예를 들어 `#/ai-analysis?project=<프로젝트 ID>&request=<변경 요청 ID>`는 특정 프로젝트의 변경 요청을 분석하는 화면이다. 두 ID가 있어야 분석 대상을 정할 수 있다.

AI 작업이 진행되는 동안 [`src/features/ai-workspace/ai-task/orchestrationPolling.ts`](src/features/ai-workspace/ai-task/orchestrationPolling.ts)가 실행 상태와 진행 이벤트를 주기적으로 조회한다. 화면에 표시되는 단계와 지연 상태는 같은 폴더의 [`orchestrationSteps.ts`](src/features/ai-workspace/ai-task/orchestrationSteps.ts)와 [`orchestrationTransitions.ts`](src/features/ai-workspace/ai-task/orchestrationTransitions.ts)에서 처리한다.

## 백엔드 연동

기능별 API는 `/api/v1/...` 상대 경로를 사용한다. 공통 클라이언트인 [`src/shared/api/client.ts`](src/shared/api/client.ts)가 인증 토큰과 회사 정보를 요청 헤더에 넣고, 서버 오류와 시간 초과를 처리한다. 로그인 상태에서 401 응답을 받으면 토큰 재발급을 시도하고 성공 시 요청을 한 번 다시 보낸다. 로그인·토큰 재발급 등 인증 요청은 재시도에서 제외한다.

### 로컬 프록시

Vite 개발 서버와 미리보기 서버는 [`vite.config.ts`](vite.config.ts)에 따라 `/api` 요청을 전달한다. 백엔드 실행 방식에 맞춰 다음 중 하나를 사용한다.

| 백엔드 실행 방식 | 프론트엔드 설정 |
|---|---|
| [weave-infra의 MSA Compose](https://github.com/Weave-B2B/weave-infra/blob/dev/compose.local-msa.yaml) | 기본 주소 `http://127.0.0.1:8080`을 그대로 쓴다. nginx가 서비스별로 요청을 나눈다. |
| 모놀리스 | 같은 기본 주소로 Spring 서버에 연결한다. MSA Compose와 기본 포트가 겹치므로 하나만 실행한다. |
| MSA 네 서비스를 개별 실행 | [`.env.msa.example`](.env.msa.example)을 참고해 서비스 주소 네 개를 모두 `.env.local`에 설정한다. Vite가 경로별로 요청을 나눈다. |

단일 주소를 바꾸려면 `.env.local`에 `WEAVE_BACKEND_URL`을 설정한다. 개별 서비스 주소를 모두 지정하면 이 설정보다 우선한다.

| 개별 서비스 변수 | 예시 포트 | 담당 요청 |
|---|---|---|
| `WEAVE_IDENTITY_URL` | 18094 | 인증, 사용자, 회사, 역할, 프로젝트 구성원 |
| `WEAVE_PROJECT_URL` | 18093 | 프로젝트와 문서 |
| `WEAVE_CHANGE_URL` | 18095 | 변경 요청, 검토 버전, 요청 항목과 나머지 API |
| `WEAVE_BILLING_URL` | 18092 | 청구 |

## 로컬 실행

CI와 같은 Node.js 24와 npm을 준비한다. 저장소 루트에서 실행한다. 실행 명령은 [`package.json`](package.json)에 정의돼 있다.

```bash
npm ci
npm run dev
```

브라우저에서 <http://127.0.0.1:5173>을 연다.

- 화면만 확인할 때는 로그인 전 왼쪽 아래의 **화면 목록**에서 예시 데이터가 있는 화면을 연다.
- 데이터 저장과 조회를 확인할 때는 백엔드를 실행하고 회원가입·로그인한다. 프로젝트를 만든 뒤 새로고침해 목록에 남아 있는지 확인한다.

기본 프록시 주소를 쓰면 별도 환경 파일이 필요 없다. 설정을 바꿀 때는 [`.env.example`](.env.example)을 참고한다. 기존 `.env.local`을 유지하고 필요한 항목만 수정한 뒤 Vite를 다시 시작한다.

| 선택 설정 | 용도 |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Google 로그인에 사용한다. 백엔드의 `GOOGLE_CLIENT_ID`와 같은 웹 클라이언트 ID를 넣는다. |
| `VITE_AMPLITUDE_API_KEY`, `VITE_AMPLITUDE_ENABLED` | 사용 분석 키와 기본 활성화 여부를 설정한다. 키가 없으면 이벤트를 전송하지 않는다. |

`VITE_`로 시작하는 값은 브라우저에 전달된다. 서버 비밀번호나 비밀키를 넣지 않는다.

## 개발 및 검증 명령

| 명령 | 동작 |
|---|---|
| `npm run dev` | Vite 개발 서버를 시작한다. |
| `npm test` | Node.js 테스트 러너로 [`tests/*.test.mjs`](tests/)를 실행한다. |
| `npm run build` | TypeScript 검사 후 Vite로 빌드해 `dist/`에 저장한다. |
| `npm run preview` | 빌드 결과를 로컬에서 확인한다. 개발 서버와 같은 포트를 사용한다. |
| [`npm run dev:seed`](scripts/seed-local.mjs) | 로컬 Docker의 `weave-postgres` 컨테이너에 있는 `weave` DB에 테스트 회사·PM·프로젝트를 생성한다. |

공용 UI 변경 전후를 비교하려면 Chrome과 개발 서버가 필요하다. 변경 전과 후에 각각 화면을 저장한 뒤 두 디렉터리의 스크린샷과 요소별 스타일을 비교한다.

```bash
# 변경 전
npm run ui:snapshot -- capture http://127.0.0.1:5173 /tmp/weave-ui-before

# 변경 후
npm run ui:snapshot -- capture http://127.0.0.1:5173 /tmp/weave-ui-after
npm run ui:snapshot -- compare /tmp/weave-ui-before /tmp/weave-ui-after
```

## 빌드 및 배포

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml)은 `dev`와 `main(prod)` 대상 PR 및 해당 브랜치 push에서 시크릿 검사와 테스트·빌드를 실행한다. [`docs/`](docs/) 아래 파일이나 Markdown 파일만 변경하면 이 워크플로는 실행하지 않는다.

`dev` push 또는 `dev`에서 수동 실행 시 검사에 통과하고 배포 변수가 설정돼 있으면 `dist/`를 S3에 올리고 CloudFront 캐시를 무효화한다. PR과 `main(prod)`에서는 검사와 빌드까지만 진행한다. 배포 환경의 API 경로는 CloudFront와 ALB에서 처리한다.

## 자주 겪는 문제

| 증상 | 확인할 내용 |
|---|---|
| 5173 포트가 사용 중이라는 오류가 난다. | 개발 서버와 미리보기 서버 모두 포트가 고정돼 있다. 실행 중인 서버가 어느 저장소에서 시작됐는지 확인한다. |
| MSA 프록시 설정 오류로 Vite가 시작되지 않는다. | 개별 서비스 주소 네 개가 모두 있는지 확인한다. 단일 주소로 연결할 때는 네 변수를 모두 비워 둔다. |
| 화면은 열리지만 로그인이나 조회가 실패한다. | 브라우저 개발자 도구의 네트워크 탭에서 `/api` 응답을 확인한다. 연결 오류나 HTML 응답이면 백엔드 실행 상태와 프록시 주소를 확인한다. |

## 문서 찾기

| 파일 | 내용 |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | 폴더 역할과 컴포넌트 구성 규칙 |
| [`docs/backend-integration.md`](docs/backend-integration.md) | 로그인 이후 API 연동과 검증 기록 |
| [`docs/baseline-ai-recommend.md`](docs/baseline-ai-recommend.md) | 계약 기준선 AI 추천 |
| [`docs/document-auto-register.md`](docs/document-auto-register.md) | 문서 자동 등록 흐름과 화면 시안 초안 |
| [`docs/impact-estimate-07-coverage.md`](docs/impact-estimate-07-coverage.md) | 영향·견적 화면의 구현·검증 범위 |
| [`docs/analytics/amplitude-events.md`](docs/analytics/amplitude-events.md) | Amplitude 이벤트 정의 |
| [`docs/ut56.md`](docs/ut56.md) | 사용자 테스트용 데모 |
