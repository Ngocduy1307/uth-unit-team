import { apiRequest } from "../services/api.js";
import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

const $ = id => document.getElementById(id);
const select = $("caseSelect");
const refresh = $("refreshBtn");
const placeholder = "—";
let requestNumber = 0;
let cases = [];
let listLoading = false;

const fields = [
    "caseId", "caseCustomer", "caseVersion", "caseStatus",
    "customerName", "customerId", "applicationId", "bankCode",
    "loanAmount", "loanTerm", "loanProduct", "declaredIncome",
    "submittedBy", "submittedDate", "assignedChecker",
    "submissionVersion", "totalDocuments", "acceptedDocuments",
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

function statusLabel(value) {
    const labels = {
        PENDING_APPROVAL: "Pending Approval",
        PENDING_REVIEW: "Pending Review",
        IN_REVIEW: "In Review",
        CHANGES_REQUESTED: "Changes Requested",
        RETURNED: "Returned",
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
    fields.forEach(id => setText(id, placeholder));
    $("caseStatus").className = "status-badge";
    const link = $("startReview");
    link.removeAttribute("href");
    link.setAttribute("aria-disabled", "true");
    link.tabIndex = -1;
    $("detailsStep").classList.remove("completed");
    setText("detailsStepStatus", "Not selected");
    setText("documentMessage", "Select a case to load documents.");
    setText("incomeMessage", "Select a case to load its income summary.");
    resetHistory("Select a case to load its review history.");
    renderAssessment(null);
}

function renderDossier(item) {
    const version = item.version == null ? placeholder : "V" + item.version;
    setText("caseId", item.externalCaseId || item.id);
    setText("caseCustomer", item.applicantName);
    setText("caseVersion", version);
    setText("caseStatus", statusLabel(item.status));
    const status = String(item.status || "");
    const style = ({
        PENDING_APPROVAL: "status-pending",
        PENDING_REVIEW: "status-pending",
        SUBMITTED: "status-pending",
        IN_REVIEW: "status-review",
        CHANGES_REQUESTED: "status-returned",
        RETURNED: "status-returned",
        APPROVED: "status-approved",
        REJECTED: "status-rejected"
    })[status] || "";
    $("caseStatus").className = `status-badge ${style}`;
    setText("customerName", item.applicantName);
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
    $("detailsStep").classList.add("completed");
    setText("detailsStepStatus", "Opened");

    // This link only navigates; it does not modify the dossier status.
    const query = new URLSearchParams({ id: item.id });
    if (item.version != null) query.set("version", String(item.version));
    const link = $("startReview");
    link.href = "./document-review.html?" + query.toString();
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
    for (const event of [...events].sort((a,b) => (Date.parse(b.timestamp)||0)-(Date.parse(a.timestamp)||0))) {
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
    if (!summary || typeof summary !== "object" || Array.isArray(summary) || (summary.dossierId && summary.dossierId !== id)) {
        setText("incomeMessage", "Income summary unavailable from review detail.");
        return;
    }
    setText("eligibleIncome", currency(summary.eligibleMonthlyIncome));
    setText("verifiedMonths", summary.verifiedMonths);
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
        try {
            const [docs, evidence] = await Promise.allSettled([
                apiRequest(base + "/documents"),
                apiRequest(base + "/evidences?latestOnly=true")
            ]);

            if (ticket !== requestNumber) return;

            const messages = [];

            if (docs.status === "fulfilled" && Array.isArray(docs.value)) {
                setText("totalDocuments", docs.value.length);
                messages.push("Uploaded documents: " + docs.value.length);
            } else {
                setText("totalDocuments", "—");
                messages.push("Unable to load documents.");
                if (docs.status === "rejected") console.error(docs.reason);
            }

            if (evidence.status === "fulfilled" && Array.isArray(evidence.value)) {
                const records = evidence.value;
                const count = status => records.filter(
                    item => String(item?.status || "").toUpperCase() === status
                ).length;

                messages.push(
                    "Latest evidence records: " + records.length,
                    "Received: " + count("RECEIVED"),
                    "Extracted: " + count("EXTRACTED"),
                    "Failed: " + count("FAILED")
                );
            } else {
                messages.push("Unable to load evidence.");
                if (evidence.status === "rejected") console.error(evidence.reason);
            }

            setText("acceptedDocuments", "—");
            setText("pendingDocuments", "—");
            setText("flaggedDocuments", "—");

            messages.push("Checker review counts are unavailable.");
            setText("documentMessage", messages.join(" · "));
        } catch (error) {
            if (ticket !== requestNumber) return;
            console.error("Cannot load documents:", error);
            setText("documentMessage", "Unable to load documents. Use Refresh to try again.");
        }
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
            const label = [item.externalCaseId || item.id, item.applicantName, statusLabel(item.status)].filter(Boolean).join(" · ");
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
    }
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
    select.addEventListener("change", () => loadCase(select.value));
    refresh.addEventListener("click", loadCases);
    await loadCases();
}

initialize();
