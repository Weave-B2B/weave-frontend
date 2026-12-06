# 프런트엔드 구조

## 폴더

| 폴더 | 내용 |
| --- | --- |
| `src/app` | `App.tsx`(상태·화면 분기), `routes.ts`(해시 라우트 해석), `providers/Providers.tsx`(Nav > Sidebar > AiActivity 컨텍스트) |
| `src/layouts` | `AppLayout`(사이드바 + 본문), `ProjectLayout`(GNB·LNB·헤더·탭) |
| `src/components` | 공용 UI: Sidebar, Modal, Badge, Field, MoreMenu, Slot. 폴더마다 `Xxx.tsx`, CSS, `index.ts` |
| `src/features/<이름>` | 도메인별 화면과 API: auth, projects, requests, documents, ai-workspace, agreements, billing, settings. API는 `api/`, 공개 API는 `index.ts` |
| `src/shared` | `api/client.ts`(공통 fetch), `navigation`(Screen·NavContext), `types/domain.ts`, `lib/format.ts`, `assets/icons`, `styles/design.css` |
| `src/demo` | 로그인 전 "화면 목록" 전용: `ScreenCatalog`, 데모 데이터, 이전 AI 분석 화면(`legacyAi`) |

## 의존 방향

- `app`는 다른 모든 폴더를 쓸 수 있다. feature는 `index.ts`를 통해서만 import한다.
- `features/*`는 `app`을 import하지 않는다.
- `components`·`shared`는 `features`·`app`·`layouts`를 import하지 않는다.
- feature 간 참조, layouts↔features 참조는 **파일 경로로 직접** import한다. `index.ts`를 거치면 그 feature의 모듈과 CSS가 먼저 로드되어 CSS 번들 순서가 바뀌기 때문이다. feature 간 순환 정리는 후속 작업으로 남아 있다.
- 순환 의존 확인: `npx madge --circular --extensions ts,tsx src`

## CSS 순서

CSS 번들 순서는 import 순서로 정해진다. 파일을 옮길 때 import 문 순서를 바꾸지 않는다. `features/*/index.ts`의 re-export 순서는 `App.tsx`의 import 순서에 맞춰 두었다.

## 새 화면 추가

1. `shared/navigation`의 `Screen` 유니온에 이름을 추가한다.
2. 화면 목록에 보일 화면이면 `demo/ScreenCatalog.tsx`의 `screens`에 넣는다. 목록 밖 화면은 `app/routes.ts`의 `allScreens` 뒤쪽 배열에 넣는다.
3. 화면 컴포넌트는 해당 feature에 만들고 `index.ts`에서 export한 뒤, `App.tsx`의 화면 분기에 추가한다.

## 새 API 추가

1. `features/<이름>/api/<파일>.ts`에 함수를 만든다. 호출은 반드시 `shared/api/client.ts`의 `api()`(또는 `apiDownload`·`allPages`)를 거친다.
2. 다른 서비스로 가는 경로라면 `vite.config.ts`의 MSA 프록시 규칙에 맞는지 확인한다.
3. 요청 규격 테스트는 `tests/*.test.mjs`에서 `ssrLoadModule('/src/features/...')`로 불러온다.

## 로컬 실행 주의

- 로컬 백엔드 CORS가 `http://localhost:5173`만 허용하므로, 다른 포트나 `127.0.0.1`에서는 로그인 세션 복구(`POST /api/v1/auth/refresh`)가 403으로 실패한다. Google 로그인도 `http://localhost:5173` origin에서만 동작한다(터미널에 뜨는 `127.0.0.1` 주소 대신 `localhost`로 접속).
