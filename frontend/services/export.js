import { getTabToken } from "../auth-config.js?v=20261214c";
import { formatApiError, getTabBankId } from "./api.js";
import { compareExportVersions } from "./report-consistency.js?v=kan406";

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

export async function exportDossierReport(dossierId, format, mode = "PREVIEW", expectedReport = null) {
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
    const headers = new Headers();
    if (token) {
        headers.set("Authorization", `Bearer ${token}`);
    }
    const bankId = getTabBankId();
    if (bankId) {
        headers.set("X-Bank-Id", bankId);
    }

    const url = `${API_BASE_URL}/cases/${encodeURIComponent(dossierId)}/report?format=${encodeURIComponent(normalizedFormat.toUpperCase())}&mode=${encodeURIComponent(normalizedMode)}`;
    const response = await fetch(url, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const rawMessage = errorBody?.message || `HTTP Error: ${response.status}`;
        const err = new Error(rawMessage);
        err.status = response.status;
        err.data = errorBody;
        if (response.status === 400) {
            err.message = errorBody?.message || "Không thể xuất báo cáo OFFICIAL khi hồ sơ ở trạng thái DRAFT hoặc chưa có snapshot tính toán hợp lệ.";
        } else if (response.status === 409) {
            err.message = "Không thể xuất báo cáo OFFICIAL: Kết quả tính toán đã cũ (STALE). Vui lòng tính toán lại.";
        } else if (response.status === 403) {
            err.message = formatApiError(err, "Bạn không có quyền xuất báo cáo này.");
        }
        throw err;
    }

    const versionCheck = compareExportVersions(expectedReport, {
        analysisVersion: response.headers.get("X-Analysis-Version"),
        policyVersion: response.headers.get("X-Policy-Version")
    });
    if (versionCheck.status === "mismatch") throw new Error(versionCheck.message);

    const blob = await response.blob();
    const fallbackName = `report_${dossierId}_${normalizedMode.toLowerCase()}.${normalizedFormat}`;
    const fileName = extractFilename(response.headers.get("Content-Disposition"), fallbackName);
    triggerDownload(blob, fileName);

    return {
        fileName,
        format: normalizedFormat.toUpperCase(),
        mode: normalizedMode,
        versionCheck,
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
