import {
    fetchAllDossiers,
    fetchDossierById,
    fetchObligations,
    createObligation
} from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

const $ = (id) => document.getElementById(id);
const money = (value) => `${Number(value || 0).toLocaleString("en-US")} VND`;
const number = (value) => Number(value || 0).toLocaleString("en-US");

let dossiers = [];
let selectedDossier = null;
let obligations = [];
let busy = false;

function getDossierId(dossier) {
    return dossier?.id || dossier?.dossierId || dossier?.applicationId || "";
}

function getCaseLabel(dossier) {
    const id = dossier.applicationId || dossier.id;
    const applicantId = dossier.applicantId ? ` – ${dossier.applicantId}` : "";
    return `${id}${applicantId}`;
}

function showNotice(message, type = "info") {
    const notice = $("notice");
    notice.textContent = message;
    notice.dataset.type = type;
}

function setBusy(value) {
    busy = value;
    $("caseSelect").disabled = value;
    $("add").disabled = value || !selectedDossier || !["DRAFT", "REJECTED"].includes(String(selectedDossier.status || "").toUpperCase());
    $("continue").disabled = value || !selectedDossier;
}

function badgeFor(obligation) {
    if (obligation.isDuplicated) {
        return { label: "Possible Duplicate", className: "needs-review" };
    }
    if (obligation.isIncludedInDti) {
        return { label: "Included in DTI", className: "verified" };
    }
    return { label: "Excluded from DTI", className: "excluded" };
}

function renderExpenses() {
    const body = $("expenses");
    body.replaceChildren();

    const amount = Number(selectedDossier?.monthlyDeclaredLivingExpense || 0);
    const row = body.insertRow();
    row.insertCell().textContent = "Declared monthly living expenses";
    row.insertCell().textContent = amount > 0 ? money(amount) : "Not provided";

    $("expenseCard").textContent = amount > 0 ? money(amount) : "Not provided";
    $("expenseTotal").textContent = amount > 0 ? money(amount) : "Not provided";
    $("expenseSource").textContent = amount > 0
        ? "Source: dossier declaration (read-only). Detailed category breakdown is not available from the current API."
        : "The dossier does not contain a declared monthly living expense.";
}

function renderObligations() {
    const body = $("debts");
    body.replaceChildren();

    let total = 0;
    let hasDuplicate = false;

    if (!obligations.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 5;
        cell.className = "empty-cell";
        cell.textContent = "No existing obligations recorded for this case.";
    }

    for (const item of obligations) {
        const included = item.isIncludedInDti === true;
        const duplicate = item.isDuplicated === true;
        const status = badgeFor(item);
        const row = body.insertRow();

        row.insertCell().textContent = `${item.obligationType || "Obligation"} · ${item.institutionName || "Institution not specified"}`;
        row.insertCell().textContent = money(item.monthlyPayment);
        row.insertCell().textContent = item.remainingTenorMonths != null
            ? `${item.remainingTenorMonths} months`
            : "Not provided";
        row.insertCell().textContent = item.source || "Not specified";

        const statusCell = row.insertCell();
        const badge = document.createElement("span");
        badge.className = `badge ${status.className}`;
        badge.textContent = status.label;
        statusCell.append(badge);

        if (included) total += Number(item.monthlyPayment || 0);
        if (duplicate) hasDuplicate = true;
    }

    $("debtCard").textContent = money(total);
    $("debtTotal").textContent = money(total);

    const living = Number(selectedDossier?.monthlyDeclaredLivingExpense || 0);
    $("outflowCard").textContent = money(living + total);
    $("warning").hidden = !hasDuplicate;
    $("warningText").textContent = hasDuplicate
        ? "The backend has flagged one or more obligations as possible duplicates. Review the records with the Checker/Backend team; this page does not change duplicate decisions."
        : "";

    $("debtCount").textContent = `${obligations.length} record${obligations.length === 1 ? "" : "s"}`;
}

function renderScheduleUnavailable() {
    $("scheduleHead").replaceChildren();
    $("schedule").replaceChildren();
    const row = $("schedule").insertRow();
    const cell = row.insertCell();
    cell.colSpan = 2;
    cell.className = "empty-cell";
    cell.textContent = "A month-by-month repayment schedule is not provided by the current backend API.";
}

async function loadDossier(dossierId) {
    if (!dossierId) return;
    setBusy(true);
    showNotice("Loading dossier and liabilities…");

    try {
        const [dossierResult, obligationsResult] = await Promise.all([
            fetchDossierById(dossierId),
            fetchObligations(dossierId)
        ]);

        selectedDossier = dossierResult || dossiers.find((item) => getDossierId(item) === dossierId) || null;
        obligations = Array.isArray(obligationsResult) ? obligationsResult : [];

        if (!selectedDossier) throw new Error("Dossier details were not returned by the backend.");

        renderExpenses();
        renderObligations();
        renderScheduleUnavailable();
        showNotice(`Loaded live data for ${selectedDossier.applicationId || selectedDossier.id}.`, "success");
    } catch (error) {
        selectedDossier = dossiers.find((item) => getDossierId(item) === dossierId) || null;
        obligations = [];
        renderExpenses();
        renderObligations();
        renderScheduleUnavailable();
        showNotice(error.message || "Unable to load this case.", "error");
    } finally {
        setBusy(false);
    }
}

async function loadDossiers() {
    setBusy(true);
    showNotice("Loading cases from backend…");

    try {
        const result = await fetchAllDossiers();
        dossiers = Array.isArray(result) ? result : [];

        const select = $("caseSelect");
        select.replaceChildren();

        const makerCases = dossiers.filter((item) =>
            ["DRAFT", "REJECTED", "NEEDS_SUPPLEMENT", "IN_PROGRESS", "PENDING_REVIEW"].includes(
                String(item.status || "").toUpperCase()
            )
        );
        const available = makerCases.length ? makerCases : dossiers;

        if (!available.length) {
            select.add(new Option("No cases available", ""));
            selectedDossier = null;
            obligations = [];
            renderExpenses();
            renderObligations();
            renderScheduleUnavailable();
            showNotice("No dossiers were returned by the backend.");
            return;
        }

        for (const dossier of available) {
            select.add(new Option(getCaseLabel(dossier), getDossierId(dossier)));
        }

        const requestedId = new URLSearchParams(location.search).get("caseId");
        const selectedId = available.some((item) => getDossierId(item) === requestedId)
            ? requestedId
            : getDossierId(available[0]);
        select.value = selectedId;
        await loadDossier(selectedId);
    } catch (error) {
        showNotice(error.message || "Unable to load cases from backend.", "error");
        $("caseSelect").replaceChildren(new Option("Unable to load cases", ""));
        selectedDossier = null;
        obligations = [];
        renderExpenses();
        renderObligations();
    } finally {
        setBusy(false);
    }
}

function openCreateDialog() {
    if (!selectedDossier) return;
    if (!["DRAFT", "REJECTED"].includes(String(selectedDossier.status || "").toUpperCase())) {
        showNotice("This dossier is not editable in its current status.", "error");
        return;
    }
    $("obligationForm").reset();
    $("obligationDialog").showModal();
}

async function submitNewObligation(event) {
    event.preventDefault();
    if (!selectedDossier || busy) return;

    const institutionName = $("institutionName").value.trim();
    const obligationType = $("obligationType").value.trim();
    const monthlyPayment = Number($("monthlyPayment").value);
    const totalBalance = Number($("totalBalance").value);
    const remainingTenorRaw = $("remainingTenorMonths").value;
    const interestRateRaw = $("interestRate").value;
    const notes = $("obligationNotes").value.trim();

    if (!institutionName || !obligationType || !Number.isFinite(monthlyPayment) || monthlyPayment < 0 || !Number.isFinite(totalBalance) || totalBalance < 0) {
        showNotice("Please enter valid institution, obligation type, monthly payment and outstanding balance.", "error");
        return;
    }

    const payload = {
        dossierId: getDossierId(selectedDossier),
        institutionName,
        obligationType,
        monthlyPayment,
        totalBalance,
        source: $("obligationSource").value,
        isDuplicated: false,
        isIncludedInDti: $("includeInDti").checked,
        notes
    };

    if (remainingTenorRaw !== "") payload.remainingTenorMonths = Number(remainingTenorRaw);
    if (interestRateRaw !== "") payload.interestRate = Number(interestRateRaw);

    setBusy(true);
    try {
        await createObligation(payload);
        $("obligationDialog").close();
        showNotice("Obligation created successfully. Refreshing backend data…", "success");
        await loadDossier(getDossierId(selectedDossier));
    } catch (error) {
        showNotice(error.message || "Unable to create obligation.", "error");
    } finally {
        setBusy(false);
    }
}

async function init() {
    const allowed = await requireRole("maker");
    if (!allowed) return;

    $("caseSelect").addEventListener("change", (event) => loadDossier(event.target.value));
    $("add").addEventListener("click", openCreateDialog);
    $("cancel").addEventListener("click", () => $("obligationDialog").close());
    $("obligationForm").addEventListener("submit", submitNewObligation);
    $("save").addEventListener("click", () => {
        showNotice("There is no Save Draft endpoint for expense details yet. The displayed data is read from the backend.");
    });
    $("continue").addEventListener("click", () => {
        if (!selectedDossier) return;
        location.href = `./affordability-analysis.html?caseId=${encodeURIComponent(getDossierId(selectedDossier))}`;
    });

    await loadDossiers();
    window.lucide?.createIcons();
}

document.addEventListener("DOMContentLoaded", init);