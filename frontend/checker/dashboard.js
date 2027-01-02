// Dashboard navigation, authentication and shared dossier data. Feature modules own their UI.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { getCurrentUser } from "../services/checker-api.js";
import {
    approveDossier,
    fetchAllDossiers,
    fetchDossierReviewDetail,
    fetchIncomeReconciliation,
    getShadowState,
    rejectDossier,
    setShadowState
} from "../services/api.js?v=20261214c";

// Overview module (existing dashboard logic).
let allDossiers = [];
let mounted=false;
let loadTicket=0;

let activeReviewDossierId = null;
let reviewReady = false;

// Called by the authenticated Dashboard shell; binds handlers only once.
function syncShadowToolbar() {
    const state = getShadowState();
    const modeSel = document.getElementById("shadowModeSelect");
    const tenantInput = document.getElementById("shadowTenantInput");
    const statusText = document.getElementById("shadowStatusText");
    if (modeSel) modeSel.value = state.shadowMode ? "true" : "false";
    if (tenantInput) {
        tenantInput.hidden = !state.shadowMode;
        tenantInput.value = state.shadowTenantId || "";
    }
    if (statusText) {
        statusText.textContent = state.shadowMode
            ? `Đang xem dữ liệu thử nghiệm${state.shadowTenantId ? ": " + state.shadowTenantId : ""}`
            : "Đang xem dữ liệu chính thức (Production)";
    }
}

async function activateOverview() {
    if(mounted) return loadDossiers();
    mounted=true;
    syncShadowToolbar();
    document.getElementById("shadowModeSelect")?.addEventListener("change", () => {
        const enabled = document.getElementById("shadowModeSelect").value === "true";
        setShadowState(enabled, document.getElementById("shadowTenantInput")?.value || "");
        syncShadowToolbar();
        loadDossiers(true);
    });
    document.getElementById("shadowTenantInput")?.addEventListener("change", () => {
        setShadowState(
            document.getElementById("shadowModeSelect")?.value === "true",
            document.getElementById("shadowTenantInput").value
        );
        syncShadowToolbar();
        loadDossiers(true);
    });
    document.getElementById("viewAllBtn")?.addEventListener("click", () => {
        window.location.href = "./customer-cases.html";
    });

    document.getElementById("openCaseDetailsBtn")?.addEventListener("click", () => {
        if (!reviewReady) return;
        const params = new URLSearchParams({ id: activeReviewDossierId });
        window.location.href = `./case-details.html?${params}`;
    });

    document.getElementById("refreshQueueBtn")?.addEventListener("click", () => {
        loadDossiers(true);
    });

    document.getElementById("closeReviewDialogBtn")?.addEventListener("click", () => {
        document.getElementById("reviewDetailDialog").close();
    });

    document.getElementById("cancelReviewBtn")?.addEventListener("click", () => {
        document.getElementById("reviewDetailDialog").close();
    });

    document.getElementById("approveDossierBtn")?.addEventListener("click", handleApprove);
    document.getElementById("rejectDossierBtn")?.addEventListener("click", handleReject);

    await loadDossiers();
}

function setQueueStatus(msg) {
    const el = document.getElementById("queueStatusMsg");
    if (el) {
        el.textContent = msg || "";
    }
}

function setActionMessage(msg, isError = false) {
    const el = document.getElementById("reviewActionMsg");
    if (!el) {
        return;
    }
    el.textContent = msg || "";
    el.className = isError ? "review-action-msg error" : "review-action-msg";
}

function formatMoney(val) {
    return val==null||val===""||!Number.isFinite(Number(val))?"—":Number(val).toLocaleString("vi-VN") + " VND";
}

function mapStatusBadge(status) {
    switch (status) {
        case "PENDING_APPROVAL":
            return { label: "Pending Approval", cls: "pending-status" };
        case "APPROVED":
            return { label: "Approved", cls: "approved-status" };
        case "REJECTED":
            return { label: "Rejected", cls: "rejected-status" };
        default:
            return { label: status || "DRAFT", cls: "review-status" };
    }
}

async function loadDossiers(force=false) {
    const ticket=++loadTicket;
    try {
        setQueueStatus("Đang tải danh sách hồ sơ từ Backend...");
        const result = await getDossiers({force});
        if(ticket!==loadTicket)return;
        allDossiers=result;
        if (!Array.isArray(allDossiers)) {
            throw new Error("Invalid dossier response.");
        }
        updateStatisticsFromDossiers(allDossiers);
        renderQueue();
        const pendingCount = allDossiers.filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW", "SUBMITTED"].includes(d.status)).length;
        setQueueStatus(`Đã tải ${allDossiers.length} hồ sơ (${pendingCount} hồ sơ đang chờ duyệt).`);
    } catch (err) {
        if(ticket!==loadTicket)return;
        allDossiers=[];
        for(const id of ["pendingReview","inReview","changesRequested","completedCases","totalCases","legendPending","legendReview","legendChanges","legendCompleted"])document.getElementById(id).textContent="—";
        document.getElementById("caseChart").style.background="#e5e7eb";
        document.getElementById("reviewQueue").replaceChildren();
        setQueueStatus(`Không thể tải danh sách hồ sơ: ${err.message}`);
    }
}

function updateStatisticsFromDossiers(dossiers) {
    const pendingReview = dossiers.filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW", "SUBMITTED"].includes(d.status)).length;
    const inReview = dossiers.filter(d => d.status === "IN_REVIEW").length;
    const changesRequested = dossiers.filter(d => ["REJECTED", "CHANGES_REQUESTED", "RETURNED"].includes(d.status)).length;
    const completedCases = dossiers.filter(d => ["APPROVED", "COMPLETED", "COMPLETE"].includes(d.status)).length;

    renderStatistics({
        pendingReview,
        inReview,
        changesRequested,
        completedCases
    });
}

function renderQueue() {
    const tbody = document.getElementById("reviewQueue");
    if (!tbody) {
        return;
    }
    tbody.replaceChildren();

    const filtered = allDossiers
        .filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW", "SUBMITTED", "IN_REVIEW"].includes(d.status))
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
        .slice(0, 3);

    if (!filtered.length) {
        const row = tbody.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 4;
        cell.textContent = "No cases waiting for review.";
        return;
    }

    for (const d of filtered) {
        const row = tbody.insertRow();

        const caseCell = row.insertCell();
        const strong = document.createElement("strong");
        strong.textContent = d.applicationId || d.id;
        const small = document.createElement("small");
        small.textContent = `${d.applicantName || "N/A"} · ${formatMoney(d.declaredMonthlyIncome)}`;
        caseCell.append(strong, small);

        row.insertCell().textContent = d.makerId || "--";

        const statusCell = row.insertCell();
        const badgeInfo = mapStatusBadge(d.status);
        const span = document.createElement("span");
        span.className = `status ${badgeInfo.cls}`;
        span.textContent = badgeInfo.label;
        statusCell.append(span);

        const actionCell = row.insertCell();
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "review-btn";
        btn.textContent = d.status === "PENDING_APPROVAL" ? "Review" : "View";
        btn.addEventListener("click", () => openReviewDetail(d.id));
        actionCell.append(btn);
    }
}

async function openReviewDetail(dossierId) {
    activeReviewDossierId = dossierId;
    reviewReady = false;
    document.getElementById("approveDossierBtn").disabled = true;
    document.getElementById("rejectDossierBtn").disabled = true;
    document.getElementById("checkerCommentInput").disabled = true;
    document.getElementById("checkerCommentInput").value = "";
    for (const id of ["reviewMetaGrid", "reviewIncomeSources", "reviewReconciliationRows", "reviewTransactions"]) {
        document.getElementById(id).replaceChildren();
    }
    for (const id of ["reviewDialogSubtitle", "reviewEligibleIncome", "reviewVerifiedMonths", "reviewDmnGate", "reviewReconciliationSummary"]) {
        document.getElementById(id).textContent = "--";
    }
    document.getElementById("reviewDialogTitle").textContent = "Loading dossier...";
    setActionMessage("Đang tải chi tiết hồ sơ...");
    const dialog = document.getElementById("reviewDetailDialog");
    dialog.showModal();

    try {
        const [detail, recon] = await Promise.all([
            fetchDossierReviewDetail(dossierId),
            fetchIncomeReconciliation(dossierId).catch(() => null)
        ]);
        const d = detail.dossier || {};
        const summary = detail.incomeSummary || {};
        const txs = detail.transactions || [];

        document.getElementById("reviewDialogTitle").textContent =
            `Hồ sơ: ${d.applicationId || d.id}`;
        document.getElementById("reviewDialogSubtitle").textContent =
            `ID: ${d.id} · Trạng thái: ${d.status}`;

        const metaGrid = document.getElementById("reviewMetaGrid");
        metaGrid.replaceChildren();
        const metaItems = [
            ["Khách hàng", d.applicantName || "-"],
            ["CCCD / Applicant ID", d.applicantId || "-"],
            ["Maker", d.makerId || "-"],
            ["Thu nhập khai báo", formatMoney(d.declaredMonthlyIncome)],
            ["Khoản vay đề xuất", `${formatMoney(d.requestedAmount)} (${d.requestedTenorMonths || "-"} tháng)`],
            ["Nguồn dữ liệu", d.intakeSource || "MANUAL"]
        ];
        for (const [label, value] of metaItems) {
            const item = document.createElement("div");
            item.className = "review-meta-item";
            const s = document.createElement("span");
            s.textContent = label;
            const b = document.createElement("strong");
            b.textContent = value;
            item.append(s, b);
            metaGrid.append(item);
        }

        document.getElementById("reviewEligibleIncome").textContent =
            formatMoney(summary.eligibleMonthlyIncome);
        document.getElementById("reviewVerifiedMonths").textContent =
            `${summary.verifiedMonths ?? 0}/${summary.requiredMonths || 6}`;
        document.getElementById("reviewDmnGate").textContent =
            summary.dmnGateStatus || "-";

        const srcBody = document.getElementById("reviewIncomeSources");
        srcBody.replaceChildren();
        const sources = summary.incomeSources || [];
        if (!sources.length) {
            const r = srcBody.insertRow();
            const c = r.insertCell();
            c.colSpan = 5;
            c.textContent = "Chưa có nguồn thu tổng hợp.";
        } else {
            for (const s of sources) {
                const r = srcBody.insertRow();
                r.insertCell().textContent = s.source || s.sourceKey;
                r.insertCell().textContent = formatMoney(s.monthlyAmount);
                r.insertCell().textContent = s.evidence || "-";
                r.insertCell().textContent = s.status || "-";
                r.insertCell().textContent = s.note || "-";
            }
        }

        const reconSummaryEl = document.getElementById("reviewReconciliationSummary");
        const reconBody = document.getElementById("reviewReconciliationRows");
        if (reconSummaryEl && reconBody) {
            reconBody.replaceChildren();
            if (!recon) {
                reconSummaryEl.textContent = "Không tải được dữ liệu Payroll & Bank Credits.";
            } else {
                reconSummaryEl.textContent =
                    `Payroll: ${recon.payrollCount} bản ghi (TB ${formatMoney(recon.averageMonthlyPayroll)}/tháng) · ` +
                    `Bank Credits: ${recon.bankCreditsCount} giao dịch (TB ${formatMoney(recon.averageMonthlyBankCredits)}/tháng)`;
                const payrollList = recon.payrollRecords || [];
                const creditList = recon.bankCredits || [];
                if (!payrollList.length && !creditList.length) {
                    const r = reconBody.insertRow();
                    const c = r.insertCell();
                    c.colSpan = 5;
                    c.textContent = "Chưa có dữ liệu Payroll hoặc Bank Credits.";
                } else {
                    for (const p of payrollList) {
                        const r = reconBody.insertRow();
                        r.insertCell().textContent = "Payroll";
                        r.insertCell().textContent = p.payPeriod || "-";
                        r.insertCell().textContent = p.employerName || "-";
                        r.insertCell().textContent = formatMoney(p.netSalary);
                        r.insertCell().textContent = p.source || "MANUAL";
                    }
                    for (const bc of creditList) {
                        const r = reconBody.insertRow();
                        r.insertCell().textContent = "Bank Credit";
                        r.insertCell().textContent = bc.transactionDate || "-";
                        r.insertCell().textContent = bc.normalizedDescription || bc.description || "-";
                        r.insertCell().textContent = formatMoney(bc.amount);
                        r.insertCell().textContent = bc.normalizedCategory || bc.classification || "SALARY";
                    }
                }
            }
        }

        const txBody = document.getElementById("reviewTransactions");
        txBody.replaceChildren();
        if (!txs.length) {
            const r = txBody.insertRow();
            const c = r.insertCell();
            c.colSpan = 6;
            c.textContent = "Chưa có giao dịch sao kê.";
        } else {
            for (const tx of txs) {
                const r = txBody.insertRow();
                r.insertCell().textContent = tx.transactionDate || "";
                r.insertCell().textContent = formatMoney(tx.amount);
                r.insertCell().textContent = tx.direction || "";
                r.insertCell().textContent = tx.normalizedDescription || tx.description || "";
                r.insertCell().textContent = tx.normalizedCategory || tx.classification || "";
                const flags = [];
                if (tx.isDuplicate) flags.push("DUPLICATE");
                if (tx.isAnomaly) flags.push("ANOMALY");
                r.insertCell().textContent = flags.length ? flags.join(", ") : "OK";
            }
        }

        const commentInput = document.getElementById("checkerCommentInput");
        commentInput.value = d.checkerComment || "";
        const isPending = d.status === "PENDING_APPROVAL";
        reviewReady = true;
        commentInput.disabled = !isPending;
        document.getElementById("approveDossierBtn").disabled = !isPending;
        document.getElementById("rejectDossierBtn").disabled = !isPending;
        setActionMessage(
            isPending
                ? "Hồ sơ đang chờ phê duyệt."
                : `Hồ sơ đã ở trạng thái ${d.status}.`
        );
    } catch (err) {
        setActionMessage(`Lỗi tải chi tiết hồ sơ: ${err.message}`, true);
    }
}

async function handleApprove() {
    if (!activeReviewDossierId || !reviewReady) {
        return;
    }
    const comment = document.getElementById("checkerCommentInput").value.trim();
    const approveBtn = document.getElementById("approveDossierBtn");
    const rejectBtn = document.getElementById("rejectDossierBtn");
    try {
        approveBtn.disabled = true;
        rejectBtn.disabled = true;
        setActionMessage("Đang phê duyệt hồ sơ...");
        const updated = await approveDossier(activeReviewDossierId, comment);
        setActionMessage(`Đã phê duyệt hồ sơ (${updated.status}).`);
        await loadDossiers(true);
        setTimeout(() => document.getElementById("reviewDetailDialog").close(), 600);
    } catch (err) {
        setActionMessage(`Lỗi phê duyệt: ${err.message}`, true);
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
    }
}

async function handleReject() {
    if (!activeReviewDossierId || !reviewReady) {
        return;
    }
    const comment = document.getElementById("checkerCommentInput").value.trim();
    if (!comment) {
        setActionMessage("Vui lòng nhập lý do từ chối / trả lại cho Maker.", true);
        return;
    }
    const approveBtn = document.getElementById("approveDossierBtn");
    const rejectBtn = document.getElementById("rejectDossierBtn");
    try {
        approveBtn.disabled = true;
        rejectBtn.disabled = true;
        setActionMessage("Đang trả lại / từ chối hồ sơ...");
        const updated = await rejectDossier(activeReviewDossierId, comment);
        setActionMessage(`Đã trả lại hồ sơ (${updated.status}).`);
        await loadDossiers(true);
        setTimeout(() => document.getElementById("reviewDetailDialog").close(), 600);
    } catch (err) {
        setActionMessage(`Lỗi từ chối: ${err.message}`, true);
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
    }
}

function renderStatistics(data) {
    const total =
        data.pendingReview +
        data.inReview +
        data.changesRequested +
        data.completedCases;

    const format = value => String(value).padStart(2, "0");

    document.getElementById("pendingReview").textContent = format(data.pendingReview);
    document.getElementById("inReview").textContent = format(data.inReview);
    document.getElementById("changesRequested").textContent = format(data.changesRequested);
    document.getElementById("completedCases").textContent = format(data.completedCases);
    document.getElementById("totalCases").textContent = total;
    document.getElementById("legendPending").textContent = format(data.pendingReview);
    document.getElementById("legendReview").textContent = format(data.inReview);
    document.getElementById("legendChanges").textContent = format(data.changesRequested);
    document.getElementById("legendCompleted").textContent = format(data.completedCases);

    renderChart(data, total);
}

function renderChart(data, total) {
    const chart = document.getElementById("caseChart");
    if (!chart) {
        return;
    }
    if (total === 0) {
        chart.style.background = "#e5e7eb";
        return;
    }

    const pending = data.pendingReview / total * 100;
    const review = pending + data.inReview / total * 100;
    const changes = review + data.changesRequested / total * 100;

    chart.style.background = `
        conic-gradient(
            #ffc38b 0% ${pending}%,
            #8bdcff ${pending}% ${review}%,
            #d26aff ${review}% ${changes}%,
            #a9ff87 ${changes}% 100%
        )
    `;
}


// Shared Dashboard navigation and dossier cache.
const $ = id => document.getElementById(id);
const TTL = 30000;
let cached = null, fetchedAt = 0, inFlight = null;
async function getDossiers({ force = false } = {}) {
    if (inFlight) return inFlight;
    if (!force && cached && Date.now() - fetchedAt < TTL) return cached;
    inFlight = (async () => {
        try {
            const result = await fetchAllDossiers();
            if (!Array.isArray(result)) throw new Error("Invalid dossier list response.");
            cached = result.filter(d => d && typeof d.id === "string" && d.id);
            fetchedAt = Date.now();
            return cached;
        } catch (error) {
            cached = null; fetchedAt = 0; throw error;
        } finally { inFlight = null; }
    })();
    return inFlight;
}

const context = { getDossiers, getFetchedAt: () => fetchedAt };
let active = null, activation = 0;
const tabs = [
    { key: "overview", tab: "overviewTab", panel: "overviewPanel", load: async () => ({ activateOverview }), activate: "activateOverview" },
    { key: "reports", tab: "reportsTab", panel: "reportsPanel", load: () => import("./reports-audit.js?v=20261225-merged"), activate: "activateReports" }
];
const fromUrl = () => new URLSearchParams(location.search).get("tab") === "reports" ? "reports" : "overview";

async function switchTab(key, writeUrl = false) {
    const choice = tabs.find(t => t.key === key) || tabs[0];
    if (active === choice.key) return;
    active = choice.key;
    const ticket = ++activation;
    for (const item of tabs) {
        const selected = item === choice;
        $(item.tab).setAttribute("aria-selected", String(selected));
        $(item.tab).tabIndex = selected ? 0 : -1;
        $(item.panel).hidden = !selected;
    }
    if (writeUrl) {
        const url = new URL(location.href);
        if (choice.key === "reports") url.searchParams.set("tab", "reports");
        else url.searchParams.delete("tab");
        history.pushState(null, "", url);
    }
    try {
        const module = await choice.load();
        if (ticket !== activation) return;
        await module[choice.activate](context);
    } catch (error) {
        console.error("Dashboard tab:", error);
        if (ticket !== activation) return;
        const target = choice.key === "reports" ? $("report-pageMessage") : $("queueStatusMsg");
        target.hidden = false;
        target.textContent = "Unable to load this section. Switch tabs or refresh the page.";
        active = null;
    }
}
async function init() {
    if (!await requireRole("checker")) return;
    for (const item of tabs) {
        $(item.tab).addEventListener("click", () => switchTab(item.key, true));
        $(item.tab).addEventListener("keydown", e => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
            e.preventDefault();
            const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length-1] : tabs.find(t => t !== item);
            $(next.tab).focus();
            switchTab(next.key, true);
        });
    }
    window.addEventListener("popstate", () => switchTab(fromUrl()));
    window.lucide?.createIcons();
    try {
        const user = await getCurrentUser();
        const name = document.querySelector(".user-info strong");
        if (name) name.textContent = user?.employeeId || user?.fullName || "Checker";
    } catch (error) { console.warn("User API:", error); }
    await switchTab(fromUrl());
}

init().catch(error => { console.error("Dashboard initialization:", error); $("queueStatusMsg").textContent="Unable to initialize Dashboard."; });
