# V32 — Bước 2/3: vòng đời hồ sơ, ngoại lệ và khôi phục Camunda

**Ngày:** 28/12/2026  
**Chủ dự án:** Phạm Anh Tuấn — DATA & AI, UNIT  
**Nền:** DATA_AI_V31_CAMUNDA_STEP1.zip và BPMN gốc income-affordability-analysis_v1.1.bpmn.  
**Phiên bản service:** 10.2.0. **Phiên bản Flyway:** 30. Không có migration mới.

## 1. Phạm vi, nguyên tắc và kết quả

V32 không tạo bảng mới. Sử dụng 22 bảng vật lý của V30 (21 bảng nghiệp vụ + flyway_schema_history) và 54 compatibility views. Bảo toàn tất cả 30 file migration nguyên byte. Không xóa hồ sơ, không thay đổi schema, không tạo PostgreSQL phụ cho Calculation Service. Camunda runtime vẫn là hạ tầng orchestration riêng.

| Chỉ số | V31 | V32 |
|---|---:|---:|
| Bảng vật lý | 22 | 22 |
| Job types gốc được giữ | 30 | 30 |
| Job guard bổ sung | 0 | 3 |
| Job types toàn bộ | 30 | 33 |
| Job do DATA xử lý/projection trực tiếp | 2 | 14 |
| Job bridge có hợp đồng kết nối, cần Backend/Calculation Service | 19 | 18 |
| Job bị chặn theo release | 9 | 1 (G4 Operational) |
| Sequence flows trong orchestration | 115 | 119 |
| Boundary events | 8 | 8 |
| DMN | 3 | 3 |

Hai trước tác V31 gốc và toàn bộ tests cũ giữ lại. Bản V32 dùng process ID gốc trong deployment mới; chỉ deploy model V32 cùng DMN V32 trên cluster thử nghiệm tách biệt. Các decision IDs được gắn hậu tố _v32, tên message _V32 để tránh latest-decision lookup và tương quan nhầm bản. Chưa chạy migration mới hoặc sửa trực tiếp DB của người dùng.

## 2. Lộ trình 3 bước

- V31: hợp đồng BPMN/DMN, worker REST, projection và ranh giới Backend. 467 test offline đã đạt.
- V32: triển khai lifecycle durable, xử lý timeout/fallback OCR, incident, callback có chữ ký, expiry, stale version, rework/reopen, provisional HOLD, định tuyến tạm giữ, release-block G4. Source và test offline đã hoàn thành.
- V33: nghiệm thu thực tế bằng PostgreSQL V30 clone, Camunda 8.9, Backend UI/SSO, Calculation Service, ClamAV và OCR; chạy tiếp 100 hồ sơ synthetic có đúng scope, performance/fault injection, đánh giá G3 và quyết định triển khai G4 riêng.

Không coi “có mapping” là “đã chạy được trên cluster thật”.

## 3. Những nhánh được hoàn thiện

| Nhánh BPMN | V32 xử lý | Bảng/view dùng |
|---|---|---|
| Activity_AiExtraction / Task_ExtractData | Ghi lệnh OCR trước khi trả extractionOperationKey. Worker DATA_AI_SERVICE claim lệnh trong DB và gọi pipeline thực. | workflow_outbox_events, case_workflow_bindings, documents, evidence_manifest_entries |
| Catch_ExtractionResult → Task_V32VerifyExtractionResult | Message chỉ kích hoạt guard; không truyền status từ client. Guard đọc lại receipt nguồn, kiểm tra đủ pipeline run, processing result, manifest + CLEAN scan. | workflow_outbox_events, pipeline_runs, processing_results, documents |
| Boundary_ExtractTimeout / Boundary_ExtractOutage → Task_V32ExtractionFallback | Ghi fallback/cancelled theo operation. Kết quả đến sau bị chặn; không biến thành COMPLETED. Maker vào đường nhập thủ công. | workflow_outbox_events, case_workflow_bindings |
| Boundary_CalcFailure → Task_CalcHoldIncident | Worker phải lưu failure receipt trước khi throw BPMN error. Tạo một incident duy nhất theo failure + schedule. Có outbox thông báo cho Backend. | workflow_outbox_events, case_financial_input_bundles, case_proposed_schedule_references |
| Catch_IncidentResolved → Task_V32VerifyIncidentResolution | Nhận tín hiệu từ BUSINESS_ENGINE, yêu cầu chính xác incident ID, resolution ref và schedule còn hiệu lực. Chỉ sau khi kiểm tra lại mới quay về Calculation Service. | workflow_outbox_events, case_proposed_schedule_references |
| Boundary_CalcInputRejected | Chỉ cho lỗi đầu vào đã xác định đi về Maker sửa. Sau sửa phải đi qua Schedule Validation và DMN, xây bundle mới nếu nguồn thay đổi. | case_financial_input_bundles, case_proposed_schedule_references, workflow_outbox_events |
| Gw_DataComplete = HOLD | Route Maker correction; không mặc định calc hoặc để thiếu nhánh. | case_input_declaration_revisions, case_input_review_decisions |
| Task_ProvisionalScenario | Yêu cầu BUSINESS_ENGINE tạo HOLD receipt cùng partial bundle không đủ bằng chứng; không tính default zero, không trả kết quả vận hành/approval. | case_financial_input_bundles, case_business_engine_receipts |
| Catch_EvidenceTimeout → Task_MarkExpiredWait | Dùng due_at thật, case lock + binding/request match; timer không được đến sớm, resubmit sau deadline bị từ chối, trạng thái RECEIVED không thể thành EXPIRED. | case_evidence_requests, case_resubmissions, workflow_outbox_events |
| Catch_EvidenceResubmitted → Task_ProcessResubmit | Kiểm chứng request RECEIVED và impact hash, sau đó quay lại manifest + scope + intake (không dùng lại manifest cũ). | case_evidence_requests, case_resubmissions, evidence_manifest_entries |
| Task_RejectBack / Boundary_ReviewStaleVersion | Ghi rework marker đối với bản mới nhất; yêu cầu Checker return, open reopen, hoặc authority rejection đã lưu. Không ghi giả FROZEN/RETURNED dưới quyền service. Maker vẫn phải hoàn tất reopen hợp lệ khi cần. | case_analysis_versions, case_governance_events, case_override_requests/events, case_workflow_reopens |
| Boundary_ReviewEvidenceChanged / Catch_EvidenceChanged | Nhận signal Maker đã được xác thực và có chứng từ mới. Yêu cầu Checker return hoặc open reopen; ghi invalidation; quay về manifest và OCR. | case_workflow_reopens, evidence_manifest_entries, workflow_outbox_events |
| Boundary_ReviewPolicyChanged / Catch_PolicyOrScheduleChanged | Nhận signal BANK_POLICY_OWNER có change reference. Phải có Checker return hoặc reopen chính thức; chuyển về kiểm tra lịch P và readiness. | case_workflow_reopens, case_proposed_schedule_references, workflow_outbox_events |
| Catch_FreshnessExpired | Ghim deadline tuyệt đối theo thời điểm version được freeze + SLA đã được owner cấu hình; lưu anchor một lần; retry không được kéo dài. Lưu expiry, chặn dùng package hết hạn hiện hành. | case_analysis_versions, case_workflow_export_packages, workflow_outbox_events |
| SubProcess_IntegrityStop | Ghi lỗi toàn vẹn durable; chặn lấy bundle hiện hành, freeze/export/gate/download/worker, kể cả trước khi nhánh stop hoàn tất. Không xóa dữ liệu cũ. | workflow_outbox_events, documents, case_analysis_versions |
| Event_NotifyManualProcess | Ghi yêu cầu chuyển xử lý thủ công vào outbox. Completion có nghĩa đã xếp hàng; không tự tuyên bố recipient đã nhận hoặc có quyết định tín dụng. | workflow_outbox_events |
| Event_ShadowSave | Yêu cầu G3 của đúng version/package, scope và freshness hiện hành. | case_workflow_release_gates, case_workflow_export_packages |
| Event_OperationalHandoff | Fail closed, không kích hoạt G4 tại V32. | case_workflow_release_gates |

Ba job mới (có trong XML và DI):
- ops.extraction.recordFallback — ghi fallback bền vững; timeout/outage không thể bỏ qua.
- ops.extraction.verifyResult — sau message, đọc trạng thái kết quả từ DB.
- ops.incident.verifyResolution — sau message resolution, đọc lại sự cố/lịch P.

Kiểm tra giới hạn hồ sơ trước OCR: đếm số trang **thực** từ PDF, số ảnh một trang/ảnh, số record CSV theo parser, trên bản copy no-follow đã đối chiếu SHA-256 và size. Dùng giới hạn max_pdf_pages/max_csv_rows của hệ thống như tổng đơn vị của hồ sơ, không chỉ từng file. File quá giới hạn hoặc parser không hợp lệ chuyển REJECTED khi safe intake, không coi là đủ chứng từ. Không tự mở rộng OCR sang DOCX: Word intake có tuyến nhập liệu riêng trong source V30, tập chứng từ OCR hiện hữu là PDF/JPG/JPEG/PNG/CSV.

## 4. 22 bảng được tận dụng thế nào

**workflow_records** (physical): giữ binding, inbox/outbox, evidence request, resubmission, reopen, release gate, package. View workflow_outbox_events lưu thêm loại sự kiện V32 dưới schema cũ (immutable content; chỉ status, attempt, lease được cập nhật). Không thêm bảng incident hay OCR job.

| Sự kiện | Ý nghĩa |
|---|---|
| V32_EXTRACTION_DISPATCH | Lệnh OCR có operation_key, manifest_ref, đếm chứng từ; worker OCR riêng claim |
| V32_EXTRACTION_FALLBACK / V32_EXTRACTION_CANCELLED | Đã ghi nhận fallback; khóa callback cho operation tương ứng |
| V32_MSG_EXTRACTION_RESULT | Receipt kết quả có xác minh; message relay riêng |
| V32_JOB_FAILURE | Biên nhận lỗi trước khi worker throw BPMN error |
| V32_CALC_INCIDENT / V32_INCIDENT_FAILURE_LINK | Incident và liên kết duy nhất với failure |
| V32_MSG_INCIDENT_RESOLVED | Xác nhận xử lý từ BUSINESS_ENGINE, không tự đánh giá sửa lỗi tài chính |
| V32_MSG_MAKER_SUBMITTED / V32_MSG_EVIDENCE_RESUBMITTED | Message mở đầu và bổ sung hợp lệ |
| V32_MSG_EVIDENCE_CHANGED / V32_MSG_POLICY_CHANGED | Tín hiệu đổi chứng từ/chính sách, gắn review receipt |
| V32_REWORK / V32_REOPEN_EVIDENCE / V32_REOPEN_POLICY | Mốc mất hiệu lực version; không sửa hash snapshot |
| V32_FRESHNESS_ANCHOR / V32_POST_EXPIRED | Hạn tuyệt đối và receipt hết hạn |
| V32_INTAKE_REJECTED | Kết quả từ chối bộ chứng từ vì giới hạn/parse |
| V32_ASYNC_INTEGRITY / V32_INTEGRITY_STOP | Dừng an toàn khi lỗi toàn vẹn, không xóa chứng từ |
| V32_MANUAL_HANDOFF_REQUESTED | Yêu cầu Backend chuyển xử lý thủ công; queued, không phải delivered |
| V32_PROVISIONAL_BUNDLE | Partial bundle có flag không cho dùng vận hành |
| V32_EVIDENCE_EXPIRED | Receipt timeout và trạng thái request đã hết hạn |

Các view governance_records, processing_records, evidence_records, ai_handoff_records tiếp tục lưu bản ghi đúng nghiệp vụ. Lịch sử Maker/Checker, chứng từ, tiền lương, giao dịch không bị copy sang Camunda variables. Bản V32 giữ dữ liệu sự kiện trong outbox không dùng cache response Idempotency-Key: các endpoint V32 từ chối header này; mỗi request ký nonce mới, job receipt khóa theo operation ổn định. Bridge mutation vẫn phải dùng Idempotency-Key ổn định.

## 5. Contract và chương trình vận hành

| Đường dẫn source | Chức năng |
|---|---|
| camunda/generate_v32.py | Tái sinh mô hình V32 từ V31 |
| camunda/v32/income-affordability-analysis_v1.1_v32.bpmn | Model triển khai mới; 33 job, 119 flows, 8 boundaries |
| camunda/v32/unit_v32_routing.dmn | 3 decisions riêng V32 |
| camunda/v32_contract.py | Job registry, kiểu dữ liệu, allowlist, operation key V32 |
| camunda/v32_worker.py | Job worker và message relay REST |
| camunda/v32_extraction_worker.py | Consumer DATA_AI_SERVICE gọi OCR thật qua API |
| app/camunda_v32.py | Case lock, idempotent outbox, incident, signal, lease, expiry, rework, provisional, intake accounting |
| app/data_handoff.py | Partial bundle có điều kiện riêng, vẫn giữ null cho dữ liệu thiếu |
| app/main.py | Tám endpoint mới + guard ở API hiện có |
| app/idempotency.py | Không dùng cache generic cho V32 |
| contracts/camunda-v32-job-contract.json | Danh sách đủ 33 jobs; old mapping và trách nhiệm |
| contracts/data-ai-openapi.json | API contract đồng bộ runtime |
| scripts/check_camunda_v32.py | Kiểm tra XML/DI, job/decision ID, kết nối, migration cũ |
| scripts/verify_v32_database.py | Kiểm tra DB thực, optional smoke trên clone rollback |
| tests/test_camunda_v32.py | 49 test mới |
| docs/V32_TEST_EVIDENCE.txt | Log kiểm thử thực hiện khi đóng gói |

### Contract Bridge

POST /api/v1/camunda/v32/execute là endpoint **Backend phải triển khai**; không có code Backend trong file ZIP nguồn. Request gồm contract DATA_AI_CAMUNDA_V32, scope, case_id, process_id, numeric process_key/definition_key/job_key, preallocated correlation_key, job_type, element_id, operation_key, phase authorize, inputs, outputs rỗng và error_code null. Authorization Bearer riêng, Idempotency-Key đúng operation_key = v32:SHA256(process_key|job_key|job_type).

Response hợp lệ:
- {"contract":"DATA_AI_CAMUNDA_V32","operation_key":"v32:<hash>","status":"COMPLETED","variables":{...}} — đúng allowlist từng job.
- {"contract":"DATA_AI_CAMUNDA_V32","operation_key":"v32:<hash>","status":"BPMN_ERROR","error_code":"DETERMINISTIC_CALC_FAILURE"} — chỉ mã được phép đúng job; phải xuất phát từ kết quả thật.
- status RETRY — lỗi phụ thuộc có thể thử lại; không chứng minh lỗi tất định.

Không trả raw PII, stack trace, số liệu tài chính hoặc secret vào biến Camunda. Các giá trị ref đặc biệt calcIncidentKey/reworkRef/reopenRef/expiryRef/handoffRef/fallbackRef/provisionalResultRef ở V32 là UUID canonical. export bridge trả exportPackageRef và reviewExported=true; DATA tự cung cấp freshnessDueAt sau readback. Mọi lần gọi bridge ghi receipt/idempotency bên Backend trước khi trả, không làm giả successful return. V32 không thay Calculation Service thực hiện R, Q, stress, policy threshold.

### Provisional HOLD

BUSINESS_ENGINE gọi POST /api/v1/workflow/v32/provisional-input với case_id, process_key, definition_key. DATA đọc scope và readiness hiện tại, chỉ mở khi INSUFFICIENT_EVIDENCE + AWAITING_EVIDENCE. Tạo bundle contract FINANCIAL_INPUT_PROVISIONAL_V32, operational_use_allowed=false. Không dùng endpoint GET bundle bình thường (chỉ READY).

Calculation Service sở hữu scenario tạm; ghi receipt vào API business-engine-receipts hiện có với bundle_id/sha khớp, result_status=HOLD, scenario_references={"PROVISIONAL":"<opaque reference>"}, schedule_reference_id=null, calculation_output=null; output_sha256 là hash do engine cung cấp cho kết quả ngoại bộ. Local worker kiểm tra chính xác receipt và fresh bundle. Không dùng receipt này cho explanation, freeze/export hay credit outcome; muốn đủ điều kiện phải xây bundle READY mới.

## 6. Thiết lập message và chữ ký

Tạo random correlation token **trước khi start process**: workflowCorrelationKey="v32:"+UUID v4 canonical (ví dụ PowerShell: "v32:"+[guid]::NewGuid().ToString()). Truyền caseId, bankId, workflowCorrelationKey, makerUserId, checkerUserId, namedAuthorityUserId, operationMode="SHADOW", extractionTimeoutDuration và overrideApprovalSlaDuration theo SLA được duyệt vào start variables. Không dùng numeric process key làm start correlation vì chưa có key khi khởi tạo.

Sau khi start và nhận numeric process_instance_key, Backend dùng POST /api/v1/workflow/cases/{case_id}/binding ký WORKFLOW_ORCHESTRATOR với process_definition_key numeric, process_instance_id numeric, business_key **chính xác workflowCorrelationKey**, không phải caseId như V31. API V32 khóa advisory theo token và từ chối reuse token cho process khác. Job worker kiểm tra cả token này và binding DB. Không chuyển instance V31 đang chạy sang V32 bằng sửa biến hoặc sửa binding. Tạo process test mới.

Backend gọi signal được ký bằng vai trò đúng:

    POST /api/v1/workflow/v32/signal
    {"case_id":"<UUID>","process_key":"<numeric>","definition_key":"<numeric>","kind":"MAKER_SUBMITTED","reference":"<case UUID>"}

| Signal | Role chính xác | reference / resolution_reference |
|---|---|---|
| MAKER_SUBMITTED | MAKER | case UUID sau khi binding đã commit |
| EVIDENCE_RESUBMITTED | MAKER | evidenceRequestId đã RECEIVED, resubmission hash hợp lệ |
| EVIDENCE_CHANGED | MAKER | version UUID mới nhất; chứng từ mới thực sự đã upload thành công, Checker return/open reopen |
| POLICY_CHANGED | BANK_POLICY_OWNER | latest version UUID + resolution_reference là change/version reference từ policy owner |
| INCIDENT_RESOLVED | BUSINESS_ENGINE | calcIncidentKey + resolution_reference đã xử lý, schedule vẫn hợp lệ |
| EXTRACTION_COMPLETED / EXTRACTION_FAILED | DATA_AI_SERVICE | extractionOperationKey; nếu Completed phải có đủ PipelineRun/ProcessingResult và CLEAN. Chỉ dùng đường callback này nếu có external executor riêng; không chạy cùng direct OCR consumer |

BPMN chỉ nhận các message V32; không đẩy arbitrary variables:
- Maker: khóa workflowCorrelationKey đã đăng ký.
- Evidence resubmitted: khóa evidenceRequestId.
- Extraction: khóa extractionOperationKey.
- Incident resolved: khóa calcIncidentKey.
- Evidence / policy changed: workflowCorrelationKey + ":" + businessEngineReceiptId của review cycle. Một tín hiệu cũ không được thiết kế để đánh thức receipt mới.

Relay riêng claim V32_MSG_* theo definition/scope, lease 60 giây, cố định worker ID và attempt. Publish /v2/messages/publication với messageId = outbox UUID, TTL 1 giờ, retry tối đa 8 lần trong cửa sổ 15 phút, backoff. Sau cửa sổ, DEAD_LETTER cần người vận hành đối chiếu; không bắn lại tùy tiện. DELIVERED nghĩa broker đã nhận lệnh publication, không phải đã correlation thành công; guard trong BPMN mới xác nhận domain state. Camunda docs tham khảo: https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/publish-message/ và https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/correlate-message/ .

OCR worker riêng claim V32_EXTRACTION_DISPATCH theo scope/definition, lease 30 phút; gọi từng doc ID qua process API đúng case, binding, lease attempt; dùng pipeline cũ đã idempotent theo document ID/hash/pipeline version; finish chỉ emit COMPLETED khi toàn bộ kết quả đã commit. Retry technical error, không tự biến thành COMPLETED. Nếu OCR đang chạy trước timeout, pipeline có thể đã ghi dữ liệu trích xuất quan sát; không coi đây là callback có hiệu lực sau fallback. Các doc processing được serialize theo case lock; không xóa kết quả lịch sử.

Backend generic outbox API claim/ack không được claim dedicated V32_MSG_* và V32_EXTRACTION_DISPATCH. Backend tiếp tục nhận các event notification/invalidation khác, dedup theo event_id / idempotency_key, verify signature và event hash. Một outbox đã queue không có nghĩa người dùng hoặc hệ thống ngân hàng đã nhận.

## 7. Chạy offline trên Windows (bước đầu tiên)

Không copy đè thư mục đang chạy V30/V31. Giải nén thư mục mới; mở PowerShell tại DATA_AI:

    python -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -r requirements-dev.txt -r requirements-camunda.txt
    python -m scripts.check_camunda_v32
    python -m camunda.v32_worker --check
    python -m camunda.v32_extraction_worker --check
    python -m scripts.check_openapi_contract
    python -m pytest -q

Nếu PowerShell không cho Activate.ps1 thì chạy .\.venv\Scripts\python.exe thay python, không phải tắt policy toàn máy. Không để service workers chạy khi chỉ kiểm tra offline. Không chạy Flyway clean/repair. Không có migration V31/V32; /ready phải báo 30.

## 8. Kiểm chứng PostgreSQL thật trên clone (V33)

Sao lưu PostgreSQL và storage/exports/key cũ; clone thành data_unit_v30_test, trỏ .env mới tới clone, REQUIRED_FLYWAY_VERSION=30, APP_ENV=development/test, storage riêng. Không chép .env.example đè .env thật, không gửi secrets ra chat/GitHub.

    python -m scripts.verify_v30_database
    python -m scripts.verify_v32_database
    python -m scripts.verify_v32_database --write-smoke --confirm-test-db data_unit_v30_test
    python -m uvicorn app.main:app --host 127.0.0.1 --port 8001

    Invoke-RestMethod http://127.0.0.1:8001/health
    Invoke-RestMethod http://127.0.0.1:8001/ready

Script V32 mặc định read-only, kiểm schema V30 + toàn vẹn binding/payload của V32 events. Optional smoke bắt buộc local test clone, chèn synthetic case + binding + outbox, thử replay, claim, ack sai owner, ack đúng, sửa payload phải bị trigger từ chối; rollback transaction ngoài. Script này chỉ được kiểm cú pháp/--help ở môi trường đóng gói; kết quả DB thật phải do Tuấn chạy.

Để chạy V32 end-to-end trên môi trường test cần:
- Camunda 8.9 cluster cô lập. Deploy **V32 BPMN và V32 DMN**, không deploy bản gốc hay V31 đồng thời. Camunda Modeler validate layout, FEEL và subscriptions trên runtime. Shared job type giữa V31/V32 có thể bị activate nhầm rồi chờ lease; cô lập process/cluster là điều kiện bắt buộc.
- Backend/SSO tạo assignments, thực hiện signed API, endpoint bridge V32 và consumer generic outbox; Calculation Service thật, ClamAV configured, OCR dependencies. Không dùng dữ liệu công dân thật để test.
- API server đặt V32_FRESHNESS_SECONDS theo chính sách đã duyệt (số giây từ freeze, 60 đến 31536000). Không có giá trị default giả, thiếu cấu hình sẽ chặn bước export verify. SLA thực tế phải được owner xác nhận.
- API/worker dùng internal token và service assertion keys đã cấu hình. Tách credential/trust boundary của WORKFLOW_ORCHESTRATOR và DATA_AI_SERVICE. V32 dựa vào issuer/SSO tin cậy; bảo vệ vault và quyền DB; không cấp key ký service cho browser hoặc user front end.
- Worker shell 1, signed WORKFLOW_ORCHESTRATOR: V32_WORKER_ENABLE=YES, CAMUNDA_ORIGIN, CAMUNDA_DEFINITION_KEY, CAMUNDA_TENANT_ID, CAMUNDA_ACCESS_TOKEN, DATA_AI_ORIGIN, INTERNAL_SERVICE_TOKEN, V32_SIGNING_KID, V32_SIGNING_SECRET, V32_BRIDGE_ORIGIN, V32_BRIDGE_TOKEN. Issuer/audience khớp API; HTTPS hoặc localhost HTTP.
- Worker shell 2: same variables + V32_RELAY_BANK_ID=UNIT, chạy relay.
- Worker shell 3: V32_EXTRACTION_ENABLE=YES, DATA_AI_ORIGIN, CAMUNDA_DEFINITION_KEY, V32_RELAY_BANK_ID=UNIT, INTERNAL_SERVICE_TOKEN, V32_EXTRACTION_SIGNING_KID/SECRET. Không cần Camunda token.
- API server env được đọc khi khởi động; worker đọc os.environ trực tiếp, đặt ở shell/vault (không chỉ viết .env rồi mong worker tự load).

    python -m camunda.v32_worker --run
    python -m camunda.v32_worker --relay
    python -m camunda.v32_extraction_worker --run

Ba lệnh là ba tiến trình riêng. Để sandbox hẹp, --jobs chọn những job đã nghiệm thu. Mặc định worker không đăng ký G4. Không bật trên source V30 production. Token Camunda ngắn hạn cần rotate/restart worker, chưa có OAuth refresh tự động. Worker tuần tự và cấu hình lease tĩnh để kiểm thử; V33 mới benchmark/concurrency tuning.

## 9. Ma trận nghiệm thu V33 — bắt buộc chạy thật

| Test | Hành vi cần xác minh |
|---|---|
| Normal | Start/binding/Maker signal, scope readback, CLEAN intake, OCR, reconciliation, fresh bundle, calc, checker, G3 export |
| OCR outage | Failed result signature + stored receipt → fallback; chưa có pipeline row thì COMPLETED bị từ chối |
| Timeout | OCR callback đến sau fallback không được làm bước manual quay lại success; hồ sơ khác không nhận nhầm |
| Duplicate | Hai worker/relay song song, retry sau mất response, lease expired; không duplicate event, stale attempt không ack |
| Calc failure | Bridge BPMN_ERROR thật → failure durable → Boundary_CalcFailure → incident, không đi calc khi chưa xác nhận resolved |
| Input rejected | Sửa I/E/D, lịch P, bundle mới; không chạy recipe cũ |
| Provisional | Thiếu chứng từ → HOLD ref, không calculate final, không export/G4 |
| Request cutoff | Trước hạn, đúng hạn, sau hạn; cả race callback expiry và resubmit |
| Scope | Revoke consent trong lúc chạy; no cross-case/tenant operations |
| Review rework | Checker return/authority rejection, Maker sửa sau reopen hợp lệ; không ghi sự kiện human bằng worker |
| Reopen policy/evidence | Correlation đúng phiên tính; version cũ bị chặn; receipt mới phải có sau marker |
| Freshness | Cấu hình SLA thật; không kéo dài qua retry; package cũ chỉ lịch sử, không operational |
| Integrity | Thay byte/hỏng hash storage; dừng, outbox manual referral; không freeze/export/release |
| Security | HMAC nonce replay, role mismatch, token misbinding, unexpected variables, generic cache bypass |
| G4 | Luôn chặn V32; release riêng sau V33 |
| Load | 100 hồ sơ synthetic có scope/consent được phép, scanner/OCR thật, đo độ trễ, DB lock, IPC, storage and recovery |

## 10. Giới hạn và quyết định thiết kế cần xác nhận

- Đã triển khai code DATA-AI và worker; 18 Job Types vẫn cần **Backend Bridge/Calculation Service thực tế**. 14 local jobs gồm projection, kiểm tra và ghi nhận lifecycle, không phải 14 engine tính toán.
- G4 còn chặn. Outbox notification không đảm bảo ngân hàng nhận; cần generic Backend consumer và xác nhận nghiệp vụ. Signed resolution là attestation của owner, không chứng minh tự động đã sửa thuật toán tính toán. Retry calc thực mới kiểm chứng sửa lỗi.
- V30 DB triggers bảo vệ immutable version, nên review FROZEN chưa được Checker return không được tự mở khóa bằng service. Khi cấp thẩm quyền reject override, rework queue được tạo, nhưng Maker vẫn phải mở lại qua luồng hợp lệ trước khi sửa data. Với thay đổi policy trong review do owner yêu cầu, phải có Checker return hoặc open reopen hợp lệ trước khi gửi signal. Không giả mạo quyền con người chỉ để workflow “chạy qua”.
- Integrity stop được bảo vệ ở V32 và các API vận hành trọng yếu; không coi đó là DB-wide deny cho mọi truy cập SQL từ tài khoản đặc quyền. Phân quyền DB và các API Backend mở rộng phải kiểm tra V33. Không xóa, sửa hash, hoặc che giấu lịch sử.
- Worker không thể đảm bảo atomic commit PostgreSQL + Camunda broker như một transaction duy nhất. Durable receipt, command dedup, guarded callback và lease recovery giảm trùng; response uncertain/DEAD_LETTER phải đối chiếu trước khi xử lý tay. Broker publish không đồng nghĩa correlate. Không tự động retry cửa sổ quá hạn.
- Freshness SLA do nhóm policy cung cấp; mốc tính từ freeze là quyết định thiết kế V32 cần họ xác nhận. Dossier limit đếm tổng trang ảnh/PDF và record CSV; Word là intake riêng. End-to-end, tốc độ, lease recovery/concurrency, TLS, scanner, form/assignment, Flyway/view SQL thật và tương thích Camunda FEEL chưa kiểm thử trực tiếp tại môi trường này.
- Dữ liệu 100 hồ sơ đang ở PostgreSQL/storage local của Tuấn không có trong source zip. Nguồn demo cũ giữ lại script/sample_data, nhưng demo preview bị khóa readiness trong source; V33 cần fixture synthetic hợp lệ có scope thực sự xác minh, không bỏ guard chỉ để demo.
- Gói ZIP sạch loại trừ .env, .venv, runtime storage, exports, pg_dump, private PDF. Bảo toàn backup và khóa cũ. Không deploy hoặc xóa DB đang chạy.

## 11. Kết quả kiểm thử đóng gói

516 test PASS (467 V31 + 49 V32); 6 warnings. Kiểm tra XML/DMN IDs, 33 job types, 119 sequence flows, 8 boundaries, 3 decisions, DI guards, 30 checksum migration, OpenAPI; tất cả đạt offline. Bằng chứng lệnh và kết quả trong docs/V32_TEST_EVIDENCE.txt. Môi trường test Python offline sử dụng dependencies sẵn có; không có server PostgreSQL hoặc Camunda/Backend thật. Chưa nghiệm thu live DB hoặc load.
