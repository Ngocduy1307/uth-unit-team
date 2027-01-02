import { incomeIssues, obligationIssues, showFinancialWarnings } from "../services/financial-warnings.js?v=kan404";

import {
    apiRequest,
    fetchDossierById,
    fetchIncomeSummary,
    fetchIncomeReconciliation,
    fetchObligations
} from "../services/api.js?v=20261214c";

import {
    requireRole
} from "../services/auth-guard.js?v=20261214c";

// ================= STATE =================

const el = id => document.getElementById(id);

const params = new URLSearchParams(location.search);

let caseId = params.get("id");
let requestedVersion = params.get("version");

let currentDossier = null;
let loading = false;

// ================= HELPERS =================

function setText(id, value) {
    const element = el(id);

    if (element) {
        element.textContent = value ?? "—";
    }
}

function validNumber(value) {
    return (
        value !== null &&
        value !== undefined &&
        String(value).trim() !== "" &&
        Number.isFinite(Number(value))
    );
}

function money(value) {
    if (!validNumber(value)) return "—";

    return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 0
    }).format(Number(value));
}

function currency(value, unit = "VND") {
    return validNumber(value)
        ? `${money(value)} ${unit}`
        : "—";
}

function dateText(value) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "—";
    }

    return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh"
    }).format(date);
}

function label(value) {
    if (value == null || value === "") {
        return "Unavailable";
    }

    return String(value)
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/\b\w/g, char => char.toUpperCase());
}

function booleanText(value) {
    if (value === true) return "Yes";
    if (value === false) return "No";

    return "Unavailable";
}

function icons() {
    window.lucide?.createIcons();
}

function message(text, type = "") {
    const element = el("pageMessage");

    element.textContent = text;
    element.className = `fr-message ${type}`;
    element.hidden = !text;
}

function badge(value) {
    const span = document.createElement("span");

    span.className = "fr-badge";
    span.textContent = label(value);

    const status = String(value || "").toUpperCase();

    if (
        ["VERIFIED", "MATCHED", "ACCEPTED"]
            .includes(status)
    ) {
        span.classList.add("success");

    } else if (
        [
            "NEEDS_REVIEW",
            "PENDING_APPROVAL",
            "PENDING_REVIEW",
            "IN_REVIEW"
        ].includes(status)
    ) {
        span.classList.add("warning");

    } else if (
        ["EXCLUDED", "UNMATCHED", "REJECTED"]
            .includes(status)
    ) {
        span.classList.add("danger");
    }

    return span;
}

// ================= TABLE HELPERS =================

function emptyTable(id, columns, text) {
    const tbody = el(id);

    tbody.replaceChildren();

    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = columns;
    cell.className = "empty-cell";
    cell.textContent = text;

    row.append(cell);
    tbody.append(row);
}

function renderRows(id, items, columns, mapper) {
    const tbody = el(id);

    tbody.replaceChildren();

    if (!Array.isArray(items)) {
        emptyTable(id, columns, "Data unavailable.");
        return;
    }

    if (!items.length) {
        emptyTable(id, columns, "No records available.");
        return;
    }

    items.forEach(item => {
        const row = document.createElement("tr");

        mapper(item).forEach(value => {
            const cell = document.createElement("td");

            if (value instanceof Node) {
                cell.append(value);
            } else {
                cell.textContent = value ?? "—";
            }

            row.append(cell);
        });

        tbody.append(row);
    });
}

// ================= TABS =================

function switchTab(name) {
    document.querySelectorAll(".fr-tab")
        .forEach(button => {
            const active = button.dataset.tab === name;

            button.classList.toggle("active", active);

            button.setAttribute(
                "aria-pressed",
                String(active)
            );
        });

    document.querySelectorAll(".fr-tab-content")
        .forEach(section => {
            section.hidden = section.id !== name;
        });

    icons();
}

// ================= EMPTY WORKSPACE =================

function resetWorkspace() {
    currentDossier = null;
    showFinancialWarnings(el("incomeGate"), [], "checker-income");
    showFinancialWarnings(el("obligationsMessage"), [], "checker-obligations");

    [
        "caseId",
        "customerName",
        "caseVersion",
        "caseStatus",
        "declaredIncome",
        "eligibleIncome",
        "livingExpenses",
        "totalPayroll",
        "totalBankCredits"
    ].forEach(id => setText(id, "—"));

    setText(
        "incomeGate",
        "No income information available."
    );

    setText(
        "matchingStatus",
        "No reconciliation data available."
    );

    el("incomeGate").className = "fr-message";
    el("matchingStatus").className = "fr-message";

    emptyTable(
        "incomeBody",
        5,
        "No income sources available."
    );

    renderMonthlyIncome(null);

    emptyTable(
        "reconciliationBody",
        4,
        "No reconciliation data available."
    );

    emptyTable(
        "payrollBody",
        5,
        "No payroll records available."
    );

    emptyTable(
        "bankCreditsBody",
        5,
        "No bank credits available."
    );

    renderMatching(null);
    renderObligationSummary(null);
    renderLegacyObligations(null);

    el("backToDocuments").href =
        "./document-review.html";

    el("nextAnalysis").disabled = true;

    // Always display the complete workspace.
    el("financialWorkspace").hidden = false;

    icons();
}

// ================= CURRENT USER =================

async function loadCurrentUser() {
    try {
        const user = await apiRequest("/auth/me");

        setText(
            "checkerName",
            user?.employeeId ||
            user?.fullName ||
            "Checker"
        );

    } catch (error) {
        console.error("Current user:", error);
    }
}

// ================= CASE SELECTOR =================

async function loadCaseOptions() {
    const select = el("caseSelect");

    select.replaceChildren(
        new Option("Select a case", "")
    );

    select.disabled = true;

    try {
        const dossiers = await apiRequest("/dossiers");

        if (!Array.isArray(dossiers)) {
            throw new Error("Invalid dossier response.");
        }

        const reviewStatuses = [
            "PENDING_APPROVAL",
            "PENDING_REVIEW",
            "IN_REVIEW",
            "CHANGES_REQUESTED",
            "REJECTED",
            "APPROVED",
            "COMPLETED",
            "COMPLETE"
        ];

        const unique = new Map();

        dossiers.forEach(item => {
            if (!item?.id) return;

            const status = String(
                item.status || ""
            ).toUpperCase();

            if (reviewStatuses.includes(status)) {
                unique.set(item.id, item);
            }
        });

        [...unique.values()]
            .sort((a, b) => {
                return (
                    (Date.parse(b.updatedAt) || 0) -
                    (Date.parse(a.updatedAt) || 0)
                );
            })
            .forEach(item => {
                const name = [
                    item.applicationId || item.id,
                    item.applicantId
                ].filter(Boolean).join(" - ");

                select.add(new Option(name, item.id));
            });

        if (caseId) {
            select.value = caseId;
        }

        return true;

    } catch (error) {
        console.error("Case list:", error);

        return false;

    } finally {
        select.disabled = false;
    }
}

// ================= CASE INFORMATION =================

function renderCase(dossier) {
    currentDossier = dossier;

    setText(
        "caseId",
        dossier.applicationId || dossier.id
    );

    setText(
        "customerName",
        dossier.applicantId
    );

    setText(
        "caseVersion",
        dossier.version ?? "Unavailable"
    );

    setText(
        "declaredIncome",
        money(dossier.declaredMonthlyIncome)
    );

    setText(
        "livingExpenses",
        money(dossier.monthlyDeclaredLivingExpense)
    );

    el("caseStatus").replaceChildren(
        badge(dossier.status)
    );

    const context = {
        id: dossier.id
    };

    if (dossier.version != null) {
        context.version = String(dossier.version);
    }

    sessionStorage.setItem(
        "checkerSelectedCase",
        JSON.stringify(context)
    );

    const query = new URLSearchParams(context);

    el("backToDocuments").href =
        `./document-review.html?${query}`;

    const select = el("caseSelect");

    const exists = [...select.options]
        .some(option => option.value === dossier.id);

    if (!exists) {
        select.add(
            new Option(
                dossier.applicationId || dossier.id,
                dossier.id
            )
        );
    }

    select.value = dossier.id;
}

// ================= MONTHLY INCOME LEDGER =================

function renderMonthlyIncome(items) {
    const tab = el("income");
    if (!tab) return;

    // Reuse the existing table styling without changing HTML or CSS.
    if (!el("monthlyIncomeBody")) {
        const section = document.createElement("section");
        section.style.marginTop = "24px";

        const title = document.createElement("h3");
        title.textContent = "Monthly Income Ledger (Backend)";
        const coverage = document.createElement("p");
        coverage.id = "ledgerCoverage";
        coverage.className = "fr-hint";

        const reference = el("incomeBody")?.closest("table");
        const wrapper = document.createElement("div");
        if (reference?.parentElement && reference.parentElement !== tab) {
            wrapper.className = reference.parentElement.className;
        }
        wrapper.style.overflowX = "auto";

        const table = document.createElement("table");
        table.className = reference?.className || "";
        table.style.width = "100%";

        const header = table.createTHead().insertRow();
        for (const name of ["Month", "Eligible Income (VND)", "Total Credits (VND)"]) {
            const th = document.createElement("th");
            th.scope = "col";
            th.textContent = name;
            header.append(th);
        }

        const body = table.createTBody();
        body.id = "monthlyIncomeBody";

        wrapper.append(table);
        section.append(title, coverage, wrapper);
        tab.append(section);
    }

    const sorted = Array.isArray(items)
        ? [...items].sort((a, b) => String(a?.month || "").localeCompare(String(b?.month || "")))
        : null;

    setText("ledgerCoverage", sorted ? sorted.length + " month(s) returned by the Backend. Missing periods are not filled with zero." : "Monthly ledger unavailable.");
    renderRows("monthlyIncomeBody", sorted, 3, item => [
        item.month,
        currency(item.eligibleAmount),
        currency(item.totalCreditAmount)
    ]);
}

// ================= INCOME =================

function renderIncome(summary) {
    renderMonthlyIncome(summary?.monthlyBreakdown);

    setText(
        "eligibleIncome",
        money(summary?.eligibleMonthlyIncome)
    );

    const gate = el("incomeGate");
    showFinancialWarnings(gate, incomeIssues(summary), "checker-income");

    if (!summary) {
        gate.textContent =
            "Income summary unavailable.";

        gate.className = "fr-message warning";

    } else {
        const coverage =
            `${summary.verifiedMonths ?? "—"} / ` +
            `${summary.requiredMonths ?? "—"} verified months`;

        gate.textContent = [
            label(summary.dmnGateStatus),
            coverage,
            summary.dmnGateMessage
        ].filter(Boolean).join(" • ");

        gate.className = "fr-message";
    }

    renderRows(
        "incomeBody",
        summary?.incomeSources,
        5,
        item => [
            item.source,
            currency(item.monthlyAmount),
            item.evidence,
            badge(item.status),
            item.note
        ]
    );
}

// ================= MONTHLY COMPARISON =================

function monthlyComparison(payroll, credits) {
    const groups = new Map();

    function add(month, unit, field, value) {
        if (!month || !/^\d{4}-\d{2}$/.test(month)) {
            return;
        }

        const currencyCode = unit || "Unknown";
        const key = `${month}|${currencyCode}`;

        if (!groups.has(key)) {
            groups.set(key, {
                month,
                unit: currencyCode,
                payroll: [],
                credits: []
            });
        }

        groups.get(key)[field].push(value);
    }

    payroll.forEach(item => {
        add(
            item.payPeriod,
            item.currency,
            "payroll",
            item.netSalary
        );
    });

    credits.forEach(item => {
        add(
            item.transactionDate?.slice(0, 7),
            item.currency,
            "credits",
            item.adjustedAmount ?? item.amount
        );
    });

    function sum(values) {
        if (
            !values.length ||
            !values.every(validNumber)
        ) {
            return null;
        }

        return values.reduce(
            (total, value) => total + Number(value),
            0
        );
    }

    return [...groups.values()]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map(item => {
            const payrollAmount = sum(item.payroll);
            const creditAmount = sum(item.credits);

            return {
                month: item.month,
                unit: item.unit,
                payroll: payrollAmount,
                credits: creditAmount,

                difference:
                    payrollAmount !== null &&
                    creditAmount !== null &&
                    item.unit !== "Unknown"
                        ? payrollAmount - creditAmount
                        : null
            };
        });
}

// ================= RECONCILIATION =================

function renderReconciliation(data) {
    setText(
        "totalPayroll",
        money(data?.totalPayrollNetAmount)
    );

    setText(
        "totalBankCredits",
        money(data?.totalBankCreditsAmount)
    );

    const status = el("matchingStatus");

    if (!data) {
        status.textContent =
            "Reconciliation data unavailable.";

        status.className = "fr-message warning";

    } else if (data.matchingReady === true) {
        status.textContent =
            "Reconciliation data is ready. See candidate matching results below.";

        status.className = "fr-message";

    } else {
        status.textContent =
            data.matchingReady === false
                ? "Data is not ready for matching."
                : "Matching readiness is not confirmed.";

        status.className = "fr-message warning";
    }

    const payroll = data?.payrollRecords;
    const credits = data?.bankCredits;

    renderRows(
        "payrollBody",
        payroll,
        5,
        item => [
            item.payPeriod,
            item.employerName,
            dateText(item.payDate),
            currency(
                item.netSalary,
                item.currency || "Unknown"
            ),
            label(item.source)
        ]
    );

    renderRows(
        "bankCreditsBody",
        credits,
        5,
        item => [
            dateText(item.transactionDate),

            item.normalizedDescription ||
                item.description,

            currency(
                item.adjustedAmount ?? item.amount,
                item.currency || "Unknown"
            ),

            label(item.normalizedCategory),

            badge(
                item.isAccepted === true
                    ? "ACCEPTED"
                    : item.isAccepted === false
                        ? "EXCLUDED"
                        : null
            )
        ]
    );

    const monthly =
        Array.isArray(payroll) &&
        Array.isArray(credits)
            ? monthlyComparison(payroll, credits)
            : null;

    renderRows(
        "reconciliationBody",
        monthly,
        4,
        item => [
            item.month,
            currency(item.payroll, item.unit),
            currency(item.credits, item.unit),
            currency(item.difference, item.unit)
        ]
    );

}

// ================= MATCHING & OBLIGATIONS =================

function validList(items) {
    return Array.isArray(items) && items.every(item => item && typeof item === "object" && !Array.isArray(item));
}
function validateDossierPayload(data, id, arrays) {
    if (!data || data.dossierId !== id || arrays.some(key => !validList(data[key]))) {
        throw new Error("Invalid or incomplete dossier response.");
    }
    return data;
}
function renderMatching(data) {
    setText("candidateMessage", !data ? "Matching results unavailable." :
        (data.matchingReady ? "Matching ready." : "Matching not ready.") +
        " Matched pairs: " + data.matched.length + " · Unmatched payroll: " + data.unmatchedPayroll.length +
        " · Unmatched bank credits: " + data.unmatchedBankCredits.length);
    renderRows("matchingBody", data?.matched, 7, item => [
        item.payPeriod, item.payrollRecordId, item.bankCreditId,
        money(item.payrollAmount), money(item.bankCreditAmount), money(item.difference), badge(item.matchStatus)
    ]);
    renderRows("unmatchedPayrollBody", data?.unmatchedPayroll, 4, item => [
        item.id, item.payPeriod, item.employerName, currency(item.netSalary,item.currency || "Unknown")
    ]);
    renderRows("unmatchedCreditsBody", data?.unmatchedBankCredits, 4, item => [
        item.id,dateText(item.transactionDate),item.normalizedDescription || item.description,
        currency(item.adjustedAmount ?? item.amount,item.currency || "Unknown")
    ]);
}
function renderObligationSummary(data) {
    showFinancialWarnings(el("obligationsMessage"), obligationIssues(data), "checker-obligations");
    for(const [id,key] of [
        ["totalExpenses","totalMonthlyExpenses"],["totalDebtPayments","totalMonthlyDebtPayments"],
        ["totalDeductions","totalPayrollDeductions"],["totalObligations","totalMonthlyObligations"]
    ]) setText(id,money(data?.[key]));
    setText("obligationsVersion",data?.dossierVersion);
    setText("expensesMessage",data ? "Expense records and monthly equivalents returned by the backend." : "Detailed expenses unavailable.");
    setText("obligationsMessage",data ? "Backend totals. No DTI inclusion inferred from debt status." : "Detailed obligations unavailable.");
    renderRows("expensesBody",data?.expenses,7,item=>[
        label(item.category),item.description,money(item.amount),label(item.frequency),
        money(item.monthlyEquivalent),label(item.source),booleanText(item.isRecurring)
    ]);
    renderRows("liabilitiesBody",data?.debts,7,item=>[
        item.id,item.lenderName,label(item.debtType),money(item.monthlyPayment),
        money(item.outstandingBalance),item.remainingMonths,badge(item.status)
    ]);
    renderRows("repaymentBody",data?.repaymentSchedules,7,item=>[
        item.debtRecordId,item.installmentNumber,dateText(item.dueDate),money(item.principalDue),
        money(item.interestDue),money(item.totalDue),badge(item.status)
    ]);
    renderRows("deductionsBody",data?.payrollDeductions,5,item=>[
        item.payrollRecordId,item.payPeriod,label(item.deductionType),item.description,money(item.amount)
    ]);
}
function renderLegacyObligations(items) {
    renderRows("legacyObligationsBody", items, 6, item => [
        item.institutionName, label(item.obligationType), currency(item.monthlyPayment),
        currency(item.totalBalance),
        item.remainingTenorMonths == null ? "—" : item.remainingTenorMonths + " months",
        booleanText(item.isIncludedInDti)
    ]);
}

// ================= LOAD FINANCIAL DATA =================

async function loadFinancialData() {
    if (loading) return;

    resetWorkspace();

    if (!caseId) {
        message(
            "Select a case to view financial information."
        );

        return;
    }

    loading = true;

    el("refreshBtn").disabled = true;
    el("caseSelect").disabled = true;

    message("Loading financial information...");

    try {
        const dossier = await fetchDossierById(caseId);

        if (!dossier?.id || dossier.id !== caseId) {
            throw new Error("Invalid dossier response.");
        }

        if (
            requestedVersion !== null &&
            String(dossier.version) !== requestedVersion
        ) {
            throw new Error(
                "The requested case version is unavailable. " +
                "Please select the current case again."
            );
        }

        const base = "/dossiers/" + encodeURIComponent(caseId);
        const results = await Promise.allSettled([
            fetchIncomeSummary(caseId).then(data =>
                validateDossierPayload(data, caseId, ["monthlyBreakdown","incomeSources"])
            ),

            fetchIncomeReconciliation(caseId).then(data =>
                validateDossierPayload(data, caseId, ["payrollRecords","bankCredits"])
            ),

            fetchObligations(caseId).then(data => {
                if (!validList(data)) throw new Error("Invalid legacy obligations response.");
                return data;
            }),
            apiRequest(base + "/income-sources/matching").then(data => {
                validateDossierPayload(data, caseId, ["matched","unmatchedPayroll","unmatchedBankCredits"]);
                if (typeof data.matchingReady !== "boolean") throw new Error("Invalid matching readiness");
                return data;
            }),
            apiRequest(base + "/obligations/summary").then(data => {
                    validateDossierPayload(data, caseId, ["expenses","debts","payrollDeductions","repaymentSchedules"]);
                    if (data.dossierVersion == null || String(data.dossierVersion) !== String(dossier.version)) {
                        throw new Error("Financial records do not match the selected dossier version.");
                    }
                    return data;
                })
        ]);

        // Detect changes to the dossier during loading.
        const latest = await fetchDossierById(caseId);

        if (
            latest?.id !== dossier.id ||
            latest.version !== dossier.version ||
            latest.updatedAt !== dossier.updatedAt
        ) {
            throw new Error(
                "The dossier changed during loading. Please refresh."
            );
        }

        const [
            income,
            reconciliation,
            obligations, matching, summary
        ] = results;

        renderCase(dossier);

        renderIncome(
            income.status === "fulfilled"
                ? income.value
                : null
        );

        renderReconciliation(
            reconciliation.status === "fulfilled"
                ? reconciliation.value
                : null
        );

        renderMatching(matching.status === "fulfilled" ? matching.value : null);
        const obligationData = summary.status === "fulfilled" ? summary.value : null;
        renderObligationSummary(obligationData);
        renderLegacyObligations(obligations.status === "fulfilled" ? obligations.value : null);
        const names = ["Income ledger", "Income reconciliation", "Legacy obligations", "Income matching", "Expense and debt register"];
        const failed = results.flatMap((result, index) =>
            result.status === "rejected" ? [{ name: names[index], reason: result.reason }] : []
        );

        if (failed.length) {
            failed.forEach(result => {
                console.error(result.reason);
            });

            message(
                "Unable to load: " + failed.map(result => result.name + (result.reason?.status ? " (HTTP " + result.reason.status + ")" : "")).join(" · ") + ". Refresh to retry.",
                "warning"
            );

        } else {
            message("");
        }

        // Navigation only; not a review confirmation.
        el("nextAnalysis").disabled = false;

    } catch (error) {
        console.error("Financial Review:", error);

        resetWorkspace();

        message(
            error.message ||
                "Unable to load financial information.",
            "error"
        );

    } finally {
        loading = false;

        el("refreshBtn").disabled = false;
        el("caseSelect").disabled = false;

        // Never hide the workspace on empty/error states.
        el("financialWorkspace").hidden = false;

        icons();
    }
}

// ================= CASE CHANGE =================

function changeCase() {
    caseId = el("caseSelect").value || null;

    requestedVersion = null;

    sessionStorage.removeItem("checkerSelectedCase");

    const query = new URLSearchParams();

    if (caseId) {
        query.set("id", caseId);
    }

    const url = query.toString()
        ? `${location.pathname}?${query}`
        : location.pathname;

    history.replaceState(null, "", url);

    loadFinancialData();
}

// ================= NEXT PAGE =================

function continueToAnalysis() {
    if (!currentDossier) return;

    const query = new URLSearchParams({
        id: currentDossier.id
    });

    if (currentDossier.version != null) {
        query.set(
            "version",
            String(currentDossier.version)
        );
    }

    location.href =
        `./affordability-analysis.html?${query}`;
}

// ================= REFRESH =================

async function refreshPageData() {
    if (loading) return;

    el("refreshBtn").disabled = true;

    const listLoaded = await loadCaseOptions();

    await loadFinancialData();

    if (!listLoaded && !caseId) {
        message(
            "Unable to load the case list. Please refresh.",
            "error"
        );
    }

    el("refreshBtn").disabled = false;
}

// ================= INITIALIZE =================

async function initialize() {
    try {
        const authorized = await requireRole("checker");

        if (!authorized) return;

        resetWorkspace();

        document.querySelectorAll(".fr-tab")
            .forEach(button => {
                button.addEventListener("click", () => {
                    switchTab(button.dataset.tab);
                });
            });

        el("caseSelect").addEventListener(
            "change",
            changeCase
        );

        el("refreshBtn").addEventListener(
            "click",
            refreshPageData
        );

        el("nextAnalysis").addEventListener(
            "click",
            continueToAnalysis
        );

        switchTab("income");

        await loadCurrentUser();

        await refreshPageData();

    } catch (error) {
        console.error("Initialization:", error);

        resetWorkspace();

        message(
            "Unable to initialize Financial Review.",
            "error"
        );
    }
}

document.addEventListener(
    "DOMContentLoaded",
    initialize
);
