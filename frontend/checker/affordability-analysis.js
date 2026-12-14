
import { requireRole } from "../services/auth-guard.js";

// ==========================================
// 1. DEMO CASE AND POLICY CONFIGURATION
// ==========================================

const $ = (id) => document.getElementById(id);

const demoCase = {
    id: "CASE-027",
    customer: "Nguyen Van A",
    version: "V2",
    maker: "Maker01",
    loanTerm: 24,
    currency: "VND",

    // Missing approved policy
    policyVersion: null,
    residualBuffer: null,
    dsrThreshold: null,

    // Illustrative assumptions only
    incomeReductionPercent: 20,
    expenseIncreasePercent: 10
};

const scenarios = {
    baseline: {
        name: "Baseline",
        incomeFactor: 100n,
        expenseFactor: 100n,
        description: "Original provisional financial inputs."
    },

    incomeReduction: {
        name: "Income Reduction",
        incomeFactor: 80n,
        expenseFactor: 100n,
        description: "Illustrative income reduction of 20%."
    },

    combined: {
        name: "Combined Stress",
        incomeFactor: 80n,
        expenseFactor: 110n,
        description:
            "Illustrative income reduction of 20% " +
            "and expense increase of 10%."
    }
};

const blockers = [
    {
        title: "Income evidence not fully verified",
        detail: "Bank statement verification is still pending."
    },
    {
        title: "Expense policy unavailable",
        detail: "Approved expense floor and applicant share are missing."
    },
    {
        title: "Repayment schedule incomplete",
        detail: "Only 6 of 24 proposed installments are available."
    },
    {
        title: "Policy and rounding rules unavailable",
        detail: "Approved thresholds and rounding convention are missing."
    },
    {
        title: "Payment timing requires verification",
        detail: "Salary dates, debt due dates and schedule sources are provisional."
    }
];

let selectedScenario = "baseline";
let storageKey = "";
let financialStorageKey = "";
let documentStorageKey = "";

let reviewState = {
    checklist: {},
    notes: "",
    status: "IN_PROGRESS",
    history: []
};

// ==========================================
// 2. EXACT DECIMAL HELPERS
// ==========================================

// Monetary values use hundredths of VND.
// Example: 25,000,000 VND = 2,500,000,000 units.

function parseMoney(value) {
    if (value === null || value === undefined) {
        return null;
    }

    const text = String(value).trim();

    if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
        throw new Error("Invalid monetary value: " + text);
    }

    const negative = text.startsWith("-");
    const unsigned = negative ? text.slice(1) : text;

    const [whole, decimal = ""] = unsigned.split(".");

    const units =
        BigInt(whole) * 100n +
        BigInt(decimal.padEnd(2, "0"));

    return negative ? -units : units;
}

// Half-up rounding for demo display only.
// This is NOT an approved bank rounding convention.

function roundDivide(numerator, denominator) {
    if (denominator <= 0n) {
        throw new Error("Invalid denominator");
    }

    const negative = numerator < 0n;
    const absolute = negative ? -numerator : numerator;

    const rounded =
        (absolute * 2n + denominator) /
        (denominator * 2n);

    return negative ? -rounded : rounded;
}

// Calculated amounts are represented as
// 1/10,000 VND to preserve stress precision.

function formatMoney(value) {
    if (value === null || value === undefined) {
        return "Unknown";
    }

    const integerVnd = roundDivide(value, 10000n);

    return integerVnd.toLocaleString("en-US");
}

function formatRatio(ratio) {
    if (!ratio) {
        return "Undefined";
    }

    const hundredthsPercent = roundDivide(
        ratio.numerator * 10000n,
        ratio.denominator
    );

    const whole = hundredthsPercent / 100n;
    const fraction = hundredthsPercent % 100n;

    return `${whole}.${fraction.toString().padStart(2, "0")}%`;
}

function ratioGreater(a, b) {
    return (
        a.numerator * b.denominator >
        b.numerator * a.denominator
    );
}

// ==========================================
// 3. MONTHLY FINANCIAL INPUTS
// ==========================================

// December 2026: before first installment.
// January 2027 - December 2028: 24 installments.
// Only the first six installments have demo values.

function buildMonthlyInputs() {
    const rows = [];

    for (let index = 0; index <= 24; index++) {
        const date = new Date(
            Date.UTC(2026, 11 + index, 1)
        );

        const year = date.getUTCFullYear();
        const month = date.getUTCMonth() + 1;

        const period =
            `${year}-${String(month).padStart(2, "0")}`;

        const label = date.toLocaleDateString("en-US", {
            month: "short",
            year: "numeric",
            timeZone: "UTC"
        });

        // Demo debt maturity:
        // Debt A: 2M through Dec 2028
        // Debt B: 1M through Dec 2027

        const debtA =
            period <= "2028-12" ? 2000000n : 0n;

        const debtB =
            period <= "2027-12" ? 1000000n : 0n;

        let proposedPayment = null;

        if (index === 0) {
            proposedPayment = "0";
        } else if (index <= 6) {
            proposedPayment = "5000000";
        }

        rows.push({
            period,
            label,
            income: "25000000",
            expenses: "10000000",
            debts: (debtA + debtB).toString(),
            payment: proposedPayment
        });
    }

    return rows;
}

const monthlyInputs = buildMonthlyInputs();

// ==========================================
// 4. AFFORDABILITY CALCULATION
// ==========================================

function calculateMonth(input, scenarioKey) {
    const scenario = scenarios[scenarioKey];

    if (!scenario) {
        throw new Error("Invalid scenario");
    }

    const rawIncome = parseMoney(input.income);
    const rawExpenses = parseMoney(input.expenses);
    const rawDebts = parseMoney(input.debts);
    const rawPayment = parseMoney(input.payment);

    const income = rawIncome === null
        ? null
        : rawIncome * scenario.incomeFactor;

    const expenses = rawExpenses === null
        ? null
        : rawExpenses * scenario.expenseFactor;

    const debts = rawDebts === null
        ? null
        : rawDebts * 100n;

    const payment = rawPayment === null
        ? null
        : rawPayment * 100n;

    const complete = [
        income,
        expenses,
        debts,
        payment
    ].every(value => value !== null);

    const validCosts = [expenses, debts, payment]
        .every(value => value === null || value >= 0n);

    const residual = complete && validCosts
        ? income - expenses - debts - payment
        : null;

    // DSR requires positive income and known debt/payment.
    // Expense is not part of the DSR formula.

    const ratio =
        income !== null &&
        income > 0n &&
        debts !== null &&
        payment !== null &&
        debts >= 0n &&
        payment >= 0n
            ? {
                numerator: debts + payment,
                denominator: income
            }
            : null;

    return {
        ...input,
        income,
        expenses,
        debts,
        payment,
        residual,
        ratio,
        complete: complete && validCosts
    };
}

function calculateScenario(scenarioKey) {
    const rows = monthlyInputs.map(input =>
        calculateMonth(input, scenarioKey)
    );

    let minimum = null;
    let maximum = null;

    for (const row of rows) {
        if (
            row.residual !== null &&
            (minimum === null ||
                row.residual < minimum.residual)
        ) {
            minimum = row;
        }

        if (
            row.ratio &&
            (maximum === null ||
                ratioGreater(row.ratio, maximum.ratio))
        ) {
            maximum = row;
        }
    }

    return {
        rows,
        minimum,
        maximum,
        completeMonths: rows.filter(row => row.complete).length
    };
}

// ==========================================
// 5. SAFE DOM RENDERING
// ==========================================

function appendRow(tbody, values, classes = {}) {
    const row = document.createElement("tr");

    values.forEach((value, index) => {
        const cell = document.createElement("td");

        cell.textContent = value;

        if (classes[index]) {
            cell.className = classes[index];
        }

        row.appendChild(cell);
    });

    tbody.appendChild(row);

    return row;
}

function appendBadge(cell, text, type) {
    cell.textContent = "";

    const badge = document.createElement("span");

    badge.className = `aff-badge ${type}`;
    badge.textContent = text;

    cell.appendChild(badge);
}

function renderFinancialInputs() {
    // Show first proposed installment month.
    const row = calculateMonth(
        monthlyInputs[1],
        "baseline"
    );

    $("incomeValue").textContent = formatMoney(row.income);
    $("expenseValue").textContent = formatMoney(row.expenses);
    $("debtValue").textContent = formatMoney(row.debts);
    $("paymentValue").textContent = formatMoney(row.payment);
}

function renderMonthlyAnalysis() {
    const result = calculateScenario(selectedScenario);
    const tbody = $("monthlyTable");

    tbody.replaceChildren();

    for (const row of result.rows) {
        const classes = {};

        if (row.residual === null) {
            classes[5] = "unknown";
        } else if (row.residual < 0n) {
            classes[5] = "negative";
        }

        if (!row.ratio) {
            classes[6] = "unknown";
        }

        appendRow(tbody, [
            row.label,
            formatMoney(row.income),
            formatMoney(row.expenses),
            formatMoney(row.debts),
            formatMoney(row.payment),
            formatMoney(row.residual),
            formatRatio(row.ratio)
        ], classes);
    }

    $("residualValue").textContent =
        formatMoney(result.minimum?.residual);

    $("dsrValue").textContent =
        formatRatio(result.maximum?.ratio);

    $("residualPeriod").textContent =
        result.minimum
            ? `${result.minimum.label} · Known months only`
            : "No complete monthly inputs";

    $("dsrPeriod").textContent =
        result.maximum
            ? `${result.maximum.label} · Defined ratios only`
            : "No defined ratio";

    $("scheduleCoverage").textContent =
        "6 / 24 installments available";

    $("scenarioDescription").textContent =
        scenarios[selectedScenario].description +
        ` ${result.completeMonths} of ${result.rows.length}` +
        " forecast months have known demo amounts.";

    document.querySelectorAll("[data-scenario]")
        .forEach(button => {
            const active =
                button.dataset.scenario === selectedScenario;

            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        });
}

// ==========================================
// 6. STRESS SCENARIO COMPARISON
// ==========================================

function renderScenarioComparison() {
    const cards = $("scenarioCards");
    const tbody = $("scenarioTable");

    cards.replaceChildren();
    tbody.replaceChildren();

    const baseline = calculateScenario("baseline");
    const baselineResidual = baseline.minimum?.residual;

    for (const [key, scenario] of Object.entries(scenarios)) {
        const result = calculateScenario(key);

        const firstMonth = calculateMonth(
            monthlyInputs[1],
            key
        );

        const card = document.createElement("article");
        card.className = "scenario-card";

        const title = document.createElement("h3");
        title.textContent = scenario.name;

        const label = document.createElement("p");
        label.textContent = "Minimum known residual";

        const amount = document.createElement("strong");
        amount.textContent =
            formatMoney(result.minimum?.residual);

        const track = document.createElement("div");
        track.className = "scenario-track";

        const bar = document.createElement("div");

        let width = 0;

        if (
            baselineResidual > 0n &&
            result.minimum?.residual > 0n
        ) {
            // Conversion to Number is for chart width only.
            const scaled =
                result.minimum.residual * 10000n /
                baselineResidual;

            width = Number(
                scaled > 10000n ? 10000n : scaled
            ) / 100;
        }

        bar.style.width = `${width}%`;
        track.appendChild(bar);

        const ratio = document.createElement("p");
        ratio.textContent =
            "Max. defined DSR: " +
            formatRatio(result.maximum?.ratio);

        card.append(title, label, amount, track, ratio);
        cards.appendChild(card);

        appendRow(tbody, [
            scenario.name,
            formatMoney(firstMonth.income),
            formatMoney(firstMonth.expenses),
            formatMoney(result.minimum?.residual),
            formatRatio(result.maximum?.ratio)
        ]);
    }
}

// ==========================================
// 7. REFERENCE AND BOUNDARY CASES
// ==========================================

function runReferenceTests() {
    const reference = {
        income: "25000000",
        expenses: "10000000",
        debts: "3000000",
        payment: "5000000"
    };

    const tests = [
        {
            name: "Baseline reference",
            input: reference,
            scenario: "baseline",
            residual: "7000000",
            ratio: [8n, 25n]
        },
        {
            name: "Income reduction reference",
            input: reference,
            scenario: "incomeReduction",
            residual: "2000000",
            ratio: [2n, 5n]
        },
        {
            name: "Combined stress reference",
            input: reference,
            scenario: "combined",
            residual: "1000000",
            ratio: [2n, 5n]
        },
        {
            name: "Zero income",
            input: { ...reference, income: "0" },
            scenario: "baseline",
            residual: "-18000000",
            ratio: null
        },
        {
            name: "Negative income",
            input: { ...reference, income: "-1000000" },
            scenario: "baseline",
            residual: "-19000000",
            ratio: null
        },
        {
            name: "Missing payment",
            input: { ...reference, payment: null },
            scenario: "baseline",
            residual: null,
            ratio: null
        },
        {
            name: "Missing expenses",
            input: { ...reference, expenses: null },
            scenario: "baseline",
            residual: null,
            ratio: [8n, 25n]
        },
        {
            name: "Zero residual",
            input: { ...reference, income: "18000000" },
            scenario: "baseline",
            residual: "0",
            ratio: [4n, 9n]
        },
        {
            name: "Negative residual",
            input: { ...reference, income: "15000000" },
            scenario: "baseline",
            residual: "-3000000",
            ratio: [8n, 15n]
        },
        {
            name: "Exact decimal subtraction",
            input: {
                income: "100.10",
                expenses: "20.03",
                debts: "30.02",
                payment: "10.01"
            },
            scenario: "baseline",
            residual: "40.04",
            ratio: [4003n, 10010n]
        },
        {
            name: "Before first installment",
            input: { ...reference, payment: "0" },
            scenario: "baseline",
            residual: "12000000",
            ratio: [3n, 25n]
        },
        {
            name: "After existing debt maturity",
            input: { ...reference, debts: "2000000" },
            scenario: "baseline",
            residual: "8000000",
            ratio: [7n, 25n]
        }
    ];

    return tests.map(test => {
        const actual = calculateMonth(
            test.input,
            test.scenario
        );

        const expectedResidual =
            test.residual === null
                ? null
                : parseMoney(test.residual) * 100n;

        const residualMatched =
            actual.residual === expectedResidual;

        const ratioMatched = test.ratio === null
            ? actual.ratio === null
            : actual.ratio !== null &&
              actual.ratio.numerator * test.ratio[1] ===
              test.ratio[0] * actual.ratio.denominator;

        // Display exact residual in 1/10,000 VND units
        // for the decimal test.

        const exactDecimalTest =
            test.name === "Exact decimal subtraction";

        const expectedText = exactDecimalTest
            ? "R = 40.0400 VND"
            : `R = ${formatMoney(expectedResidual)}`;

        const actualText = exactDecimalTest
            ? `R units = ${actual.residual} / 10000 VND`
            : `R = ${formatMoney(actual.residual)}`;

        return {
            name: test.name,
            expected:
                expectedText +
                " | DSR: " +
                formatRatio(
                    test.ratio
                        ? {
                            numerator: test.ratio[0],
                            denominator: test.ratio[1]
                        }
                        : null
                ),
            actual:
                actualText +
                " | DSR: " +
                formatRatio(actual.ratio),
            passed: residualMatched && ratioMatched
        };
    });
}

const referenceResults = runReferenceTests();

function renderReferenceTests() {
    const tbody = $("testTable");

    tbody.replaceChildren();

    let passedCount = 0;

    for (const test of referenceResults) {
        if (test.passed) {
            passedCount++;
        }

        const row = appendRow(tbody, [
            test.name,
            test.expected,
            test.actual,
            ""
        ]);

        appendBadge(
            row.lastElementChild,
            test.passed ? "Passed" : "Failed",
            test.passed ? "success" : "danger"
        );
    }

    $("testCount").textContent =
        `${passedCount} / ${referenceResults.length} passed`;
}

// ==========================================
// 8. POLICY AND EVIDENCE VALIDATION
// ==========================================

function renderValidation() {
    const container = $("validationList");

    container.replaceChildren();

    const allPassed =
        referenceResults.every(test => test.passed);

    const validations = [
        {
            title: "Local arithmetic checks",
            detail: allPassed
                ? "All local reference checks matched."
                : "One or more local reference checks failed.",
            success: allPassed
        },
        ...blockers.map(blocker => ({
            ...blocker,
            success: false
        }))
    ];

    for (const item of validations) {
        const row = document.createElement("div");

        row.className =
            "validation-item " +
            (item.success ? "success" : "warning");

        const icon = document.createElement("i");

        icon.setAttribute(
            "data-lucide",
            item.success
                ? "check-circle"
                : "alert-triangle"
        );

        const content = document.createElement("div");

        const title = document.createElement("strong");
        title.textContent = item.title;

        const detail = document.createElement("p");
        detail.textContent = item.detail;

        content.append(title, detail);
        row.append(icon, content);
        container.appendChild(row);
    }

    window.lucide?.createIcons();
}

// ==========================================
// 9. LOCAL REVIEW STORAGE
// ==========================================

function readStorage(key) {
    try {
        return JSON.parse(
            sessionStorage.getItem(key) || "null"
        );
    } catch {
        return null;
    }
}

function loadReview() {
    const saved = readStorage(storageKey);

    if (
        saved &&
        saved.schemaVersion === 1 &&
        saved.caseId === demoCase.id &&
        saved.caseVersion === demoCase.version
    ) {
        reviewState = {
            ...reviewState,
            ...saved,
            checklist: saved.checklist || {},
            history: Array.isArray(saved.history)
                ? saved.history
                : []
        };
    }

    document.querySelectorAll("[data-check]")
        .forEach(checkbox => {
            checkbox.checked = Boolean(
                reviewState.checklist[checkbox.dataset.check]
            );
        });

    $("checkerNotes").value = reviewState.notes || "";
}

function collectReview() {
    document.querySelectorAll("[data-check]")
        .forEach(checkbox => {
            reviewState.checklist[checkbox.dataset.check] =
                checkbox.checked;
        });

    reviewState.notes = $("checkerNotes").value.trim();
}

function saveReview() {
    collectReview();

    try {
        sessionStorage.setItem(
            storageKey,
            JSON.stringify({
                ...reviewState,
                schemaVersion: 1,
                caseId: demoCase.id,
                caseVersion: demoCase.version,
                updatedAt: new Date().toISOString()
            })
        );

        $("saveMessage").textContent =
            "Saved locally for this session.";

        return true;

    } catch (error) {
        console.error(error);

        $("saveMessage").textContent =
            "Unable to save local review.";

        return false;
    }
}

// ==========================================
// 10. CALCULATION SIGN-OFF
// ==========================================

function getReviewBlockers() {
    const issues = blockers.map(item => item.title);

    const financialReview =
        readStorage(financialStorageKey);

    const documentReview =
        readStorage(documentStorageKey);

    if (financialReview?.status !== "CONFIRMED") {
        issues.push("Financial Review is not confirmed.");
    }

    if (documentReview?.sectionState !== "CONFIRMED") {
        issues.push("Document Review is not confirmed.");
    }

    if (referenceResults.some(test => !test.passed)) {
        issues.push("Reference calculation checks failed.");
    }

    return issues;
}

function updateReviewUI() {
    const checks = [
        ...document.querySelectorAll("[data-check]")
    ];

    const checked = checks.filter(item => item.checked).length;

    $("checklistCount").textContent =
        `${checked} / ${checks.length}`;

    $("reviewProgress").style.width =
        `${checked / checks.length * 100}%`;

    $("noteCount").textContent =
        `${$("checkerNotes").value.length} / 1000`;

    const financialReview =
        readStorage(financialStorageKey);

    const documentReview =
        readStorage(documentStorageKey);

    const locked =
        reviewState.status === "CORRECTION_REQUESTED" ||
        reviewState.status === "CONFIRMED" ||
        financialReview?.status === "CORRECTION_REQUESTED" ||
        documentReview?.sectionState === "CHANGES_REQUESTED";

    const issues = getReviewBlockers();

    $("confirmReview").disabled =
        locked ||
        checked !== checks.length ||
        issues.length > 0;

    $("requestCorrection").disabled = locked;
    $("saveDraft").disabled = locked;
    $("checkerNotes").disabled = locked;

    checks.forEach(check => {
        check.disabled = locked;
    });

    const status = $("reviewStatus");

    if (reviewState.status === "CORRECTION_REQUESTED") {
        status.textContent = "Correction Requested (Local)";
        status.className = "aff-badge warning";

    } else if (reviewState.status === "CONFIRMED") {
        status.textContent = "Confirmed (Local)";
        status.className = "aff-badge success";

    } else {
        status.textContent = "In Progress";
        status.className = "aff-badge purple";
    }

    $("signOffMessage").textContent = locked
        ? "Review is locked in this demo session."
        : issues.length > 0
            ? "Sign-off blocked: " + issues.join(" ")
            : "Complete the checklist before confirming.";
}

function renderCorrectionHistory() {
    const tbody = $("correctionTable");

    tbody.replaceChildren();

    if (reviewState.history.length === 0) {
        const row = appendRow(tbody, [
            "No local correction records."
        ]);

        row.firstElementChild.colSpan = 4;
        return;
    }

    for (const item of reviewState.history) {
        appendRow(tbody, [
            item.version,
            item.action,
            item.reason,
            new Date(item.createdAt).toLocaleString("en-GB")
        ]);
    }
}

function requestCorrection() {
    if ($("requestCorrection").disabled) {
        return;
    }

    collectReview();

    if (!reviewState.notes) {
        $("saveMessage").textContent =
            "Please enter a correction reason.";

        $("checkerNotes").focus();
        return;
    }

    const confirmed = window.confirm(
        "Save a local correction request for this demo version? " +
        "This will not send a request to the backend."
    );

    if (!confirmed) {
        return;
    }

    const previousStatus = reviewState.status;

    reviewState.status = "CORRECTION_REQUESTED";

    reviewState.history.unshift({
        version: demoCase.version,
        action: "Correction Requested (Local)",
        reason: reviewState.notes,
        createdAt: new Date().toISOString()
    });

    if (!saveReview()) {
        reviewState.status = previousStatus;
        reviewState.history.shift();
        return;
    }

    renderCorrectionHistory();
    updateReviewUI();
}

function confirmReview() {
    updateReviewUI();

    if ($("confirmReview").disabled) {
        return;
    }

    // Real sign-off requires backend authorization,
    // frozen version verification and audit persistence.
    // Do not simulate official completion.

    $("saveMessage").textContent =
        "Backend sign-off is not integrated.";
}

// ==========================================
// 11. PAGE INITIALIZATION
// ==========================================

async function initializePage() {
    window.lucide?.createIcons();

    const authorized = await requireRole("checker");

    if (!authorized) {
        return;
    }

    const params = new URLSearchParams(
        window.location.search
    );

    const caseId = params.get("id");
    const caseVersion = params.get("version");

    // Never show CASE-027 mock data for another case.

    if (
        caseId !== demoCase.id ||
        caseVersion !== demoCase.version
    ) {
        $("pageMessage").textContent =
            "No affordability demo data for this case/version. " +
            "Open CASE-027 V2 to view the demo.";

        return;
    }

    storageKey =
        `checkerAffordabilityReview:${caseId}:${caseVersion}`;

    financialStorageKey =
        `checkerFinancialReview:${caseId}:${caseVersion}`;

    documentStorageKey =
        `checkerDocumentReview:${caseId}:${caseVersion}`;

    const query = new URLSearchParams({
        id: caseId,
        version: caseVersion
    });

    $("caseId").textContent = demoCase.id;
    $("customerName").textContent = demoCase.customer;
    $("caseVersion").textContent = demoCase.version;

    $("documentLink").href =
        `./document-review.html?${query}`;

    $("financialLink").href =
        `./financial-review.html?${query}`;

    $("backToFinancial").href =
        `./financial-review.html?${query}`;

    loadReview();

    renderFinancialInputs();
    renderMonthlyAnalysis();
    renderScenarioComparison();
    renderReferenceTests();
    renderValidation();
    renderCorrectionHistory();

    document.querySelectorAll("[data-scenario]")
        .forEach(button => {
            button.addEventListener("click", () => {
                selectedScenario = button.dataset.scenario;
                renderMonthlyAnalysis();
            });
        });

    document.querySelectorAll("[data-check]")
        .forEach(checkbox => {
            checkbox.addEventListener(
                "change",
                updateReviewUI
            );
        });

    $("checkerNotes").addEventListener(
        "input",
        updateReviewUI
    );

    $("saveDraft").addEventListener("click", saveReview);

    $("requestCorrection").addEventListener(
        "click",
        requestCorrection
    );

    $("confirmReview").addEventListener(
        "click",
        confirmReview
    );

    updateReviewUI();

    $("pageMessage").hidden = true;
    $("analysisWorkspace").hidden = false;

    window.lucide?.createIcons();

    console.log("Checker Affordability Analysis loaded");
}

window.addEventListener("DOMContentLoaded", () => {
    initializePage().catch(error => {
        console.error("Affordability Analysis error:", error);

        $("pageMessage").hidden = false;
        $("pageMessage").textContent =
            "Unable to load affordability analysis.";
    });
});
