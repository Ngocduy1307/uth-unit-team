import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { getTabAuth } from "../auth-config.js?v=20261214c";
import { fetchAdminStaffTime } from "../services/api.js";

const $ = id => document.getElementById(id);

const STAGE_LABELS = {
    DRAFT_TO_SUBMIT: "Nháp → Trình duyệt",
    SUBMIT_TO_DECISION: "Trình duyệt → Ra quyết định",
    REOPEN_TO_RESUBMIT: "Mở lại → Trình lại",
    REVIEW_TO_REOPEN: "Rà soát → Mở lại hồ sơ"
};

function setNotice(message, isError = false) {
    const el = $("shadowStatusNotice");
    if (!el) return;
    el.textContent = message || "";
    el.style.color = isError ? "#b91c1c" : "#475569";
}

function formatNumber(value) {
    if (value == null || !Number.isFinite(Number(value))) return "0";
    return Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

function renderEmpty(message) {
    const tbody = $("staffTimeRows");
    if (!tbody) return;
    tbody.replaceChildren();
    const tr = tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 6;
    td.style.padding = "18px 12px";
    td.style.textAlign = "center";
    td.style.color = "#64748b";
    td.textContent = message;
}

function renderSummary(data) {
    $("kpiTotalDossiers").textContent = formatNumber(data?.totalDossiersProcessed ?? 0);
    $("kpiTotalLogs").textContent = formatNumber(data?.totalLogs ?? 0);
    $("kpiAvgDuration").textContent = formatNumber(data?.overallAverageDurationMs ?? 0);
    $("kpiTotalDuration").textContent = formatNumber(data?.totalDurationMs ?? 0);

    const breakdown = Array.isArray(data?.breakdown) ? data.breakdown : [];
    if (!breakdown.length) {
        renderEmpty("Chưa có dữ liệu ghi nhận thời gian xử lý cho bộ lọc hiện tại.");
        return;
    }

    const tbody = $("staffTimeRows");
    tbody.replaceChildren();
    for (const item of breakdown) {
        const tr = tbody.insertRow();
        tr.style.borderBottom = "1px solid #f1f5f9";

        const stageLabel = STAGE_LABELS[item.stage]
            ? `${item.stage} — ${STAGE_LABELS[item.stage]}`
            : (item.stage || "—");

        const cells = [
            stageLabel,
            item.actorRole || "—",
            formatNumber(item.logCount ?? 0),
            formatNumber(item.uniqueDossiers ?? 0),
            formatNumber(item.averageDurationMs ?? 0),
            formatNumber(item.totalDurationMs ?? 0)
        ];
        for (const text of cells) {
            const td = tr.insertCell();
            td.style.padding = "10px 12px";
            td.textContent = text;
        }
    }
}

async function loadStaffTime() {
    const shadow = $("shadowFilterSelect")?.value === "true";
    const bankId = $("bankIdFilterInput")?.value?.trim() || "";

    setNotice("Đang tải dữ liệu thống kê...");
    try {
        const data = await fetchAdminStaffTime(shadow, bankId);
        renderSummary(data);
        const modeText = shadow ? "Thử nghiệm (Shadow)" : "Chính thức (Production)";
        setNotice(`Đã tải thống kê chế độ ${modeText}${bankId ? ` · Ngân hàng: ${bankId}` : ""}.`);
    } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
            setNotice("Bạn không có quyền truy cập trang thống kê này.", true);
            renderEmpty("Bạn không có quyền truy cập trang thống kê này.");
            return;
        }
        setNotice(error?.message || "Không thể tải dữ liệu thống kê.", true);
        renderEmpty("Không thể tải dữ liệu thống kê thời gian xử lý.");
    }
}

async function init() {
    const allowed = await requireRole("admin");
    if (!allowed) return;

    const auth = getTabAuth();
    if ($("adminName")) {
        $("adminName").textContent = auth?.fullName || auth?.employeeId || "Quản trị viên";
    }
    $("shadowWorkspace").hidden = false;

    $("applyFilterBtn")?.addEventListener("click", loadStaffTime);
    $("refreshStaffTimeBtn")?.addEventListener("click", loadStaffTime);
    $("shadowFilterSelect")?.addEventListener("change", loadStaffTime);

    window.lucide?.createIcons();
    await loadStaffTime();
}

init();
