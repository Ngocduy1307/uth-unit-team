# V31 — Bước 1/3: đồng bộ Camunda 8.9 với DATA & AI V30
**Ngày:** 28/12/2026  
**Chủ dự án:** Phạm Anh Tuấn — DATA & AI, hệ thống UNIT  
**Mục tiêu:** giữ một PostgreSQL nghiệp vụ duy nhất, 22 bảng vật lý. Không thay thế nghiệp vụ tính toán của Backend/Calculation Service.

## 1. Lộ trình mới

| Đợt | Phạm vi | Trạng thái tại gói này |
|---|---|---|
| V31 — Bước 1 | Đồng bộ BPMN v1.1, job registry, DMN routing, hợp đồng API, kiểm tra binding, role, projection/readback, timer và kiểm thử tĩnh/HTTP | Có source và kiểm thử offline; vận hành cluster thật còn cần nghiệm thu |
| V32 — Bước 2 | Durable extraction/incident lifecycle, provisional, review rework/expiry/technical stop, correlation outbox, stale protection, dossier-level accounting và chống trùng khi retry | 9 job được chặn an toàn; chưa triển khai vòng đời hoàn chỉnh |
| V33 — Bước 3 | Chạy end-to-end PostgreSQL clone, Camunda 8.9, Backend, Calculation Service, OCR scanner, kiểm thử tải + lỗi + bảo mật; G3 Shadow trước, G4 chỉ khi được release riêng | Chưa thực hiện |

V31 ở đây là **release phần mềm**, không phải số phiên bản Flyway. GIỮ Flyway V30 (22 bảng gồm 21 bảng nghiệp vụ, 1 flyway_schema_history; 54 compatibility views). 30 SQL migration được giữ từng byte. Không Flyway clean, repair giả, DROP hoặc tạo DB thứ hai cho DATA & AI. Camunda runtime storage là phần hạ tầng engine, không phải schema khách hàng khác.

## 2. Source thực hiện trong V31

| File | Mục đích |
|---|---|
| camunda/v31/original_income-affordability-analysis_v1.1.bpmn | Bản gốc người dùng gửi, đối chiếu; KHÔNG deploy cùng bản V31 |
| camunda/v31/income-affordability-analysis_v1.1_v31.bpmn | Bản candidate V31, giữ DI layout, 115 sequence flow (SF_39c được nối lại), 8 boundary |
| camunda/v31/unit_v31_routing.dmn | Ba decision ID khớp chính xác BPMN |
| camunda/generate_v31.py | Sinh mô hình lại một cách xác định từ BPMN gốc |
| camunda/v31_contract.py | Registry 30 job, owner, input/output, lỗi, operation key |
| camunda/v31_worker.py | Worker REST Camunda 8.9, activate/complete/fail/throw error, signed DATA-AI, bridge |
| app/camunda_v31.py | Domain projections: scope + manifest; explanation; authorize, verify |
| app/main.py | Signed endpoint POST /api/v1/workflow/v31/job-projection |
| contracts/camunda-v31-job-contract.json | Danh sách 30 job, API hiện có, expected result, owner |
| contracts/data-ai-openapi.json | Thêm một endpoint và một schema; không xóa API cũ |
| scripts/check_camunda_v31.py | Kiểm tra mô hình/DMN ID, sequence flow, boundary, DI, migration hash |
| scripts/generate_camunda_v31_contract.py | Tạo catalog để Backend dùng trực tiếp |
| tests/test_camunda_v31.py | Tests về mapping, DMN rules, signed request, correlation, fail closed |
| requirements-camunda.txt | Cài dependencies worker và generator riêng |

Legacy camunda/week9_shadow.bpmn, week9_readiness.dmn giữ để đối chiếu, không deploy chung.

### Thay đổi BPMN chính

- Tất cả 30 job types và element IDs vẫn giữ nguyên. 115 sequence flows, 8 boundaries, giữ vị trí các shape và toàn bộ ID; riêng đường SF_39c được nối lại để chạy lại validation sau sửa đầu vào.
- Gw_ExtractionStatus: chỉ COMPLETED mới đi tiếp; các trạng thái còn lại mặc định sang lỗi. Không coi status lạ là thành công.
- Gw_ReviewOutcome: chỉ đi export-success khi reviewExported=true, Checker xác nhận và điều kiện override hợp lệ. Nhánh mặc định về rework. Review variables được reset theo scope subprocess để hạn chế lẫn kết quả.
- Sau Task_MakerEdit, SF_39c quay qua Gw_MergeBeforeValidateSchedule để kiểm tra lại lịch P và readiness, thay vì sử dụng kết quả kiểm tra cũ.
- Catch_EvidenceTimeout dùng absolute due date (evidenceDueAt) đọc lại từ case_evidence_requests thay cho duration bắt đầu lại khi retry.
- DMN completeness mặc định HOLD. Gateway gốc không có đường HOLD, vì vậy engine phải giữ incident/không đi vào tính toán khi không khớp điều kiện. Không giả lập SHORT_HISTORY hoặc COMPLETE. V32 sẽ thiết kế routing hold đầy đủ.
- Bảo lưu hai pool ngoài và Evidence Domain Service là non-executable theo XML gốc. V31 không biến pool mô tả thành một engine hoặc DB mới.

### 3 DMN

| Decision | Input enum/boolean | Output/điều kiện |
|---|---|---|
| dmn_scope_and_consent_check | scopeStatus, consentStatus | VALID chỉ IN_SCOPE + GRANTED; OUT_OF_SCOPE theo attestation; còn lại NO_CONSENT |
| dmn_input_completeness_check | readinessStatus, historyStatus, scheduleValid, supplementable | SHORT_HISTORY nếu SHORT; COMPLETE chỉ READY + COMPLETE + schedule true; MISSING_CAN_SUPPLEMENT nếu có khả năng bổ sung, còn lại HOLD |
| dmn_evidence_request_routing | fileStatus, verifyValid, completenessDecision | REPLACE_UNSAFE / REPLACE_REJECTED / VERIFY_OWNERSHIP / SUPPLEMENT / MANUAL_REVIEW |

Các quyết định trên là routing kỹ thuật dựa vào trạng thái domain, không tự tạo chính sách tín dụng. Các mã, SLA, policy input phải được các owner xác nhận trước live test.

## 3. Mapping 30 job và trách nhiệm

Hai local projection đã có code thực thi trong DATA-AI:
- evidence.intake.createManifest — kiểm tra scope attestation, hash chain manifest và metadata; trả reference hoặc null nếu không đủ quyền xử lý. Upload (API hiện hữu) vẫn là nơi tạo manifest.
- calc.explanation.generateTemplate — kiểm tra receipt mới nhất, bundle, schedule và output hash, gọi template renderer; chỉ trả receipt UUID cho Camunda, không đưa số liệu vào process variables.

19 job có thể gọi Bridge Backend với hợp đồng V31, nhưng **bridge server và Calculation Service không nằm trong ZIP Backend của nhóm**. Không được xem "đã có mapping" là "đã chạy thành công". Worker có transport gọi endpoint bridge thực tế, validate contract và readback DATA-AI. Không có bridge hoặc thiếu bằng chứng sẽ fail job; không complete giả. Tên endpoint được đề xuất và phải được Backend triển khai/approve: POST /api/v1/camunda/v31/execute.

9 job chặn an toàn tại V31:
- calc.scenario.buildProvisional
- ops.incident.holdAndNotify
- domain.review.supersedeAndReturn
- domain.snapshot.reopenEvidenceChange
- domain.snapshot.reopenPolicyChange
- domain.snapshot.markPostExpired
- ops.case.stopAndInvalidate
- bank.handoff.manualProcess
- bank.handoff.operationalCreditDecision

Tất cả 30 job có thông tin cụ thể trong contracts/camunda-v31-job-contract.json; xem trường existing_data_api, acceptance, allowed_bpmn_errors và deferred.

## 4. Luồng tích hợp Backend

1. Maker đăng nhập Backend bằng SSO; Backend tạo customer, application, case, tiếp nhận chứng từ qua API hiện hữu; chứng cứ consent do Maker báo nhận không thay cho scope-consent attestation do Backend xác nhận.
2. Backend tạo process instance **đúng bản deploy V31**, variables khởi tạo chỉ gồm opaque caseId (UUID), applicationId, bankId (UNIT hoặc scope lịch sử), makerUserId, checkerUserId, namedAuthorityUserId, operationMode=SHADOW, các duration đã duyệt, và enum/boolean routing ban đầu. Dùng null cho fileStatus, verifyValid, completenessDecision trước khi có dữ liệu; các worker/user task mới cập nhật sau. Không đưa names, tài khoản, lương, JSON chứng từ, nguyên nhân riêng tư vào process variables.
3. Đăng ký binding POST /api/v1/workflow/cases/{case_id}/binding với process_definition_key (numeric cluster key), process_instance_id (numeric instance key), business_key (case ID), role WORKFLOW_ORCHESTRATOR. Không dùng BPMN string process ID thay cho numeric key.
4. Chỉ publish Msg_MakerCaseSubmitted (correlationKey=caseId) sau khi binding và hồ sơ thật đã commit.
5. Worker activate jobs qua /v2/jobs/activation, pin Camunda definition key và tenant, chỉ fetch refs cần cho task. Request projection ký HMAC theo app/security.py; nonce mới mỗi HTTP request, role đúng WORKFLOW_ORCHESTRATOR, bank scope phải khớp DB, case/process/job/element/operation phải khớp. Không cấp quyền Maker/Checker cho worker.
6. API projection chỉ đọc, luôn kiểm tra trạng thái và quyền hiện tại; không gửi Idempotency-Key (middleware trả 400 nếu gửi). Với bridge: authorize trước; gọi bridge riêng token, Idempotency-Key ổn định v31:SHA256(process instance|job key|job type). Backend phải enforce scope & case assignment independently, persist kết quả/idempotency trước trả về, kiểm tra request reuse conflicts; với API DATA-AI mutation ký bằng service/human đúng quyền theo existing contract; không ký thay con người bằng worker.
7. Sau bridge: worker xác thực đúng opaque outputs, domain re-read trạng thái/receipt có thể kiểm tra, rồi mới gửi /v2/jobs/{jobKey}/completion. Kết quả bridge error chỉ được throw theo allowlist BPMN error đúng task. Thiếu dependency retry bounded; lỗi domain hoặc không hỗ trợ tạo incident (retries=0), không complete. Nếu kết quả complete không chắc do mất mạng, không tự gửi failure hoặc thực hiện mutation mới; lease recovery + operation identity.
8. Backend quản lý sequence callback liên tục /workflow/events và claim/ack outbox theo contract hiện tại. V31 chưa triển khai relay/bridge server cho toàn bộ message. V32 hoàn thiện vòng đời, không publish message tùy tiện từ worker.
9. G3 phải có release gate thực tế cùng version/snapshot/package. G4 disabled kể cả khi Camunda biến operationMode bị đổi thành OPERATIONAL. Không dùng V31 để quyết định tín dụng.

### Bridge wire contract (ví dụ không chứa dữ liệu thật)

Request JSON gửi tới Backend, HTTP Authorization Bearer và Idempotency-Key = operation_key:

    {
      "contract": "DATA_AI_CAMUNDA_V31",
      "case_id": "11111111-1111-4111-8111-111111111111",
      "scope": "UNIT",
      "process_id": "Process_IncomeAffordabilityOrchestrator",
      "process_key": "2251799813686750",
      "definition_key": "2251799813686749",
      "job_key": "2251799813686751",
      "job_type": "bank.notify.processingBlocked",
      "element_id": "Event_RouteNoConsent",
      "operation_key": "v31:<64 hex computed by worker>",
      "phase": "authorize",
      "inputs": {},
      "outputs": {}
    }

Response chỉ sau khi notification được lưu/gửi thành công (không trả mock trong production):

    {"contract":"DATA_AI_CAMUNDA_V31","operation_key":"<exact request key>",
     "status":"COMPLETED","variables":{"notificationRef":"opaque-notification-id"}}

Nếu dependency transient: status RETRY. Nếu lỗi nghiệp vụ chính xác: status BPMN_ERROR, error_code trong allowlist; ngoài allowlist worker tạo incident. Không bổ sung số liệu tài chính, arbitrary key, raw payload hoặc PII vào variables. Kết quả same operation phải ổn định và gate dựa trên DB chứ không dựa vào process variables tự khai.

### User task & messages

| Human task | Backend thực hiện |
|---|---|
| Task_MakerVerify | Xác minh hồ sơ, sở hữu tài khoản, currency, statement period; ghi domain review trước verifyValid |
| Task_MakerVerifyExtraction / Task_ManualExtract | Xác minh/sửa từng field với anchor, reason, actor. Không tạo nguồn giả |
| Task_MakerReconcile | Review declarations, payroll-bank matches, duplicate decisions, ledger; không tự chấp nhận số |
| Task_ShortHistoryReview | Insufficient evidence; không nâng thành complete |
| Task_MakerEdit | Correction/revision; re-evaluate trước calc |
| Task_MakerReview | Maker thật freeze/confirm đề xuất, ghi override nếu cần bằng API authorized; worker kiểm tra receipt/version/assignment |
| Task_CheckerReview | Checker thật khác Maker xác nhận hoặc trả lại qua checker-review; boolean do Backend sau DB commit |
| Task_EscalationOverride | Named authority được phê duyệt riêng, ghi authority review và application receipt; không mặc định SYSTEM_ADMIN |

| Message | Key | Owner |
|---|---|---|
| Msg_MakerCaseSubmitted | caseId | Backend sau bind + commit |
| Msg_ExtractionResult | extractionOperationKey | Bridge/relay durable; COMPLETED hoặc FAILED, V32 nghiệm thu late/retry |
| Msg_EvidenceResubmitted | evidenceRequestId | Backend sau resubmit commit |
| Msg_PolicyOrScheduleChanged | caseId | Policy/Calculation owner; V32 invalidate |
| Msg_EvidenceChanged | caseId | Backend/Domain outbox; V32 invalidate |
| Msg_IncidentResolved | calcIncidentKey | Incident owner; V32 |

Timer extractionTimeoutDuration, overrideApprovalSlaDuration, freshnessExpiryDuration phải lấy từ chính sách đã phê duyệt (ISO 8601), không dùng thời gian tự khai của khách hàng. evidenceDueAt được lấy từ PostgreSQL. External form refs custom-ui thuộc Backend UI, không được giả lập form production trong DATA-AI.

## 5. Chạy offline Windows (không đụng DB)

Giải nén ở thư mục mới; từ thư mục DATA_AI:

    python -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -r requirements-dev.txt -r requirements-camunda.txt
    python -m scripts.check_camunda_v31
    python -m camunda.v31_worker --check
    python -m scripts.check_openapi_contract
    python -m pytest -q

Nếu PowerShell chặn Activate.ps1, không cần đổi policy máy: dùng .\.venv\Scripts\python.exe thay cho python trong các lệnh tiếp theo. Không chạy script generator nếu chỉ cần kiểm tra, vì gói đã có model sinh sẵn. Nếu cần tái sinh:
    python -m camunda.generate_v31
    python -m scripts.generate_camunda_v31_contract
    python -m scripts.check_camunda_v31

## 6. PostgreSQL clone kiểm thử

Không copy .env.example đè lên .env thực. Gói sạch không có .env, venv, storage/exports/log, hồ sơ PDF riêng. Sao lưu DB thật bằng pg_dump/pgAdmin và storage/key gốc. Clone thành data_unit_v30_test, copy riêng .env và storage có đúng key cũ; đổi DATABASE_URL/APP_ENV theo clone, REQUIRED_FLYWAY_VERSION=30. Không dùng dữ liệu khách hàng thật trên cluster thử.

Nếu DB đã là V30:
    python -m scripts.verify_v30_database
    python -m scripts.verify_v30_database --write-smoke --confirm-test-db data_unit_v30_test
    python -m scripts.check_database
    python -m uvicorn app.main:app --host 127.0.0.1 --port 8001

Kiểm tra PowerShell:
    Invoke-RestMethod http://127.0.0.1:8001/health
    Invoke-RestMethod http://127.0.0.1:8001/ready

/ready phải báo 30. Malware scanner NOT_CONFIGURED nghĩa là không đạt điều kiện OCR thật. Cần ClamAV và scope/consent đã xác minh. Dùng backup clone để kiểm tra V30 thật nếu trước đó chưa chạy; không migrate vừa thử vừa dùng DB chính. Không thay byte migration đã apply; nếu file V29 local previously patched, giữ đúng checksum DB đang dùng.

Lưu ý 100 hồ sơ demo: seed scripts và sample_data còn nguyên, nhưng fixture demo bị readiness block theo source. Dữ liệu 100 hồ sơ ở DB và storage trên máy Tuấn không tự đi theo zip. Khôi phục bản backup của mình hoặc seed lại trên clone; không xóa DB/storage cũ.

## 7. Camunda sandbox deployment / acceptance (chưa chạy ở môi trường này)

- Dùng cluster Camunda 8.9 test cô lập, quyền update process đúng definition/tenant. Không deploy vào production hoặc cluster dùng chung với worker khác.
- Camunda Modeler kiểm tra candidate V31 và DMN. Deploy **chỉ** camunda/v31/income-affordability-analysis_v1.1_v31.bpmn + camunda/v31/unit_v31_routing.dmn. Không deploy bản original / week9_shadow cùng lúc.
- Ghi numeric process definition key từ deployment. Thử 3 quyết định ở runtime và user task custom forms/assignment trước khi mở worker.
- Backend triển khai bridge endpoint và callback relay, validate API auth + idempotency; Calculation Service phải được thực hiện bởi owner thật; không gửi mock results lên Camunda thật.
- Lấy access token Camunda ngắn hạn từ secret management; hiện worker đọc token từ environment, cần thay token/restart theo kỳ khi hết hạn. Worker không tự lấy token từ cluster. Không commit token hoặc secret!
- Đặt biến môi trường trong shell worker (không chỉ ghi vào .env): V31_WORKER_ENABLE=YES, CAMUNDA_ORIGIN, CAMUNDA_DEFINITION_KEY, CAMUNDA_TENANT_ID, CAMUNDA_ACCESS_TOKEN, DATA_AI_ORIGIN, INTERNAL_SERVICE_TOKEN, V31_SIGNING_KID, V31_SIGNING_SECRET, V31_BRIDGE_ORIGIN, V31_BRIDGE_TOKEN; issuer/audience khớp API. Origin HTTPS hoặc localhost HTTP, không có /v2 trong origin.
- Bắt đầu giới hạn hai local handler trước để kiểm tra (service không tự tạo process):
    python -m camunda.v31_worker --run --jobs evidence.intake.createManifest calc.explanation.generateTemplate
- Sau khi bridge và các owner sẵn sàng, --jobs chọn các task đã nghiệm thu; --run không có --jobs sẽ đăng ký 30 loại (9 deferred tạo incident, không complete). Không chạy 30 tasks trên cluster khác dự án. Worker prototype polling từng type, 1 job/activation; V33 mới kiểm thử concurrency/load.

API references (Camunda 8.9): https://docs.camunda.io/docs/8.9/apis-tools/migration-manuals/migrate-from-grpc-to-orchestration-cluster-api/ ; https://docs.camunda.io/docs/8.9/apis-tools/typescript/api-reference/index/type-aliases/JobActivationRequest/ ; https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/activate-jobs/ .

## 8. Bắt buộc test trước nghiệm thu

| CAT | Kịch bản | Pass khi |
|---|---|---|
| V31-01 | Flyway clone, 22/54, kiểm thử write smoke | đúng schema, không mất dữ liệu |
| V31-02 | Camunda Modeler validation, DMN deployment | 3 quyết định gọi đúng; mỗi branch được diễn tập |
| V31-03 | Case A job gán case B, wrong tenant/key, actor giả | không complete, 403/404 hoặc lease recovery |
| V31-04 | Missing consent/withdrawn | NO_CONSENT; bridge notify; không OCR |
| V31-05 | Scan INFECTED, CLEAN giả, hash thay đổi | quarantine/hold; không extract |
| V31-06 | Retry cùng job key, mất response completion | cùng operation identity; không tạo mutation lần 2 (bridge must prove) |
| V31-07 | ExtractionStatus lạ, DMN HOLD | không vào tính toán |
| V31-08 | Evidence request callback sớm/muộn | date ghim DB; callback hợp lệ mới expiry |
| V31-09 | Receipt sai hash/schedule/snapshot | không giải thích/export |
| V31-10 | Maker = Checker, version stale | worker/domain chặn; không xuất |
| V31-11 | G4 attempted, deferred job | incident; không bàn giao/không complete |
| V31-12 | Valid full Shadow | external data + real calculation + approved gate + checked package; cần V32/33 nếu nhánh deferred |

## 9. Phạm vi kiểm chứng đã làm

Xem docs/V31_TEST_EVIDENCE.txt. Kiểm thử offline XML/DMN literal parity/HTTP mocked và hồi quy Python; không phải FEEL engine validation hoặc Camunda runtime. Không có PostgreSQL/Flyway server và Backend/Calculation Service cluster trong môi trường hiện tại. Không có claim production-ready. Các giới hạn chủ yếu là bridge mutations, durable message relay/operation lifecycle, provisional, integrity stop, freeze/expiry/reopen trong V32, performance và Camunda/DB thật trong V33.

## 10. Kết quả kiểm thử khi đóng gói

- 467 test PASS, 6 warnings (426 test hồi quy + 41 test V31); không phải live E2E.
- 30 job types, 3 DMN, 115 sequence flows, 8 boundary events, 30 migration hashes và OpenAPI đều kiểm tra đạt.
- Service version 10.1.0, Flyway schema version 30.
- Bằng chứng đầu ra lệnh: docs/V31_TEST_EVIDENCE.txt.
