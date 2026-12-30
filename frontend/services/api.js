import { getTabAuth, getTabToken } from "../auth-config.js?v=20261214c";

const API_BASE_URL = "http://localhost:8080/api/v1";

export function getTabBankId() {
    const auth = getTabAuth();
    return auth?.bankCode || sessionStorage.getItem("finsight_bank_id") || "";
}

function parseVersionNumber(ifMatch) {
    if (ifMatch == null || ifMatch === "") return null;
    const cleaned = String(ifMatch).replaceAll('"', "").trim();
    const num = Number(cleaned);
    return Number.isInteger(num) ? num : null;
}

function withIfMatch(ifMatch) {
    if (ifMatch == null || ifMatch === "") return {};
    const value = String(ifMatch).trim();
    return {
        "If-Match": value.startsWith('"') ? value : `"${value}"`
    };
}

export function formatApiError(error, fallback = "Thao tác thất bại.") {
    const status = error?.status;
    const msg = String(error?.message || "");
    const lower = msg.toLowerCase();

    if (status === 403) {
        if (lower.includes("maker_id") || lower.includes("own dossier") || lower.includes("maker cannot")) {
            return "Bạn không thể tự duyệt hồ sơ do chính mình tạo (vi phạm nguyên tắc Maker–Checker).";
        }
        if (lower.includes("another bank") || lower.includes("bank")) {
            return "Bạn không có quyền truy cập hồ sơ của ngân hàng khác.";
        }
        return msg || "Bạn không có quyền thực hiện thao tác này.";
    }
    if (status === 409 || status === 412) {
        return "Hồ sơ đã được cập nhật bởi người khác hoặc phiên làm việc cũ. Vui lòng tải lại trang.";
    }
    if (status === 400) {
        if (lower.includes("snapshot") || lower.includes("calculation")) {
            return "Hồ sơ chưa có snapshot tính toán hợp lệ. Vui lòng chạy tính toán (POST /api/v1/dossiers/{id}/calculations) trước khi gửi duyệt.";
        }
        return msg || "Dữ liệu không hợp lệ.";
    }
    return msg || fallback;
}

export async function apiRequest(endpoint, options = {}) {
    const token = getTabToken();

    const headers = new Headers({
        "Accept": "application/json"
    });

    if (!(options.body instanceof FormData)) {
        headers.set("Content-Type", "application/json");
    }

    if (token) {
        headers.set("Authorization", `Bearer ${token}`);
    }

    const bankId = getTabBankId();
    if (bankId) {
        headers.set("X-Bank-Id", bankId);
    }

    new Headers(options.headers).forEach((value, key) => {
        headers.set(key, value);
    });

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        credentials: "include",
        headers
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
        const error = new Error(
            result?.message || `HTTP Error: ${response.status}`
        );
        error.status = response.status;
        error.data = result;
        throw error;
    }

    if (result?.success === false) {
        const error = new Error(
            result.message || "API request failed"
        );
        error.status = response.status;
        error.data = result;
        throw error;
    }

    return result?.data ?? result;
}

export function fetchDossiersByStatus(status = "DRAFT") {
    return apiRequest(`/dossiers?status=${encodeURIComponent(status)}`);
}

export function createDossier(payload) {
    return apiRequest("/dossiers", {
        method: "POST",
        body: JSON.stringify(payload)
    });
}

export function normalizeStatements(dossierId, payload = {}) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/statements/normalize`, {
        method: "POST",
        body: JSON.stringify(payload)
    });
}

export function fetchTransactions(dossierId, normalizedCategory = "") {
    const query = normalizedCategory
        ? `?normalizedCategory=${encodeURIComponent(normalizedCategory)}`
        : "";
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/transactions${query}`);
}

export function updateTransaction(transactionId, payload) {
    return apiRequest(`/transactions/${encodeURIComponent(transactionId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
    });
}

export function fetchIncomeCredits(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/income/credits`);
}

export function matchIncome(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/income/match`, {
        method: "POST",
        body: JSON.stringify({})
    });
}

export function fetchIncomeSummary(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/income/summary`);
}

export function updateIncomeSourceStatus(dossierId, sourceKey, status, note = "") {
    return apiRequest(
        `/dossiers/${encodeURIComponent(dossierId)}/income/sources/${encodeURIComponent(sourceKey)}/status`,
        {
            method: "PATCH",
            body: JSON.stringify({ status, note })
        }
    );
}

export function fetchAllDossiers() {
    return apiRequest("/dossiers");
}

export function fetchDossierById(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}`);
}

export function fetchDossierReviewDetail(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/review-detail`);
}

export function submitDossier(dossierId, ifMatch = "") {
    const expectedVersion = parseVersionNumber(ifMatch);
    return apiRequest(`/cases/${encodeURIComponent(dossierId)}/submit-review`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify(expectedVersion != null ? { expectedVersion } : {})
    });
}

export const submitCaseReview = submitDossier;

export function submitCheckerDecision(dossierId, decision, comment = "", ifMatch = "") {
    const expectedVersion = parseVersionNumber(ifMatch);
    const body = expectedVersion != null
        ? { decision, comment, expectedVersion }
        : { decision, comment };
    return apiRequest(`/cases/${encodeURIComponent(dossierId)}/checker-decision`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify(body)
    });
}

export function approveDossier(dossierId, comment = "", ifMatch = "") {
    const expectedVersion = parseVersionNumber(ifMatch);
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/approve`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify(expectedVersion != null ? { comment, expectedVersion } : { comment })
    });
}

export function rejectDossier(dossierId, comment, ifMatch = "") {
    const expectedVersion = parseVersionNumber(ifMatch);
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/reject`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify(expectedVersion != null ? { comment, expectedVersion } : { comment })
    });
}

export function reopenDossier(dossierId, reason, ifMatch = "") {
    const expectedVersion = parseVersionNumber(ifMatch);
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/reopen`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify(expectedVersion != null ? { reason, expectedVersion } : { reason })
    });
}

export function fetchPayrollRecords(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/payroll`);
}

export function createPayrollRecord(dossierId, payload) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/payroll`, {
        method: "POST",
        body: JSON.stringify(payload)
    });
}

export function fetchBankCredits(dossierId, month = "", category = "") {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (category) params.set("category", category);
    const qs = params.toString();
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/bank-credits${qs ? `?${qs}` : ""}`);
}

export function fetchIncomeReconciliation(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/income-sources/reconciliation`);
}

export function fetchObligations(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/obligations`);
}

export function fetchDossierDocuments(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/documents`);
}

export function createObligation(payload) {
    return apiRequest("/obligations", {
        method: "POST",
        body: JSON.stringify(payload)
    });
}

export function fetchDossierEvidences(dossierId, latestOnly = false) {
    const qs = latestOnly ? "?latestOnly=true" : "";
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/evidences${qs}`);
}

export function fetchEvidenceById(evidenceId) {
    return apiRequest(`/evidences/${encodeURIComponent(evidenceId)}`);
}

export function fetchLatestOcrResult(evidenceId) {
    return apiRequest(`/evidences/${encodeURIComponent(evidenceId)}/ocr-results/latest`);
}

export function updateDossierStatus(dossierId, status, comment = "") {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/status`, {
        method: "PATCH",
        body: JSON.stringify(comment ? { status, comment } : { status })
    });
}

export function fetchFinancialGateStatus(dossierId) {
    return apiRequest(`/financial/v2/dossiers/${encodeURIComponent(dossierId)}/versions/latest/gate-status`);
}

export function fetchDossierReviewHistory(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/review-history`);
}