// Frontend must call Spring Boot, not this DATA-AI service directly.
// Spring Boot should proxy these routes after authenticating the signed-in user.
export type DataAiDocument = {
  id: string; case_id: string; original_filename: string; sha256: string;
  document_type: string; layout_code: string; evidence_status: string;
  processing_status: string; page_count: number;
};

export async function uploadEvidence(caseId: string, file: File): Promise<DataAiDocument> {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(`/api/cases/${caseId}/evidence`, {
    method: "POST", body: form, credentials: "include",
  });
  if (!response.ok) throw new Error(`Upload failed (${response.status})`);
  return response.json();
}

export async function getEvidence(caseId: string): Promise<DataAiDocument[]> {
  const response = await fetch(`/api/cases/${caseId}/evidence`, { credentials: "include" });
  if (!response.ok) throw new Error(`Load evidence failed (${response.status})`);
  return response.json();
}

// Customer form is posted to the authenticated Spring Boot API. The backend
// persists the canonical application and forwards the approved DATA-AI snapshot.
export async function submitApplicantForm(caseId: string, form: Record<string, unknown>) {
  const response = await fetch(`/api/cases/${caseId}/applicant-form`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(form),
  });
  if (!response.ok) throw new Error(`Submit applicant form failed (${response.status})`);
  return response.json();
}

// Staff-only route implemented by Spring Boot. Never call DATA-AI directly
// from a browser and never expose X-Internal-Service-Token to the frontend.
export async function downloadDataAiExcel(caseId?: string): Promise<void> {
  const query = caseId ? `?case_id=${encodeURIComponent(caseId)}` : "";
  const response = await fetch(`/api/staff/data-exports/excel${query}`, {
    method: "GET", credentials: "include",
  });
  if (!response.ok) throw new Error(`Excel export failed (${response.status})`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "data_ai_export.xlsx";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// Browser -> authorized Spring Boot controller; signed service credentials stay server-side.
export type MoneyVnd = string; // decimal string, not JS floating point
export type WordIntakePreview = {
  source_record_no: number; source_sha256: string; product_label: string;
  requested_amount: MoneyVnd; requested_term_months: number; currency: "VND";
  declared_income_vnd: Record<string, MoneyVnd>; spouse_present: boolean;
  spouse_declared_income_vnd: Record<string, MoneyVnd> | null;
  income_basis: null; collateral_details_available: boolean;
  consent_status: "UNVERIFIED"; scope_status: "OUTSIDE_MVP_REVIEW_REQUIRED";
  status: "DRAFT_UNVERIFIED"; scope_reasons: string[];
};
export type CaseSummary = {
  local_word_import?: boolean; intake_preview?: WordIntakePreview | null;
  id: string; external_case_id: string; /** Deprecated integration scope; not a bank selector. */ bank_id: string; customer_id: string | null;
  customer_name: string | null; customer_code: string | null; application_id: string | null;
  status: string; analysis_date: string | null; requested_amount: MoneyVnd | null;
  requested_term_months: number | null; currency: "VND"; synthetic_demo: boolean;
};
export type CaseDetail = {
  local_word_import?: boolean; intake_preview?: WordIntakePreview | null;
  case: CaseSummary;
  customer: {id: string; full_name: string; phone: string; email: string | null;
    date_of_birth: string | null; address: Record<string, unknown> | null;
    employment: {monthly_income_declared: MoneyVnd | null; [key: string]: unknown} | null} | null;
  application: {id: string; case_id: string; customer_id: string; requested_amount: MoneyVnd;
    requested_term_months: number; loan_purpose: string; application_status: string; currency: "VND"} | null;
  declarations: Record<string, {id: string; revision_no: number; payload: Record<string, unknown>}>;
  documents: (DataAiDocument & {malware_scan_status: string; file_size: number; mime_type: string})[];
  counts: {documents: number; transactions: number; extracted_fields: number; payroll_periods: number; match_candidates: number};
  payroll: {id: string; document_id: string | null; net_amount: MoneyVnd | null; gross_amount: MoneyVnd | null;
    period_start: string | null; period_end: string | null; payment_date: string | null; evidence_status: string}[];
  income_ledger: {period_month: string; observed_amount: MoneyVnd | null; accepted_amount: MoneyVnd | null;
    excluded_amount: MoneyVnd | null; month_status: string}[];
  synthetic_demo: boolean; demo_notice: string | null;
};

async function staffGet<T>(path: string): Promise<T> {
  const result = await fetch(path, {credentials: "include", cache: "no-store"});
  if (!result.ok) throw new Error(`Load failed (${result.status})`);
  return result.json() as Promise<T>;
}
export function listStaffCases(limit = 100, offset = 0) {
  return staffGet<{total: number; limit: number; offset: number; items: CaseSummary[]}>(`/api/staff/case-summaries?limit=${limit}&offset=${offset}`);
}
export function getStaffCaseDetail(caseId: string) {
  return staffGet<CaseDetail>(`/api/staff/cases/${encodeURIComponent(caseId)}/detail`);
}

export type TransactionDetail = {
  id: string; case_id: string; document_id: string | null; source_row: number;
  source_page: number | null; transaction_date: string | null; description: string;
  amount_vnd: MoneyVnd | null; direction: string; category: string;
  classification_confidence: number; review_status: string; is_income_eligible: boolean;
};
export function getStaffTransactions(caseId: string, limit = 100, offset = 0) {
  return staffGet<{total: number; limit: number; offset: number; currency: "VND"; items: TransactionDetail[]}>(
    `/api/staff/cases/${encodeURIComponent(caseId)}/transaction-details?limit=${limit}&offset=${offset}`);
}
