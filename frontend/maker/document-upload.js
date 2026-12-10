
if (window.lucide) {
  window.lucide.createIcons();
}

// =========================
// MOCK CASE DATA
// =========================

const cases = [
  {
    id: "CASE-005",
    name: "Nguyen Van A",
    date: "24/11/2026"
  },
  {
    id: "CASE-004",
    name: "Tran Thi B",
    date: "24/11/2026"
  },
  {
    id: "CASE-003",
    name: "Le Van C",
    date: "23/11/2026",
    files: [
      {
        name: "salary-november.pdf",
        category: "salary",
        ocrStatus: "Completed"
      }
    ]
  },
  {
    id: "CASE-002",
    name: "Pham Minh D",
    date: "22/11/2026"
  },
].map((item) => ({
  files: [],
  submitted: false,
  ...item
}));

// =========================
// DOM ELEMENTS
// =========================

const byId = (id) => document.getElementById(id);

const queue = byId("queue");
const detail = byId("detail");
const rows = byId("case-rows");
const filter = byId("filter");
const notice = byId("notice");
const category = byId("category");
const input = byId("files");
const dropZone = byId("drop-zone");
const list = byId("file-list");
const submit = byId("submit");

let current;

// =========================
// CASE STATUS
// =========================

function status(item) {
  if (item.submitted) return "Submitted";

  return item.files.length
    ? "Incomplete"
    : "Not Uploaded";
}

// =========================
// RENDER UPLOAD QUEUE
// =========================

function renderQueue() {
  const waiting = cases.filter(
    (item) => !item.submitted
  ).length;

  byId("count").textContent =
    String(waiting).padStart(2, "0");

  const visible = cases.filter(
    (item) =>
      !filter.value ||
      status(item) === filter.value
  );

  byId("empty-queue").hidden =
    visible.length > 0;

  rows.replaceChildren();

  for (const item of visible) {
    const row = rows.insertRow();

    const customer = document.createElement("small");
    customer.textContent = item.name;

    row.insertCell().append(item.id, customer);
    row.insertCell().textContent = item.date;

    const badge = document.createElement("span");

    badge.className =
      "badge " +
      status(item).toLowerCase().replaceAll(" ", "-");

    badge.textContent = status(item);

    row.insertCell().append(badge);

    const action = document.createElement("button");

    action.textContent = item.submitted
      ? "View"
      : "Upload";

    action.setAttribute(
      "aria-label",
      action.textContent + " " + item.id
    );

    action.addEventListener("click", () => {
      openCase(item);
    });

    row.insertCell().append(action);
  }
}

// =========================
// OPEN CASE
// =========================

function openCase(item) {
  current = item;

  notice.textContent = "";
  category.selectedIndex = 0;

  byId("case-title").textContent =
    item.id + " – " + item.name;

  byId("case-date").textContent =
    "Created on " + item.date;

  byId("browse").disabled = item.submitted;
  category.disabled = item.submitted;

  queue.hidden = true;
  detail.hidden = false;

  renderFiles();
}

// =========================
// CREATE OCR BADGE
// =========================

function createOCRBadge(ocrStatus) {
  const badge = document.createElement("span");

  badge.className =
    "ocr-badge " + ocrStatus.toLowerCase();

  if (ocrStatus === "Processing") {
    const spinner = document.createElement("span");

    spinner.className = "ocr-spinner";
    spinner.setAttribute("aria-hidden", "true");

    badge.append(spinner);
  }

  badge.append(ocrStatus);

  return badge;
}

// =========================
// RENDER UPLOADED FILES
// =========================

function renderFiles() {
  if (!current) return;

  byId("file-count").textContent =
    "Uploaded Files (" + current.files.length + ")";

  byId("empty-files").hidden =
    current.files.length > 0;

  list.replaceChildren();

  current.files.forEach((file, index) => {
    const row = document.createElement("li");

    const info = document.createElement("div");
    info.className = "file-info";

    // File name
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = file.name;

    // Document category
    const kind = [...category.options].find(
      (option) => option.value === file.category
    );

    const categoryLabel =
      document.createElement("small");

    categoryLabel.className = "file-category";

    categoryLabel.textContent =
      kind ? kind.textContent : file.category;

    // OCR status
    const ocr = document.createElement("div");
    ocr.className = "file-ocr";

    ocr.append(
      "OCR Status:",
      createOCRBadge(file.ocrStatus || "Pending")
    );

    info.append(name, categoryLabel, ocr);
    row.append(info);

    // File actions
    const actions = document.createElement("div");
    actions.className = "file-actions";

    if (!current.submitted) {

      // Retry OCR when failed
      if (file.ocrStatus === "Failed") {
        const retry = document.createElement("button");

        retry.textContent = "Retry OCR";
        retry.className = "retry-ocr";

        retry.addEventListener("click", () => {
          startOCR(current, file);
        });

        actions.append(retry);
      }

      // Remove file
      const remove = document.createElement("button");

      remove.textContent = "Remove";

      remove.setAttribute(
        "aria-label",
        "Remove " + file.name
      );

      remove.addEventListener("click", () => {
        current.files.splice(index, 1);
        renderFiles();
      });

      actions.append(remove);
    }

    row.append(actions);
    list.append(row);
  });

  updateChecklist();
  renderOCRSummary();
}

// =========================
// DOCUMENT CHECKLIST
// =========================

function updateChecklist() {
  const categories = new Set(
    current.files.map((file) => file.category)
  );

  for (const key of ["salary", "bank", "supporting"]) {
    const indicator = byId(key + "-status");

    const present = categories.has(key);

    indicator.textContent = present
      ? "Added"
      : key === "supporting"
        ? "If required"
        : "Missing";

    indicator.className = present
      ? "ready"
      : key === "supporting"
        ? ""
        : "missing";
  }

  // Check OCR status of all uploaded documents
  const allCompleted =
    current.files.length > 0 &&
    current.files.every(
      (file) => file.ocrStatus === "Completed"
    );

  // Enable submit only when:
  // 1. Salary slips are added
  // 2. Bank statements are added
  // 3. OCR processing is completed
  // 4. Case has not been submitted

  submit.disabled =
    current.submitted ||
    !categories.has("salary") ||
    !categories.has("bank") ||
    !allCompleted;
}

// =========================
// OCR SUMMARY
// =========================

function renderOCRSummary() {
  if (!current) return;

  const files = current.files;

  const total = files.length;

  const pending = files.filter(
    (file) => file.ocrStatus === "Pending"
  ).length;

  const processing = files.filter(
    (file) => file.ocrStatus === "Processing"
  ).length;

  const completed = files.filter(
    (file) => file.ocrStatus === "Completed"
  ).length;

  const failed = files.filter(
    (file) => file.ocrStatus === "Failed"
  ).length;

  byId("ocr-total").textContent = total;
  byId("ocr-pending").textContent = pending;
  byId("ocr-processing").textContent = processing;
  byId("ocr-completed").textContent = completed;
  byId("ocr-failed").textContent = failed;

  const progress = total
    ? Math.round((completed / total) * 100)
    : 0;

  byId("ocr-progress-bar").style.width =
    progress + "%";

  byId("ocr-progress-text").textContent = total
    ? `${completed}/${total} documents completed (${progress}%)`
    : "No documents to process";
}

// =========================
// SIMULATE OCR PROCESSING
// =========================

function startOCR(item, file) {
  if (
    !item.files.includes(file) ||
    item.submitted
  ) {
    return;
  }

  file.ocrStatus = "Pending";

  refreshCase(item);

  // Simulate waiting for OCR
  setTimeout(() => {
    if (!item.files.includes(file)) return;

    file.ocrStatus = "Processing";

    refreshCase(item);

    // Simulate OCR extraction
    setTimeout(() => {
      if (!item.files.includes(file)) return;

      // Demo failed state:
      // A filename containing "fail"
      // will simulate an OCR failure.

      const shouldFail =
        file.name.toLowerCase().includes("fail") &&
        !file.failedOnce;

      if (shouldFail) {
        file.ocrStatus = "Failed";
        file.failedOnce = true;
      } else {
        file.ocrStatus = "Completed";
      }

      refreshCase(item);

    }, 2500);

  }, 800);
}

// Refresh only the currently opened case
function refreshCase(item) {
  if (current === item) {
    renderFiles();
  } else if (!queue.hidden) {
    renderQueue();
  }
}

// =========================
// ADD FILES
// =========================

function addFiles(files) {
  if (!current || current.submitted) return;

  const skipped = [];

  for (const file of files) {
    const supported =
      /\.(pdf|jpe?g|png|csv)$/i.test(file.name);

    const duplicate = current.files.some(
      (entry) =>
        entry.name === file.name &&
        entry.category === category.value
    );

    if (!supported || file.size === 0 || duplicate) {
      skipped.push(file.name);
      continue;
    }

    const newFile = {
      name: file.name,
      category: category.value,
      size: file.size,
      ocrStatus: "Pending"
    };

    current.files.push(newFile);

    // Start simulated OCR automatically
    startOCR(current, newFile);
  }

  notice.textContent = skipped.length
    ? "Skipped unsupported, empty or duplicate files: " +
      skipped.join(", ")
    : "";

  renderFiles();
}

// =========================
// BACK TO QUEUE
// =========================

function backToQueue(message) {
  current = undefined;

  detail.hidden = true;
  queue.hidden = false;

  notice.textContent = message;

  renderQueue();

  filter.focus();
}

// =========================
// EVENT LISTENERS
// =========================

filter.addEventListener("change", renderQueue);

byId("browse").addEventListener("click", () => {
  input.click();
});

input.addEventListener("change", () => {
  addFiles(input.files);
  input.value = "";
});

// Drag and drop
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();

  if (current && !current.submitted) {
    dropZone.classList.add("dragging");
  }
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("dragging");
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();

  dropZone.classList.remove("dragging");

  addFiles(event.dataTransfer.files);
});

// Save & Exit
byId("save").addEventListener("click", () => {
  backToQueue(
    "Draft kept until you refresh this page."
  );
});

// Submit Document
submit.addEventListener("click", () => {
  if (!current || submit.disabled) return;

  current.submitted = true;

  backToQueue(
    "Documents submitted successfully in demo mode. " +
    "No files were sent to the server."
  );
});

// =========================
// INITIAL RENDER
// =========================

renderQueue();

// Open a case directly from URL
const requestedCaseId = new URLSearchParams(
  window.location.search
).get("caseId");

if (requestedCaseId) {
  const requestedCase = cases.find(
    (item) => item.id === requestedCaseId
  );

  if (requestedCase) {
    openCase(requestedCase);
  } else {
    notice.textContent = "Requested case was not found.";
  }
}
