import { apiRequest, updateDossierStatus, fetchFinancialGateStatus } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { getTabAuth } from "../auth-config.js?v=20261214c";

const $ = id => document.getElementById(id);
const encode = encodeURIComponent;
let items = [];
let category = "salary";
let caseVersion = 0;
let documentVersion = 0;

// API returns unwrapped data through the shared API service.
function list(data) {
    if (!Array.isArray(data)) throw new Error("Invalid list response");
    return data;
}

function classify(value) {
    const type = String(value || "").toUpperCase();
    if (["PAYSLIP", "SALARY_SLIP", "SALARY"].includes(type)) return "salary";
    if (["BANK_STATEMENT", "BANK"].includes(type)) return "bank";
    return "other";
}

function status(value) {
    const text = String(value || "Not available");
    $("ocrStatus").textContent = text;
    $("ocrStatus").className = "badge " + ({ COMPLETED: "completed", FAILED: "failed", PROCESSING: "processing" }[text.toUpperCase()] || "");
}

function row(label, value, confidence = "—") {
    const tr = $("fields").insertRow();
    for (const cell of [label, value, confidence]) {
        tr.insertCell().textContent = cell == null ? "—" : String(cell);
    }
}

function validationStatus(evidenceData) {
    const el = $("validationStatus");
    if (!evidenceData) {
        el.textContent = "—";
        el.className = "badge";
        return;
    }
    let state = String(evidenceData.validationStatus || evidenceData.evidenceStatus || "").toUpperCase();
    if (!state) {
        if (evidenceData.isLatest === false) state = "SUPERSEDED";
        else if (String(evidenceData.ocrStatus || "").toUpperCase() === "FAILED") state = "QUARANTINED";
        else if (String(evidenceData.ocrStatus || "").toUpperCase() === "COMPLETED") state = "ACCEPTED";
        else state = "RECEIVED";
    }
    el.textContent = state;
    el.className = `badge ${state.toLowerCase()}`;
}

function clearDocument() {
    $("filename").textContent = "No document selected";
    $("original").textContent = "Select a document or evidence.";
    $("fields").replaceChildren();
    $("raw").textContent = "";
    $("rawDetails").hidden = true;
    $("warning").hidden = true;
    $("reviewState").textContent = "Verification and supplement APIs are not confirmed.";
    status();
}

// Keep documents and evidence separate: their IDs are not interchangeable.
async function loadCase() {
    const version = ++caseVersion;
    ++documentVersion;
    items = [];
    $("documentSelect").replaceChildren();
    $("continue").disabled = true;
    clearDocument();
    const id = $("caseSelect").value;
    if (!id) return;
    $("notice").textContent = "Loading documents and evidence…";
    const base = `/dossiers/${encode(id)}`;
    const results = await Promise.allSettled([
        apiRequest(`${base}/documents`).then(list),
        apiRequest(`${base}/evidences?latestOnly=true`).then(list)
    ]);
    if (version !== caseVersion) return;
    const errors = [];
    results.forEach((result, index) => {
        const kind = index === 0 ? "Document" : "Evidence";
        if (result.status === "rejected") {
            errors.push(`${kind}: ${result.reason.message || result.reason}`);
            return;
        }
        for (const data of result.value) {
            items.push({ kind, data, category: classify(index === 0 ? data.documentType : data.fileType) });
        }
    });
    $("notice").textContent = errors.length ? errors.join(" | ") : `${results[0].value.length} uploaded document(s), ${results[1].value.length} evidence record(s). Records are listed separately until their relationship is confirmed.`;
    $("continue").disabled = false;
    renderOptions();
}

function renderOptions() {
    const select = $("documentSelect");
    select.replaceChildren(new Option("Select a document / evidence", ""));
    const filtered = items.map((item, index) => ({ item, index })).filter(({ item }) => category === "all" || item.category === category);
    for (const { item, index } of filtered) {
        select.add(new Option(`${item.data.fileName || item.data.id} [${item.kind}]`, String(index)));
    }
    select.disabled = !filtered.length;
    if (filtered.length) select.value = String(filtered[0].index);
    loadDocument();
}

function metadata(data, kind) {
    $("filename").textContent = data.fileName || "Unnamed file";
    const paper = $("original");
    paper.replaceChildren();
    for (const [label, value] of [["Record", kind], ["File name", data.fileName], ["Type", data.documentType || data.fileType], ["Uploaded by", data.uploadedBy], ["Date", data.uploadedAt || data.createdAt], ["Size (bytes)", data.fileSize ?? data.fileSizeBytes]]) {
        const p = document.createElement("p");
        p.textContent = `${label}: ${value ?? "—"}`;
        paper.append(p);
    }
    const note = document.createElement("p");
    note.textContent = "Original file preview is unavailable: a file-content endpoint has not been confirmed.";
    paper.append(note);
}

function renderOCR(result) {
    status(result.status);
    // Swagger exposes a result-level score, not per-field confidence or its scale.
    row("Overall confidence (API score)", result.confidenceScore);
    row("Engine", result.engineName);
    row("OCR version", result.ocrVersion);
    let summary = result.extractedSummary;
    if (typeof summary === "string") {
        try { summary = JSON.parse(summary); } catch { /* Plain text summary. */ }
    }
    if (summary && typeof summary === "object" && !Array.isArray(summary)) {
        for (const [key, value] of Object.entries(summary)) {
            row(key, typeof value === "object" ? JSON.stringify(value) : value);
        }
    } else {
        row("Extracted summary", typeof summary === "object" && summary !== null ? JSON.stringify(summary) : summary);
    }
    if (result.rawPayload) {
        $("rawDetails").hidden = false;
        $("raw").textContent = result.rawPayload;
    }
    if (result.errorMessage) {
        $("warning").hidden = false;
        $("warning").textContent = result.errorMessage;
    }
}

async function loadDocument() {
    const version = ++documentVersion;
    clearDocument();
    const value = $("documentSelect").value;
    if (value === "") return;
    const item = items[Number(value)];
    if (!item) return;
    metadata(item.data, item.kind);
    if (item.kind !== "Evidence") {
        row("OCR", "No confirmed evidence link for this uploaded document.");
        return;
    }
    status(item.data.ocrStatus);
    const base = `/evidences/${encode(item.data.id)}`;
    const [detail, ocr] = await Promise.allSettled([
        apiRequest(base), apiRequest(`${base}/ocr-results/latest`)
    ]);
    if (version !== documentVersion) return;
    if (detail.status === "fulfilled" && detail.value) {
        metadata(detail.value, item.kind);
        status(detail.value.ocrStatus);
    }
    if (ocr.status === "fulfilled" && ocr.value?.id) {
        renderOCR(ocr.value);
    } else {
        row("OCR result", ocr.status === "rejected" ? `Unavailable: ${ocr.reason.message || ocr.reason}` : "No result returned.");
    }
    if (detail.status === "rejected") {
        $("reviewState").textContent += ` Evidence detail unavailable: ${detail.reason.message || detail.reason}`;
    }
}

async function init() {
    if (requireRole("maker") === false) return;
    $("employee").textContent = getTabAuth()?.employeeId || "Maker";
    window.lucide?.createIcons();
    $("caseSelect").addEventListener("change", loadCase);
    $("documentSelect").addEventListener("change", loadDocument);
    $("refresh").addEventListener("click", loadCase);
    document.querySelectorAll("[data-type]").forEach(button => {
        button.addEventListener("click", () => {
            category = button.dataset.type;
            document.querySelectorAll("[data-type]").forEach(tab => tab.setAttribute("aria-pressed", String(tab === button)));
            renderOptions();
        });
    });
    $("continue").addEventListener("click", () => {
        if (!$("caseSelect").value) return;
        if (confirm("Open Income Analysis? Document verification has not been recorded.")) {
            location.href = `./income-analysis.html?caseId=${encode($("caseSelect").value)}`;
        }
    });
    try {
        let cases = list(await apiRequest("/dossiers"));
        if (!cases.length) cases = list(await apiRequest("/dossiers?status=DRAFT"));
        $("caseSelect").replaceChildren(new Option("Select a case", ""));
        for (const dossier of cases) {
            $("caseSelect").add(new Option(`${dossier.applicationId || dossier.id} – ${dossier.applicantName || ""}`, dossier.id));
        }
        const requested = new URLSearchParams(location.search).get("caseId");
        if (requested && !cases.some(d => d.id === requested)) {
            const dossier = await apiRequest(`/dossiers/${encode(requested)}`);
            if (dossier?.id === requested) $("caseSelect").add(new Option(`${dossier.applicationId || dossier.id} – ${dossier.applicantName || ""}`, dossier.id));
        }
        $("caseSelect").value = requested || cases[0]?.id || "";
        await loadCase();
        if (!$("caseSelect").value) $("notice").textContent = "No case selected or available.";
    } catch (error) {
        $("notice").textContent = error.message;
    }
    const modal = $("supplementModal");
    $("requestSupplement").addEventListener("click", () => {
        if (!$("caseSelect").value) {
            $("notice").textContent = "Please select a case first.";
            return;
        }
        $("supplementReason").value = "";
        modal.showModal();
    });
    $("cancelSupplement").addEventListener("click", () => modal.close());

    $("supplementForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const caseId = $("caseSelect").value;
        const type = $("supplementType").value;
        const reason = $("supplementReason").value.trim();
        if (!caseId || !reason) return;

        const btn = $("submitSupplement");
        btn.disabled = true;
        try {
            await updateDossierStatus(caseId, "AWAITING_EVIDENCE", `[${type}] ${reason}`);
            modal.close();
            $("reviewStatus").textContent = "Awaiting Evidence";
            $("reviewStatus").className = "badge quarantined";
            $("notice").textContent = "Supplement request sent successfully.";
            await loadCase();
        } catch (error) {
            $("notice").textContent = `Cannot request supplement: ${error.message}`;
        } finally {
            btn.disabled = false;
        }
    });
}

init();
