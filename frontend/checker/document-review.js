import { apiRequest } from "../services/api.js";

const $ = id => document.querySelector("#documentSection").querySelector("#"+id);
const enc = encodeURIComponent;

let documents = [];
let currentCase = null;
let selection = 0;
let caseGeneration = 0;
let bound = false;
let attachmentCount = null;
let selectedDocument = null;
let ocrVersions = [];
let evidenceLoaded = false;
let attachmentLoaded = false;
const evidenceStates = ["RECEIVED","ACCEPTED","QUARANTINED","REJECTED","SUPERSEDED"];
const unknown = "Chưa xác định";

function create(tag, value, className = "") {
    const element = document.createElement(tag);
    element.textContent = value ?? "—";
    element.className = className;
    return element;
}

function message(value, type = "info") {
    $("pageMessage").textContent = value;
    $("pageMessage").className = `message-${type}`;
    $("pageMessage").hidden = !value;
}

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? "—"
        : date.toLocaleDateString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh"
        });
}

function badge(value, evidence = false) {
    const status = String(value || "UNKNOWN").toUpperCase();

    let style = "status-neutral";

    if ((evidence ? ["ACCEPTED"] : ["ACCEPTED", "COMPLETED", "VERIFIED", "EXTRACTED"])
        .includes(status)) {
        style = "status-success";
    } else if (["FAILED", "REJECTED", "INVALID"]
        .includes(status)) {
        style = "status-error";
    } else if (["PENDING", "RECEIVED", "PROCESSING", "NEEDS_REVIEW", "QUARANTINED"]
        .includes(status)) {
        style = "status-warning";
    }

    return create(
        "span",
        status.replaceAll("_", " "),
        `status-pill ${style}`
    );
}

function emptyRow(body, colspan, value) {
    body.replaceChildren();
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.colSpan = colspan;
    cell.textContent = value;
}

function disableReviewActions() {
    document.querySelectorAll(
        'input[name="documentDecision"]'
    ).forEach(input => input.disabled = true);

    [
        "checkerNotes",
        "saveReview",
        "requestDocuments",
        "confirmReview"
    ].forEach(id => {
        $(id).disabled = true;
        $(id).title = "Checker review API is not available.";
    });
}

function manifest(id, entries) {
    const container = $(id);
    container.replaceChildren();
    for (const [label, value, wide] of entries) {
        const item = document.createElement("div");
        if (wide) item.className = "manifest-wide";
        item.append(create("dt", label), create("dd", value == null || value === "" ? unknown : displayValue(value)));
        container.append(item);
    }
}

function renderCaseManifest() {
    manifest("caseManifest", [
        ["Bank", currentCase.bankCode],
        ["Case ID", currentCase.externalCaseId || currentCase.id],
        ["Analysis date", currentCase.analysisDate ? formatDate(currentCase.analysisDate) : null],
        ["Coverage months", null],
        ["Schema version", null],
        ["Policy version", null]
    ]);
}

function renderFileManifest(doc) {
    manifest("fileManifest", [
        ["File name", doc?.name], ["Record type", doc?.source],
        ["Evidence status (API)", doc?.status], ["OCR status", doc?.ocrStatus],
        ["Evidence version", doc?.version],
        ["Latest evidence", doc?.isLatest === true ? "Yes" : doc?.isLatest === false ? "No" : null],
        ["File type / MIME", doc?.mimeType || doc?.contentType],
        ["File size (bytes)", doc?.size],
        ["Uploaded / registered", doc?.date ? formatDate(doc.date) : null],
        ["Uploaded by", doc?.uploadedBy],
        ["File hash (API)", doc?.hash, true]
    ]);
    manifest("accountVerification", [
        ["Account ownership", null], ["Currency verified as VND", null],
        ["Statement period", null], ["Masked account warning", null]
    ]);
}

function matchesStatus(doc, filter) {
    const status = String(doc?.status || "").toUpperCase();
    return !filter || (filter === "OTHER" ? !evidenceStates.includes(status) : status === filter);
}

function renderDocuments() {
    const body = $("documentTableBody");
    body.replaceChildren();
    const visible = documents.filter(doc => matchesStatus(doc, $("evidenceFilter").value));
    $("documentCount").textContent = visible.length;
    const evidenceCount = documents.filter(doc => doc.source === "Evidence").length;
    $("recordCounts").textContent = "Evidence records: " + (evidenceLoaded ? evidenceCount : "Unavailable") + " · Attachments: " +
        (attachmentLoaded ? attachmentCount : "Unavailable") + " · Showing " + visible.length + " records (explicitly linked attachments are merged with evidence).";

    if (!visible.length) {
        emptyRow(body, 5, "No matching records available.");
        return;
    }
    visible.forEach(doc => {
        const row = body.insertRow();
        row.classList.toggle("selected", selectedDocument === doc);
        row.insertCell().textContent = `${doc.type || "Unknown"} (${doc.source})`;
        const button = create("button", doc.name || "Unnamed document", "document-name");
        button.type = "button";
        if (selectedDocument === doc) button.setAttribute("aria-current","true");
        button.onclick = () => selectDocument(doc);
        row.insertCell().append(button);
        row.insertCell().textContent = formatDate(doc.date);
        row.insertCell().append(badge(doc.ocrStatus));
        row.insertCell().append(badge(doc.status, true));
    });
}

function displayValue(value) {
    if (value == null || value === "") return "—";

    if (typeof value === "object") {
        return JSON.stringify(value, null, 2);
    }

    return String(value);
}

function addOcrRow(name, value, source = "OCR Result", collapsible = false) {
    const row = $("ocrTableBody").insertRow();
    row.insertCell().textContent = name;
    const cell = row.insertCell();
    cell.style.whiteSpace = "pre-wrap";
    cell.style.overflowWrap = "anywhere";
    if (collapsible && value != null && value !== "") {
        const details = document.createElement("details");
        details.append(create("summary", "View API payload"), create("pre", displayValue(value)));
        cell.append(details);
    } else cell.textContent = displayValue(value);
    row.insertCell().textContent = source;
}

function parsePayload(value) {
    if (typeof value !== "string") return value;
    try { return JSON.parse(value); } catch { return null; }
}

// Only recognize an explicit array of named field objects. No inference from arbitrary payload keys.
function explicitFields(value) {
    const payload = parsePayload(value);
    const candidates = Array.isArray(payload) ? payload : payload?.fields;
    if (!Array.isArray(candidates)) return null;
    const list = candidates.filter(item => item && typeof item === "object" &&
        typeof (item.fieldName ?? item.field_name) === "string" &&
        (item.fieldName ?? item.field_name).trim());
    return list.length ? list : null;
}

function fieldNeedsCheck(field) {
    const status = String(field.reviewStatus ?? field.review_status ?? "").toUpperCase();
    const validation = String(field.validationStatus ?? field.validation_status ?? "").toUpperCase();
    const normalized = field.normalizedValue ?? field.normalized_value;
    const confidence = field.confidenceScore ?? field.confidence;
    const raw = field.rawValue ?? field.raw_value;
    const hasAnchor = (field.pageNumber ?? field.page_number) != null && (field.bbox ?? field.boundingBox) != null
        || (field.sourceLine ?? field.source_line) != null;
    return raw == null || raw === "" || !hasAnchor || !status || normalized == null || normalized === "" || confidence == null || confidence === "" ||
        ["PENDING","UNKNOWN","NEEDS_REVIEW","UNREADABLE","REJECTED","LOW_CONFIDENCE"].includes(status) ||
        (validation !== "" && !["VALID","VERIFIED"].includes(validation)) ||
        ["LOW","LOW_CONFIDENCE"].includes(String(field.confidenceLevel ?? field.confidence_level ?? "").toUpperCase()) ||
        field.needsReview === true || field.needs_review === true ||
        String(field.extractionDecision ?? field.extraction_decision ?? "").toUpperCase() === "ABSTAIN";
}

function accountMaskWarning(fields) {
    const accountNames = ["accountnumber", "bankaccountnumber", "statementaccountnumber"];
    const candidates = (fields || []).filter(field =>
        accountNames.includes((field.fieldName ?? field.field_name).toLowerCase().replace(/[^a-z0-9]/g, "")));
    const values = candidates.flatMap(field => [field.rawValue ?? field.raw_value, field.normalizedValue ?? field.normalized_value])
        .filter(value => typeof value === "string" && value.trim());
    if (values.some(value => /[*•●…]|x{2,}/i.test(value))) {
        return "Possible masked account number in OCR — verify manually; not proof of ownership.";
    }
    return values.length ? "No mask detected in recognized OCR fields; ownership remains unverified." : null;
}

function renderFields(ocr) {
    const body = $("fieldReviewBody");
    const fields = explicitFields(ocr?.extractedSummary) ?? explicitFields(ocr?.rawPayload);
    manifest("accountVerification", [
        ["Account ownership", null], ["Currency verified as VND", null],
        ["Statement period", null], ["Masked account warning", accountMaskWarning(fields)]
    ]);
    if (!fields) {
        emptyRow(body, 6, "Chưa xác định — no recognized structured field list.");
        $("fieldNote").textContent = "The current response has no confirmed field-level contract. The 20 required field types, confidence and anchors cannot be verified.";
        return;
    }
    body.replaceChildren();
    $("fieldNote").textContent = fields.length + " explicit field records from the OCR payload. " +
        "Schema and confidence threshold are not confirmed; highlighted rows have missing data or explicit review warnings. Source coordinates are shown as metadata only.";
    fields.forEach(field => {
        const row = body.insertRow();
        const needsCheck = fieldNeedsCheck(field);
        row.classList.toggle("needs-check", needsCheck);
        const page = field.pageNumber ?? field.page_number;
        const line = field.sourceLine ?? field.source_line;
        const bbox = field.bbox ?? field.boundingBox;
        const anchor = [page != null ? "Page " + page : "", line != null ? "CSV line " + line : "",
            bbox != null ? "Bounding box: " + displayValue(bbox) : ""].filter(Boolean).join("\n");
        const review = field.reviewStatus ?? field.review_status;
        const confidence = field.confidenceScore ?? field.confidence;
        for (const value of [field.fieldName ?? field.field_name,
            field.rawValue ?? field.raw_value, field.normalizedValue ?? field.normalized_value,
            confidence, anchor,
            needsCheck ? (review ? review + " — Check manually" : "Check manually") : review]) {
            row.insertCell().textContent = value == null || value === "" ? unknown : displayValue(value);
        }
    });
}

function renderOcr(ocr) {
    $("ocrTableBody").replaceChildren();
    addOcrRow("OCR version", ocr.ocrVersion);
    addOcrRow("Engine", ocr.engineName);
    addOcrRow("Engine version", ocr.engineVersion);
    addOcrRow("Status", ocr.status);
    addOcrRow("Confidence score (overall)", ocr.confidenceScore);
    addOcrRow("Processed at", ocr.processedAt ? formatDate(ocr.processedAt) : null);
    addOcrRow("Processed by", ocr.processedBy);
    addOcrRow("Extracted summary", ocr.extractedSummary, "OCR Result", true);
    // Preserve source data for review, but do not render it as HTML.
    addOcrRow("Raw payload", ocr.rawPayload, "OCR Result", true);
    if (ocr.errorMessage) addOcrRow("Error", ocr.errorMessage);
    renderFields(ocr);
    $("validationResult").textContent = "OCR status: " + (ocr.status || unknown) +
        ". OCR status is not confirmation of evidence validity or account ownership.";
}

function showQuality(doc) {
    const warnings = [];
    if (doc) {
        const status = String(doc.status || "").toUpperCase();
        if (!evidenceStates.includes(status)) warnings.push("Evidence state is not confirmed under the SRS state model.");
        if (["QUARANTINED","REJECTED","SUPERSEDED"].includes(status)) warnings.push("Evidence status requires attention: " + status);
        if (!doc.hash) warnings.push("File hash is unavailable.");
    }
    $("qualityWarning").hidden = warnings.length === 0;
    $("warningTitle").textContent = "Evidence checks";
    $("warningList").replaceChildren(...warnings.map(w => create("p", w, "warning-item")));
}

async function selectDocument(doc) {
    const ticket = ++selection;
    selectedDocument = doc || null;
    $("documentDetailArea").hidden = !doc;
    $("documentSelectionHint").hidden = Boolean(doc);
    renderDocuments();
    renderFileManifest(doc);
    showQuality(doc);
    $("previewFilename").textContent = doc?.name || "No selected file";
    $("documentPreview").replaceChildren(create("div", "Original file preview API is not available."));
    const versionSelect = $("ocrVersionSelect");
    versionSelect.replaceChildren(new Option("No OCR version", ""));
    versionSelect.disabled = true;
    ocrVersions = [];
    renderFields(null);
    const body = $("ocrTableBody");
    emptyRow(body, 3, doc ? "Loading OCR information..." : "No OCR information available.");
    $("validationResult").textContent = "Checker validation information is not available.";
    if (!doc?.evidenceId) {
        if (doc) emptyRow(body, 3, "No linked OCR evidence is available for this attachment.");
        return;
    }
    try {
        const result = await apiRequest(`/evidences/${enc(doc.evidenceId)}/ocr-results`, { signal: AbortSignal.timeout(15000) });
        if (ticket !== selection) return;
        if (!Array.isArray(result)) throw new Error("Invalid OCR response.");
        ocrVersions = result.filter(item => item && typeof item === "object" && (!item.evidenceId || item.evidenceId === doc.evidenceId))
            .sort((a,b) => (b.ocrVersion ?? 0) - (a.ocrVersion ?? 0));
        if (!ocrVersions.length) {
            emptyRow(body, 3, "No OCR results available.");
            return;
        }
        versionSelect.replaceChildren(...ocrVersions.map((item, index) =>
            new Option("Version " + (item.ocrVersion ?? unknown) + " · " + (item.status ?? unknown), String(index))));
        versionSelect.disabled = false;
        renderOcr(ocrVersions[0]);
    } catch (error) {
        if (ticket !== selection) return;
        emptyRow(body, 3, "Cannot load OCR results. Please refresh and try again.");
    }
}

// Called once by the authenticated Case Details page.
export function initializeDocumentReview() {
    if (bound) return;
    bound = true;
    disableReviewActions();
    $("evidenceFilter").addEventListener("change", () => {
        const visible = documents.filter(doc => matchesStatus(doc, $("evidenceFilter").value));
        if (!visible.includes(selectedDocument)) selectDocument(null);
        else renderDocuments();
    });
    $("ocrVersionSelect").addEventListener("change", event => {
        const ocr = ocrVersions[Number(event.target.value)];
        if (ocr) renderOcr(ocr);
    });
}

// Invalidate pending document and OCR requests immediately when a dossier changes.
export function resetDocumentReview(text = "Select a case to load its documents.") {
    ++caseGeneration;
    ++selection;
    documents = []; currentCase = null; selectedDocument = null; ocrVersions = [];
    evidenceLoaded = false; attachmentLoaded = false; attachmentCount = null;
    $("reviewWorkspace").hidden = true;
    $("evidenceFilter").value = "";
    $("caseManifest").replaceChildren();
    selectDocument(null);
    message(text);
}

function normalizeVersion(value) {
    return value == null ? null : String(value).replace(/^v/i, "");
}

// Both the summary cards and document list use the same two API responses.
export async function loadDocumentReview(item) {
    resetDocumentReview("Loading documents...");
    const ticket = caseGeneration;
    const base = "/dossiers/" + enc(item.id);
    const read = endpoint => apiRequest(endpoint, { signal: AbortSignal.timeout(15000) });
    try {
        const [evidenceResult, documentResult] = await Promise.allSettled([
            read(base + "/evidences?latestOnly=false"),
            read(base + "/documents")
        ]);
        if (ticket !== caseGeneration) return null;
        const latest = await read(base);
        if (ticket !== caseGeneration) return null;
        if (!latest || latest.id !== item.id ||
            normalizeVersion(latest.version) !== normalizeVersion(item.version) ||
            latest.updatedAt !== item.updatedAt) {
            throw new Error("Case changed while loading. Refresh and select the case again.");
        }
        currentCase = item;
        const validList = value => Array.isArray(value) && value.every(record => record && typeof record === "object" && (!record.dossierId || record.dossierId === item.id));
        evidenceLoaded = evidenceResult.status === "fulfilled" && validList(evidenceResult.value);
        attachmentLoaded = documentResult.status === "fulfilled" && validList(documentResult.value);
        const evidence = evidenceLoaded ? evidenceResult.value : [];
        const attachments = attachmentLoaded ? documentResult.value : [];
        attachmentCount = attachmentLoaded ? attachments.length : null;
        const errors = [];
        if (!evidenceLoaded) errors.push("Unable to load evidence.");
        if (!attachmentLoaded) errors.push("Unable to load attachments.");
        documents = evidence.map(e => ({
            evidenceId: e.id, name: e.fileName, type: e.fileType, date: e.createdAt,
            status: e.status, ocrStatus: e.ocrStatus, source: "Evidence", hash: e.fileHash,
            version: e.version, isLatest: e.isLatest, mimeType: e.mimeType, size: e.fileSizeBytes,
            uploadedBy: e.uploadedBy
        }));
        const linked = new Map(documents.filter(e => e.evidenceId).map(e => [e.evidenceId,e]));
        // Only merge an attachment when its explicit evidenceId points at a returned evidence record.
        for (const a of attachments) {
            const e = a.evidenceId ? linked.get(a.evidenceId) : null;
            if (e) {
                e.name ??= a.fileName; e.type ??= a.documentType;
                e.date ??= a.uploadedAt; e.size ??= a.fileSize; e.contentType ??= a.contentType;
                e.uploadedBy ??= a.uploadedBy;
            } else documents.push({
                evidenceId: a.evidenceId || null, name: a.fileName, type: a.documentType,
                date: a.uploadedAt, status: a.verificationStatus, ocrStatus: a.ocrStatus,
                source: "Attachment", contentType: a.contentType, size: a.fileSize, uploadedBy: a.uploadedBy
            });
        }
        renderCaseManifest();
        $("reviewWorkspace").hidden = false;
        renderDocuments();
        message(errors.join(" "), errors.length ? "error" : "info");
        window.lucide?.createIcons();
        const latestEvidence = evidence.filter(e => e.isLatest === true);
        const count = (...states) => latestEvidence.filter(e => states.includes(String(e.status || "").toUpperCase())).length;
        // If no explicit version metadata is present, don't guess which records are latest.
        const countKnown = evidenceLoaded && evidence.every(e => typeof e.isLatest === "boolean");
        return {
            attachments: attachmentCount, evidence: evidenceLoaded ? evidence.length : null,
            accepted: countKnown ? count("ACCEPTED") : null,
            received: countKnown ? count("RECEIVED") : null,
            flagged: countKnown ? count("QUARANTINED","REJECTED") : null,
            warnings: errors
        };
    } catch (error) {
        if (ticket !== caseGeneration) return null;
        resetDocumentReview(error.message || "Unable to load documents.");
        message(error.message || "Unable to load documents.", "error");
        return { attachments:null, evidence:null, accepted:null, received:null, flagged:null, warnings:[error.message] };
    }
}
