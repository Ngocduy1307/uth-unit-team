import { calculationIssues, showFinancialWarnings } from "../services/financial-warnings.js?v=kan404";
import { apiRequest, formatApiError, reopenDossier } from "../services/api.js";
import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

import { initializeDocumentReview, resetDocumentReview, loadDocumentReview } from "./document-review.js?v=20261225-docs";
import { exportDossierReport } from "../services/export.js?v=kan406";
import { reportMoney, reportScenarioRows, compareCaseReport } from "../services/report-consistency.js?v=kan406";

function bindExportMenu(getDossier, showNotice) {
    const toggleBtn = document.getElementById("exportToggleBtn");
    const menu = document.getElementById("exportMenu");
    const modeSelect = document.getElementById("exportModeSelect");
    const metaBanner = document.getElementById("exportMetaBanner");
    if (!toggleBtn || !menu) return;

    const closeMenu = () => {
        menu.hidden = true;
        toggleBtn.setAttribute("aria-expanded", "false");
    };

    toggleBtn.addEventListener("click", event => {
        event.stopPropagation();
        const willOpen = menu.hidden;
        menu.hidden = !willOpen;
        toggleBtn.setAttribute("aria-expanded", String(willOpen));
    });

    menu.addEventListener("click", async event => {
        const btn = event.target.closest("[data-format]");
        if (!btn) return;

        const format = btn.dataset.format;
        const mode = modeSelect?.value || "PREVIEW";
        closeMenu();

        const dossier = getDossier();
        const dossierId = dossier?.id;
        if (!dossierId) {
            showNotice?.("Please select a case before exporting.", true);
            return;
        }

        toggleBtn.disabled = true;
        if (metaBanner) metaBanner.hidden = true;
        try {
            const expected = format === "pdf" && mode === "PREVIEW" && lastPreview?.dossier === dossier
                ? lastPreview.report : null;
            const exported = await exportDossierReport(dossierId, format, mode, expected);
            if (getDossier() !== dossier) return;
            showNotice?.(`Đã xuất báo cáo ${exported.format} (${exported.mode}): ${exported.fileName}`);
            if (metaBanner) {
                const shortSha = exported.sha256 ? `${exported.sha256.slice(0, 16)}...` : "N/A";
                metaBanner.textContent = `SHA-256: ${shortSha} | Policy: ${exported.policyVersion || "N/A"} | Analysis: ${exported.analysisVersion || "N/A"}${format === "pdf" ? " | " + exported.versionCheck.message : ""}`;
                metaBanner.title = exported.sha256 ? `Full X-Report-SHA256: ${exported.sha256}` : "";
                metaBanner.hidden = false;
            }
        } catch (error) {
            if (getDossier() === dossier) showNotice?.(formatApiError(error, error.message), true);
        } finally {
            toggleBtn.disabled = !getDossier()?.id;
        }
    });

    document.addEventListener("click", closeMenu);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeMenu();
    });
}
const $ = id => document.getElementById(id);
const select = $("caseSelect");
const refresh = $("refreshBtn");
const placeholder = "—";
let requestNumber = 0;
let cases = [];
let currentDossier = null;
let currentIncome = null;
let lastPreview = null;
let listLoading = false;

const fields = [
    "caseId", "caseCustomer", "caseVersion", "caseStatus",
    "customerName", "customerId", "applicationId", "bankCode",
    "loanAmount", "loanTerm", "loanProduct", "declaredIncome",
    "submittedBy", "submittedDate", "assignedChecker",
    "submissionVersion", "submittedAnalysisVersion", "frozenAt",
    "totalDocuments", "acceptedDocuments",
    "pendingDocuments", "flaggedDocuments",
    "eligibleIncome", "verifiedMonths", "requiredMonths", "incomeGate"
];

const assessmentLabels = {
    POLICY_MET: { text: "Đạt chính sách", cls: "policy-met" },
    POLICY_EXCEPTION: { text: "Ngoại lệ chính sách", cls: "policy-exception" },
    INSUFFICIENT_EVIDENCE: { text: "Thiếu bằng chứng", cls: "insufficient-evidence" },
    OUT_OF_SCOPE: { text: "Ngoài phạm vi", cls: "out-of-scope" },
    NOT_EVALUATED: { text: "Chưa đánh giá", cls: "not-evaluated" }
};

function renderAssessment(item, incomeSummary = null) {
    const el = $("caseAssessment");
    if (!el) return;
    const raw =
        item?.policyStatus ||
        item?.assessmentStatus ||
        item?.evaluationStatus ||
        item?.policyResult ||
        incomeSummary?.dmnGateStatus ||
        "";
    const key = String(raw).trim().toUpperCase().replace(/[\s-]+/g, "_");
    const info = assessmentLabels[key] || assessmentLabels.NOT_EVALUATED;
    el.textContent = info.text;
    el.className = `assessment-badge ${info.cls}`;
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value == null || value === "" ? placeholder : String(value);
}

function currency(value) {
    if (value == null || value === "" || !Number.isFinite(Number(value))) return placeholder;
    return new Intl.NumberFormat("en-US").format(Number(value)) + " VND";
}

function date(value) {
    if (!value) return placeholder;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? placeholder :
        new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh" }).format(parsed);
}

function dateTime(value) {
    if (!value) return placeholder;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? placeholder :
        new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Ho_Chi_Minh",
            dateStyle: "short",
            timeStyle: "medium"
        }).format(parsed);
}

function statusLabel(value) {
    const labels = {
        PENDING_APPROVAL: "Pending Approval",
        PENDING_REVIEW: "Pending Review",
        IN_REVIEW: "In Review",
        CHANGES_REQUESTED: "Changes Requested",
        RETURNED: "Returned",
        REOPENED: "Reopened",
        APPROVED: "Approved",
        REJECTED: "Rejected",
        SUBMITTED: "Submitted",
        DRAFT: "Draft"
    };
    return value ? labels[value] || value : placeholder;
}

function setMessage(message, error = false) {
    $("emptyState").hidden = !message;
    $("emptyState").classList.toggle("error", error);
    setText("emptyMessage", message);
}

function readSelection() {
    const params = new URLSearchParams(location.search);
    if (params.has("id")) return { id: params.get("id"), version: params.get("version") };
    try {
        return JSON.parse(sessionStorage.getItem("checkerSelectedCase")) || {};
    } catch {
        return {};
    }
}

function writeSelection(item) {
    try {
        const url = new URL(location.href);
        if (item) {
            url.searchParams.set("id", item.id);
            if (item.version != null) url.searchParams.set("version", String(item.version));
            else url.searchParams.delete("version");
            sessionStorage.setItem("checkerSelectedCase", JSON.stringify({
                id: item.id,
                version: item.version == null ? null : String(item.version)
            }));
        } else {
            url.searchParams.delete("id");
            url.searchParams.delete("version");
            sessionStorage.removeItem("checkerSelectedCase");
        }
        history.replaceState(null, "", url);
    } catch (error) {
        console.warn("Cannot update case context", error);
    }
}

function clearDetails() {
    currentDossier = null;
    currentIncome = null;
    lastPreview = null;
    if ($("exportMetaBanner")) $("exportMetaBanner").hidden = true;
    if ($("exportToggleBtn")) $("exportToggleBtn").disabled = true;
    if ($("exportMenu")) $("exportMenu").hidden = true;
    $("exportToggleBtn")?.setAttribute("aria-expanded", "false");
    resetReportPreview();
    resetDocumentReview();
    fields.forEach(id => setText(id, placeholder));
    $("caseStatus").className = "status-badge";
    const link = $("startReview");
    link.removeAttribute("href");
    link.setAttribute("aria-disabled", "true");
    link.tabIndex = -1;
    const reopenBtn = $("reopenCaseBtn");
    if (reopenBtn) reopenBtn.hidden = true;
    $("detailsStep").classList.remove("completed");
    setText("detailsStepStatus", "Not selected");
    setText("documentMessage", "Select a case to load documents.");
    setText("incomeMessage", "Select a case to load its income summary.");
    resetHistory("Select a case to load its review history.");
    renderAssessment(null);
}

function renderDossier(item) {
    currentDossier = item;
    $("reportPreviewBtn").disabled = false;
    if ($("exportToggleBtn")) $("exportToggleBtn").disabled = false;
    const version = item.version == null ? placeholder : "V" + item.version;
    const analysisVersion = item.submittedAnalysisVersion == null
        ? placeholder
        : "V" + item.submittedAnalysisVersion;

    setText("caseId", item.externalCaseId || item.id);
    setText("caseCustomer", item.applicantId);
    setText("caseVersion", version);
    setText("caseStatus", statusLabel(item.status));

    const status = String(item.status || "").toUpperCase();
    const style = ({
        PENDING_APPROVAL: "status-pending",
        PENDING_REVIEW: "status-pending",
        SUBMITTED: "status-pending",
        IN_REVIEW: "status-review",
        CHANGES_REQUESTED: "status-returned",
        RETURNED: "status-returned",
        REOPENED: "status-returned",
        APPROVED: "status-approved",
        REJECTED: "status-rejected"
    })[status] || "";
    $("caseStatus").className = `status-badge ${style}`;

    setText("customerName", item.applicantId);
    setText("customerId", item.applicantId);
    setText("applicationId", item.applicationId);
    setText("bankCode", item.bankCode);
    setText("loanAmount", currency(item.requestedAmount));
    setText("loanTerm", item.requestedTenorMonths == null ? placeholder : item.requestedTenorMonths + " months");
    setText("loanProduct", item.loanProduct);
    setText("declaredIncome", currency(item.declaredMonthlyIncome));
    setText("submittedBy", item.makerId);
    setText("submittedDate", date(item.submittedAt));
    setText("assignedChecker", item.checkerId);
    setText("submissionVersion", version);
    setText("submittedAnalysisVersion", analysisVersion);
    setText("frozenAt", dateTime(item.frozenAt));

    const reopenBtn = $("reopenCaseBtn");
    if (reopenBtn) {
        const canReopen = ["PENDING_APPROVAL", "PENDING_REVIEW", "APPROVED", "REJECTED", "COMPLETED"].includes(status);
        reopenBtn.hidden = !canReopen;
    }

    $("detailsStep").classList.add("completed");
    setText("detailsStepStatus", "Opened");

    // This link only navigates; it does not modify the dossier status.
    const link = $("startReview");
    link.href = "#documentSection";
    link.removeAttribute("aria-disabled");
    link.removeAttribute("tabindex");
    renderAssessment(item);
}

function normalizeVersion(value) {
    return value == null || value === "" ? null : String(value).replace(/^v/i, "");
}

function resetHistory(message) {
    $("historyRows").replaceChildren();
    $("historyTable").hidden = true;
    setText("historyMessage", message);
}

function validHistory(events) {
    return Array.isArray(events) && events.every(e => e && typeof e === "object" && !Array.isArray(e));
}

function historyDate(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return placeholder;
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "medium"
    }).format(new Date(value));
}

function renderHistory(events, source) {
    if (!validHistory(events)) throw new Error("Invalid review history response");
    resetHistory(events.length ? events.length + " recorded event(s) · " + source + "." : "No review history recorded.");
    if (!events.length) return;
    for (const event of [...events].sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))) {
        const row = document.createElement("tr");
        for (const v of [event.action, event.actorId, event.actorRole, historyDate(event.timestamp), event.note]) {
            const cell = document.createElement("td");
            cell.textContent = v == null || v === "" ? placeholder : String(v);
            row.append(cell);
        }
        $("historyRows").append(row);
    }
    $("historyTable").hidden = false;
}

function renderIncome(summary, id) {
    currentIncome = null;
    if (!summary || typeof summary !== "object" || Array.isArray(summary) || (summary.dossierId && summary.dossierId !== id)) {
        setText("eligibleIncome", "Unknown");
        setText("verifiedMonths", "Unknown");
        setText("incomeMessage", "Income summary unavailable from review detail.");
        return;
    }
    currentIncome = summary;
    setText("eligibleIncome", reportMoney(summary.eligibleMonthlyIncome));
    setText("verifiedMonths", summary.verifiedMonths ?? "Unknown");
    setText("requiredMonths", summary.requiredMonths);
    setText("incomeGate", summary.dmnGateStatus);
    setText("incomeMessage", summary.dmnGateMessage || "Income summary returned by the backend.");
}

async function loadHistory(base, reviewDetail, ticket) {
    resetHistory("Loading review history...");
    try {
        const events = await apiRequest(base + "/review-history");
        if (ticket !== requestNumber) return;
        renderHistory(events, "Review history API");
    } catch (error) {
        if (ticket !== requestNumber) return;
        if (validHistory(reviewDetail?.reviewHistory)) {
            renderHistory(reviewDetail.reviewHistory, "Review detail API");
            setText("historyMessage", "Dedicated history request unavailable. Showing review events from review detail.");
        } else {
            console.warn("Cannot load review history", error);
            resetHistory("Unable to load review history. Use Refresh to try again.");
        }
    }
}

async function loadCase(id, expectedVersion = null) {
    const ticket = ++requestNumber;
    clearDetails();
    // Clear stale context while loading or on failure.
    writeSelection(null);
    if (!id) {
        setMessage(cases.length ? "Select a case to view its details." : "No submitted cases available.");
        return;
    }
    setMessage("Loading case details...");
    $("caseContent")?.classList.add("is-loading");
    try {
        const base = "/dossiers/" + encodeURIComponent(id);
        let reviewDetail = null, item;
        try {
            reviewDetail = await apiRequest(base + "/review-detail");
            if (ticket !== requestNumber) return;
            if (!reviewDetail?.dossier || reviewDetail.dossier.id !== id) throw new Error("Invalid review detail response.");
            item = reviewDetail.dossier;
        } catch (error) {
            if (ticket !== requestNumber) return;
            console.warn("Review detail unavailable; loading dossier directly", error);
            reviewDetail = null;
            item = await apiRequest(base);
        }
        if (ticket !== requestNumber) return;
        if (!item || item.id !== id) throw new Error("Invalid dossier response.");
        if (item.status === "DRAFT") throw new Error("This case has not been submitted.");
        if (expectedVersion != null && normalizeVersion(expectedVersion) !== normalizeVersion(item.version)) {
            select.value = "";
            setMessage("The case version has changed. Select the case again to view the current version.", true);
            return;
        }
        renderDossier(item);
        writeSelection(item);
        setMessage("");
        renderIncome(reviewDetail?.incomeSummary, id);
        renderAssessment(item, reviewDetail?.incomeSummary);
        if (!reviewDetail) setMessage("Review detail is unavailable. Showing basic case information.", true);
        const historyRequest = loadHistory(base, reviewDetail, ticket);
        setText("documentMessage", "Loading documents...");
        const summary = await loadDocumentReview(item);
        if (ticket !== requestNumber) return;
        if (summary) {
            setText("totalDocuments", summary.attachments);
            setText("acceptedDocuments", summary.accepted);
            setText("pendingDocuments", summary.received);
            setText("flaggedDocuments", summary.flagged);
            setText("documentMessage", [
                "Evidence counts use explicit latest records only.",
                ...summary.warnings
            ].join(" "));
        } else setText("documentMessage", "Document summary unavailable.");
        if (location.hash === "#documentSection") $("documentSection").scrollIntoView({ block: "start" });
        await historyRequest;
    } catch (error) {
        if (ticket !== requestNumber) return;
        console.error("Cannot load case:", error);
        setMessage("Unable to load this case: " + error.message, true);
    } finally {
        window.lucide?.createIcons();
    }
}

async function loadCases() {
    if (listLoading) return;
    listLoading = true;
    const previous = readSelection();
    const ticket = ++requestNumber;
    select.disabled = true;
    refresh.disabled = true;
    clearDetails();
    setMessage("Loading cases...");
    try {
        const data = await apiRequest("/dossiers");
        if (ticket !== requestNumber) return;
        if (!Array.isArray(data)) throw new Error("Invalid dossier list response.");
        cases = data.filter(item => item && item.id && item.status !== "DRAFT");
        select.replaceChildren(new Option("Select a case", ""));
        for (const item of cases) {
            const label = [item.externalCaseId || item.id, item.applicantId, statusLabel(item.status)].filter(Boolean).join(" · ");
            select.add(new Option(label, item.id));
        }
        select.disabled = !cases.length;
        if (previous.id && cases.some(item => item.id === previous.id)) {
            select.value = previous.id;
            await loadCase(previous.id, previous.version);
        } else {
            writeSelection(null);
            setMessage(cases.length ? "Select a case to view its details." : "No submitted cases available.");
        }
    } catch (error) {
        console.error("Cannot load case list:", error);
        cases = [];
        select.replaceChildren(new Option("Select a case", ""));
        setMessage("Unable to load cases: " + error.message, true);
        writeSelection(null);
    } finally {
        listLoading = false;
        refresh.disabled = false;
        window.lucide?.createIcons();
        $("caseContent")?.classList.remove("is-loading");
    }
}

function setupReopenModal() {
    const reopenBtn = $("reopenCaseBtn");
    const reopenModal = $("reopenModal");
    const reopenForm = $("reopenForm");
    const reopenReason = $("reopenReason");
    const reopenError = $("reopenError");
    const cancelBtn = $("cancelReopenBtn");
    const confirmBtn = $("confirmReopenBtn");

    if (!reopenBtn || !reopenModal || !reopenForm) return;

    reopenBtn.addEventListener("click", () => {
        if (!currentDossier) return;
        reopenReason.value = "";
        reopenError.hidden = true;
        reopenModal.showModal();
    });

    cancelBtn?.addEventListener("click", () => {
        reopenModal.close();
    });

    reopenForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!currentDossier) return;

        const reason = reopenReason.value.trim();
        if (!reason) {
            reopenError.textContent = "Vui lòng nhập lý do reopen.";
            reopenError.hidden = false;
            return;
        }

        const ifMatch = currentDossier.etag ?? currentDossier.version ?? "";
        confirmBtn.disabled = true;
        reopenError.hidden = true;

        try {
            await reopenDossier(currentDossier.id, reason, ifMatch);
            reopenModal.close();
            setMessage("Hồ sơ đã được mở lại (REOPENED) thành công.");
            await loadCase(currentDossier.id);
        } catch (error) {
            reopenError.textContent = formatApiError(error, "Không thể reopen hồ sơ.");
            reopenError.hidden = false;
        } finally {
            confirmBtn.disabled = false;
        }
    });
}

// KAN-403: read-only preview of the existing JSON report.
let previewTicket = 0;
const reportStatus = value => String(value ?? "").trim().toUpperCase();
const knownVersion = (a, b) => normalizeVersion(a) !== null && normalizeVersion(a) === normalizeVersion(b);

function reviewEvents(report) {
    return (Array.isArray(report.auditLogs) ? report.auditLogs : [])
        .filter(event => event && ["SUBMIT", "APPROVE", "REJECT", "REOPEN"].includes(reportStatus(event.action)))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

function isReviewedComplete(report, dossier) {
    // The current workflow persists APPROVED, not REVIEWED_COMPLETE.
    const latest = reviewEvents(report)[0];
    return ["APPROVED", "REVIEWED_COMPLETE"].includes(reportStatus(report.dossierStatus)) &&
        reportStatus(dossier.status) === reportStatus(report.dossierStatus) &&
        knownVersion(report.dossierVersion, dossier.version) &&
        reportStatus(report.calculationStatus) === "FROZEN" &&
        knownVersion(report.analysisVersion, report.submittedAnalysisVersion) &&
        knownVersion(report.submittedAnalysisVersion, dossier.submittedAnalysisVersion) &&
        Boolean(report.frozenAt && dossier.frozenAt && dossier.reviewedAt && dossier.checkerId) &&
        reportStatus(latest?.action) === "APPROVE" &&
        reportStatus(latest?.actorRole) === "CHECKER";
}

function resetReportPreview() {
    ++previewTicket;
    document.getElementById("kan404-report")?.remove();
    $("reportPreviewBtn").disabled = true;
    $("reportPreviewContent").hidden = true;
    $("reportPreviewMessage").textContent = "";
    if ($("reportPreviewDialog").open) $("reportPreviewDialog").close();
}

function reportRows(id, rows, empty, columns) {
    const body = $(id);
    body.replaceChildren();
    if (!rows.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = columns;
        cell.textContent = empty;
        return;
    }
    rows.forEach(values => {
        const row = body.insertRow();
        values.forEach(value => {
            row.insertCell().textContent = value == null || value === "" ? "Unknown" : String(value);
        });
    });
}

function renderReportPreview(report, dossier) {
    const comparisons = compareCaseReport(dossier, currentIncome, report);
    const complete = isReviewedComplete(report, dossier) && !comparisons.some(issue => issue.level === "Warning");
    const badge = $("reportPreviewStatus");
    badge.textContent = complete ? "Reviewed Complete / Hoàn tất rà soát" : "Provisional / Tạm tính";
    badge.className = "report-status " + (complete ? "report-complete" : "report-provisional");
    setText("reportPreviewCase", report.applicationId || report.dossierId);
    setText("reportPreviewWorkflow", statusLabel(report.dossierStatus));
    setText("reportPreviewDossierVersion", report.dossierVersion == null ? "Unknown" : "V" + report.dossierVersion);
    setText("reportPreviewAnalysisVersion", report.analysisVersion == null ? "Unknown" : "V" + report.analysisVersion);
    setText("reportPreviewPolicy", report.policyVersionCode || "Unknown");
    setText("reportPreviewCalculation", report.calculationStatus || "Unknown");
    setText("reportPreviewOutcome", report.policyOutcome || "Unknown");
    setText("reportPreviewGenerated", dateTime(report.generatedAt));
    setText("reportPreviewIncome", reportMoney(report.eligibleMonthlyIncome));
    setText("reportPreviewMonths", report.verifiedMonths == null ? "Unknown" : report.verifiedMonths + " months");
    setText("reportPreviewExpenses", reportMoney(report.totalMonthlyExpenses));
    setText("reportPreviewDebt", reportMoney(report.totalMonthlyDebtPayments));
    setText("reportPreviewDeductions", reportMoney(report.totalPayrollDeductions));
    setText("reportPreviewObligations", reportMoney(report.totalMonthlyObligations));

    const scenarioData = reportScenarioRows(report);
    reportRows("reportPreviewScenarios", scenarioData, "No calculation results.", 7);
    reportRows("reportPreviewHistory", reviewEvents(report).map(event => [
        dateTime(event.createdAt), event.action, event.actorId, event.actorRole, event.reason
    ]), "No review events returned by Backend.", 5);

    const issues = [...calculationIssues(report,"report"), ...comparisons];
    if (scenarioData.some(row => row.slice(1).includes("Unknown"))) issues.push({level:"Unknown",text:"One or more scenario values are missing or undefined."});
    if (!report.policyVersionCode || reportStatus(report.policyVersionCode) === "UNKNOWN") issues.push({level:"Unknown",text:"Policy version not established."});
    showFinancialWarnings($("reportPreviewWarning"),issues,"report");
    const warnings = [];
    if (!complete) warnings.push("Provisional: completed Checker approval and matching frozen analysis are not confirmed.");
    if (comparisons.some(issue => issue.level === "Warning")) warnings.push("Case Details and report values differ. Refresh before comparing or releasing reports.");
    const warning = $("reportPreviewWarning");
    warning.textContent = warnings.join(" ");
    warning.hidden = !warnings.length;
}

async function openReportPreview() {
    const dossier = currentDossier;
    if (!dossier?.id) return;
    const dialog = $("reportPreviewDialog");
    const ticket = ++previewTicket;
    lastPreview = null;
    $("reportPreviewContent").hidden = true;
    $("reportPreviewMessage").textContent = "Loading report from Backend...";
    $("reportPreviewMessage").hidden = false;
    $("reportPreviewMessage").classList.remove("report-error");
    $("reportPreviewRetry").hidden = true;
    if (!dialog.open) dialog.showModal();
    try {
        const report = await apiRequest("/dossiers/" + encodeURIComponent(dossier.id) + "/report?format=JSON&mode=PREVIEW", { cache: "no-store" });
        if (ticket !== previewTicket || !dialog.open || currentDossier !== dossier) return;
        if (!report || report.dossierId !== dossier.id || reportStatus(report.mode) !== "PREVIEW") {
            throw new Error("Invalid report response.");
        }
        if (!knownVersion(report.dossierVersion, dossier.version) || reportStatus(report.dossierStatus) !== reportStatus(dossier.status)) {
            throw new Error("Case changed. Close the preview and refresh the case.");
        }
        renderReportPreview(report, dossier);
        lastPreview = { dossier, report };
        $("reportPreviewMessage").hidden = true;
        $("reportPreviewContent").hidden = false;
    } catch (error) {
        if (ticket !== previewTicket || !dialog.open || currentDossier !== dossier) return;
        $("reportPreviewMessage").textContent = formatApiError(error, "Unable to load report preview.");
        $("reportPreviewMessage").classList.add("report-error");
        $("reportPreviewRetry").hidden = false;
    }
}

function setupReportPreview() {
    $("reportPreviewBtn").addEventListener("click", openReportPreview);
    $("reportPreviewRetry").addEventListener("click", openReportPreview);
    $("reportPreviewClose").addEventListener("click", () => $("reportPreviewDialog").close());
    $("reportPreviewDialog").addEventListener("close", () => {
        // Ignore a delayed close event if the dialog has already been reopened.
        if (!$("reportPreviewDialog").open) ++previewTicket;
    });
}

async function initialize() {
    try {
        if (!(await requireRole("checker"))) return;
    } catch (error) {
        setMessage("Unable to verify the current session. Please sign in again.", true);
        return;
    }
    // The logged-in employee is separate from the dossier's assigned Checker.
    getCurrentUser().then(user => {
        setText("checkerName", user?.employeeId || "Checker");
    }).catch(error => {
        console.error("Cannot load profile", error);
        setText("checkerName", "Checker");
    });
    initializeDocumentReview();
    setupReopenModal();
    select.addEventListener("change", () => {
        if (location.hash === "#documentSection") {
            const url = new URL(location.href);
            url.hash = "";
            history.replaceState(null, "", url);
        }
        loadCase(select.value);
    });
    setupReportPreview();
    bindExportMenu(() => currentDossier, setMessage);
    refresh.addEventListener("click", loadCases);
    await loadCases();
}

initialize();