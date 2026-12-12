
const $ = id => document.getElementById(id);

// ================= MOCK DATA =================

const customers = {
    "CASE-001": "Nguyen Van A",
    "CASE-002": "Tran Thi B",
    "CASE-003": "Le Van C",
    "CASE-004": "Pham Thi D"
};

const records = {};
const zoomLevels = [75, 100, 125, 150];

let type = "salary";
let zoom = 100;

function createField(label, value, confidence) {
    return {
        label,
        value,
        sourceValue: value,
        confidence
    };
}

for (const [id, name] of Object.entries(customers)) {
    records[id] = {
        supplement: null,

        salary: {
            file: "Salary_01.pdf",
            ocrStatus: "Completed",
            state: "Needs Review",

            fields: [
                createField("Employee Name", name, 98),
                createField("Salary Period", "10/2026", 95),
                createField("Net Salary (VND)", "30,000,000", 72)
            ]
        },

        bank: {
            file: "Bank_Statement_01.pdf",
            ocrStatus: "Completed",
            state: "Needs Review",

            fields: [
                createField("Account Holder", name, 99),
                createField("Statement Period", "10/2026", 96),
                createField("Total Credits (VND)", "32,000,000", 76)
            ]
        }
    };

    $("caseSelect").add(
        new Option(`${id} – ${name}`, id)
    );
}

const caseId = () => $("caseSelect").value;
const currentCase = () => records[caseId()];
const current = () => currentCase()[type];

function refreshIcons() {
    window.lucide?.createIcons();
}

// ================= URL CASE ID =================

const requested = new URLSearchParams(
    location.search
).get("caseId");

if (requested && Object.hasOwn(customers, requested)) {
    $("caseSelect").value = requested;
}

// ================= ORIGINAL DOCUMENT =================

function renderOriginal() {
    const name = customers[caseId()];

    const salary = type === "salary";

    $("filename").textContent = current().file;

    $("original").innerHTML = `
        <h3>
            ${salary ? "ABC Company Limited" : "ABC Bank"}
        </h3>

        <div class="paper-line">
            <strong>
                ${salary ? "Payroll Slip" : "Bank Statement"}
            </strong>

            <span>Period: 10/2026</span>
        </div>

        <hr>

        <div class="paper-line">
            <span>
                ${salary ? "Employee Name:" : "Account Holder:"}
            </span>

            <strong id="originalName"></strong>
        </div>

        <table>
            <thead>
                <tr>
                    <th>${salary ? "Earnings" : "Transaction"}</th>
                    <th>Amount (VND)</th>
                </tr>
            </thead>

            <tbody>
                <tr>
                    <td>${salary ? "Basic Salary" : "Salary Credit"}</td>
                    <td>${salary ? "25,000,000" : "30,000,000"}</td>
                </tr>

                <tr>
                    <td>${salary ? "Allowance" : "Other Credit"}</td>
                    <td>${salary ? "5,000,000" : "2,000,000"}</td>
                </tr>

                <tr>
                    <th>${salary ? "Net Salary" : "Total Credits"}</th>
                    <th>${salary ? "30,000,000" : "32,000,000"}</th>
                </tr>
            </tbody>
        </table>
    `;

    $("originalName").textContent = name;

    applyZoom();
}

// ================= EXTRACTED FIELDS =================

function renderFields() {
    const doc = current();
    const tbody = $("fields");

    tbody.replaceChildren();

    const extracted = doc.ocrStatus === "Completed";

    if (!extracted) {
        const row = tbody.insertRow();
        const cell = row.insertCell();

        cell.colSpan = 3;
        cell.textContent = "OCR results are not available yet.";

        $("warning").hidden = true;
        return;
    }

    doc.fields.forEach(field => {
        const row = tbody.insertRow();

        const low = field.confidence < 80;

        if (low) {
            row.className = "low";
        }

        row.insertCell().textContent = field.label;

        const valueCell = row.insertCell();

        const input = document.createElement("input");

        input.value = field.value;
        input.required = true;

        input.disabled = Boolean(currentCase().supplement);

        input.setAttribute("aria-label", field.label);

        input.addEventListener("input", () => {
            field.value = input.value;

            doc.state = "Needs Review";

            showState();
        });

        valueCell.append(input);

        if (low) {
            const source = document.createElement("small");

            source.className = "source-value";

            source.textContent =
                "Source Value: " + field.sourceValue;

            valueCell.append(source);
        }

        const confidence = document.createElement("span");

        confidence.className = "confidence";
        confidence.textContent = field.confidence + "%";

        row.insertCell().append(confidence);
    });

    renderWarning();
}

// ================= LOW CONFIDENCE =================

function renderWarning() {
    const doc = current();

    const lowFields = doc.fields.filter(
        field => field.confidence < 80
    );

    $("warning").hidden =
        !lowFields.length || doc.state === "Verified";

    $("warningText").textContent = lowFields.map(field =>
        `Low confidence (${field.confidence}%). ` +
        `Please verify ${field.label.toLowerCase()} ` +
        `or request additional documents.`
    ).join(" ");
}

// ================= REVIEW STATUS =================

function showState() {
    const doc = current();
    const record = currentCase();

    const ocr = $("ocrStatus");

    ocr.textContent = doc.ocrStatus === "Completed"
        ? "Extracted"
        : doc.ocrStatus;

    ocr.className =
        "badge " + doc.ocrStatus.toLowerCase();

    const state = record.supplement
        ? "Needs Supplement"
        : doc.state;

    const review = $("reviewStatus");

    review.textContent = state;

    review.className =
        "badge " + state.toLowerCase().replaceAll(" ", "-");

    const allVerified = ["salary", "bank"].every(key =>
        record[key].state === "Verified" &&
        record[key].ocrStatus === "Completed"
    );

    $("verify").disabled =
        doc.ocrStatus !== "Completed" ||
        doc.state === "Verified" ||
        Boolean(record.supplement);

    $("request").disabled = Boolean(record.supplement);

    $("continue").disabled =
        !allVerified || Boolean(record.supplement);

    $("reviewState").textContent = record.supplement
        ? "Supplement requested: " + record.supplement.reason
        : doc.state === "Verified"
            ? "Information verified by MAK001."
            : "";

    renderWarning();

    if (doc.ocrStatus !== "Completed") {
        $("warning").hidden = true;
    }
}

// ================= MAIN RENDER =================

function render() {
    document.querySelectorAll("[data-type]").forEach(button => {
        button.setAttribute(
            "aria-pressed",
            String(button.dataset.type === type)
        );
    });

    renderOriginal();
    renderFields();
    showState();
    refreshIcons();
}

// ================= SWITCH DOCUMENT =================

$("caseSelect").addEventListener("change", () => {
    type = "salary";
    zoom = 100;
    render();
});

document.querySelectorAll("[data-type]").forEach(button => {
    button.addEventListener("click", () => {
        type = button.dataset.type;
        zoom = 100;
        render();
    });
});

// ================= VERIFY INFORMATION =================

$("verify").addEventListener("click", () => {
    if ($("verify").disabled) return;

    const inputs = [
        ...$("fields").querySelectorAll("input")
    ];

    const empty = inputs.find(input => !input.value.trim());

    if (empty) {
        empty.focus();

        $("reviewState").textContent =
            "Please complete all fields before verifying.";

        return;
    }

    const confirmed = confirm(
        "Confirm that you have checked all extracted values " +
        "against the original document?"
    );

    if (!confirmed) return;

    current().state = "Verified";

    showState();
});

// ================= REQUEST SUPPLEMENT =================

$("request").addEventListener("click", () => {
    $("documentType").value = type;
    $("reason").value = "";

    $("requestDialog").showModal();
});

$("cancel").addEventListener("click", () => {
    $("requestDialog").close();
});

$("requestForm").addEventListener("submit", event => {
    event.preventDefault();

    const reason = $("reason").value.trim();

    if (!reason) {
        $("reason").focus();
        return;
    }

    const record = currentCase();

    record.supplement = {
        category: $("documentType").value,
        reason
    };

    record.salary.state = "Needs Review";
    record.bank.state = "Needs Review";

    $("requestDialog").close();

    render();

    alert(
        "Supplement request recorded in demo mode. " +
        "No request has been sent to the server."
    );
});

// ================= ZOOM DOCUMENT =================

function applyZoom() {
    $("original").style.zoom = zoom / 100;

    $("zoomLevel").value = String(zoom);

    $("zoomOut").disabled = zoom === zoomLevels[0];

    $("zoomIn").disabled =
        zoom === zoomLevels[zoomLevels.length - 1];
}

$("zoomLevel").addEventListener("change", event => {
    zoom = Number(event.target.value);
    applyZoom();
});

$("zoomIn").addEventListener("click", () => {
    const index = zoomLevels.indexOf(zoom);

    if (index < zoomLevels.length - 1) {
        zoom = zoomLevels[index + 1];
        applyZoom();
    }
});

$("zoomOut").addEventListener("click", () => {
    const index = zoomLevels.indexOf(zoom);

    if (index > 0) {
        zoom = zoomLevels[index - 1];
        applyZoom();
    }
});

// ================= EXPAND DOCUMENT =================

$("expand").addEventListener("click", () => {
    $("expandedDocument").innerHTML = $("original").innerHTML;

    const duplicateId =
        $("expandedDocument").querySelector("#originalName");

    duplicateId?.removeAttribute("id");

    $("previewDialog").showModal();
});

$("closePreview").addEventListener("click", () => {
    $("previewDialog").close();
});

// ================= DOWNLOAD DEMO DOCUMENT =================

$("download").addEventListener("click", () => {
    const content =
        "DEMO DOCUMENT\n\n" + $("original").innerText;

    const blob = new Blob(
        [content],
        { type: "text/plain;charset=utf-8" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;

    link.download = current().file.replace(
        /\.pdf$/i,
        "_demo.txt"
    );

    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ================= CONTINUE =================

$("continue").addEventListener("click", () => {
    if ($("continue").disabled) return;

    location.href =
        "./income-analysis.html?caseId=" +
        encodeURIComponent(caseId());
});

// ================= INITIAL RENDER =================

render();
