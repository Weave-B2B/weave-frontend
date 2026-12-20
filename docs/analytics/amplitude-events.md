# 사용 분석(Amplitude) 이벤트 설계

Ziper 웹 앱(실서비스 `#/home` 등과 UT 데모 `#/ut/…`)의 사용 흐름을 Amplitude 프로젝트 **Ziper-dev** 하나로 모은다. 운영·개발 프로젝트를 나누지 않는다. 연결은 Amplitude 브라우저 SDK(`@amplitude/analytics-browser`)로 하며 Amplitude 화면에서 별도 소스를 추가하지 않는다.

코드: [`src/shared/lib/analytics.ts`](../../src/shared/lib/analytics.ts) · 테스트: [`tests/analytics.test.mjs`](../../tests/analytics.test.mjs)

## 1. 켜짐·꺼짐

| 조건 | 결과 |
|---|---|
| 빌드에 `VITE_AMPLITUDE_API_KEY`가 없다 | **아무 동작도 하지 않는다.** SDK를 내려받지 않고, 쿠키·저장소·네트워크를 쓰지 않는다. |
| 키는 있고 `VITE_AMPLITUDE_ENABLED`가 `true`가 아니다 (기본) | 꺼짐. 이 브라우저에서 `#/home?zrFlag=analytics:on`으로 켠 경우만 보낸다. |
| 키가 있고 `VITE_AMPLITUDE_ENABLED=true` | 모든 브라우저에서 켜짐. 단 `#/home?zrFlag=analytics:off`로 끈 브라우저는 보내지 않는다. |

- 스위치는 기존 화면 전환 스위치(`zrFlag`)와 같은 방식으로 이 브라우저의 localStorage에만 저장된다. `zrFlag=all:off`로 모두 되돌린다.
- SDK는 켜졌을 때만 별도 파일로 불러온다(약 82KB gzip). 꺼진 상태의 기본 번들 증가는 약 2KB다.
- 분석 호출은 모두 예외를 밖으로 내보내지 않는다. 키가 틀리거나 Amplitude에 닿지 않아도 로그인·설정·단가표 등록·내부/외부 연동 등 기존 기능은 그대로 동작한다.

## 2. 개인정보 원칙

- **보내지 않는 것**: 이메일, 이름, 전화번호, 비밀번호·토큰, 주소창 URL(해시의 프로젝트·요청 ID, 비밀번호 재설정 토큰 포함), 프로젝트·요청·회사 ID, 원문·파일명·금액, IP 주소.
- Amplitude `userId`를 설정하지 않는다. 사용자 구분은 SDK가 만든 익명 기기 ID와 세션 ID만 쓴다.
- 자동 수집(페이지뷰, 클릭, 폼, 파일 다운로드, 유입 경로, 네트워크, Web Vitals, 페이지 URL 보강)은 모두 끈다. 세션 시작·종료만 켠다.
- 원격 설정(remote config)을 받지 않는다. Amplitude 화면에서 자동 수집을 켜도 앱에 반영되지 않는다.
- 이중 방어: 앱의 `track()`과 SDK 보강 플러그인 둘 다 아래 **허용 속성**만 통과시키고, 값이 40자를 넘거나 `@ / ? = #`·공백·UUID 모양을 포함하면 버린다. 사용자 속성(user_properties)은 비운다.

## 3. 공통 속성

| 속성 | 값 | 설명 |
|---|---|---|
| `app_area` | `service` · `ut` | 이벤트가 난 주소. `#/ut/…`면 `ut`, 그 밖은 `service`. **UT 데모 이벤트는 이 값으로 분리해서 본다.** 모든 이벤트에 자동으로 붙는다. |

## 4. 이벤트

| 이벤트 | 언제 (성공했을 때만) | 속성 | 위치 |
|---|---|---|---|
| `screen_viewed` | 화면(해시 경로)이 바뀔 때 | `screen`: 화면 이름(예: `home`, `ai-task-judgment`, UT는 `home`·`projects`·`requests`·`opportunities`·`billing`) | `App.tsx`, `demo/ut56/UtApp.tsx` |
| `login_completed` | 로그인 API 성공 | `method`: `google` · `email` | `App.tsx` |
| `signup_completed` | 이메일 가입 완료 | `method`: `email` | `App.tsx` |
| `logout_completed` | 로그아웃 | 없음 | `App.tsx` |
| `request_viewed` | 요청을 열어 열람 처리(`PUT …/view`)가 성공 | `source`: `ai_task_judgment` | `App.tsx` |
| `analysis_started` | 서버가 AI 분석 시작을 받아들임 | `kind`: `scope`(범위 분석) · `impact`(영향 산정) · `orchestration`(자동 실행) · `orchestration_step`(단계 실행) · `reanalyze`(재분석) | `features/ai-workspace/api/workflow.ts` |
| `rate_card_registered` | 단가표 등록 확정 성공 | `scope`: `company`(회사) · `project_direct`(프로젝트 직접) · `project_document`(기준 문서에서) / `zero_rates_confirmed`: boolean / `replayed`: 같은 요청 재전송이면 true | `features/billing/api/*` |
| `project_created` | 프로젝트 생성 성공 | 없음 | `App.tsx` |

- 새로고침으로 로그인 상태를 복구한 경우는 `login_completed`가 아니다(세션 복구).
- Google 첫 로그인은 서버가 가입까지 처리하므로 `login_completed(method=google)`로만 남는다.
- 실패·거절(4xx, 409 중복 등)은 기록하지 않는다.

## 5. 보는 법 (첫 목표 지표 예시)

- 로그인 → 요청 열람 → 분석 시작 전환: `login_completed` → `request_viewed` → `analysis_started` 퍼널, `app_area = service` 필터.
- 단가표 준비율: `rate_card_registered` 고유 기기 수 / `login_completed` 고유 기기 수.
- UT 진행 확인: `screen_viewed`, `app_area = ut`.

해석 한계: 익명 기기 ID 기준이라 같은 사람이 다른 브라우저를 쓰면 다른 사용자로 센다. 실서비스와 로컬 개발이 같은 프로젝트로 모이므로 **로컬 `.env.local`에는 키를 넣지 않는 것을 권장**한다(넣었다면 `zrFlag=analytics:off`로 끈다).

## 6. 배포 설정 (CI)

빌드 단계에 두 값을 넘겨야 배포본에서 동작한다. `.github/workflows/ci-cd.yml`의 `빌드` 단계 `env`에 아래 두 줄을 더한다(아직 적용 전, 승인 후 반영).

```yaml
VITE_AMPLITUDE_API_KEY: ${{ secrets.VITE_AMPLITUDE_API_KEY }}
VITE_AMPLITUDE_ENABLED: ${{ vars.VITE_AMPLITUDE_ENABLED }}
```

- `VITE_AMPLITUDE_API_KEY`: Settings › Secrets and variables › Actions › **Secrets**.
- `VITE_AMPLITUDE_ENABLED`: 같은 화면 **Variables**. 처음에는 만들지 않거나 `false`로 두고, 스위치로 확인한 뒤 `true`.
- 참고: 브라우저 SDK 키는 배포된 JS에 그대로 들어가므로 비밀값이 아니다(Amplitude 설계상 공개 키). Secrets에 두는 것은 저장소·로그 노출을 줄이기 위함이다.

복구: `VITE_AMPLITUDE_ENABLED`를 지우거나 `false`로 바꾸고 dev 배포를 다시 실행(Actions › 수동 실행)하면 전체 꺼짐. 한 브라우저만 끄려면 `zrFlag=analytics:off`.

## 7. 이벤트 추가 규칙

1. `ANALYTICS_EVENTS`에 이름을 더하고 이 문서 4절 표에 같은 이름을 적는다(테스트가 둘을 대조한다).
2. 새 속성은 `ALLOWED_PROPS`에 더한다. 식별자·자유 입력값은 속성으로 만들지 않는다.
3. 이벤트는 사용자 행동이 **성공한 뒤** 한 번 기록한다.
