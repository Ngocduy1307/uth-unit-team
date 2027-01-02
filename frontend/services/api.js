import { getTabToken } from "../auth-config.js?v=20261214c";

const API_BASE_URL = "http://localhost:8080/api/v1";

export function getShadowState() {
    const rawMode = sessionStorage.getItem("shadowMode");
    const shadowMode = rawMode === "true";
    const shadowTenantId = (sessionStorage.getItem("shadowTenantId") || "").trim();
    return { shadowMode, shadowTenantId };
}

export function setShadowState(enabled, tenantId = "") {
    sessionStorage.setItem("shadowMode", enabled ? "true" : "false");
    const cleanTenant = String(tenantId || "").trim();
    if (cleanTenant) {
        sessionStorage.setItem("shadowTenantId", cleanTenant);
    } else {
        sessionStorage.removeItem("shadowTenantId");
    }
    return getShadowState();
}

function withIfMatch(ifMatch) {
    if (ifMatch == null || ifMatch === "") return {};
    const value = String(ifMatch).trim();
    return {
        "If-Match": value.startsWith('"') ? value : `"${value}"`
    };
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

    const shadowState = getShadowState();
    if (shadowState.shadowMode) {
        headers.set("X-Shadow-Mode", "true");
        if (shadowState.shadowTenantId) {
            headers.set("X-Shadow-Tenant-Id", shadowState.shadowTenantId);
        }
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

export function fetchDossiersByStatus(status = "DRAFT", shadow = null) {
    const useShadow = shadow != null ? Boolean(shadow) : getShadowState().shadowMode;
    return apiRequest(`/dossiers?status=${encodeURIComponent(status)}&shadow=${useShadow}`);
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

export function fetchAllDossiers(shadow = null) {
    const useShadow = shadow != null ? Boolean(shadow) : getShadowState().shadowMode;
    return apiRequest(`/dossiers?shadow=${useShadow}`);
}

export function fetchAdminStaffTime(shadow = false, bankId = "") {
    const params = new URLSearchParams({ shadow: String(Boolean(shadow)) });
    if (bankId && String(bankId).trim()) {
        params.set("bankId", String(bankId).trim());
    }
    return apiRequest(`/admin/shadow/staff-time?${params.toString()}`);
}

export function fetchDossierById(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}`);
}

export function fetchDossierReviewDetail(dossierId) {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/review-detail`);
}

export function submitDossier(dossierId, ifMatch = "") {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/submit`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify({})
    });
}

export function approveDossier(dossierId, comment = "", ifMatch = "") {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/approve`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify({ comment })
    });
}

export function rejectDossier(dossierId, comment, ifMatch = "") {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/reject`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify({ comment })
    });
}

export function reopenDossier(dossierId, reason, ifMatch = "") {
    return apiRequest(`/dossiers/${encodeURIComponent(dossierId)}/reopen`, {
        method: "POST",
        headers: withIfMatch(ifMatch),
        body: JSON.stringify({ reason })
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