# 로그인 이후 백엔드 연동

> **2026-11-20 변경**: `?live=1`(로그인 생략 연동 화면)과 `?demo=1`(이전 샘플 화면)을 없애고, 실제 AI 분석·공수 편집·문서 옵션 수정을 기본 화면(현재 `src/app`·`src/features`)으로 합쳤다. 로컬에서도 회원가입·로그인 후 사용한다. 아래 `연결 설정`·개발 헤더·시드 ID 관련 설명은 이전 방식의 기록이다.

> **최신 상태 (2026-11-03 복구 후)**: 기존 500/401 문제를 백엔드에서 수정했다. 최신 8080 서버와 5173 프록시를 통해 프로젝트·문서·기준선·변경 요청·항목·수동 범위 판단의 실제 저장과 재조회가 성공했다. 아래 초기 진단 기록은 복구 전 이력이다. Google 로그인·AI 자동 분석의 프런트 연결은 아직 미구현이며, 브라우저 클릭/시각 검증은 수행하지 못했다.


## 실행과 테스트

- 프런트: `npm run dev` → http://localhost:5173
- 백엔드: 기존 weave-backend의 local 프로필 → http://127.0.0.1:8080
- 백엔드 주소 변경: `.env.local`에 `WEAVE_BACKEND_URL=...` 설정 후 Vite 재시작
- 요청 규격 및 실패 처리 테스트: `npm test` (응답 모의 테스트)
- 빌드: `npm run build`
- 로그인 전 Figma 확인용 데모: 화면 왼쪽 아래 "화면 목록"

기본 화면은 로그인 이후의 실제 API 모드다. 샘플 데이터로 자동 대체하지 않는다. Google 로그인 구현은 이번 범위에서 제외했다.

## local 인증 설정 (이전 방식)

로그인 화면에서 회원가입(이메일 인증)하거나 로그인한다. 로컬 백엔드는 메일 설정이 없으면 인증번호를 백엔드 로그(WARN)에 출력한다. 아래는 없앤 `?live=1` 화면의 설명이다.

(이전) 홈 상단 `연결 설정`에서 **이미 DB에 등록된** 회사 UUID, 회사 구성원 UUID, 실제 역할(ADMIN/PM/MEMBER)을 입력한다. 이 설정은 현재 탭의 sessionStorage에 보관하며, local 프로필의 `DevHeaderCurrentMemberProvider`에 맞춰 `X-Dev-Company-Id`, `X-Dev-Member-Id`, `X-Dev-Member-Role`을 보낸다. 입력값만으로 회사·구성원을 생성하거나 접근 권한을 보장하지 않는다. 프로젝트 멤버십 등은 백엔드가 확인한다.

운영 빌드에서는 개발 헤더와 개발 설정 폼이 비활성화된다. Google 인증 연결 시 `src/shared/api/client.ts`의 `setApiSession(accessToken, companyId)`를 호출하고 인증된 워크스페이스에 연결해야 한다. 현재 운영용 Google 로그인·refresh 자동화는 구현하지 않았다. access token을 localStorage에 보관하지 않는다.

## 연결한 API

| 화면 동작 | API / 처리 |
| --- | --- |
| 프로젝트 생성 | `POST /api/v1/projects` |
| 프로젝트 열기·새로고침 | `GET /api/v1/projects/{id}` |
| 문서 목록 | `GET /api/v1/projects/{id}/documents` (전체 페이지 조회) |
| PDF 업로드 | upload-url 발급 → 서명 URL로 PUT → file complete → document 등록 |
| 기준선 조회·이력 | baselines, baselines/current |
| 기준선 저장 | document ID가 아닌 documentVersionIds로 `POST .../baselines` |
| 변경 요청 목록·원문·등록 | change-requests 목록·상세·POST |
| 검토 버전 생성·조회 | review-versions POST·GET |
| 요청 항목 전체 저장 | items PUT, expectedItemRevision 포함 |
| 수동 범위 판단 | judgments POST, 판단 사유 포함 |

프로젝트 생성 폼은 백엔드 DTO에 맞게 `customerName`, `projectName`, `contractType`, `startDate`, `endDate`, `projectCurrency`를 보낸다. 화면에서는 디자인대로 회사의 역할·담당자명·총 계약 금액도 입력받지만, 현재 생성 DTO에 해당 필드가 없어 API로는 보내지 않고 생성 직후 목록에만 반영한다(새로고침 시 사라짐). `contractType`은 `FIXED_PRICE`, `projectCurrency`는 `KRW` 기본값으로 보낸다. PM은 백엔드 기본 규칙에 따라 생성한 구성원으로 지정한다.

문서는 현재 백엔드가 지원하는 PDF 50MB 이하로 제한한다. SHA-256을 계산하고 업로드 서명에 지정된 method/requiredHeaders를 그대로 사용한다. API 인증 헤더는 저장소로 보내지 않는다. 기준선 선택은 최신 버전이 APPROVED인 문서만 보여준다. 저장되지 않은 문서 선택 개수와 실제 적용 기준선 개수를 구분한다.

## 백엔드 팀과 함께 해결할 항목

1. **프로젝트 전체 목록 API 없음**: 지금은 프로젝트 UUID로 열거나 생성한 프로젝트를 보여준다. 브라우저에는 회사별 프로젝트 ID만 기억하고 내용은 매번 서버에서 조회한다. 전체 목록·대시보드 집계 API를 추가하면 교체한다. 미지원 집계는 `—`로 표시한다.
2. **변경 요청·판단의 인증 전달 미완성**: B/C 컨트롤러는 `@RequestAttribute("authenticatedCompanyMemberId")`를 요구하지만 현재 소스에는 이를 설정하는 필터/인터셉터가 없다. 프런트의 개발 헤더만으로 이 속성을 만들 수 없다. 백엔드의 검증된 인증 컨텍스트에서 이 속성을 제공하거나 CurrentMember 계약으로 통합해야 한다. 오류를 프런트에서 숨기거나 임의 성공으로 처리하지 않는다.
3. **변경 요청 최초 상태 설정**: 백엔드의 `weave.changerequest.initial-progress-status`와 업무 상태 정책 확인이 필요하다. 프런트 우선순위는 NORMAL/HIGH/LOW, 채널은 EMAIL/MEETING/MESSENGER/OTHER로 보내며 현재 DTO는 문자열을 받는다.
4. **AI 실행 API 없음**: `AiAnalysisController`에 실제 매핑 메서드가 없어 AI 완료를 흉내 내지 않는다. 검토 버전과 수동 항목 편집 기능만 연결했다.
5. **파일 저장소**: local 프로필의 LocalStack(4566), S3 버킷·브라우저 CORS가 필요하다. 파일 업로드만 성공하고 문서 등록에 실패할 경우 백엔드의 미참조 파일 정리 정책도 필요하다.
6. **Google 인증 및 개발 인증 분리**: 현재 local 프로필은 개발 헤더를 사용한다. 운영 JWT·회사 선택·토큰 갱신 및 공통 오류 처리 계약은 후속 작업이다.

## 실제 환경 확인 결과 (2026-11-03)

- 5173 화면 및 React 모듈: HTTP 200.
- 8080 백엔드 직접 호출과 5173 프록시를 통한 프로젝트 상세 요청: 모두 `GLOBAL_INTERNAL_ERROR` / HTTP 500. 개발 헤더를 제공해도 동일했다.
- 초기 DB에는 회사 구성원·프로젝트가 없었으며, 이후 사용자 요청으로 로컬 테스트 회사·사용자·PM·프로젝트·소속을 생성했다. 백엔드 제공 초기화 SQL로 누락된 auth_session/audit_event 테이블도 생성했지만 프로젝트 생성·조회는 여전히 HTTP 500을 반환한다.
- 따라서 실제 저장·조회 성공 시나리오와 파일 업로드 성공은 아직 검증하지 못했다. 모의 응답 테스트 통과와 실제 백엔드 성공 검증은 구분한다.

오류에는 서버의 code·message·HTTP 상태를 표시한다. 저장 요청은 자동 재시도하지 않으며, 409 버전 충돌 시 사용자에게 오류를 보여준다. 문서 업로드가 실패하면 complete/문서 등록을 진행하지 않는다. 로딩 중에는 이전 프로젝트 데이터가 새 프로젝트 데이터로 보이지 않도록 비운다.

## 임의 로컬 테스트 데이터

`npm run dev:seed`로 로컬 Docker 컨테이너 `weave-postgres`의 `weave` DB에 아래 데이터를 추가한다. 고정 UUID와 ON CONFLICT DO NOTHING을 사용하므로 재실행해도 기존 데이터를 덮어쓰지 않는다. 이 스크립트는 원격 DB 주소를 받지 않는다.

| 대상 | UUID |
| --- | --- |
| 테스트 회사 | `10000000-0000-4000-8000-000000000001` |
| 테스트 PM | `10000000-0000-4000-8000-000000000002` |
| 테스트 사용자 | `10000000-0000-4000-8000-000000000003` |
| 테스트 프로젝트 | `10000000-0000-4000-8000-000000000004` |
| 프로젝트 PM 소속 | `10000000-0000-4000-8000-000000000005` |

(이전 방식) `.env.example`을 `.env.local`로 복사하면 개발 화면의 기본 연결 설정과 최초 조회 프로젝트 ID가 적용된다. 시드 사용자에는 비밀번호가 없어 로그인 화면으로는 들어갈 수 없다. 현재 작업 환경에는 이미 설정했다. 기존 탭에서 입력한 sessionStorage 설정이 있으면 환경변수보다 우선하므로 연결 설정에서 위 ID로 변경한다.

프로젝트는 API가 아닌 **로컬 테스트 SQL로 생성**했다. 따라서 데이터가 존재한다는 사실과 프로젝트 API 성공은 별개다. 현재는 위 실제 ID로 조회해도 500이 반환되므로 백엔드 로그에서 원인을 확인해야 한다.

## 500 오류 원인 진단 (2026-11-03 추가 확인)

기존 8080은 유지하고, 최신 Gradle 의존성으로 진단용 8081 서버를 실행해 비교했다. 진단 서버는 `spring.jpa.hibernate.ddl-auto=none`으로 실행하여 스키마를 자동 변경하지 않았다.

### 1. 기존 서버의 실행 의존성이 오래됨

기존 8080 프로세스의 classpath에는 현재 build.gradle이 요구하는 OAuth/JWT 의존성이 누락되어 있었다. 동일 classpath로 별도 실행하면 `NoClassDefFoundError: org/springframework/security/oauth2/jwt/JwtException`으로 시작에 실패했다. 최신 `./gradlew bootRun`으로 실행한 진단 서버는 정상 시작했다.

동일 테스트 PM으로 프로젝트 생성 요청을 비교하면 기존 8080은 HTTP 500, 최신 8081은 **HTTP 201**을 반환했다. 최신 서버에서 API로 생성한 진단 프로젝트 ID는 `c60e2c6e-925d-4510-8ce6-b850b4091e6c`다. 앞의 SQL seed 프로젝트와 별개다.

조치: 기존 백엔드를 중지하고 현재 Gradle 설정으로 다시 빌드·실행한다. IDE 실행이라면 Gradle 프로젝트 의존성도 다시 불러온다.

### 2. DB 마이그레이션 미적용으로 조회 실패

최신 8081의 프로젝트 상세·문서 목록·현재 기준선 조회 로그에서 다음 예외를 확인했다.

```text
SQLState: 42703
ERROR: column b1_0.change_agreement_id does not exist
```

`project/entity/Baseline.java`는 `baseline.change_agreement_id`를 매핑하지만 현재 DB의 baseline 테이블에는 해당 컬럼이 없다. 저장소의 `src/main/resources/db/manual/V20261103__e_agreement_tables.sql`에 컬럼 및 인덱스 추가 구문이 있다. 프로젝트 상세도 현재 기준선을 조회하므로 같은 오류가 전파된다.

조치: 백엔드 팀이 DB 상태와 선행 조건을 확인한 후 위 마이그레이션을 적용한다. 이번 진단에서는 E 마이그레이션이나 해당 컬럼을 임의로 추가하지 않았다.

### 3. 변경 요청 인증 연결 문제는 별도

최신 서버에서 변경 요청 목록은 HTTP 401 / `GLOBAL_UNAUTHORIZED`를 반환했다. 개발 인증 헤더를 전달해도 B 컨트롤러가 요구하는 `authenticatedCompanyMemberId` request attribute는 채워지지 않는다. 공통 인증 컨텍스트 연결 작업이 필요하다.

진단용 8081 서버는 확인 후 종료하며, 기존 8080 실행 프로세스와 백엔드 소스는 변경하지 않았다. 파일 업로드·기준선 생성·AI 분석까지 성공한 것은 아니다.

## 백엔드 수정 후 실제 연동 검증

백엔드 저장소 변경 사항:

- 인증은 최신 백엔드 dev에 포함된 B `ChangeRequestAuthenticationInterceptor` 및 C `CurrentMember` 처리를 사용한다. 공통 제공자가 검증한 구성원 정보와 프로젝트 소속을 확인하며 중복 인터셉터를 등록하지 않는다.
- `application-local.yml`: 로컬 최초 요청 상태 RECEIVED 설정.
- `db/manual/V20261103__b_active_keys.sql`: 생성 컬럼의 추가 순서 문제 보완.
- `compose.yaml`, `docker/localstack/init-s3.sh`: 로컬 S3와 버킷/CORS 초기화.

로컬 DB에는 기존 G/E 마이그레이션과 엔티티 기준 개발 스키마 갱신을 적용했고, 오래된 백엔드 프로세스를 최신 Gradle 실행으로 교체했다. 백엔드 소스 변경은 프런트 저장소와 별도로 커밋/푸시해야 한다.

### 5173 프록시를 통한 실제 API 결과

| 검증 | 결과 |
| --- | --- |
| 프로젝트 생성 → 상세 재조회 | 201 → 200 |
| PDF 업로드 URL → S3 PUT → 업로드 완료 | 201 → 200 → 200 |
| 문서 등록 → 목록 재조회 | 201 → 200 |
| 기준선 생성 → 현재 기준선 재조회 | 201 → 200 |
| 변경 요청 등록 → 목록·원문 조회 | 201 → 200 |
| 검토 버전 생성 | 201 |
| 요청 항목 저장 → 별도 상세 조회로 내용 비교 | 200 → 200 |
| 수동 범위 판단 저장 → 판단 이력 재조회로 UNCLEAR 비교 | 201 → 200 |

검증 프로젝트: `c4b13100-c5ba-4f38-a3df-4ae184169514` (`[실제 API 검증] 프로젝트 변경 관리`). 회사/PM은 위 고정 테스트 ID와 같다. 현재 로컬 `.env.local`의 기본 프로젝트 ID 목록에 추가해 두었다.

문서는 PENDING 상태다. 색인/AI 실행은 제공된 API가 없으므로 자동 분석 성공까지 검증한 것은 아니다. LocalStack 공개 테스트 버전은 컨테이너 재생성 시 객체 보존이 확인되지 않아 영구 저장소로 보장하지 않으며 재업로드가 필요하다. 저장소 전환 과정에서 테스트 PDF는 원래 객체 키에 복원하고 후속 다운로드로 검증한다.

최종 반영 시 백엔드 원격 dev의 팀원 변경을 함께 반영했다. 최신 dev에는 범위 AI 실행·상태/결과 조회·비교 API가 추가되어 있다. 이번에는 해당 AI API의 프런트 연결과 분석 완료를 검증하지 않았으며, 기존 문서의 “AI 실행 API 없음”은 이전 소스 기준 진단 이력이다.
