
import { apiRequest } from '../services/api.js';

// ================= DOM & STATE =================

const $ = id => document.getElementById(id);

let cases = [];
let current = null;
let generation = 0;
let timer;

const icons = () => window.lucide?.createIcons();

const notice = message => {
    $("notice").textContent = message;
};

const path = id =>
    `/dossiers/${encodeURIComponent(id)}`;

const date = value =>
    value && !isNaN(new Date(value))
        ? new Date(value).toLocaleDateString("vi-VN")
        : "—";

const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;

    if (cls) el.className = cls;

    return el;
};

const badge = (text, cls = "badge") =>
    node(
        "span",
        text,
        `${cls} ${text.toLowerCase().replaceAll(" ", "-")}`
    );

// ================= DOCUMENT CATEGORY =================

function categoryOf(type) {

    // Confirm remaining fileType values with Backend
    const categories = {
        SALARY_CONFIRMATION: "salary",
        SALARY_SLIP: "salary",
        BANK_STATEMENT: "bank",
        LABOR_CONTRACT: "supporting"
    };

    return categories[type] || "";
}

// ================= CASE STATUS =================

function state(item) {

    if (item.error || !item.files) {
        return "Unknown";
    }

    return item.files.length
        ? "Incomplete"
        : "Not Uploaded";
}

// ================= EVIDENCE API =================

async function evidences(id) {

    const data = await apiRequest(
        `${path(id)}/evidences`
    );

    if (!Array.isArray(data)) {
        throw new Error("Invalid evidence list");
    }

    return data;
}

// ================= UPLOAD QUEUE =================

function renderQueue() {

    $("count").textContent = String(
        cases.filter(c => !c.error && c.files).length
    ).padStart(2, "0");

    const keyword = $("search")
        .value.trim().toLowerCase();

    const filter = $("filter").value;

    const visible = cases.filter(c => {

        const searchable = `
            ${c.applicationId || ""}
            ${c.applicantName || ""}
            ${c.applicantId || ""}
            ${c.id}
        `.toLowerCase();

        return searchable.includes(keyword)
            && (!filter || state(c) === filter);
    });

    $("case-rows").replaceChildren();

    $("empty-queue").hidden = visible.length > 0;

    for (const c of visible) {

        const row = $("case-rows").insertRow();

        row.insertCell().append(
            node("strong", c.applicationId || c.id),
            node("small", c.applicantName || "—")
        );

        row.insertCell().textContent =
            date(c.createdAt);

        row.insertCell().append(
            badge(state(c))
        );

        const button = node(
            "button",
            "View Documents"
        );

        button.type = "button";

        button.onclick = () => openCase(c.id);

        row.insertCell().append(button);
    }

    icons();
}

// ================= LOAD CASES FROM API =================

async function loadQueue() {

    const token = ++generation;

    notice("Loading draft cases...");

    $("empty-queue").hidden = true;

    try {

        // Temporary workaround:
        // GET /dossiers without status returns [].
        const data = await apiRequest(
            "/dossiers?status=DRAFT"
        );

        if (!Array.isArray(data)) {
            throw new Error("Invalid dossier list");
        }

        const loaded = await Promise.all(
            data.map(async c => {

                try {

                    return {
                        ...c,
                        files: await evidences(c.id)
                    };

                } catch (error) {

                    return {
                        ...c,
                        files: null,
                        error: error.message
                    };
                }
            })
        );

        if (token !== generation) return;

        cases = loaded;

        renderQueue();

        notice(
            cases.some(c => c.error)
                ? "Some document lists could not be loaded. Open a case to retry."
                : "Showing draft cases only. Upload is awaiting backend support."
        );

    } catch (error) {

        if (token === generation) {
            notice(
                "Cannot load cases: " + error.message
            );
        }
    }
}

// ================= UPLOADED FILES =================

function renderFiles() {

    if (!current) return;

    const files = current.files;

    $("file-count").textContent =
        `Uploaded Files (${files.length})`;

    $("empty-files").hidden = files.length > 0;

    $("file-list").replaceChildren();

    for (const f of files) {

        const row = node("li", "");

        const icon = node(
            "i",
            "",
            "file-icon"
        );

        icon.dataset.lucide = "file-text";

        const info = node(
            "div",
            "",
            "file-info"
        );

        info.append(
            node(
                "div",
                f.fileName || "Unnamed file",
                "file-name"
            )
        );

        const fileSize = f.fileSizeBytes != null
            ? ` · ${(f.fileSizeBytes / 1048576).toFixed(1)} MiB`
            : "";

        const version = f.version != null
            ? ` · v${f.version}`
            : "";

        const previousVersion = f.isLatest === false
            ? " · Previous version"
            : "";

        info.append(
            node(
                "small",
                `${f.fileType || "Unknown type"}${fileSize}${version}${previousVersion}`
            )
        );

        const ocr = node(
            "div",
            "OCR: ",
            "file-ocr"
        );

        ocr.append(
            badge(
                f.ocrStatus || "Unknown",
                "ocr-badge"
            )
        );

        info.append(ocr);

        row.append(icon, info);

        $("file-list").append(row);
    }

    updateChecklist();
    renderOCRSummary();

    const status = state(current);

    $("case-status").textContent = status;

    $("case-status").className =
        badge(status).className;

    icons();
}

// ================= DOCUMENT CHECKLIST =================

function updateChecklist() {

    if (!current) return;

    const latest = current.files.filter(
        f => f.isLatest !== false
    );

    for (const key of [
        "salary",
        "bank",
        "supporting"
    ]) {

        const present = latest.some(
            f => categoryOf(f.fileType) === key
        );

        const el = $(`${key}-status`);

        el.textContent = present
            ? "Added"
            : key === "supporting"
                ? "If required"
                : "Missing";

        el.className = present
            ? "ready"
            : key === "supporting"
                ? ""
                : "missing";
    }

    // TODO: Confirm document submission workflow with BE.
    $("submit").disabled = true;
}

// ================= OCR SUMMARY =================

function renderOCRSummary() {

    if (!current) return;

    const files = current.files;

    $("ocr-total").textContent = files.length;

    const count = status =>
        files.filter(
            f => String(f.ocrStatus || "")
                .toUpperCase() === status
        ).length;

    const states = [
        "PENDING",
        "PROCESSING",
        "COMPLETED",
        "FAILED"
    ];

    for (const status of states) {

        $(`ocr-${status.toLowerCase()}`)
            .textContent = count(status);
    }

    const completed = count("COMPLETED");

    const unknown = files.length -
        states.reduce(
            (total, status) => total + count(status),
            0
        );

    const progress = files.length
        ? Math.round(completed / files.length * 100)
        : 0;

    $("ocr-progress-bar").style.width =
        `${progress}%`;

    $("ocr-progress-text").textContent =
        files.length
            ? `${completed}/${files.length} completed (${progress}%)`
                + (unknown
                    ? ` · ${unknown} other/unknown`
                    : "")
            : "No documents to process";
}

// ================= OPEN CASE DETAIL =================

async function openCase(id) {

    clearTimeout(timer);

    const token = ++generation;

    notice("Loading case...");

    try {

        const [dossier, files] = await Promise.all([
            apiRequest(path(id)),
            evidences(id)
        ]);

        if (token !== generation) return;

        if (!dossier?.id) {
            throw new Error("Invalid dossier");
        }

        current = {
            ...dossier,
            files
        };

        $("case-title").textContent =
            `${dossier.applicationId || dossier.id} – ${dossier.applicantName || "—"}`;

        $("case-date").textContent =
            "Created Date: " + date(dossier.createdAt);

        $("queue").hidden = true;

        $("detail").hidden = false;

        // TODO: Integrate Checker Feedback API.
        $("checker-feedback").hidden = true;

        $("supplement-confirmation").hidden = true;

        renderFiles();

        notice(
            "Document viewing is available. File upload and submission are awaiting backend support."
        );

        scheduleRefresh(token, id);

    } catch (error) {

        if (token === generation) {

            notice(
                "Cannot open case: " + error.message
            );
        }
    }
}

// ================= AUTO REFRESH OCR =================

function scheduleRefresh(token, id) {

    timer = setTimeout(async () => {

        if (token !== generation) return;

        try {

            const files = await evidences(id);

            if (token !== generation) return;

            current.files = files;

            renderFiles();

        } catch (error) {

            if (token === generation) {

                notice(
                    "Cannot refresh OCR: " + error.message
                );
            }
        }

        if (token === generation) {

            scheduleRefresh(token, id);
        }

    }, 10000);
}

// ================= BACK TO QUEUE =================

function backToQueue() {

    clearTimeout(timer);

    current = null;

    $("detail").hidden = true;

    $("queue").hidden = false;

    const url = new URL(location.href);

    url.searchParams.delete("caseId");

    url.searchParams.delete("dossierId");

    history.replaceState(null, "", url);

    loadQueue();
}

// ================= EVENTS =================

$("search").addEventListener(
    "input",
    renderQueue
);

$("filter").addEventListener(
    "change",
    renderQueue
);

$("back").onclick = backToQueue;

$("save").onclick = backToQueue;

// ================= PENDING BACKEND APIs =================

// TODO: Integrate actual file storage API.
// Then POST evidence metadata with a real storagePath.

$("browse").disabled = true;

$("files").disabled = true;

$("category").disabled = true;

$("drop-zone").ondragover = event => {
    event.preventDefault();
};

$("drop-zone").ondrop = event => {

    event.preventDefault();

    notice(
        "File upload is not available yet."
    );
};

// TODO: Integrate document submission API.
// TODO: Integrate Delete Evidence API.
// TODO: Integrate Retry OCR API.
// TODO: Integrate Checker Feedback API.

$("submit").disabled = true;

// Disable unsupported status filters temporarily.

for (const option of $("filter").options) {

    if ([
        "Needs Supplement",
        "Submitted"
    ].includes(option.value)) {

        option.disabled = true;
    }
}

// ================= INITIAL RENDER =================

const params = new URLSearchParams(
    window.location.search
);

const requestedCaseId =
    params.get("dossierId") ||
    params.get("caseId");

if (requestedCaseId) {

    openCase(requestedCaseId);

} else {

    loadQueue();
}

icons();
