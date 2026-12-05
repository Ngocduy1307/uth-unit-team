if (window.lucide) {
        window.lucide.createIcons();
}

const cases = [
  { id: "CASE-005", name: "Nguyen Van A", date: "24/11/2026" },
  { id: "CASE-004", name: "Tran Thi B", date: "24/11/2026" },
  {
    id: "CASE-003",
    name: "Le Van C",
    date: "23/11/2026",
    files: [{ name: "salary-november.pdf", category: "salary" }],
  },
  { id: "CASE-002", name: "Pham Minh D", date: "22/11/2026" },
].map((item) => ({ files: [], submitted: false, ...item }));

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

function status(item) {
  if (item.submitted) return "Submitted";
  return item.files.length ? "Incomplete" : "Not Uploaded";
}

function renderQueue() {
  const waiting = cases.filter((item) => !item.submitted).length;
  byId("count").textContent = String(waiting).padStart(2, "0");

  const visible = cases.filter((item) => !filter.value || status(item) === filter.value);
  byId("empty-queue").hidden = visible.length > 0;
  rows.replaceChildren();

  for (const item of visible) {
    const row = rows.insertRow();
    const customer = document.createElement("small");
    customer.textContent = item.name;
    row.insertCell().append(item.id, customer);
    row.insertCell().textContent = item.date;

    const badge = document.createElement("span");
    badge.className = "badge " + status(item).toLowerCase().replaceAll(" ", "-");
    badge.textContent = status(item);
    row.insertCell().append(badge);

    const action = document.createElement("button");
    action.textContent = item.submitted ? "View" : "Upload";
    action.setAttribute("aria-label", action.textContent + " " + item.id);
    action.addEventListener("click", () => openCase(item));
    row.insertCell().append(action);
  }
}

function openCase(item) {
  current = item;
  notice.textContent = "";
  category.selectedIndex = 0;
  byId("case-title").textContent = item.id + " – " + item.name;
  byId("case-date").textContent = "Created on " + item.date;
  byId("browse").disabled = item.submitted;
  category.disabled = item.submitted;
  queue.hidden = true;
  detail.hidden = false;
  renderFiles();
}

function renderFiles() {
  byId("file-count").textContent = "Uploaded Files (" + current.files.length + ")";
  byId("empty-files").hidden = current.files.length > 0;
  list.replaceChildren();

  current.files.forEach((file, index) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    const kind = [...category.options].find((option) => option.value === file.category);
    label.textContent = file.name + " · " + kind.textContent;
    row.append(label);

    if (!current.submitted) {
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + file.name);
      remove.addEventListener("click", () => {
        current.files.splice(index, 1);
        renderFiles();
      });
      row.append(remove);
    }

    list.append(row);
  });

  const categories = new Set(current.files.map((file) => file.category));

  for (const key of ["salary", "bank", "supporting"]) {
    const indicator = byId(key + "-status");
    const present = categories.has(key);
    indicator.textContent = present ? "Added" : key === "supporting" ? "If required" : "Missing";
    indicator.className = present ? "ready" : key === "supporting" ? "" : "missing";
  }

  submit.disabled =
    current.submitted || !categories.has("salary") || !categories.has("bank");
}

function addFiles(files) {
  if (!current || current.submitted) return;
  const skipped = [];

  for (const file of files) {
    const supported = /\.(pdf|jpe?g|png|csv)$/i.test(file.name);
    const duplicate = current.files.some(
      (entry) => entry.name === file.name && entry.category === category.value,
    );

    if (!supported || file.size === 0 || duplicate) {
      skipped.push(file.name);
      continue;
    }

    current.files.push({ name: file.name, category: category.value });
  }

  notice.textContent = skipped.length
    ? "Skipped unsupported, empty or duplicate files: " + skipped.join(", ")
    : "";
  renderFiles();
}

function backToQueue(message) {
  current = undefined;
  detail.hidden = true;
  queue.hidden = false;
  notice.textContent = message;
  renderQueue();
  filter.focus();
}

filter.addEventListener("change", renderQueue);
byId("browse").addEventListener("click", () => input.click());

input.addEventListener("change", () => {
  addFiles(input.files);
  input.value = "";
});

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (!current.submitted) dropZone.classList.add("dragging");
});

dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  addFiles(event.dataTransfer.files);
});

byId("save").addEventListener("click", () => {
  backToQueue("Draft kept until you refresh this page.");
});

submit.addEventListener("click", () => {
  if (submit.disabled) return;
  current.submitted = true;
  backToQueue("Submitted in demo mode. No files were sent.");
});

renderQueue();