import { apiRequest } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

const $ = id => document.getElementById(id);
const enc = encodeURIComponent;

let documents = [];
let currentCase = null;
let selection = 0;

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

function getSelectedCase() {
    const params = new URLSearchParams(location.search);

    if (params.has("id")) {
        return {
            id: params.get("id"),
            version: params.get("version")
        };
    }

    try {
        return JSON.parse(
            sessionStorage.getItem("checkerSelectedCase")
        ) || {};
    } catch {
        return {};
    }
}

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? "—"
        : date.toLocaleDateString("en-GB", {
            timeZone: "Asia/Ho_Chi_Minh"
        });
}

function badge(value) {
    const status = String(value || "UNKNOWN").toUpperCase();

    let style = "status-neutral";

    if (["ACCEPTED", "COMPLETED", "VERIFIED", "EXTRACTED"]
        .includes(status)) {
        style = "status-success";
    } else if (["FAILED", "REJECTED", "INVALID"]
        .includes(status)) {
        style = "status-error";
    } else if (["PENDING", "RECEIVED", "PROCESSING", "NEEDS_REVIEW"]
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

function renderDocuments() {
    const body = $("documentTableBody");
    body.replaceChildren();

    $("documentCount").textContent = documents.length;

    if (!documents.length) {
        emptyRow(body, 5, "No documents available.");
        return;
    }

    documents.forEach(doc => {
        const row = body.insertRow();

        row.insertCell().textContent =
            `${doc.type || "Unknown"} (${doc.source})`;

        const button = create(
            "button",
            doc.name || "Unnamed document",
            "document-name"
        );

        button.type = "button";
        button.onclick = () => selectDocument(doc);

        row.insertCell().append(button);

        row.insertCell().textContent = formatDate(doc.date);
        row.insertCell().append(badge(doc.ocrStatus));
        row.insertCell().append(badge(doc.status));
    });
}

function displayValue(value) {
    if (value == null || value === "") return "—";

    if (typeof value === "object") {
        return JSON.stringify(value, null, 2);
    }

    return String(value);
}

function addOcrRow(name, value, source = "OCR Result") {
    const row = $("ocrTableBody").insertRow();

    row.insertCell().textContent = name;

    const cell = row.insertCell();
    cell.style.whiteSpace = "pre-wrap";
    cell.style.overflowWrap = "anywhere";
    cell.textContent = displayValue(value);

    row.insertCell().textContent = source;
}

async function selectDocument(doc) {
    const ticket = ++selection;

    $("previewFilename").textContent = doc.name;

    const preview = $("documentPreview");

    preview.replaceChildren(
        create("div", "Original file preview API is not available.")
    );

    const body = $("ocrTableBody");

    emptyRow(body, 3, "Loading OCR information...");

    $("validationResult").textContent =
        "Validation information is not available.";

    if (!doc.evidenceId) {
        emptyRow(
            body, 3,
            "No linked OCR evidence is available for this attachment."
        );
        return;
    }

    try {
        const result = await apiRequest(
            `/evidences/${enc(doc.evidenceId)}/ocr-results`
        );

        if (ticket !== selection) return;

        if (!Array.isArray(result)) {
            throw new Error("Invalid OCR response.");
        }

        if (!result.length) {
            emptyRow(body, 3, "No OCR results available.");
            return;
        }

        const ocr = [...result].sort(
            (a, b) => (b.ocrVersion ?? 0) - (a.ocrVersion ?? 0)
        )[0];

        body.replaceChildren();

        addOcrRow("OCR Version", ocr.ocrVersion);
        addOcrRow("Engine", ocr.engineName);
        addOcrRow("Status", ocr.status);
        addOcrRow("Confidence Score", ocr.confidenceScore);
        addOcrRow("Extracted Summary", ocr.extractedSummary);
        addOcrRow("Raw Payload", ocr.rawPayload);

        if (ocr.errorMessage) {
            addOcrRow("Error", ocr.errorMessage);
        }

        $("validationResult").textContent =
            "OCR status: " + (ocr.status || "Unknown") +
            ". Checker validation is not provided by the current API.";

    } catch (error) {
        if (ticket !== selection) return;

        emptyRow(
            body, 3,
            "Cannot load OCR: " + error.message
        );
    }
}

async function initializePage() {
    if (!(await requireRole("checker"))) return;

    try {
        const user = await apiRequest("/auth/me");

        $("checkerName").textContent =
            user?.employeeId || user?.fullName || "Checker";

        disableReviewActions();

        const selected = getSelectedCase();

        if (!selected.id) {
            message("Please select a case from the Review Queue.");
            return;
        }

        message("Loading documents...");

        currentCase = await apiRequest(
            `/dossiers/${enc(selected.id)}`
        );

        if (!currentCase || currentCase.id !== selected.id) {
            throw new Error("Invalid dossier response.");
        }

        const normalizeVersion = value =>
            String(value ?? "").replace(/^v/i, "");

        if (
            selected.version != null &&
            normalizeVersion(selected.version) !==
            normalizeVersion(currentCase.version)
        ) {
            throw new Error(
                "Case version has changed. Please select the case again."
            );
        }

        $("caseId").textContent =
            currentCase.externalCaseId || currentCase.id;

        $("customerName").textContent =
            currentCase.applicantName || "—";

        $("caseVersion").textContent =
            currentCase.version == null
                ? "—"
                : `V${currentCase.version}`;

        const demoLabel = document.querySelector(".demo-label");
        if (demoLabel) demoLabel.hidden = true;

        const caption = document.querySelector(".preview-caption");
        if (caption) caption.textContent = "Original file unavailable";

        const product = document.querySelector(
            ".case-banner .case-info:nth-child(3) strong"
        );

        if (product) {
            product.textContent = currentCase.loanProduct || "—";
        }

        const [evidenceResult, documentResult] =
            await Promise.allSettled([
                apiRequest(
                    `/dossiers/${enc(selected.id)}/evidences?latestOnly=true`
                ),
                apiRequest(
                    `/dossiers/${enc(selected.id)}/documents`
                )
            ]);

        const errors = [];
        documents = [];

        if (
            evidenceResult.status === "fulfilled" &&
            Array.isArray(evidenceResult.value)
        ) {
            documents.push(...evidenceResult.value.map(item => ({
                evidenceId: item.id,
                name: item.fileName,
                type: item.fileType,
                date: item.createdAt,
                status: item.status,
                ocrStatus: item.ocrStatus,
                source: "Evidence"
            })));
        } else {
            errors.push("Unable to load evidence.");
        }

        if (
            documentResult.status === "fulfilled" &&
            Array.isArray(documentResult.value)
        ) {
            documents.push(...documentResult.value.map(item => ({
                name: item.fileName,
                type: item.documentType,
                date: item.uploadedAt,
                status: null,
                ocrStatus: null,
                source: "Attachment"
            })));
        } else {
            errors.push("Unable to load attachments.");
        }

        $("reviewWorkspace").hidden = false;
        $("qualityWarning").hidden = true;

        renderDocuments();

        if (documents.length) {
            await selectDocument(documents[0]);
        } else {
            emptyRow(
                $("ocrTableBody"), 3,
                "No OCR information available."
            );
        }

        message(errors.join(" "), errors.length ? "error" : "info");

        window.lucide?.createIcons();

    } catch (error) {
        message(error.message, "error");
    }
}

initializePage();