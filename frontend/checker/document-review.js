import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

let currentCheckerEmployeeId = null;

async function loadCheckerProfile() {
    try {
        const user = await getCurrentUser();
        currentCheckerEmployeeId = user?.employeeId || null;
        document.getElementById("checkerName").textContent =
            currentCheckerEmployeeId || user?.fullName || "Checker";
    } catch (error) {
        console.error("Cannot load checker profile:", error);
    }
}


// ================= DEMO CASES =================

const demoCases = [
    {
        id: "CASE-027",
        customer: "Nguyen Van A",
        version: "V2",
        status: "Pending Review"
    },
    {
        id: "CASE-026",
        customer: "Tran Thi B",
        version: "V1",
        status: "Pending Review"
    },
    {
        id: "CASE-025",
        customer: "Le Van C",
        version: "V1",
        status: "In Review"
    },
    {
        id: "CASE-024",
        customer: "Pham Thi D",
        version: "V2",
        status: "Changes Requested"
    },
    {
        id: "CASE-023",
        customer: "Hoang Van E",
        version: "V1",
        status: "Pending Review"
    }
];

// ================= DOCUMENT DATA =================

// Synthetic data for CASE-027 only.
// Replace with frozen-version API data later.

const documents = [
    {
        id: "DOC-001",
        document_type: "ID Card",
        original_filename: "ID_Card.pdf",
        created_at: "2026-12-09",
        evidence_status: "ACCEPTED",
        processing_status: "COMPLETED",
        page_count: 2
    },
    {
        id: "DOC-002",
        document_type: "Income Proof",
        original_filename: "Income_6M.pdf",
        created_at: "2026-12-09",
        evidence_status: "ACCEPTED",
        processing_status: "COMPLETED",
        page_count: 6
    },
    {
        id: "DOC-003",
        document_type: "Employment Contract",
        original_filename: "Contract.pdf",
        created_at: "2026-12-09",
        evidence_status: "ACCEPTED",
        processing_status: "COMPLETED",
        page_count: 4
    },
    {
        id: "DOC-004",
        document_type: "Customer Declaration",
        original_filename: "Declaration.pdf",
        created_at: "2026-12-09",
        evidence_status: "ACCEPTED",
        processing_status: "COMPLETED",
        page_count: 3
    },
    {
        id: "DOC-005",
        document_type: "Debt Statement",
        original_filename: "Debt_Statement.pdf",
        created_at: "2026-12-10",
        evidence_status: "ACCEPTED",
        processing_status: "COMPLETED",
        page_count: 2
    },
    {
        id: "DOC-006",
        document_type: "Bank Statement",
        original_filename: "Bank_6M.pdf",
        created_at: "2026-12-10",
        evidence_status: "RECEIVED",
        processing_status: "COMPLETED",
        page_count: 12
    }
];

// ================= EXTRACTED FIELDS =================

function createField(
    documentId,
    fieldName,
    rawValue,
    normalizedValue,
    confidence,
    pageNumber,
    reviewStatus = "ACCEPTED",
    validationStatus = "VALID"
) {
    return {
        document_id: documentId,
        field_name: fieldName,
        raw_value: rawValue,
        normalized_value: normalizedValue,
        confidence: confidence,
        page_number: pageNumber,
        bbox: null,
        source_line: null,
        review_status: reviewStatus,
        validation_status: validationStatus,
        extraction_method: "OCR",
        extraction_decision: "ACCEPT",
        abstain_reason: null
    };
}

const extractedFields = [

    createField(
        "DOC-001",
        "Customer Name",
        "Nguyen Van A",
        "Nguyen Van A",
        0.99,
        1
    ),

    createField(
        "DOC-001",
        "Identity Last 4",
        "1234",
        "1234",
        0.98,
        1
    ),

    createField(
        "DOC-002",
        "Employer",
        "ABC Technology Co., Ltd",
        "ABC Technology Co., Ltd",
        0.98,
        1
    ),

    createField(
        "DOC-002",
        "Net Income",
        "25,000,000 VND",
        25000000,
        0.99,
        1
    ),

    createField(
        "DOC-002",
        "Pay Period",
        "June 2026",
        "2026-06",
        0.98,
        1
    ),

    createField(
        "DOC-003",
        "Employer",
        "ABC Technology Co., Ltd",
        "ABC Technology Co., Ltd",
        0.98,
        1
    ),

    createField(
        "DOC-003",
        "Employment Type",
        "Full-time",
        "FULL_TIME",
        0.97,
        2
    ),

    createField(
        "DOC-004",
        "Applicant Name",
        "Nguyen Van A",
        "Nguyen Van A",
        0.98,
        1
    ),

    createField(
        "DOC-004",
        "Declared Monthly Income",
        "25,000,000 VND",
        25000000,
        0.98,
        2
    ),

    createField(
        "DOC-005",
        "Monthly Payment",
        "3,000,000 VND",
        3000000,
        0.96,
        1
    ),

    createField(
        "DOC-005",
        "Account Reference Last 4",
        "5678",
        "5678",
        0.95,
        1
    ),

    {
        document_id: "DOC-006",
        field_name: "Statement Period",
        raw_value: null,
        normalized_value: null,
        confidence: 0.42,
        page_number: 1,
        bbox: null,
        source_line: null,
        review_status: "PENDING",
        validation_status: "UNVERIFIED",
        extraction_method: "OCR",
        extraction_decision: "ABSTAIN",
        abstain_reason: "Statement coverage cannot be verified."
    }
];

// ================= QUALITY ISSUES =================

const dataQualityIssues = [
    {
        id: "ISSUE-001",
        case_id: "CASE-027",
        document_id: "DOC-006",
        issue_code: "INCOMPLETE_STATEMENT_COVERAGE",
        severity: "ERROR",
        description:
            "The required six-month statement coverage cannot be verified.",
        source_anchor: {
            page_number: 1
        },
        issue_status: "OPEN"
    }
];

// ================= STATE =================

const params = new URLSearchParams(window.location.search);

const caseId = params.get("id");
const caseVersion = params.get("version");

const currentCase = demoCases.find(item =>
    item.id === caseId &&
    item.version === caseVersion
);

const storageKey =
    `checkerDocumentReview:${caseId}:${caseVersion}`;

let selectedDocumentId = "DOC-002";

let reviews = {};

let sectionState = "IN_PROGRESS";

// ================= HELPERS =================

function getElement(id) {
    return document.getElementById(id);
}

function refreshIcons() {
    window.lucide?.createIcons();
}

function formatDate(value) {
    const parts = value.split("-");

    return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatStatus(value) {
    return value
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/\b\w/g, letter => letter.toUpperCase());
}

function createElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function showMessage(message, type = "info") {

    const element = getElement("pageMessage");

    element.textContent = message;
    element.className = `message-${type}`;
    element.hidden = false;

    element.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
    });
}

function getStatusClass(status) {

    const classes = {
        ACCEPTED: "status-success",
        COMPLETED: "status-success",
        CONFIRMED: "status-success",
        RECEIVED: "status-warning",
        PENDING: "status-warning",
        PROCESSING: "status-info",
        REJECTED: "status-error",
        FAILED: "status-error",
        QUARANTINED: "status-error",
        SUPERSEDED: "status-neutral"
    };

    return classes[status] || "status-neutral";
}

function createStatus(status) {

    return createElement(
        "span",
        `status-pill ${getStatusClass(status)}`,
        formatStatus(status)
    );
}

function getOpenIssues(documentId) {

    return dataQualityIssues.filter(issue =>
        issue.document_id === documentId &&
        issue.issue_status === "OPEN"
    );
}

function isReadOnly() {

    return (
        currentCase?.status === "Changes Requested" ||
        sectionState === "CHANGES_REQUESTED" ||
        sectionState === "CONFIRMED"
    );
}

// ================= LOCAL DEMO STORAGE =================

function loadReviewState() {

    try {

        const saved = JSON.parse(
            sessionStorage.getItem(storageKey)
        );

        if (saved) {
            reviews = saved.reviews || {};
            sectionState = saved.sectionState || "IN_PROGRESS";
        }

    } catch {
        reviews = {};
        sectionState = "IN_PROGRESS";
    }
}

function persistReviewState() {

    try {

        sessionStorage.setItem(
            storageKey,
            JSON.stringify({
                reviews,
                sectionState
            })
        );

        return true;

    } catch {

        showMessage(
            "Unable to save the local demo review.",
            "error"
        );

        return false;
    }
}

// ================= CASE INFORMATION =================

function renderCaseInformation() {

    getElement("caseId").textContent = currentCase.id;

    getElement("customerName").textContent =
        currentCase.customer;

    getElement("caseVersion").textContent =
        `Frozen ${currentCase.version}`;
}

// ================= DOCUMENT TABLE =================

function renderDocuments() {

    const tbody = getElement("documentTableBody");

    tbody.replaceChildren();

    getElement("documentCount").textContent =
        documents.length;

    documents.forEach(doc => {

        const row = document.createElement("tr");

        if (doc.id === selectedDocumentId) {
            row.classList.add("selected");
        }

        const typeCell = createElement(
            "td",
            "",
            doc.document_type
        );

        const fileCell = document.createElement("td");

        const fileButton = createElement(
            "button",
            "document-name",
            doc.original_filename
        );

        fileButton.type = "button";

        fileButton.setAttribute(
            "aria-pressed",
            String(doc.id === selectedDocumentId)
        );

        fileButton.addEventListener("click", () => {
            selectDocument(doc.id);
        });

        fileCell.append(fileButton);

        const dateCell = createElement(
            "td",
            "",
            formatDate(doc.created_at)
        );

        const processingCell = document.createElement("td");

        processingCell.append(
            createStatus(doc.processing_status)
        );

        const statusCell = document.createElement("td");

        statusCell.append(
            createStatus(doc.evidence_status)
        );

        if (reviews[doc.id]) {

            statusCell.append(
                createElement(
                    "span",
                    "field-detail",
                    reviews[doc.id].decision === "confirmed"
                        ? "Checker: Confirmed"
                        : "Checker: Issue found"
                )
            );
        }

        row.append(
            typeCell,
            fileCell,
            dateCell,
            processingCell,
            statusCell
        );

        tbody.append(row);
    });
}

// ================= DOCUMENT PREVIEW =================

function renderPreview(doc) {

    const container = getElement("documentPreview");

    getElement("previewFilename").textContent =
        doc.original_filename;

    container.replaceChildren();

    const paper = createElement("div", "preview-paper");

    const title = createElement(
        "h4",
        "",
        doc.document_type === "Income Proof"
            ? "PAYSLIP"
            : doc.document_type.toUpperCase()
    );

    const subtitle = createElement(
        "p",
        "",
        `Sample document · ${doc.page_count} page(s)`
    );

    paper.append(title, subtitle);

    for (let i = 0; i < 5; i++) {

        paper.append(
            createElement("div", "paper-line")
        );
    }

    const highlight = createElement(
        "div",
        "paper-highlight"
    );

    if (doc.id === "DOC-002") {

        highlight.append(
            createElement("span", "", "Net Income"),
            createElement("span", "", "25,000,000 VND")
        );

    } else {

        highlight.append(
            createElement("span", "", "Document Type"),
            createElement("span", "", doc.document_type)
        );
    }

    paper.append(highlight);

    container.append(paper);
}

// ================= OCR INFORMATION =================

function renderExtractedFields(documentId) {

    const tbody = getElement("ocrTableBody");

    tbody.replaceChildren();

    const fields = extractedFields.filter(
        field => field.document_id === documentId
    );

    if (!fields.length) {

        const row = document.createElement("tr");
        const cell = createElement(
            "td",
            "",
            "No extracted information available."
        );

        cell.colSpan = 3;

        row.append(cell);
        tbody.append(row);

        return;
    }

    fields.forEach(field => {

        const row = document.createElement("tr");

        const fieldCell = document.createElement("td");

        fieldCell.append(
            createElement(
                "span",
                "ocr-field",
                field.field_name
            ),
            createElement(
                "span",
                "ocr-value",
                field.raw_value ?? "Not available"
            )
        );

        if (field.normalized_value !== null) {

            fieldCell.append(
                createElement(
                    "span",
                    "field-detail",
                    `Normalized: ${field.normalized_value}`
                )
            );
        }

        fieldCell.append(
            createElement(
                "span",
                "field-detail",
                `Maker: ${formatStatus(field.review_status)}`
            ),
            createElement(
                "span",
                "field-detail",
                `Validation: ${formatStatus(field.validation_status)}`
            )
        );

        if (field.extraction_decision === "ABSTAIN") {

            fieldCell.append(
                createElement(
                    "span",
                    "field-detail",
                    field.abstain_reason
                )
            );
        }

        const confidenceCell = createElement(
            "td",
            "ocr-confidence",
            field.confidence === null
                ? "—"
                : `${Math.round(field.confidence * 100)}%`
        );

        const sourceCell = createElement(
            "td",
            "ocr-source",
            field.page_number
                ? `Page ${field.page_number}`
                : "—"
        );

        row.append(
            fieldCell,
            confidenceCell,
            sourceCell
        );

        tbody.append(row);
    });
}

// ================= QUALITY WARNINGS =================

function renderWarnings() {

    const warningList = getElement("warningList");

    warningList.replaceChildren();

    const openIssues = dataQualityIssues.filter(
        issue => issue.issue_status === "OPEN"
    );

    const affectedDocuments = new Set(
        openIssues.map(issue => issue.document_id)
    );

    getElement("qualityWarning").hidden =
        openIssues.length === 0;

    getElement("warningTitle").textContent =
        `${affectedDocuments.size} document(s) need attention`;

    openIssues.forEach(issue => {

        const doc = documents.find(
            item => item.id === issue.document_id
        );

        const warning = createElement(
            "div",
            "warning-item"
        );

        warning.append(
            createElement(
                "strong",
                "",
                doc?.original_filename || "Unknown document"
            ),
            createElement(
                "span",
                "",
                `${issue.severity}: ${issue.description}`
            )
        );

        warningList.append(warning);
    });
}

// ================= VALIDATION =================

function renderValidation(doc) {

    const container = getElement("validationResult");

    const issues = getOpenIssues(doc.id);

    const fields = extractedFields.filter(
        field => field.document_id === doc.id
    );

    const hasInvalidField = fields.some(
        field => field.validation_status !== "VALID" ||
                 field.extraction_decision === "ABSTAIN"
    );

    const hasWarning =
        issues.length > 0 ||
        hasInvalidField ||
        doc.evidence_status !== "ACCEPTED" ||
        doc.processing_status !== "COMPLETED";

    container.replaceChildren();

    container.className = hasWarning
        ? "validation-result validation-warning"
        : "validation-result validation-success";

    const icon = document.createElement("i");

    icon.dataset.lucide = hasWarning
        ? "triangle-alert"
        : "check-circle";

    const message = createElement(
        "span",
        "",
        hasWarning
            ? "Requires further verification."
            : "Maker accepted — no open issue in demo data."
    );

    container.append(icon, message);
}

// ================= REVIEW CONTROLS =================

function renderReviewControls() {

    const review = reviews[selectedDocumentId];

    const radios = document.querySelectorAll(
        'input[name="documentDecision"]'
    );

    radios.forEach(radio => {

        radio.checked =
            radio.value === review?.decision;

        radio.disabled = isReadOnly();
    });

    getElement("checkerNotes").value =
        review?.notes || "";

    getElement("checkerNotes").disabled =
        isReadOnly();

    getElement("saveReview").disabled =
        isReadOnly();

    getElement("requestDocuments").disabled =
        isReadOnly();

    getElement("confirmReview").disabled =
        isReadOnly();
}

// ================= SELECT DOCUMENT =================

function selectDocument(documentId) {

    const doc = documents.find(
        item => item.id === documentId
    );

    if (!doc) {
        return;
    }

    selectedDocumentId = documentId;

    renderDocuments();

    renderPreview(doc);

    renderExtractedFields(doc.id);

    renderValidation(doc);

    renderReviewControls();

    refreshIcons();
}

// ================= SAVE DOCUMENT REVIEW =================

function saveDocumentReview() {

    if (!currentCheckerEmployeeId) {
        showMessage("Unable to identify the current checker. Please sign in again.", "error");
        return;
    }

    if (isReadOnly()) {
        return;
    }

    const selectedDecision = document.querySelector(
        'input[name="documentDecision"]:checked'
    );

    const notes = getElement("checkerNotes")
        .value.trim();

    if (!selectedDecision) {

        showMessage(
            "Please select a review result.",
            "error"
        );

        return;
    }

    const decision = selectedDecision.value;

    if (decision === "issue" && !notes) {

        showMessage(
            "Please enter a reason for the missing or invalid document.",
            "error"
        );

        return;
    }

    const doc = documents.find(
        item => item.id === selectedDocumentId
    );

    const blockingIssues = getOpenIssues(doc.id)
        .some(issue => issue.severity === "ERROR");

    const invalidFields = extractedFields.some(
        field =>
            field.document_id === doc.id &&
            (
                field.validation_status !== "VALID" ||
                field.extraction_decision === "ABSTAIN"
            )
    );

    if (
        decision === "confirmed" &&
        (
            blockingIssues ||
            invalidFields ||
            doc.evidence_status !== "ACCEPTED" ||
            doc.processing_status !== "COMPLETED"
        )
    ) {

        showMessage(
            "This document has unresolved validation issues.",
            "error"
        );

        return;
    }

    const previousReview = reviews[selectedDocumentId];

    reviews[selectedDocumentId] = {
        document_id: selectedDocumentId,
        case_id: currentCase.id,
        version: currentCase.version,
        decision,
        notes,
        reviewed_by: currentCheckerEmployeeId,
        reviewed_at: new Date().toISOString()
    };

    if (!persistReviewState()) {

        if (previousReview) {
            reviews[selectedDocumentId] = previousReview;
        } else {
            delete reviews[selectedDocumentId];
        }

        return;
    }

    renderDocuments();

    showMessage(
        "Document review saved locally in demo mode.",
        "success"
    );
}

// ================= REQUEST ADDITIONAL DOCUMENTS =================

function requestAdditionalDocuments() {

    if (isReadOnly()) {
        return;
    }

    const flaggedReviews = Object.values(reviews).filter(
        review => review.decision === "issue"
    );

    if (!flaggedReviews.length) {

        showMessage(
            "Mark at least one document as missing or invalid, enter a reason and save its review first.",
            "error"
        );

        return;
    }

    const confirmed = window.confirm(
        "Record a request for additional documents in demo mode?"
    );

    if (!confirmed) {
        return;
    }

    sectionState = "CHANGES_REQUESTED";

    if (!persistReviewState()) {

        sectionState = "IN_PROGRESS";

        return;
    }

    renderReviewControls();

    showMessage(
        "Additional document request recorded locally. No request has been sent to the Maker or Backend.",
        "success"
    );
}

// ================= CONFIRM SECTION REVIEW =================

function confirmDocumentReview() {

    if (isReadOnly()) {
        return;
    }

    const hasBlockingIssues = dataQualityIssues.some(
        issue =>
            issue.issue_status === "OPEN" &&
            issue.severity === "ERROR"
    );

    if (hasBlockingIssues) {

        showMessage(
            "Document review cannot be confirmed while blocking issues remain unresolved.",
            "error"
        );

        return;
    }

    const allReviewed = documents.every(
        doc =>
            reviews[doc.id]?.decision === "confirmed"
    );

    if (!allReviewed) {

        showMessage(
            "Please review and confirm all documents first.",
            "error"
        );

        return;
    }

    sectionState = "CONFIRMED";

    if (!persistReviewState()) {

        sectionState = "IN_PROGRESS";

        return;
    }

    renderReviewControls();

    showMessage(
        "Document review confirmed locally. Continue to Financial Review when available.",
        "success"
    );
}

// ================= INITIALIZATION =================

async function initializePage() {

    if (!(await requireRole("checker"))) return;
    await loadCheckerProfile();

    if (!currentCase) {

        showMessage(
            "No valid case version selected. Please select a case from the Review Queue.",
            "error"
        );

        return;
    }

    // Only CASE-027 has document fixtures.
    // Do not reuse one customer's documents for another.

    if (currentCase.id !== "CASE-027") {

        showMessage(
            "Document demo data is not available for this case. Please select CASE-027.",
            "info"
        );

        return;
    }

    loadReviewState();

    getElement("reviewWorkspace").hidden = false;

    renderCaseInformation();

    renderWarnings();

    selectDocument(selectedDocumentId);

    getElement("saveReview").addEventListener(
        "click",
        saveDocumentReview
    );

    getElement("requestDocuments").addEventListener(
        "click",
        requestAdditionalDocuments
    );

    getElement("confirmReview").addEventListener(
        "click",
        confirmDocumentReview
    );

    if (sectionState === "CHANGES_REQUESTED") {

        showMessage(
            "Additional documents requested — local demo state.",
            "info"
        );

    } else if (sectionState === "CONFIRMED") {

        showMessage(
            "Document review confirmed — local demo state.",
            "success"
        );
    }

    refreshIcons();
}

document.addEventListener(
    "DOMContentLoaded",
    initializePage
);
