# 프런트엔드 구조

## 폴더

| 폴더 | 내용 |
| --- | --- |
| `src/app` | `App.tsx`(상태·화면 분기), `routes.ts`(해시 라우트 해석), `providers/Providers.tsx`(Nav > Sidebar > AiActivity 컨텍스트), `styles.ts`(전역 CSS 진입점) |
| `src/layouts` | `AppLayout`(사이드바 + 본문), `ProjectLayout`(GNB·LNB·헤더·탭) |
| `src/components` | 공용 UI: Sidebar, Modal, Badge, Field, MoreMenu, Slot. 폴더마다 `Xxx.tsx`, CSS, `index.ts` |
| `src/features/<이름>` | 도메인별 화면과 API: auth, projects, requests, documents, ai-workspace, agreements, billing, settings. API는 `api/`, 공개 API는 `index.ts` |
| `src/shared` | `api/client.ts`(공통 fetch), `navigation`(Screen·NavContext), `types/domain.ts`, `lib/format.ts`, `assets/icons`, `styles/design.css`, `styles/tokens.css`(공통 색 토큰) |
| `src/demo` | 로그인 전 "화면 목록" 전용: `ScreenCatalog`, 데모 데이터, 이전 AI 분석 화면(`legacyAi`) |

## 의존 방향

- `app`는 다른 모든 폴더를 쓸 수 있다. feature는 `index.ts`를 통해서만 import한다.
- `features/*`는 `app`을 import하지 않는다.
- `components`·`shared`는 `features`·`app`·`layouts`를 import하지 않는다.
- feature 간 참조, layouts↔features 참조는 **파일 경로로 직접** import한다. `index.ts`를 거치면 그 feature 전체가 함께 로드되어 순환 의존이 생기기 쉽기 때문이다.
- 파일 단위 순환 의존은 0개다. 새 순환을 만들지 않는다. 확인: `npx madge --circular --extensions ts,tsx src`

## CSS 순서

- CSS 파일은 컴포넌트 옆에 두되, import는 `src/app/styles.ts`에서만 한다(`tests/css-imports.test.mjs`가 검사). `main.tsx`가 `App`보다 먼저 불러온다.
- `styles.ts`의 import 순서가 곧 cascade 순서다. 토큰·전역(`shared`) → 공용 컴포넌트(`components`) → 레이아웃(`layouts`) → 기능(`features`) 순서로 두고, 새 CSS는 해당 구역의 끝에 넣는다(같은 테스트가 검사).
- CSS 파일 안에서 다른 로컬 CSS를 `@import`하지 않는다. 숨은 순서가 생기기 때문이다(외부 URL만 허용, 같은 테스트가 검사).
- 그래서 JS import 순서나 `index.ts` re-export 순서를 바꿔도 CSS 순서는 바뀌지 않는다.
- 색 값은 `src/shared/styles/tokens.css`의 공통 토큰(`--wv-*`)에 둔다. 기능별 변수(`--ait-`·`--bd-`·`--pd-`·`--sb-`·`--impact-`)는 같은 값을 다시 적지 않고 토큰을 가리킨다(`tests/css-tokens.test.mjs`가 검사). `--wv-color-*`는 TSX 인라인 스타일이 기본값과 함께 쓰는 이름이라 CSS에서 정의하지 않는다.
- 글꼴은 `var(--wv-font-sans)`만 쓴다(같은 테스트가 검사, Google 버튼만 예외). CDN이 주는 글꼴은 `Pretendard Variable`뿐이라 `Pretendard`만 적으면 설치하지 않은 PC에서 시스템 글꼴로 보인다. 여러 화면에 놓이는 부품(GNB·안내 배너·태그 등)은 부모에게 물려받지 않도록 글꼴과 `letter-spacing`을 직접 정한다.
- 화면 모양이 바뀌면 안 되는 CSS·컴포넌트 정리는 `npm run ui:snapshot -- capture <dev 서버 주소> <폴더>`로 전후를 찍고 `npm run ui:snapshot -- compare <전> <후>`로 비교한다. 로그인 전 화면과 화면 목록, fixture의 스크린샷과 요소별 스타일을 비교한다(PC의 Chrome 사용, 로그인 후 화면은 포함하지 않음).
- 나중에 화면을 lazy load(코드 분할)하게 되면 CSS가 청크별로 나뉘므로 이 방식을 다시 검토해야 한다.

## 새 화면 추가

1. `shared/navigation`의 `Screen` 유니온에 이름을 추가한다.
2. 화면 목록에 보일 화면이면 `demo/ScreenCatalog.tsx`의 `screens`에 넣는다. 목록 밖 화면은 `app/routes.ts`의 `allScreens` 뒤쪽 배열에 넣는다.
3. 화면 컴포넌트는 해당 feature에 만들고 `index.ts`에서 export한 뒤, `App.tsx`의 화면 분기에 추가한다. CSS 파일이 있으면 `app/styles.ts`에 import를 추가한다.

## 새 API 추가

1. `features/<이름>/api/<파일>.ts`에 함수를 만든다. 호출은 반드시 `shared/api/client.ts`의 `api()`(또는 `apiDownload`·`allPages`)를 거친다.
2. 다른 서비스로 가는 경로라면 `vite.config.ts`의 MSA 프록시 규칙에 맞는지 확인한다.
3. 요청 규격 테스트는 `tests/*.test.mjs`에서 `ssrLoadModule('/src/features/...')`로 불러온다.

## 로컬 실행 주의

- 로컬 백엔드 CORS가 `http://localhost:5173`만 허용하므로, 다른 포트나 `127.0.0.1`에서는 로그인 세션 복구(`POST /api/v1/auth/refresh`)가 403으로 실패한다. Google 로그인도 `http://localhost:5173` origin에서만 동작한다(터미널에 뜨는 `127.0.0.1` 주소 대신 `localhost`로 접속).
