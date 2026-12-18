import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import {
    approveDossier,
    fetchAllDossiers,
    fetchDossierReviewDetail,
    fetchIncomeReconciliation,
    rejectDossier
} from "../services/api.js?v=20261214c";

let allDossiers = [];

let activeReviewDossierId = null;
let reviewReady = false;

window.addEventListener("DOMContentLoaded", async () => {
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const ok = await requireRole("checker");
    if (!ok) {
        return;
    }

    document.getElementById("viewAllBtn")?.addEventListener("click", () => {
        window.location.href = "./customer-cases.html";
    });

    document.getElementById("openCaseDetailsBtn")?.addEventListener("click", () => {
        if (!reviewReady) return;
        const params = new URLSearchParams({ id: activeReviewDossierId });
        window.location.href = `./case-details.html?${params}`;
    });

    try {
        const user = await getCurrentUser();
        document.querySelector(".user-info strong").textContent =
            user?.employeeId || user?.fullName || "Checker";
    } catch (error) {
        console.error("User API error:", error);
    }

    document.getElementById("refreshQueueBtn")?.addEventListener("click", () => {
        loadDossiers();
    });

    document.getElementById("closeReviewDialogBtn")?.addEventListener("click", () => {
        document.getElementById("reviewDetailDialog").close();
    });

    document.getElementById("cancelReviewBtn")?.addEventListener("click", () => {
        document.getElementById("reviewDetailDialog").close();
    });

    document.getElementById("approveDossierBtn")?.addEventListener("click", handleApprove);
    document.getElementById("rejectDossierBtn")?.addEventListener("click", handleReject);

    const menuItems = Array.from(document.querySelectorAll(".sidebar-menu .menu-item"));
    for (const item of menuItems) {
        item.addEventListener("click", () => {
            menuItems.forEach(m => m.classList.remove("active"));
            item.classList.add("active");
            const label = item.textContent.trim();
            if (label === "Customer Cases" || label === "Report & Audit") {
                showAllStatuses = true;
                const toggleBtn = document.getElementById("toggleFilterBtn");
                if (toggleBtn) toggleBtn.textContent = "Pending Only";
                renderQueue();
            } else if (label === "Review & Approval" || label === "Dashboard") {
                showAllStatuses = false;
                const toggleBtn = document.getElementById("toggleFilterBtn");
                if (toggleBtn) toggleBtn.textContent = "View All";
                renderQueue();
            }
            const target = label === "Report & Audit"
                ? document.querySelector(".overview-panel")
                : document.querySelector(".review-panel");
            target?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    }

    await loadDossiers();
});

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
    return Number(val || 0).toLocaleString("vi-VN") + " VND";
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

async function loadDossiers() {
    try {
        setQueueStatus("Đang tải danh sách hồ sơ từ Backend...");
        allDossiers = await fetchAllDossiers();
        if (!Array.isArray(allDossiers)) {
            throw new Error("Invalid dossier response.");
        }
        updateStatisticsFromDossiers(allDossiers);
        renderQueue();
        const pendingCount = allDossiers.filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW"].includes(d.status)).length;
        setQueueStatus(`Đã tải ${allDossiers.length} hồ sơ (${pendingCount} hồ sơ đang chờ duyệt).`);
    } catch (err) {
        document.getElementById("reviewQueue").replaceChildren();
        setQueueStatus(`Không thể tải danh sách hồ sơ: ${err.message}`);
    }
}

function updateStatisticsFromDossiers(dossiers) {
    const pendingReview = dossiers.filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW"].includes(d.status)).length;
    const inReview = dossiers.filter(d => d.status === "IN_REVIEW").length;
    const changesRequested = dossiers.filter(d => ["REJECTED", "CHANGES_REQUESTED"].includes(d.status)).length;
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
        .filter(d => ["PENDING_APPROVAL", "PENDING_REVIEW", "IN_REVIEW"].includes(d.status))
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
        await loadDossiers();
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
        await loadDossiers();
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
