
// ================= MOCK DATA =================

const cases = [
    {
        id: "CASE-001",
        name: "Nguyen Van A",
        date: "24/11/2026"
    },
    {
        id: "CASE-002",
        name: "Tran Thi B",
        date: "24/11/2026"
    },
    {
        id: "CASE-003",
        name: "Le Van C",
        date: "23/11/2026",
        feedback: "Please provide the October 2026 bank statement.",
        missingCategory: "bank",
        files: [
            {
                name: "Salary_Slip_Oct2026.pdf",
                category: "salary",
                size: 1258291,
                ocrStatus: "Completed"
            },
            {
                name: "Bank_Statement_Sep2026.pdf",
                category: "bank",
                size: 2726298,
                ocrStatus: "Completed"
            }
        ]
    },
    {
        id: "CASE-004",
        name: "Pham Thi D",
        date: "22/11/2026",
        files: [
            {
                name: "Salary_Slip.pdf",
                category: "salary",
                ocrStatus: "Completed"
            }
        ]
    }
].map(item => ({
    files: [],
    submitted: false,
    feedback: "",
    ...item
}));

// ================= DOM =================

const byId = id => document.getElementById(id);

const queue = byId("queue");
const detail = byId("detail");
const rows = byId("case-rows");
const search = byId("search");
const filter = byId("filter");
const notice = byId("notice");
const category = byId("category");
const input = byId("files");
const dropZone = byId("drop-zone");
const list = byId("file-list");
const submit = byId("submit");
const confirmation = byId("confirm-supplement");

let current;

function refreshIcons() {
    window.lucide?.createIcons();
}

function createIcon(name, className = "") {
    const icon = document.createElement("i");
    icon.dataset.lucide = name;
    icon.className = className;
    return icon;
}

function statusClass(value) {
    return value.toLowerCase().replaceAll(" ", "-");
}

// ================= CASE STATUS =================

function status(item) {
    if (item.submitted) return "Submitted";
    if (item.feedback) return "Needs Supplement";

    return item.files.length
        ? "Incomplete"
        : "Not Uploaded";
}

const actions = {
    "Not Uploaded": ["Upload", "upload"],
    "Incomplete": ["Continue Upload", "upload"],
    "Needs Supplement": ["View Request", "eye"],
    "Submitted": ["View", "eye"]
};

// ================= UPLOAD QUEUE =================

function renderQueue() {
    const waiting = cases.filter(c => !c.submitted).length;

    byId("count").textContent =
        String(waiting).padStart(2, "0");

    const keyword = search.value.trim().toLowerCase();

    const visible = cases.filter(item =>
        `${item.id} ${item.name}`.toLowerCase().includes(keyword)
        && (!filter.value || status(item) === filter.value)
    );

    rows.replaceChildren();
    byId("empty-queue").hidden = visible.length > 0;

    visible.forEach(item => {
        const row = rows.insertRow();

        const id = document.createElement("strong");
        id.textContent = item.id;

        const customer = document.createElement("small");
        customer.textContent = item.name;

        row.insertCell().append(id, customer);
        row.insertCell().textContent = item.date;

        const state = status(item);
        const badge = document.createElement("span");

        badge.className = "badge " + statusClass(state);
        badge.textContent = state;

        row.insertCell().append(badge);

        const [label, icon] = actions[state];
        const button = document.createElement("button");

        button.append(createIcon(icon), label);
        button.addEventListener("click", () => openCase(item));

        row.insertCell().append(button);
    });

    refreshIcons();
}

// ================= CASE DETAIL =================

function openCase(item) {
    current = item;
    notice.textContent = "";

    category.value = item.missingCategory || "salary";
    confirmation.checked = false;

    byId("case-title").textContent =
        `${item.id} – ${item.name}`;

    byId("case-date").textContent =
        "Created Date: " + item.date;

    const badge = byId("case-status");

    badge.textContent = status(item);
    badge.className = "badge " + statusClass(status(item));

    byId("checker-feedback").hidden =
        !item.feedback || item.submitted;

    byId("feedback-message").textContent = item.feedback;

    byId("supplement-confirmation").hidden =
        !item.feedback || item.submitted;

    byId("browse").disabled = item.submitted;
    category.disabled = item.submitted;

    queue.hidden = true;
    detail.hidden = false;

    renderFiles();
}

function backToQueue(message = "") {
    current = undefined;
    detail.hidden = true;
    queue.hidden = false;
    notice.textContent = message;

    renderQueue();
}

// ================= UPLOADED FILES =================

function renderFiles() {
    if (!current) return;

    byId("file-count").textContent =
        `Uploaded Files (${current.files.length})`;

    byId("empty-files").hidden = current.files.length > 0;

    list.replaceChildren();

    current.files.forEach((file, index) => {
        const row = document.createElement("li");

        const info = document.createElement("div");
        info.className = "file-info";

        const name = document.createElement("div");
        name.className = "file-name";
        name.textContent = file.name;

        const description = document.createElement("small");

        const kind = [...category.options].find(
            option => option.value === file.category
        );

        description.textContent =
            (kind?.textContent || file.category) +
            (file.size
                ? ` · ${(file.size / 1048576).toFixed(1)} MiB`
                : "");

        const ocr = document.createElement("div");
        ocr.className = "file-ocr";

        const badge = document.createElement("span");
        badge.className =
            "ocr-badge " + file.ocrStatus.toLowerCase();

        badge.textContent = file.ocrStatus;

        ocr.append("OCR:", badge);
        info.append(name, description, ocr);

        row.append(createIcon("file-text", "file-icon"), info);

        const fileActions = document.createElement("div");
        fileActions.className = "file-actions";

        if (!current.submitted) {
            if (file.ocrStatus === "Failed") {
                const retry = document.createElement("button");
                retry.textContent = "Retry OCR";

                retry.onclick = () => startOCR(current, file);

                fileActions.append(retry);
            }

            const remove = document.createElement("button");
            remove.className = "remove-file";
            remove.setAttribute("aria-label", "Remove " + file.name);

            remove.append(createIcon("trash-2"));

            remove.onclick = () => {
                current.files.splice(index, 1);
                confirmation.checked = false;
                renderFiles();
            };

            fileActions.append(remove);
        }

        row.append(fileActions);
        list.append(row);
    });

    updateChecklist();
    renderOCRSummary();
    refreshIcons();
}

// ================= DOCUMENT CHECKLIST =================

function updateChecklist() {
    const files = current.files;

    const categories = new Set(
        files.map(file => file.category)
    );

    const supplementAdded = files.some(file =>
        file.isNew &&
        file.category === current.missingCategory &&
        file.ocrStatus === "Completed"
    );

    const supplementReady =
        !current.feedback ||
        (supplementAdded && confirmation.checked);

    for (const key of ["salary", "bank", "supporting"]) {
        const indicator = byId(key + "-status");
        const present = categories.has(key);

        indicator.textContent = present
            ? "Added"
            : key === "supporting" ? "If required" : "Missing";

        indicator.className = present
            ? "ready"
            : key === "supporting" ? "" : "missing";

        if (
            current.feedback &&
            !current.submitted &&
            key === current.missingCategory
        ) {
            indicator.textContent = supplementReady
                ? "Supplement Added"
                : "Supplement Required";

            indicator.className = supplementReady
                ? "ready"
                : "missing";
        }
    }

    const allCompleted =
        files.length > 0 &&
        files.every(file => file.ocrStatus === "Completed");

    submit.disabled =
        current.submitted ||
        !categories.has("salary") ||
        !categories.has("bank") ||
        !allCompleted ||
        !supplementReady;
}

// ================= OCR SUMMARY =================

function renderOCRSummary() {
    const files = current.files;

    byId("ocr-total").textContent = files.length;

    for (const state of ["Pending", "Processing", "Completed", "Failed"]) {
        byId("ocr-" + state.toLowerCase()).textContent =
            files.filter(file => file.ocrStatus === state).length;
    }

    const completed = files.filter(
        file => file.ocrStatus === "Completed"
    ).length;

    const progress = files.length
        ? Math.round(completed / files.length * 100)
        : 0;

    byId("ocr-progress-bar").style.width = progress + "%";

    byId("ocr-progress-text").textContent =
        files.length
            ? `${completed}/${files.length} completed (${progress}%)`
            : "No documents to process";
}

// ================= MOCK OCR =================

function startOCR(item, file) {
    if (item.submitted || !item.files.includes(file)) return;

    file.ocrStatus = "Pending";
    refreshCase(item);

    setTimeout(() => {
        if (!item.files.includes(file)) return;

        file.ocrStatus = "Processing";
        refreshCase(item);

        setTimeout(() => {
            if (!item.files.includes(file)) return;

            const failed =
                file.name.toLowerCase().includes("fail")
                && !file.failedOnce;

            file.ocrStatus = failed ? "Failed" : "Completed";

            if (failed) file.failedOnce = true;

            refreshCase(item);
        }, 2500);

    }, 800);
}

function refreshCase(item) {
    if (current === item) {
        renderFiles();
    } else if (!queue.hidden) {
        renderQueue();
    }
}

// ================= ADD FILES =================

function addFiles(files) {
    if (!current || current.submitted) return;

    const skipped = [];

    for (const file of files) {
        const supported = /\.(pdf|jpe?g|png|csv)$/i.test(file.name);

        const duplicate = current.files.some(
            entry => entry.name === file.name
                && entry.category === category.value
        );

        if (
            !supported ||
            duplicate ||
            file.size === 0 ||
            file.size > 20 * 1024 * 1024 ||
            current.files.length >= 10
        ) {
            skipped.push(file.name);
            continue;
        }

        const newFile = {
            name: file.name,
            size: file.size,
            category: category.value,
            ocrStatus: "Pending",
            isNew: true
        };

        current.files.push(newFile);
        confirmation.checked = false;

        startOCR(current, newFile);
    }

    notice.textContent = skipped.length
        ? "Skipped invalid, duplicate or oversized files, or file limit reached: "
            + skipped.join(", ")
        : "";

    renderFiles();
}

// ================= EVENTS =================

search.addEventListener("input", renderQueue);
filter.addEventListener("change", renderQueue);

confirmation.addEventListener("change", updateChecklist);

byId("back").onclick = () => backToQueue();

byId("browse").onclick = () => input.click();

input.onchange = () => {
    addFiles(input.files);
    input.value = "";
};

dropZone.ondragover = event => {
    event.preventDefault();

    if (current && !current.submitted) {
        dropZone.classList.add("dragging");
    }
};

dropZone.ondragleave = () => {
    dropZone.classList.remove("dragging");
};

dropZone.ondrop = event => {
    event.preventDefault();
    dropZone.classList.remove("dragging");

    addFiles(event.dataTransfer.files);
};

byId("save").onclick = () => {
    backToQueue("Draft saved until the page is refreshed.");
};

submit.onclick = () => {
    if (!current || submit.disabled) return;

    const wasSupplement = Boolean(current.feedback);

    current.submitted = true;
    current.feedback = "";

    backToQueue(
        wasSupplement
            ? "Supplementary documents submitted in demo mode."
            : "Documents submitted in demo mode."
    );
};

// ================= INITIAL RENDER =================

renderQueue();

const requestedCaseId = new URLSearchParams(
    window.location.search
).get("caseId");

if (requestedCaseId) {
    const item = cases.find(c => c.id === requestedCaseId);

    if (item) {
        openCase(item);
    } else {
        notice.textContent = "Requested case was not found.";
    }
}

refreshIcons();
