import { getTabAuth, getTabToken } from "../auth-config.js?v=20261214c";
import { getShadowState } from "./api.js";

const API_BASE_URL = "http://localhost:8080/api/v1";
const SUPPORTED_FORMATS = ["pdf", "json", "csv"];
const SUPPORTED_MODES = ["PREVIEW", "OFFICIAL"];

function extractFilename(contentDisposition, fallbackName) {
    if (!contentDisposition) return fallbackName;
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
    if (utf8Match && utf8Match[1]) {
        try {
            return decodeURIComponent(utf8Match[1].trim().replaceAll('"', ""));
        } catch {
            return utf8Match[1].trim().replaceAll('"', "");
        }
    }
    const plainMatch = /filename=([^;]+)/i.exec(contentDisposition);
    if (plainMatch && plainMatch[1]) {
        return plainMatch[1].trim().replaceAll('"', "");
    }
    return fallbackName;
}

export async function exportDossierReport(dossierId, format, mode = "PREVIEW") {
    const normalizedFormat = String(format || "").toLowerCase();
    const normalizedMode = String(mode || "PREVIEW").toUpperCase();

    if (!dossierId) {
        throw new Error("Vui lòng chọn hồ sơ trước khi xuất báo cáo.");
    }
    if (!SUPPORTED_FORMATS.includes(normalizedFormat)) {
        throw new Error(`Định dạng xuất không hỗ trợ: ${format}`);
    }
    if (!SUPPORTED_MODES.includes(normalizedMode)) {
        throw new Error(`Chế độ xuất không hỗ trợ: ${mode}`);
    }

    const token = getTabToken();
    const auth = getTabAuth();
    const shadowState = getShadowState();

    const headers = new Headers();
    if (token) {
        headers.set("Authorization", `Bearer ${token}`);
    }
    if (auth?.bankCode) {
        headers.set("X-Bank-Id", auth.bankCode);
    }
    if (shadowState.shadowMode) {
        headers.set("X-Shadow-Mode", "true");
        if (shadowState.shadowTenantId) {
            headers.set("X-Shadow-Tenant-Id", shadowState.shadowTenantId);
        }
    }

    const url = `${API_BASE_URL}/cases/${encodeURIComponent(dossierId)}/report?format=${encodeURIComponent(normalizedFormat.toUpperCase())}&mode=${encodeURIComponent(normalizedMode)}`;
    const response = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || `Không thể xuất báo cáo (HTTP ${response.status}).`);
    }

    const blob = await response.blob();
    const fallbackName = `report_${dossierId}_${normalizedMode.toLowerCase()}.${normalizedFormat}`;
    const fileName = extractFilename(response.headers.get("Content-Disposition"), fallbackName);
    triggerDownload(blob, fileName);

    return {
        fileName,
        format: normalizedFormat.toUpperCase(),
        mode: normalizedMode,
        sha256: response.headers.get("X-Report-SHA256") || "",
        policyVersion: response.headers.get("X-Policy-Version") || "",
        analysisVersion: response.headers.get("X-Analysis-Version") || ""
    };
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
