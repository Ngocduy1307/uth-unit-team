
import { apiRequest } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { getTabAuth } from "../auth-config.js?v=20261214c";
import { formatCaseId, getDisplayCaseId } from "../services/format.js";

let busy = false;
let mutation = 0;
const editable = () => current && ["DRAFT", "REJECTED", "AWAITING_EVIDENCE"].includes(current.status);
const types = { salary: "PAYSLIP", bank: "BANK_STATEMENT", supporting: "OTHER" };

function controls() {
    for (const id of ["browse", "files", "category"]) {
        $(id).disabled = busy || !editable();
    }
    $("back").disabled = busy;
    $("save").disabled = busy;
    $("submit").disabled = busy || !current?.files?.length;
}

async function documents(id) {
    const data = await apiRequest(`${path(id)}/documents`);
    if (!Array.isArray(data)) throw new Error("Invalid document list");
    return data;
}

// Only associate OCR when an exact storage path uniquely matches.
async function loadFiles(id) {
    const docs = await documents(id);
    let evidence = [];
    try { evidence = await evidences(id); } catch (error) {
        console.warn("Evidence unavailable", error);
    }
    return docs.map(doc => {
        const matches = evidence.filter(e => doc.storagePath &&
            e.storagePath === doc.storagePath && e.isLatest !== false);
        return { ...doc, fileType: doc.documentType,
            fileSizeBytes: doc.fileSize,
            ocrStatus: matches.length === 1 ? matches[0].ocrStatus : "Unknown" };
    });
}

async function uploadFiles(files) {
    if (busy || !editable() || !files.length) return;
    const id = current.id;
    const type = types[$("category").value];
    if (!type) return;
    if (current.files.length + files.length > 10) {
        notice("Maximum 10 files per case (UI limit).");
        return;
    }
    busy = true;
    mutation++;
    controls();
    renderFiles();
    const errors = [];
    let uploaded = 0;
    try {
        for (const file of files) {
            if (!/\.(pdf|jpe?g|png|xlsx|csv)$/i.test(file.name) ||
                !file.size || file.size > 20 * 1048576) {
                errors.push(`${file.name}: invalid type or size`);
                continue;
            }
            const body = new FormData();
            body.append("file", file);
            try {
                await apiRequest(`${path(id)}/documents?documentType=${encodeURIComponent(type)}`, {
                    method: "POST", body
                });
                uploaded++;
            } catch (error) { errors.push(`${file.name}: ${error.message}`); }
        }
        current.files = await loadFiles(id);
        notice(`${uploaded} file(s) uploaded. ${errors.join("; ")}`);
    } catch (error) {
        notice(`${uploaded} upload(s) accepted; refresh failed: ${error.message}`);
    } finally {
        busy = false;
        $("files").value = "";
        renderFiles();
        controls();
    }
}

async function removeDocument(file) {
    if (busy || !editable() || !confirm(`Delete ${file.fileName}?`)) return;
    busy = true;
    mutation++;
    controls();
    renderFiles();
    try {
        await apiRequest(`${path(current.id)}/documents/${encodeURIComponent(file.id)}`, {
            method: "DELETE"
        });
        current.files = current.files.filter(f => f.id !== file.id);
        notice("Document deleted.");
        current.files = await loadFiles(current.id);
    } catch (error) { notice(error.message); }
    finally { busy = false; renderFiles(); controls(); }
}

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
        PAYSLIP: "salary",
        BANK_STATEMENT: "bank",
        LABOR_CONTRACT: "supporting",
        OTHER: "supporting"
    };

    return categories[type] || "";
}

// ================= CASE STATUS =================

function state(item) {

    if (item.error || !item.files) {
        return "Unknown";
    }

    if (["REJECTED", "AWAITING_EVIDENCE"].includes(item.status)) return "Needs Supplement";
    if (!["DRAFT", "REJECTED", "AWAITING_EVIDENCE"].includes(item.status)) return "Submitted";
    return item.files.length ? "Incomplete" : "Not Uploaded";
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

        const fullId = getDisplayCaseId(c);
        const idNode = node("strong", formatCaseId(fullId));
        idNode.title = fullId;

        row.insertCell().append(
            idNode,
            node("small", c.applicantId || "—")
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

    notice("Loading editable cases...");

    $("empty-queue").hidden = true;

    try {

        // Temporary workaround:
        // GET /dossiers without status returns [].
        const lists = await Promise.all(["DRAFT", "REJECTED", "AWAITING_EVIDENCE"].map(status =>
            apiRequest(`/dossiers?status=${status}`).catch(() => [])
        ));
        const data = [...new Map(lists.flat().map(c => [c.id, c])).values()];

        if (!Array.isArray(data)) {
            throw new Error("Invalid dossier list");
        }

        const loaded = await Promise.all(
            data.map(async c => {

                try {

                    return {
                        ...c,
                        files: await documents(c.id)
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
                : "Showing draft and rejected cases."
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
        if (editable()) {
            const actions = node("div", "", "file-actions");
            const remove = node("button", "Delete", "remove-file");
            remove.type = "button";
            remove.disabled = busy;
            remove.onclick = () => removeDocument(f);
            actions.append(remove);
            row.append(actions);
        }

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
    controls();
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
            loadFiles(id)
        ]);

        if (token !== generation) return;

        if (!dossier?.id) {
            throw new Error("Invalid dossier");
        }

        current = {
            ...dossier,
            files
        };

        const fullId = getDisplayCaseId(dossier);
        const titleEl = $("case-title");
        titleEl.textContent =
            `${formatCaseId(fullId)}${dossier.applicantId ? ` – ${dossier.applicantId}` : ""}`;
        titleEl.title = fullId;

        $("case-date").textContent =
            "Created Date: " + date(dossier.createdAt);

        $("queue").hidden = true;

        $("detail").hidden = false;

        // TODO: Integrate Checker Feedback API.
        $("checker-feedback").hidden = !dossier.checkerComment;
        $("feedback-message").textContent = dossier.checkerComment || "";

        $("supplement-confirmation").hidden = true;

        renderFiles();

        notice(
            "Files are saved on upload. OCR is unknown unless matching evidence is available."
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

            const revision = mutation;
            const files = await loadFiles(id);

            if (token !== generation) return;
            if (!busy && revision === mutation) { current.files = files; renderFiles(); }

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
    location.href = "./customer-cases.html";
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

// ================= UPLOAD EVENTS =================
$("browse").onclick = () => $("files").click();
$("files").onchange = () => uploadFiles(Array.from($("files").files));
$("drop-zone").ondragover = event => {
    event.preventDefault();
    if (!busy && editable()) $("drop-zone").classList.add("dragging");
};
$("drop-zone").ondragleave = () => $("drop-zone").classList.remove("dragging");
$("drop-zone").ondrop = event => {
    event.preventDefault();
    $("drop-zone").classList.remove("dragging");
    uploadFiles(Array.from(event.dataTransfer.files));
};
// This is navigation only, not dossier submission.
$("submit").textContent = "Continue to Document Review";
$("submit").onclick = () => {
    if (current && !busy) location.href = `./document-review.html?caseId=${encodeURIComponent(current.id)}`;
};

async function init() {
    if (!await requireRole("maker")) return;
    const account = document.querySelector(".upload-account strong");
    if (account) account.textContent = getTabAuth()?.employeeId || "Maker";
    controls();
    const params = new URLSearchParams(location.search);
    const id = params.get("dossierId") || params.get("caseId");
    if (id) await openCase(id);
    else await loadQueue();
    icons();
}
init();
