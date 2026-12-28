# DATA & AI — V33 / Camunda bước 3: nghiệm thu và bàn giao

**Người phụ trách:** Phạm Anh Tuấn — DATA & AI  
**Bản source:** 10.3.0 (V33), kế thừa V32. **Flyway: V30**, không có migration V31, V32, V33.  
**Ngày đóng gói:** 28/12/2026.  
**Trạng thái:** các kiểm thử offline và kiểm tra tĩnh đạt; tích hợp thật đang chờ môi trường test của nhóm. Không phải release tín dụng production.

## 1. Quyết định kiến trúc

Giữ một PostgreSQL dùng chung DATA & AI và Backend; không Neon, không database riêng cho Affordability, không tạo thêm các bảng "Camunda history" duplicating DB. 22 bảng vật lý (21 bảng nghiệp vụ/kỹ thuật, 1 bảng Flyway), 54 compatibility views. 30 file SQL migration V1–V30 giữ nguyên từng byte so với baseline V32. Không chạy DROP, clean, reseed database đang sử dụng.

- DATA & AI sở hữu hồ sơ, chứng từ, scanner, OCR, dữ liệu trích xuất, kiểm tra nguồn, đối chiếu, version, audit và các receipt. Các command lifecycle dùng workflow_outbox_events (logical view trên workflow_records); lưu receipt bất biến cùng case và binding.
- Camunda giữ trạng thái quy trình, biến opaque, timer, human task và BPMN error. Không biến Camunda thành nơi chứa hồ sơ khách hàng hoặc các chứng từ. Camunda broker vẫn cần persistence nội bộ của nó; không phải một database nghiệp vụ thứ hai do DATA & AI quản lý.
- Backend/SSO sở hữu phân quyền, scope, consent, tạo/điều phối hồ sơ, user-task authorization, bridge gọi DATA và Business Engine. Không có backend giả trong bản này.
- Financial/Business Engine tính tỷ lệ, khả năng trả nợ, stress scenario, ngưỡng chính sách, schedule. DATA lưu và xác thực các kết quả có provenance/hash; không tự tạo quy tắc tín dụng, không cho vay.
- G3 Shadow = đối chiếu thử nghiệm, không cấp tín dụng. G4 = bàn giao nghiệp vụ thực, mặc định bị chặn cả worker và ghi gate. Một lần chạy test thành công không tự cấp phép G4.

## 2. Sơ đồ vận hành đã đồng bộ

```mermaid
flowchart TD
  A[Maker / Backend SSO] --> B[Camunda orchestrator: pinned V33 BPMN]
  B --> C[V33 worker: bounded polling]
  C -->|Signed job authorize/project/verify| D[DATA & AI API 10.3.0]
  C -->|Idempotency key| E[Backend bridge]
  E --> F[Business / Financial Engine]
  E --> D
  D --> G[(PostgreSQL V30: 22 physical tables)]
  D --> H[Private evidence storage + real ClamAV]
  D --> I[Durable outbox]
  I --> J[V32 extraction worker / V33 message relay]
  J --> D
  J --> B
  D --> K[Checker-confirmed evidence package / G3 shadow]
  K --> L[G4: blocked until separate operational release]
```

BPMN phát hành nằm trong camunda/v33/income-affordability-analysis_v1.1_v33.bpmn. DMN cùng deployment là camunda/v33/unit_v33_routing.dmn. Chúng giữ nguyên process ID, job contract DATA_AI_CAMUNDA_V32, 119 sequence flow, 8 boundary event, 33 job types. **Ba calledDecision đã đặt bindingType="deployment"**: cùng phiên bản decision trong deployment đó, không trôi sang DMN mới hơn. Deploy BPMN và DMN *cùng một lần* lên cluster test; sử dụng processDefinitionKey mới, không migrate instance đang sống. V31/V32 files vẫn giữ lại để đối chiếu; không dùng worker V31/V32 orchestrator cạnh V33 cho cùng job type/tenant.

- 14 job DATA thực thi/kiểm chứng tại DATA.
- 18 job bridge cần Backend/Engine thực; worker không giả lập kết quả.
- 1 job bank.handoff.operationalCreditDecision bị deferred (G4).
- Message relay và extraction consumer chạy riêng. Không tăng concurrency OCR theo worker Camunda một cách tự động.
- REST metadata /v2/process-definitions/{key}, XML /v2/process-definitions/{key}/xml và process instance /v2/process-instances/{key} là các endpoint readback 8.9. Metadata/index phục vụ eventual consistency: deployment mới có thể chưa readback được; chờ và kiểm tra lại, không bỏ qua guard.
- Worker V33 xác thực metadata: ID/key/tenant. SHA-256 XML phải đúng byte của BPMN phát hành (không lưu lại BPMN qua editor rồi sửa format mà vẫn dùng hash cũ). Pin DMN bằng deployment binding; bằng chứng deploy cả DMN trong cùng deployment và test quyết định thật vẫn bắt buộc.

Tham chiếu tài liệu chính thức:
- https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/get-process-definition/
- https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/get-process-definition-xml/
- https://docs.camunda.io/docs/8.9/apis-tools/orchestration-cluster-api-rest/specifications/get-process-instance/
- https://docs.camunda.io/docs/components/best-practices/modeling/choosing-the-resource-binding-type/

## 3. Bước 3 đã thay đổi gì, bằng chứng ở đâu?

| Hạng mục | File | Tác dụng / điều kiện |
|---|---|---|
| V33 BPMN và DMN | camunda/generate_v33.py; camunda/v33/ | Pin 3 decision theo deployment. Không thay đổi node, flow, contract, dữ liệu. |
| Static check | scripts/check_camunda_v33.py | Kiểm tra graph và task mapping từ V32, thay đổi XML đúng 3 bindings, DMN hash, 30 migration hashes. |
| Worker V33 | camunda/v33_worker.py | 4 lane mặc định, tối đa 8, mỗi lane tuần tự theo nhóm loại job, một activation tối đa 1 job/type. Backoff bị giới hạn, lỗi một lane không ngăn lane khác. Dừng SIGINT/SIGTERM chờ lượt hiện tại; không tự kích hoạt G4. |
| Hợp đồng đã deploy | camunda/v33_worker.py:verify_deployed | GET-only kiểm tra key/tenant/process ID và SHA-256 XML trước activation/relay. Không tự deploy. |
| Xác thực HMAC per-key | app/security.py:parse_assertion_key_policies, enforce_assertion_key_policy; app/main.py:_authenticate_internal_request | HMAC hợp lệ không còn đủ để tự đổi vai trò hoặc scope khi policy bật. Mỗi key khớp allowlist actor, roles, scope; map đủ tất cả key, không wildcard, không secret dùng chung. Guard trước lưu nonce, idempotency replay. Staging/production bắt buộc policy. |
| Readiness production | app/production_readiness.py; app/config.py | Chặn cấu hình thiếu/malformed policy; giữ TLS, KMS, scanner, PII, private volumes, scope-consent của bản trước. |
| Export version | app/main.py: record_case_workflow_release_gate, create_case_workflow_export_package, download_case_workflow_export_package | Phải version hiện hành, trạng thái Checker-confirmed, snapshot hash, không reopen; download kiểm tra scope/consent hiện tại và file ở đúng export dir, chặn link/reparse và SHA-256 sai. Version cũ vẫn tồn tại trong audit, không dùng như package hiện hành. |
| G3 Shadow recheck | app/camunda_v32.py:verify_shadow_package, job | Kiểm lại cả authorize và verify: version/G3/package/product/policy, latest completed Business Engine receipt/output hash, current schedule/bundle, freshness. Ghi V32_SHADOW_BRIDGE_VERIFIED bằng operation key bất biến, lưu ref bridge và hash gói. Không khẳng định external shadow ledger đã nhận nếu chưa xác minh với Bridge. |
| G4 | app/config.py: v33_allow_g4_gate_record; app/main.py; camunda/v33_worker.py | Flag mặc định false, API ghi gate chặn; cần authority riêng, G3/version và receipts. Job deferred vẫn chặn cho dù riêng việc ghi gate được cho phép sau governance. Không bật flag để ép quy trình chạy qua. |
| 100 hồ sơ | scripts/seed_v33_acceptance.py; scripts/seed_local_demo.py; scripts/v33_test_guard.py | Sinh 100 hồ sơ, mỗi hồ sơ 5 chứng từ, 300 giao dịch trong CSV; seed DB chính xác chỉ trên disposable loopback DB V30 có tên _v30_test và path storage/export riêng. Không chạy preview, không tạo CLEAN/consent/review/approval giả. |
| Benchmark | scripts/benchmark_v33_offline.py; reports/V33_OFFLINE_BENCHMARK.json | Chạy chính extract_words, extract_labeled_fields, classify_document, classify_transaction. Đối chiếu truth độc lập từ fixture generator ở mức synthetic. |
| Preflight | scripts/v33_preflight.py; contracts/v33-backend-readiness.example.json | Tách PASS/BLOCKED; xác nhận schema/outbox audit, thật API/scanner, pinned Camunda, Bridge khai báo đủ 18 job và engine ready. Khai báo Bridge không thay thế test từng job. |
| Đối chiếu 100 hồ sơ đã chạy | scripts/verify_v33_acceptance.py | Read-only đối chiếu UUID, hash chứng từ gốc, binding, event hash, dead-letter, scan/processing và process state thực. Không tự ghi PASS end-to-end, không thay thế đối chiếu terminal node/incident/receipt. |
| Kiểm thử hồi quy | tests/test_camunda_v33.py; tests/test_v9_2_3_signed_idempotency_integration.py; tests/test_v9_5_2_production_hardening.py | Test mới: quyền ký, pin deploy, bounded lane, scanner/bridge, test DB guard, fixture native, G3/stale/export, G4. Fixture test cũ cập nhật policy hợp lệ, không bỏ test cũ. |

### Luồng Boundary_CalcFailure được bảo vệ như thế nào?

1. Financial Engine/Bridge thực hiện tính toán theo schedule và financial input bundle. DATA kiểm tra scope/consent, bundle hash, schedule và receipt có đúng case/process/version. Không tự tính thay.
2. Lỗi nghiệp vụ xác định DETERMINISTIC_CALC_FAILURE khác timeout/network. Worker gửi phase=failure; DATA ghi V32_JOB_FAILURE (operation key, input digest, schedule, error code) trước. Không gửi BPMN error nếu ghi DB không thành công.
3. Camunda mới vào Boundary_CalcFailure, Task_CalcHoldIncident; DATA tạo V32_CALC_INCIDENT và V32_INCIDENT_FAILURE_LINK, không tạo incident hai lần cho cùng failure. Hồ sơ HOLD.
4. BUSINESS_ENGINE giải quyết incident và ký signal INCIDENT_RESOLVED, đúng incident/receipt/schedule/scope/binding. Lưu V32_MSG_INCIDENT_RESOLVED, relay publish message với key đúng phiên. Không chấp nhận event của process khác.
5. Guard verifyResolution kiểm lại incident, schedule và input hiện hành. Nếu dữ liệu không còn hợp lệ, chặn và thực hiện luồng rework có governance. Nếu hợp lệ mới thử tính lại. Business Engine receipt phải mới hơn marker lỗi/đổi evidence/policy.
6. Sau tính lại, Maker/Checker review tách biệt, version/snapshot đúng, export/hash/freshness, G3 shadow. G4 không thể bị kích hoạt tự động.

Các bảng/view liên quan: cases, documents, transactions, case_financial_input_bundles, case_proposed_schedule_references, case_business_engine_receipts, case_workflow_bindings, workflow_outbox_events, case_analysis_versions, case_governance_events, case_workflow_reopens, case_workflow_release_gates, case_workflow_export_packages, case_history, case_audit_chain. Các view đóng gói trong 22 bảng vật lý; không cần tạo riêng một bảng incident vì immutable event đã đủ lưu correlation, refs, trạng thái, attempts và lịch sử. Camunda và DATA chịu trách nhiệm hai tầng khác nhau; việc retry phải được hai bên đối chiếu.

## 4. Kiểm thử đã chạy thực tế trong môi trường đóng gói

### 4.1. Hồi quy

- 542 test passed, 0 failed, 6 warning deprecation từ trường bank_id lịch sử. 516 test V32 + 26 test V33. Hai test fixture production được bổ sung key policy; không loại test cũ.
- OpenAPI checked-in khớp chính xác runtime 10.3.0; không đổi request/response route V32. Kết quả reports/V33_OPENAPI_CHECK.txt.
- Graph/BPMN 33 job, 119 flow, 8 boundaries, 3 DMN deployment bindings; 30 migration hash pass. Kết quả reports/V33_STATIC_BPMN_CHECK.json.
- Kiểm thử logic service/worker gồm mock/fake store/SQLite ở những chỗ vốn có. Không giả là PostgreSQL runtime.
- 100 case directories, 500 file tổng hợp được materialize thật và so SHA-256 với plan; không chứa hồ sơ cá nhân thật. Kết quả reports/V33_FIXTURE_GENERATION.json.

### 4.2. Benchmark 100 hồ sơ tổng hợp

| Chỉ tiêu | Đo thật |
|---|---:|
| Hồ sơ | 100 |
| Chứng từ | 500 |
| PDF có lớp text | 400 file, 1.000 trang |
| Loại PDF gợi ý đúng theo fixture | 400/400 |
| CSV | 100 file, 30.000 giao dịch |
| Phân loại giao dịch theo nhãn fixture | 30.000/30.000 |
| Kiểm tra số dư CSV | 30.000/30.000 |
| Trường net salary có bbox và đúng số | 600/600 |
| Đối chiếu số tiền phiếu lương/sao kê theo truth | 600/600, 10 chênh lệch |
| Giao dịch phụ bị gán nhầm salary candidate | 0 |
| Giao dịch tự trở thành income eligible | 0 |
| Mẫu scan, blur, mixed (thêm ngoài 100 native cases) | 3 PDF × 6 trang, 18/18 net salary đúng |
| Mức thời gian native dossier p50/p95 | 0.055s / 0.061s |
| Tổng wall time gồm 3 PDF raster bổ sung | 43.512s |

Lưu ý: số liệu này dùng dữ liệu tổng hợp, bộ nhãn từ generator, không phải gold corpus thật; kiểm tra salary crosscheck trong benchmark chỉ là so giá trị sau trích xuất/CSV, không phải xác nhận toàn bộ matching ledger DB. OCR raster sử dụng Tesseract eng ở môi trường đóng gói; nhãn lương trên fixture có tiếng Anh; PDF mixed có 3 trang text và 3 trang raster. Chưa kiểm chứng độ chính xác OCR tiếng Việt trên dữ liệu thật hay chất lượng model AI trên ngân hàng thực. Không lấy tỷ lệ này làm SLA production. Các thời gian không bao gồm API, DB, scanner, network, review, Camunda hoặc Business Engine. Kết quả được lưu tường minh theo native/raster trong reports/V33_OFFLINE_BENCHMARK.json.

### 4.3. Những gì CHƯA được chạy thật

Máy đóng gói không có PostgreSQL server, Flyway executable, Camunda cluster/Backend/Financial Engine/ClamAV live. Không có chứng từ thật hoặc QA corpus ngân hàng. Vì vậy không có:
- Flyway validate/migrate trên DB clone thật, PG constraints/concurrency/rollback/backup-restore thực tế.
- Scan malware live, toàn bộ pipeline DB OCR và rerun 100 hồ sơ, tác vụ Backend/SSO/callback.
- Deploy BPMN/DMN và chạy process instances thật, timers/event correlation/end states thật.
- G3 bank sign-off; G4 operational release; performance DB/Camunda. Không đánh dấu đã xong những mục này.

reports/V33_PREFLIGHT_OFFLINE.json ghi BLOCKED với 5 môi trường chưa kiểm chứng (key policy live, PostgreSQL, scanner/API, deployed BPMN, Backend/Finance Bridge). BLOCKED là trạng thái trung thực, không phải PASS.

## 5. Thiết lập trên Windows / clone test trước khi chạy

### 5.1. Bảo vệ DB đang dùng

1. Sao lưu DB đang dùng bằng pg_dump phù hợp version PostgreSQL (máy Tuấn đã có pg_dump 19); dừng thao tác ghi trong lúc tạo backup nhất quán, sao lưu folder lưu chứng từ, export và key references tương ứng. Không lưu secret đã giải mã/Git. Có thể tham khảo scripts/backup_postgres.sh, backup_week9_bundle.sh và restore_postgres.sh; Linux scripts cần môi trường shell phù hợp.
2. Tạo DB riêng chỉ cho kiểm thử, ví dụ data_ai_v30_test; có thể dựng fresh bằng V1–V30 hoặc restore bản clone phi sản xuất đã được phép. Không seed thẳng vào DB chính. Backup/restore là điều kiện nghiệm thu, không chỉ tạo file dump.
3. Trong pgAdmin kiểm tra đúng tên DB/connection. Flyway validate/migrate dùng thông tin kết nối clone, schema data_ai và lịch sử chuẩn của dự án. Nếu đang V30 rồi, validate thôi; không có V33 SQL.
4. Bắt buộc dùng folder test riêng, như D:/DATA_AI_QA/data_ai_v30_test/storage và D:/DATA_AI_QA/data_ai_v30_test/exports. Hai folder không nằm lồng vào nhau. Không sử dụng thư mục thật, không copy trực tiếp source qua source thật.
5. Chỉ đặt APP_ENV=test ở bản clone, REQUIRE_SCOPE_CONSENT=true, cấu hình ClamAV thật và CUSTOMER_NAME_KEYS riêng của clone/đúng key khôi phục nếu clone đã mã hóa. Không tạo khóa mới rồi thay khóa thật.

### 5.2. Cài dependency và kiểm tra offline

Giải nén ZIP sang folder mới, vào DATA_AI. Dùng môi trường Python riêng (không chép .venv từ source cũ). Với PowerShell có thể gọi python trong .venv trực tiếp nếu execution policy chặn Activate.ps1:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt -r requirements-camunda.txt
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m scripts.check_camunda_v33
.\.venv\Scripts\python.exe -m scripts.check_openapi_contract
.\.venv\Scripts\python.exe -m camunda.v33_worker --check
.\.venv\Scripts\python.exe -m scripts.v33_preflight
```

Preflight offline exit 2 là dự kiến vì live chưa kiểm; không phải lỗi pytest. Kiểm Tesseract bằng tesseract --list-langs; cần vie + eng để chạy OCR tiếng Việt thực. Benchmark tái lập:
```powershell
.\.venv\Scripts\python.exe -m scripts.benchmark_v33_offline --output reports\V33_LOCAL_BENCHMARK.json
```

Nếu Tesseract chưa có, có thể chạy --no-raster để chỉ đo native; không tính là đã chạy raster. Dữ liệu PDF sinh bằng DejaVu Sans đi kèm (license trong sample_data/fonts); ReportLab 4.4.10 dùng khi đo. Hãy sinh plan mới trên chính môi trường chạy seed để tránh sai hash nếu phiên bản generator/dependency khác; không ép bỏ qua hash.

### 5.3. Chuẩn bị 100 hồ sơ trên máy Tuấn

Mặc định command sinh plan hoặc tài liệu nhưng **không kết nối DB**:
```powershell
.\.venv\Scripts\python.exe -m scripts.seed_v33_acceptance --run-id QA02 --plan qa\QA02_plan.json --fixture-dir qa\QA02_documents
```
- QA02_documents phải là thư mục mới. 100 folder, 5 file/folder; file plan có case UUID, external_case_id, hash, 6 tháng truth, số chênh lệch dự kiến. Tạo dữ liệu synthetic, không phải mẫu giấy vay thật.
- sample_data/v33_acceptance_plan_QA01.json là minh họa plan đã chạy trên môi trường đóng gói. Tạo QA02 mới trên máy riêng. Cùng run ID và cùng phiên bản generator tạo cùng ID/hash; không overwrite plan khác.
- 100 hồ sơ không tự xuất hiện trên PostgreSQL người lấy ZIP. Cần chạy seed vào DB test. Không upload secrets/data thật lên Git.

Ví dụ **chỉ khi đã xác nhận clone**: copy .env.example thành .env tại folder mới, sửa DATABASE_URL, STORAGE_DIR, EXPORT_DIR, APP_ENV=test, REQUIRE_SCOPE_CONSENT=true, CUSTOMER_NAME_KEYS, scanner đúng môi trường test. Mẫu URL cấu trúc: postgresql+psycopg://<test_user>:<test_password>@localhost:5432/data_ai_v30_test?options=-csearch_path%3Ddata_ai. Không lưu mật khẩu thật trong tài liệu/Git.

```powershell
.\.venv\Scripts\python.exe -m scripts.verify_v30_database
.\.venv\Scripts\python.exe -m scripts.verify_v30_database --write-smoke --confirm-test-db data_ai_v30_test
.\.venv\Scripts\python.exe -m scripts.verify_v32_database --write-smoke --confirm-test-db data_ai_v30_test
.\.venv\Scripts\python.exe -m scripts.seed_v33_acceptance --run-id QA02 --plan qa\QA02_plan.json --write --confirm-test-db data_ai_v30_test
```

Smoke V30/V32 có rollback ngoài cùng, chỉ clone. Seed 100 ghi thật vào clone; có khóa transaction mỗi hồ sơ, kiểm duplicate và tài liệu gốc, sau đó đọc lại đủ 100 case + 500 file/hash. Nếu partial hoặc file/hash lệch, dừng và điều tra, không drop/bypass. Seed không chạy OCR preview, consent false, NOT_SCANNED/PENDING; Maker/Checker test và scope attestor thật cần thao tác bằng quyền đã cấp. Source chỉ ghi tag scope UNIT (không tạo bank catalog), namespace DEMO-V33-QA02 phân biệt bộ dữ liệu. Chứng từ có ngày phân tích mô phỏng 25/12/2026; nếu test policy có clock khác cần thống nhất test date.

## 6. Tích hợp Backend/Camunda thực tế

### 6.1. Backend phải đồng ý wire contract

- Deploy service DATA 10.3.0: `python -m uvicorn app.main:app --host 127.0.0.1 --port 8001`; /health, /ready cần ready, Flyway 30, scanner trả version thật. Dùng TLS khi không loopback.
- Backend deploy endpoint POST /api/v1/camunda/v32/execute theo contracts/camunda-v32-job-contract.json, V32 handoff và existing signed DATA API. 18 tasks yêu cầu bridge đều cần triển khai; Idempotency-Key chính là V32 operation key, phải trả lại kết quả đúng nếu replay giống nhau và reject payload khác. Không truyền PII qua biến Camunda.
- Endpoint mới **GET /api/v1/camunda/v33/readiness** do Backend bổ sung; đây là yêu cầu handoff, không phải API tồn tại sẵn. Bearer riêng bridge token, JSON đúng contracts/v33-backend-readiness.example.json; phải kiểm tra thật readiness tài chính, 18 job types và operational_release_enabled=false; không hardcode báo ready khi service chưa sẵn.
- HMAC per key: SERVICE_ASSERTION_KEYS JSON mapping key ID tới secret riêng ≥32 byte; SERVICE_ASSERTION_KEY_POLICIES mapping *đúng tập key* tới object roles, banks, actors. Trong production/staging bắt buộc cấu hình. Với một đơn vị, bank scope UNIT. Không dùng wildcard. Key orchestrator chỉ WORKFLOW_ORCHESTRATOR, actor camunda-v32-worker; key extractor chỉ DATA_AI_SERVICE, actor data-ai-v32-extractor. Các key còn lại riêng cho Maker, Checker, BACKEND_SCOPE_ATTESTOR, BACKEND_DATA_INGESTOR, BUSINESS_ENGINE, BANK_POLICY_OWNER, NAMED_AUTHORITY, RELEASE_AUTHORITY; khai báo roster thực được phép. Không cấp cho orchestrator khóa Maker, Checker hoặc authority. Preflight yêu cầu 10 vai trò dedicated; kiểm key/secret worker và policy scope UNIT. Không giải phóng G4 bằng việc thêm role.
- Dùng cùng issuer/audience, token internal và timestamp có đồng bộ đồng hồ; nonce mới mỗi lần, operation key/idempotency key giữ nguyên theo logical command; kiểm soát replay trước route. Tách secret quản lý, rotate/restart worker khi token hết hạn (chưa có OAuth refresh tự động).

### 6.2. Camunda deployment (test only)

Deploy camunda/v33/income-affordability-analysis_v1.1_v33.bpmn và camunda/v33/unit_v33_routing.dmn *trong cùng deployment* (đúng tenant test). Lấy processDefinitionKey numeric chính xác và xác minh hash (reports/V33_STATIC_BPMN_CHECK.json). Không thay process ID, job types hoặc DMN IDs trong handoff. Khi start từng hồ sơ, Backend tạo correlation key ngẫu nhiên dạng v32:<uuid> trước start và bind chính xác case ID, process instance key, definition key, scope; không lấy id của hồ sơ này để gọi hồ sơ khác.

Cấu hình shell worker theo .env.example và mục 6 của V32 handoff: CAMUNDA_ORIGIN, CAMUNDA_DEFINITION_KEY, CAMUNDA_TENANT_ID, CAMUNDA_ACCESS_TOKEN (test cluster/tenant riêng), DATA_AI_ORIGIN, INTERNAL_SERVICE_TOKEN, V32_SIGNING_KID/SECRET, V32_BRIDGE_ORIGIN/TOKEN, V32_RELAY_BANK_ID=UNIT, V32_EXTRACTION_SIGNING_KID/SECRET. Biến freshness V32_FRESHNESS_SECONDS phải là policy test được thống nhất, đặt ở API service environment; không tự kéo dài freshness version đã tồn tại.

Chạy preflight với cả settings DATA (clone) và env worker:
```powershell
.\.venv\Scripts\python.exe -m scripts.v33_preflight --live --confirm-test-db data_ai_v30_test --output qa\QA02_preflight.json
```

Chỉ sau PREFLIGHT_PASS_NOT_END_TO_END mới bật worker. Nếu BLOCKED, xem check nào thiếu và giao đúng owner; không skip guard. Nhắc lại preflight chỉ read-only, không chứng minh Camunda đã thực thi. Worker còn kiểm API /health,/ready, Bridge readiness (khi chạy bridge jobs), pinned metadata/XML trước khi polling. Mỗi chức năng một terminal:

```powershell
# Terminal 1 — orchestrator, không chạy song song với V32 orchestrator
$env:V33_WORKER_ENABLE="YES"
$env:V33_TEST_CLUSTER_CONFIRMED="YES"
.\.venv\Scripts\python.exe -m camunda.v33_worker --run --concurrency 4
```
```powershell
# Terminal 2 — relay; cùng config orchestrator, scope UNIT
$env:V33_WORKER_ENABLE="YES"
$env:V33_TEST_CLUSTER_CONFIRMED="YES"
.\.venv\Scripts\python.exe -m camunda.v33_worker --relay
```
```powershell
# Terminal 3 — OCR/extraction consumer, key DATA_AI_SERVICE riêng
$env:V32_EXTRACTION_ENABLE="YES"
.\.venv\Scripts\python.exe -m camunda.v32_extraction_worker --run
```

Khởi động với một lane nếu DB test nhỏ, sau khi đo queue, lock, API latency, DB pool mới tăng 2–4, không quá 8. Đây là bounded concurrency, không phải benchmark thông lượng broker thật. V32 extraction worker lease 30 phút, mỗi doc request tối đa 900s; benchmark thật cần đo hồ sơ nặng, đảm bảo lease/outbox/timeout phù hợp; không điều chỉnh tùy tiện trên production.

### 6.3. Ma trận nghiệm thu 100 hồ sơ

Seed tạo 100 hồ sơ dữ liệu gốc. Trên clone, QA/Backend thực hiện hoặc tạo điều kiện test theo nhóm sau; **đây là kế hoạch nghiệm thu, không phải kết quả đã chạy**, mỗi nhóm lưu event/instance IDs cùng chứng từ đối chiếu. Không tạo fake CLEAN hoặc chỉnh sửa audit để pass.

| Hồ sơ (đuôi ID) | SL | Tình huống test thật | Bằng chứng cần thu |
|---|---:|---|---|
| 001–020 | 20 | Happy path G3: consent test xác thực, scan, OCR, Maker, Checker, valid Engine receipt, export | package snapshot/hash, G3 record cùng version/policy/product, V32_SHADOW_BRIDGE_VERIFIED, external bridge receipt, shadow branch; post-export vẫn có thể ACTIVE vì timer |
| 021–030 | 10 | Rerun upload/extraction, HTTP timeout sau commit, gửi trùng operation key | Không nhân bản evidence/transactions/receipt, cùng op/hash, same case; dead letter/ack uncertain được reconcile |
| 031–040 | 10 | Không consent/ngoài scope | EndEvent_BlockedNoConsent hoặc EndEvent_OutOfScope; không OCR hoặc tính toán sai quyền |
| 041–050 | 10 | Thiếu chứng từ, bổ sung đúng hạn/không đúng hạn | evidence_request + resubmission event đúng request/binding; quá hạn V32_EVIDENCE_EXPIRED; provisional HOLD không export/G4 |
| 051–060 | 10 | Financial Engine deterministic calculation failure | V32_JOB_FAILURE, V32_CALC_INCIDENT, V32_INCIDENT_FAILURE_LINK; signal sai phải reject; đúng resolution mới thử calc mới |
| 061–070 | 10 | OCR outage/message trễ/timeout | V32_EXTRACTION_FALLBACK/CANCELLED, delayed extraction không hồi sinh nhánh, lỗi integrity theo nhánh riêng |
| 071–080 | 10 | Maker/Checker return + Named Authority override accept/reject + đổi evidence/policy + reopen | version cũ bất biến, authority decision và application receipt đúng version nếu override, V32_REWORK/REOPEN marker, stale export reject; receipt/version mới |
| 081–090 | 10 | Integrity: sửa *bản sao test* hoặc hash mismatch; data version không còn fresh | V32_INTEGRITY_STOP/ASYNC_INTEGRITY hoặc V32_POST_EXPIRED, manual handoff chỉ yêu cầu xử lý; khôi phục bản file test gốc trước kiểm tra hash dataset |
| 091–100 | 10 | RBAC/khóa ký sai role, sai case/binding/tenant, G4 request | 401/403/404/409 theo nhánh, không state mutation; V33_G4_RELEASE_NOT_ACCEPTED hoặc deferred job, không tín dụng tự duyệt |
| **Tổng** | **100** | | |

Mỗi case test phải được gắn đúng process key; người test ghi lại expected route/actual route, exact task ID, input version/error, response, timestamp UTC, expected/actual event ref, kết quả hash và owner. Với 100 hồ sơ có dữ liệu gốc như nhau về loại file nhưng số liệu khác, QA có thể điều chỉnh test condition bằng các API/quy trình cho phép, không sửa bản ghi bất biến. Test hồi quy negative riêng không được dùng thông tin khách hàng thật. Case 010,020,...,100 có 1 chênh lệch salary generator; Maker phải review như nghiệp vụ, không auto-accept.

Sau luồng chạy:
```powershell
.\.venv\Scripts\python.exe -m scripts.verify_v33_acceptance --run-id QA02 --plan qa\QA02_plan.json --confirm-test-db data_ai_v30_test --camunda --output qa\QA02_actual_evidence.json
```
Script đối chiếu 100 UUID/500 chứng từ original và hash, chỉ scoped case IDs, binding/immutable outbox hash, G4 gate presence, processing/scan counts, dead letters và process instances đúng tenant/definition. Cho phép tài liệu bổ sung sau seed, không ghi đè original; bộ xác minh sẽ báo BLOCKED nếu hồ sơ test không còn đủ hoặc hash gốc sai. Với test integrity có chủ ý, lưu log/event trước, phục hồi file gốc của clone rồi đối chiếu original hash; không sửa history. Exit 0 của script là "evidence collection đủ 100 binding và readback", không phải pass end-to-end: state ACTIVE/COMPLETED/CANCELED chỉ describe process state; cần kiểm actual element/branch, hậu kiểm timer, signed callback và external receipt. Không đánh dấu hoàn tất từ trạng thái ACTIVE chung chung.

## 7. Tiêu chí chốt trước khi dùng thực tế

| Điều kiện | Owner | Trạng thái tại đóng gói |
|---|---|---|
| Source regression, static XML, API contract, migration hashes, synthetic benchmark | DATA & AI (Tuấn) | PASS offline |
| Flyway validate, fresh+upgrade test, V30/V32 write smoke rollback, 22 tables/54 views thực, typed FK, audit/nonce/idempotency concurrency | DATA & AI + DBA | Chờ PostgreSQL test |
| 100 hồ sơ seed đúng, scanner thực, OCR vie+eng trên ảnh/chứng từ độc lập, ledger/matching/duplicate, PII/retention, data accuracy | DATA & AI + QA | Chờ full DB/scanner |
| 18 Bridge job implementations, authenticated readiness & role isolation, auth replay/timeout | Backend + DATA | Chờ Backend |
| Deploy V33 BPMN + DMN, job lease, timers, boundary errors, messages, process correlation, task ownership | Camunda + Backend + QA | Chờ cluster test |
| Schedule, residual/stress/threshold, scenario and policy refs, failure+recalculation | Financial Engine + PO | Chờ Engine và policy hợp lệ |
| G3 shadow: thống nhất policy, external reference/receipt, so sánh độc lập | Bank/PO + Backend | Chờ authority |
| Backup/restore trên clone gồm storage + DB + keys, kiểm file hash và truy cập; đo pg locks, CPU, p95, dead letter/queue | DBA + DevOps + DATA | Chờ test thực |
| G4 operational handoff + authority release | Release Authority + Backend/Bank | BLOCKED, không mở tự động |

Stop rule: bất kỳ dữ liệu mất/nhân bản, mismatch case/hash, receipt cũ, bypass Maker/Checker, replay signed assertion thành công, marker hết hạn vẫn export, message sai process được correlate, scan không rõ mà OCR được tin cậy, G4 chạy khi chưa release, hoặc backup restore không phục hồi đúng → FAIL và không phát hành production. Để xử lý timeout uncertain, đối chiếu operation key/event/receipt và broker trước khi retry; tránh manual mark delivered. Không xoá outbox/history để làm sạch kết quả. Hệ thống phân tán không thể có một atomic transaction chung giữa PostgreSQL và Camunda; consistency dựa trên idempotency, outbox, verify-after-bridge, reconciliation, ownership. Phải có alert và người phụ trách dead-letter.

## 8. Bản giao cho nhóm

- ZIP source V33, chứa cả source V31/V32 trước, model V33, runbook này, reports thực tế, plan mẫu QA01 và bộ test.
- Không có .env thật, password/token/key, database dump hoặc chứng từ khách hàng thật. Open font được đi kèm để tạo fixture trên Windows. Không commit _local_backups, exports, storage, .venv hay QA documents vào Git.
- Source ready để nhóm ghép TEST, không phải tuyên bố đã nghiệm thu production. Giữ nguyên schema V30. Chỉ mở G4 sau nghiệm thu chung và thiết kế/hợp đồng bàn giao production thực từ phía Backend/bank; source hiện vẫn cố ý giữ deferred worker.
- Nếu khi tích hợp thực xuất hiện lỗi, gửi log /ready, output Flyway validate, QA02_preflight.json, QA02_actual_evidence.json, BPMN definition key/tenant (không secret) và case UUID không PII để fix theo evidence.
