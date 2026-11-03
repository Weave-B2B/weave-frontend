-- 로컬 weave-postgres / weave DB 전용. 기존 데이터는 수정하지 않는다.
BEGIN;
INSERT INTO app_user (user_id, auth_subject, email, user_name, created_at)
VALUES ('10000000-0000-4000-8000-000000000003', 'local:frontend-integration-test', 'frontend-test@example.invalid', '프런트 테스트 담당자', now())
ON CONFLICT (user_id) DO NOTHING;
INSERT INTO company (company_id, company_name, created_at)
VALUES ('10000000-0000-4000-8000-000000000001', '[로컬 테스트] Weave 프런트 연동', now())
ON CONFLICT (company_id) DO NOTHING;
INSERT INTO company_member (company_member_id, company_id, user_id, member_name, member_email, member_role, member_status, can_approve, created_at, created_by)
VALUES ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', '프런트 테스트 PM', 'frontend-test@example.invalid', 'PM', 'ACTIVE', true, now(), null)
ON CONFLICT (company_member_id) DO NOTHING;
INSERT INTO project (project_id, company_id, customer_name, project_name, contract_type, start_date, end_date, project_currency, project_status, created_at, created_by)
VALUES ('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '로컬 테스트 고객사', '[로컬 테스트] 프런트 연동 검증', 'FIXED_PRICE', '2026-11-03', '2026-12-31', 'KRW', 'PREPARING', now(), '10000000-0000-4000-8000-000000000002')
ON CONFLICT (project_id) DO NOTHING;
INSERT INTO project_member (project_member_id, project_id, company_member_id, project_role, created_at)
VALUES ('10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 'PM', now())
ON CONFLICT (project_member_id) DO NOTHING;
COMMIT;
