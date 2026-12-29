import { apiRequest } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { formatCaseId, getDisplayCaseId } from "../services/format.js";

const $ = id => document.getElementById(id);
const enc = encodeURIComponent;
const base = id => "/dossiers/" + enc(id);
const fmt = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const present = v => v !== null && v !== undefined && v !== "";
const display = v => present(v) ? String(v) : "—";
const money = v => present(v) && Number.isFinite(Number(v)) ? fmt.format(Number(v)) + " ₫" : "—";
const date = v => /^\d{4}-\d{2}-\d{2}/.test(v || "") ? v.slice(8, 10) + "/" + v.slice(5, 7) + "/" + v.slice(0, 4) : display(v);
const normal = v => String(v ?? "").trim().toUpperCase();
let dossier = null, summary = null, busy = false, formState = null, caseList = [];
const editable = () => !!summary && ["DRAFT", "REJECTED"].includes(normal(dossier?.status));
const rows = key => summary?.[key] || [];
const text = (id, value) => { $(id).textContent = value; };

function notice(message, type = "info") {
    text("notice", message);
    $("notice").dataset.type = type;
}
function errorText(e) { return e?.message || "Request failed."; }
function formError(message) {
    text("formError", message);
    $("formError").hidden = !message;
}
function resetConfirmation() { $("confirmInput").checked = false; }

function controls() {
    $("caseSelect").disabled = busy || !caseList.length;
    $("refresh").disabled = busy;
    for (const id of ["addExpense", "addDebt", "addDeduction", "addSchedule"]) {
        $(id).disabled = busy || !editable() || (id === "addSchedule" && !rows("debts").length);
    }
    document.querySelectorAll(".row-actions button").forEach(b => { b.disabled = busy || !editable(); });
    $("confirmInput").disabled = busy || !editable();
    $("continue").disabled = busy || !editable() || !$("confirmInput").checked;
    $("cancel").disabled = busy;
    $("submitRecord").disabled = busy;
    for (const e of $("formFields").querySelectorAll("input,select,textarea")) e.disabled = busy;
}
function setBusy(value) { busy = value; controls(); }

function cell(row, value, secondary) {
    const td = row.insertCell();
    td.textContent = value;
    if (present(secondary)) {
        const small = document.createElement("small");
        small.textContent = secondary;
        td.append(small);
    }
    return td;
}
function empty(body, count, label) {
    const td = cell(body.insertRow(), label);
    td.colSpan = count; td.className = "empty-cell";
}
function paint(id, list, count, paintRow) {
    const body = $(id);
    body.replaceChildren();
    if (!list.length) empty(body, count, summary ? "No records." : "Data unavailable.");
    for (const item of list) paintRow(body.insertRow(), item);
}
function actions(row, kind, item, editAllowed) {
    const td = row.insertCell();
    if (!editable() || !present(item.id)) { td.textContent = "—"; return; }
    const box = document.createElement("div"); box.className = "row-actions";
    function add(label, fn, css = "") {
        const b = document.createElement("button");
        b.type = "button"; b.className = css; b.textContent = label;
        b.addEventListener("click", fn); box.append(b);
    }
    if (editAllowed) add("Edit", () => openForm(kind, item));
    add("Delete", () => remove(kind, item), "danger");
    td.append(box);
}
function debtLabel(id) {
    const d = rows("debts").find(d => d.id === id);
    return d ? [d.lenderName, d.debtType].filter(Boolean).join(" · ") : display(id);
}
function duplicates(list, fields) {
    const seen = new Set();
    return list.some(item => {
        const key = JSON.stringify(fields.map(f => normal(item[f])));
        if (seen.has(key)) return true;
        seen.add(key); return false;
    });
}
const duplicateFields = {
    expense: ["category", "description", "amount", "frequency", "source"],
    debt: ["lenderName", "debtType", "outstandingBalance", "monthlyPayment"],
    deduction: ["payrollRecordId", "deductionType", "payPeriod", "amount"],
    schedule: ["debtRecordId", "installmentNumber"]
};
function renderWarnings() {
    const list = $("warnings"); list.replaceChildren();
    const messages = [];
    if (!summary) messages.push("Financial input is unavailable. Refresh before reviewing.");
    else {
        if (!rows("expenses").length) messages.push("No expense entries recorded. This does not establish zero actual expenses.");
        if (!rows("debts").length) messages.push("No existing debts recorded. Check whether the register is complete.");
        if (!rows("deductions").length) messages.push("No payroll deduction entries recorded.");
        if (rows("expenses").some(x => !present(x.source))) messages.push("One or more expenses have no source.");
        if (present(dossier.monthlyDeclaredLivingExpense) && rows("expenses").length &&
            present(summary.totalMonthlyExpenses) && Number(dossier.monthlyDeclaredLivingExpense) !== Number(summary.totalMonthlyExpenses)) {
            messages.push("Dossier declaration differs from the recorded monthly expense total. Check the underlying entries.");
        }
        if (duplicates(rows("expenses"), duplicateFields.expense)) messages.push("Possible duplicate expense entries.");
        if (duplicates(rows("debts"), duplicateFields.debt)) messages.push("Possible duplicate debt entries.");
        if (duplicates(rows("deductions"), duplicateFields.deduction)) messages.push("Possible duplicate payroll deductions.");
        if (duplicates(rows("repaymentSchedules"), duplicateFields.schedule)) messages.push("Multiple entries share the same debt and installment number.");
        if (rows("debts").some(d => !rows("repaymentSchedules").some(s => s.debtRecordId === d.id))) messages.push("One or more recorded debts have no installment schedule.");
        messages.push("Proposed repayment schedule and independent verification status are not supplied by this API.");
    }
    for (const message of messages) {
        const li = document.createElement("li"); li.textContent = message; list.append(li);
    }
}
function render() {
    $("caseMeta").hidden = !dossier;
    text("caseStatus", display(dossier?.status));
    text("caseVersion", display(dossier?.version));
    text("declaredExpense", money(dossier?.monthlyDeclaredLivingExpense));
    text("proposedAmount", money(dossier?.requestedAmount));
    text("proposedTenor", display(dossier?.requestedTenorMonths));
    text("proposedRate", display(dossier?.proposedInterestRate));
    for (const [id, key] of Object.entries({
        expenseCard: "totalMonthlyExpenses", expenseTotal: "totalMonthlyExpenses",
        debtCard: "totalMonthlyDebtPayments", debtTotal: "totalMonthlyDebtPayments",
        deductionCard: "totalPayrollDeductions", outflowCard: "totalMonthlyObligations"
    })) text(id, money(summary?.[key]));
    paint("expenses", rows("expenses"), 7, (r, x) => {
        cell(r, display(x.category), x.description); cell(r, money(x.amount)); cell(r, display(x.frequency));
        cell(r, money(x.monthlyEquivalent)); cell(r, display(x.source));
        cell(r, x.isRecurring === true ? "Yes" : x.isRecurring === false ? "No" : "—");
        actions(r, "expense", x, true);
    });
    paint("debts", rows("debts"), 8, (r, x) => {
        cell(r, display(x.lenderName), x.debtType); cell(r, money(x.principalAmount));
        cell(r, money(x.outstandingBalance)); cell(r, money(x.monthlyPayment)); cell(r, display(x.remainingMonths));
        cell(r, display(x.interestRate)); cell(r, display(x.status)); actions(r, "debt", x, true);
    });
    paint("deductions", rows("payrollDeductions"), 5, (r, x) => {
        cell(r, display(x.deductionType), x.description); cell(r, display(x.payPeriod));
        cell(r, display(x.payrollRecordId)); cell(r, money(x.amount)); actions(r, "deduction", x, false);
    });
    paint("schedule", rows("repaymentSchedules"), 8, (r, x) => {
        cell(r, debtLabel(x.debtRecordId)); cell(r, display(x.installmentNumber)); cell(r, date(x.dueDate));
        cell(r, money(x.principalDue)); cell(r, money(x.interestDue)); cell(r, money(x.totalDue));
        cell(r, display(x.status)); cell(r, date(x.paidAt));
    });
    renderWarnings(); controls();
}
async function readCase(id) {
    const d = await apiRequest(base(id));
    const s = await apiRequest(base(id) + "/obligations/summary");
    if (!d || String(d.id) !== String(id) || !s || String(s.dossierId) !== String(id)) throw new Error("Unexpected dossier response.");
    if (!present(d.version) || !present(s.dossierVersion) || String(d.version) !== String(s.dossierVersion)) throw new Error("Dossier version changed or is missing. Refresh and try again.");
    for (const k of ["expenses", "debts", "payrollDeductions", "repaymentSchedules"]) {
        if (!Array.isArray(s[k])) throw new Error("Missing " + k + " in summary response.");
    }
    return { d, s };
}
async function loadCase(id, success = "") {
    dossier = summary = null; resetConfirmation(); render();
    if (!id) { notice("Select a case."); return; }
    setBusy(true); notice("Loading financial input…");
    try {
        const { d, s } = await readCase(id);
        dossier = d; summary = s; render();
        notice(success || (editable() ? "Loaded financial records from Backend." : "Case is read-only in its current status."), "success");
    } catch (e) { notice((success ? success + " Refresh failed: " : "") + errorText(e), "error"); }
    finally { setBusy(false); }
}
async function loadCases() {
    const old = $("caseSelect").value;
    dossier = summary = null; caseList = []; resetConfirmation(); render();
    setBusy(true); notice("Loading cases…");
    try {
        const result = await apiRequest("/dossiers");
        if (!Array.isArray(result)) throw new Error("Invalid case list.");
        caseList = result.filter(x => present(x.id));
        $("caseSelect").replaceChildren(new Option(caseList.length ? "Select a case" : "No cases available", ""));
        for (const d of caseList) {
            const fullId = getDisplayCaseId(d);
            const label = formatCaseId(fullId) + (d.applicantId ? " · " + d.applicantId : "");
            const opt = new Option(label, d.id);
            opt.title = fullId;
            $("caseSelect").add(opt);
        }
        const query = new URLSearchParams(location.search);
        const requested = query.get("caseId") || query.get("id") || old;
        const id = caseList.some(x => String(x.id) === requested) ? requested :
            String(caseList.find(x => ["DRAFT", "REJECTED"].includes(normal(x.status)))?.id || caseList[0]?.id || "");
        $("caseSelect").value = id;
        if (id) await loadCase(id); else notice("No cases returned by Backend.");
    } catch (e) {
        $("caseSelect").replaceChildren(new Option("Unable to load cases", ""));
        notice(errorText(e), "error");
    } finally { setBusy(false); }
}

// Enum values from ExpenseDebtRepaymentService.java.
// Expense categories below are FE suggestions, not a Backend enum.
// Backend accepts nonblank category strings and normalizes them to uppercase.
const expenseCategorySuggestions = [
    "HOUSING", "FOOD", "UTILITIES", "TRANSPORT", "EDUCATION",
    "HEALTHCARE", "INSURANCE", "CHILDCARE", "HOUSEHOLD", "OTHER"
];
const codes = Object.freeze({
    frequency: ["MONTHLY", "QUARTERLY", "YEARLY", "ONE_TIME"],
    expenseSource: ["MANUAL", "BANK_STATEMENT", "DATA_AI"],
    debtType: ["MORTGAGE", "AUTO_LOAN", "PERSONAL_LOAN", "CREDIT_CARD", "OTHER"],
    debtStatus: ["ACTIVE", "PAID_OFF", "RESTRUCTURED"],
    deductionType: ["TAX", "INSURANCE", "LOAN_DEDUCTION", "ADVANCE", "OTHER"],
    scheduleStatus: ["UPCOMING", "PAID", "OVERDUE"]
});
const codeLabels = {
    MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly", ONE_TIME: "One-time",
    MANUAL: "Manual", BANK_STATEMENT: "Bank statement", DATA_AI: "Data AI",
    MORTGAGE: "Mortgage", AUTO_LOAN: "Auto loan", PERSONAL_LOAN: "Personal loan",
    CREDIT_CARD: "Credit card", OTHER: "Other",
    ACTIVE: "Active", PAID_OFF: "Paid off", RESTRUCTURED: "Restructured",
    TAX: "Tax", INSURANCE: "Insurance", LOAN_DEDUCTION: "Loan deduction", ADVANCE: "Advance",
    UPCOMING: "Upcoming", PAID: "Paid", OVERDUE: "Overdue"
};
const string = (name, label, max, required = false, extra = {}) => ({ name, label, max, required, ...extra });
const numeric = (name, label, min, required = false, integer = false) => ({ name, label, type: "number", min, required, integer });
const reason = string("reason", "Reason", 500, true, { type: "textarea" });
const description = string("description", "Description", 500, false, { type: "textarea" });
const fields = {
    expense: [
        string("category", "Expense category", 64, true, { list: "expenses", suggestions: expenseCategorySuggestions, hint: "Choose a suggested category or enter another category." }),
        numeric("amount", "Amount (VND)", .01, true),
        { name: "frequency", label: "Frequency", options: codes.frequency, required: true, default: "MONTHLY" },
        { name: "source", label: "Source", options: codes.expenseSource, required: true, default: "MANUAL" },
        { name: "isRecurring", label: "Recurring expense", type: "checkbox", default: true },
        description, reason
    ],
    debt: [
        string("lenderName", "Lender name", 255, true),
        { name: "debtType", label: "Debt type", options: codes.debtType, required: true },
        numeric("principalAmount", "Principal (VND)", 0),
        numeric("outstandingBalance", "Outstanding balance (VND)", 0, true),
        numeric("interestRate", "Interest rate (as recorded)", 0),
        numeric("monthlyPayment", "Monthly payment (VND)", 0, true),
        numeric("remainingMonths", "Remaining months", 0, true, true),
        { name: "status", label: "Debt status", options: codes.debtStatus, required: true, default: "ACTIVE" }, reason
    ],
    deduction: [
        string("payrollRecordId", "Payroll record ID (optional)", 36),
        { name: "deductionType", label: "Deduction type", options: codes.deductionType, required: true },
        numeric("amount", "Amount (VND)", .01, true),
        { name: "payPeriod", label: "Pay period", type: "month", required: true }, description
    ],
    schedule: [
        { name: "debtRecordId", label: "Existing debt", required: true, debts: true },
        numeric("installmentNumber", "Installment number", 1, true, true),
        { name: "dueDate", label: "Due date", type: "date", required: true },
        numeric("principalDue", "Principal due (VND)", 0),
        numeric("interestDue", "Interest due (VND)", 0),
        numeric("totalDue", "Total due (VND)", .01, true),
        { name: "status", label: "Installment status", options: codes.scheduleStatus, required: true, default: "UPCOMING" },
        { name: "paidAt", label: "Paid at (optional, local time)", type: "datetime-local" }
    ]
};
const kinds = {
    expense: { path: "/expenses", key: "expenses", title: "Expense" },
    debt: { path: "/debts", key: "debts", title: "Debt" },
    deduction: { path: "/payroll-deductions", key: "payrollDeductions", title: "Payroll Deduction" },
    schedule: { key: "repaymentSchedules", title: "Installment" }
};
function option(select, value, label = value) { select.add(new Option(label, value)); }
function field(spec, record) {
    const label = document.createElement("label");
    label.textContent = spec.label + (spec.required ? " *" : "");
    let input = document.createElement(spec.options || spec.debts ? "select" : spec.type === "textarea" ? "textarea" : "input");
    input.name = spec.name; input.required = !!spec.required;
    if (spec.options) {
        option(input, "", "Select " + spec.label.toLowerCase());
        for (const v of spec.options) option(input, v, codeLabels[v] || v);
    }
    else if (spec.debts) {
        option(input, "", "Select debt");
        for (const d of rows("debts")) if (present(d.id)) option(input, d.id, debtLabel(d.id));
    } else if (input.tagName === "INPUT") input.type = spec.type || "text";
    if (spec.max) input.maxLength = spec.max;
    if (spec.type === "number") { input.min = spec.min; input.step = spec.integer ? "1" : "0.01"; }
    if (spec.type === "textarea") { input.rows = 2; label.classList.add("wide"); }
    if (spec.list) {
        const dl = document.createElement("datalist"); dl.id = "codes-" + spec.name;
        for (const v of new Set([...(spec.suggestions || []), ...rows(spec.list).map(r => r[spec.name]).filter(present)])) {
            const o = document.createElement("option"); o.value = v; dl.append(o);
        }
        input.setAttribute("list", dl.id); label.append(dl);
    }
    let value = spec.name === "reason" ? "" : record?.[spec.name] ?? spec.default ?? "";
    if (spec.options && present(value) && !spec.options.includes(value)) {
        label.append(document.createTextNode(" (Stored value is unsupported: " + value + ")"));
        value = "";
    }
    if (spec.type === "checkbox") {
        input.checked = value === true; label.classList.add("check-label"); label.prepend(input);
    } else { input.value = value; label.append(input); }
    if (spec.hint) {
        const hint = document.createElement("small");
        hint.textContent = spec.hint; label.append(hint);
    }
    return label;
}
function openForm(kind, record = null) {
    if (busy || !editable()) return;
    formState = { kind, record, id: dossier.id, version: dossier.version, key: null, sent: false };
    text("dialogTitle", (record ? "Edit " : "Add ") + kinds[kind].title);
    $("formFields").replaceChildren(...fields[kind].map(s => field(s, record)));
    formError(""); controls(); $("recordDialog").showModal();
}
function formPayload(state) {
    const payload = {};
    for (const spec of fields[state.kind]) {
        const input = $("recordForm").elements.namedItem(spec.name);
        if (spec.type === "checkbox") { payload[spec.name] = input.checked; continue; }
        const value = input.value.trim();
        if (spec.required && !value) throw new Error(spec.label + " is required.");
        if (spec.options && value && !spec.options.includes(value)) throw new Error("Invalid " + spec.label + ".");
        if (!value) continue;
        if (spec.type === "number") {
            const n = Number(value);
            if (!Number.isFinite(n) || n < spec.min || (spec.integer && !Number.isSafeInteger(n)) || !input.checkValidity()) throw new Error("Invalid " + spec.label);
            payload[spec.name] = n;
        } else if (spec.name === "paidAt") {
            const dt = new Date(value);
            if (Number.isNaN(dt.getTime())) throw new Error("Invalid payment timestamp.");
            payload[spec.name] = dt.toISOString();
        } else {
            if (spec.max && value.length > spec.max) throw new Error(spec.label + " is too long.");
            if (spec.name === "payPeriod" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error("Pay period must be YYYY-MM.");
            payload[spec.name] = spec.name === "category" ? value.toUpperCase() : value;
        }
    }
    payload.expectedDossierVersion = state.version;
    return payload;
}
function possibleDuplicate(kind, payload, record) {
    return rows(kinds[kind].key).some(row => (!record || row.id !== record.id) &&
        duplicateFields[kind].every(f => normal(row[f]) === normal(payload[f])));
}
async function checkCurrent(id, version) {
    const current = await apiRequest(base(id));
    if (!current || String(current.id) !== String(id) || String(current.version) !== String(version) ||
        !["DRAFT", "REJECTED"].includes(normal(current.status))) throw new Error("Case changed or is no longer editable. Cancel and refresh.");
}
async function submit(event) {
    event.preventDefault();
    if (busy || !editable() || !formState) return;
    const state = formState;
    if (state.sent) { formError("Previous request outcome is uncertain. Cancel and refresh before trying again."); return; }
    formError("");
    let payload;
    try {
        payload = formPayload(state);
        if (state.kind === "schedule") {
            if (!rows("debts").some(d => d.id === payload.debtRecordId)) throw new Error("Select a recorded debt.");
            if (present(payload.principalDue) && present(payload.interestDue) &&
                Math.round(payload.principalDue * 100) + Math.round(payload.interestDue * 100) !== Math.round(payload.totalDue * 100)) throw new Error("Total due differs from principal plus interest.");
        }
        if (possibleDuplicate(state.kind, payload, state.record)) {
            if (state.kind === "schedule") throw new Error("An installment with this number already exists for this debt.");
            if (!confirm("A similar record already exists. Save this separate record?")) return;
        }
    } catch (e) { formError(errorText(e)); return; }
    setBusy(true); resetConfirmation();
    try {
        await checkCurrent(state.id, state.version);
        let path = base(state.id) + (state.kind === "schedule" ?
            "/debts/" + enc(payload.debtRecordId) + "/repayment-schedules" : kinds[state.kind].path);
        if (state.record) path += "/" + enc(state.record.id);
        delete payload.debtRecordId;
        const opts = { method: state.record ? "PUT" : "POST" };
        if (!state.record && state.kind !== "schedule") {
            state.key = crypto.randomUUID();
            payload.idempotencyKey = state.key;
        }
        opts.body = JSON.stringify(payload);
        state.sent = true;
        await apiRequest(path, opts);
        $("recordDialog").close(); formState = null;
        await loadCase(state.id, "Record saved.");
    } catch (e) {
        formError(errorText(e) + (state.sent ? " Close this form and refresh to check whether the record was saved." : ""));
        notice("Save not confirmed.", "error");
    } finally { setBusy(false); }
}
async function remove(kind, record) {
    if (busy || !editable() || !record.id || !confirm("Delete this recorded " + kinds[kind].title.toLowerCase() + "?")) return;
    const id = dossier.id, version = dossier.version;
    setBusy(true); resetConfirmation();
    try {
        await checkCurrent(id, version);
        await apiRequest(base(id) + kinds[kind].path + "/" + enc(record.id), { method: "DELETE" });
        await loadCase(id, "Record deleted.");
    } catch (e) {
        await loadCase(id);
        notice("Delete not confirmed: " + errorText(e), "error");
    } finally { setBusy(false); }
}
async function init() {
    render();
    if (!await requireRole("maker")) return;
    $("caseSelect").addEventListener("change", e => loadCase(e.target.value));
    $("refresh").addEventListener("click", () => loadCases());
    for (const [id, kind] of Object.entries({ addExpense:"expense", addDebt:"debt", addDeduction:"deduction", addSchedule:"schedule" })) {
        $(id).addEventListener("click", () => openForm(kind));
    }
    $("recordForm").addEventListener("submit", submit);
    $("cancel").addEventListener("click", () => { if (!busy) $("recordDialog").close(); });
    $("recordDialog").addEventListener("cancel", e => { if (busy) e.preventDefault(); });
    $("recordDialog").addEventListener("close", () => {
        if (formState?.sent) { dossier = summary = null; resetConfirmation(); render(); notice("Refresh to confirm the last request outcome.", "error"); }
        formState = null;
    });
    $("confirmInput").addEventListener("change", controls);
    $("continue").addEventListener("click", async () => {
        if (busy || !editable() || !$("confirmInput").checked) return;
        const id = dossier.id, version = dossier.version;
        setBusy(true);
        try {
            await checkCurrent(id, version);
            location.href = "./affordability-analysis.html?caseId=" + enc(id);
        } catch (e) { resetConfirmation(); notice(errorText(e), "error"); }
        finally { setBusy(false); }
    });
    apiRequest("/auth/me").then(user => { text("employee", user?.employeeId || user?.fullName || "Maker"); }).catch(() => {});
    await loadCases();
    window.lucide?.createIcons();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
