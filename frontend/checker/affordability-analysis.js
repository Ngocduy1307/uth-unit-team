
// ================= IMPORTS =================

import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

// ================= STATE =================

const $ = id => document.getElementById(id);

let cases = [];
let selectedCase = null;
let selectedScenario = "baseline";
let requestId = 0;

// ================= API =================

async function getCases() {
    const data = await apiRequest("/dossiers");

    if (!Array.isArray(data)) {
        throw new Error("Invalid dossier response.");
    }

    return data;
}

async function getSnapshots(id) {
    const data = await apiRequest(
        `/dossiers/${encodeURIComponent(id)}/snapshots`
    );

    if (!Array.isArray(data)) {
        throw new Error("Invalid snapshot response.");
    }

    return data;
}

// ================= FORMAT =================

function number(value) {
    if (
        value == null ||
        value === "" ||
        typeof value === "boolean"
    ) {
        return null;
    }

    const result = Number(value);

    return Number.isFinite(result) ? result : null;
}

function money(value) {
    const amount = number(value);

    if (amount === null) return "—";

    return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: 2
    }).format(amount) + " VND";
}

function percent(value) {
    const ratio = number(value);

    if (ratio === null) return "—";

    return new Intl.NumberFormat("en-US", {
        style: "percent",
        maximumFractionDigits: 2
    }).format(ratio);
}

function formatRatio(value, income) {
    const i = number(income);

    if (i === null) return "—";

    if (i <= 0) return "Undefined";

    return percent(value);
}

function setText(id, value) {
    const element = $(id);

    if (element) {
        element.textContent = value ?? "—";
    }
}

function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleString("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh"
    });
}

function showMessage(message, error = false) {
    setText("pageMessage", message);

    $("pageMessage").classList.toggle("error", error);
}

// ================= RESET =================

function resetAnalysis() {
    const fields = [
        "snapshotVersion",
        "eligibleIncome",
        "livingExpenses",
        "existingDebt",
        "proposedPayment",
        "baselineR",
        "baselineQ",
        "stress1R",
        "stress1Q",
        "stress2R",
        "stress2Q",
        "maxDti",
        "minResidual",
        "policyStatus"
    ];

    fields.forEach(id => {
        setText(id, "—");

        $(id)?.classList.remove(
            "aff-positive",
            "aff-negative",
            "aff-conditional"
        );
    });

    setText("policyNotes", "No assessment available.");
    setText("calculationInfo", "");
    setText("worstMonth", "Unavailable");

    renderMonthlyState(false);
}

// ================= CURRENT USER =================

async function loadCurrentUser() {
    try {
        const user = await apiRequest("/auth/me");

        setText(
            "checkerName",
            user?.employeeId || user?.fullName || "Checker"
        );

    } catch (error) {
        console.error("Unable to load current user:", error);
    }
}

// ================= CASE SELECTOR =================

function renderCaseOptions() {
    const select = $("caseSelect");

    select.replaceChildren(
        new Option("Select a case", "")
    );

    cases.forEach(item => {
        const label =
            `${item.applicationId || item.id} — ` +
            `${item.applicantName || "Unknown customer"}`;

        select.add(new Option(label, item.id));
    });
}

function getSelectedId() {
    const params = new URLSearchParams(location.search);

    return params.get("id");
}

function updateCaseContext(item) {
    const url = new URL(location.href);

    url.searchParams.delete("id");
    url.searchParams.delete("version");

    if (!item) {
        sessionStorage.removeItem("checkerSelectedCase");

        history.replaceState(null, "", url);

        $("financialLink").href = "./financial-review.html";

        return;
    }

    const params = new URLSearchParams({
        id: item.id
    });

    // Dossier version is different from snapshotVersion.
    if (item.version != null) {
        params.set("version", String(item.version));
    }

    sessionStorage.setItem(
        "checkerSelectedCase",
        JSON.stringify({
            id: item.id,
            version: item.version ?? null
        })
    );

    params.forEach((value, key) => {
        url.searchParams.set(key, value);
    });

    history.replaceState(null, "", url);

    $("financialLink").href =
        `./financial-review.html?${params.toString()}`;
}

// ================= CASE INFORMATION =================

function renderCaseInfo(item) {
    setText("caseId", item?.applicationId || item?.id);
    setText("customerName", item?.applicantName);

    setText(
        "caseStatus",
        item?.status?.replaceAll("_", " ")
    );
}

// ================= FINANCIAL INPUTS =================

function renderFinancialInputs(snapshot) {
    setText(
        "eligibleIncome",
        money(snapshot.eligibleNetIncome)
    );

    setText(
        "livingExpenses",
        money(snapshot.effectiveLivingExpenses)
    );

    setText(
        "existingDebt",
        money(snapshot.existingDebtService)
    );

    setText(
        "proposedPayment",
        money(snapshot.proposedLoanPayment)
    );

    setText(
        "snapshotVersion",
        snapshot.snapshotVersion == null
            ? "—"
            : `V${snapshot.snapshotVersion}`
    );
}

// ================= SCENARIOS =================

function renderResidual(id, value) {
    const amount = number(value);

    setText(id, money(amount));

    $(id).classList.toggle(
        "aff-negative",
        amount !== null && amount < 0
    );
}

function renderScenarios(snapshot) {
    const income = number(snapshot.eligibleNetIncome);

    // Display stored backend results.
    // Do not calculate new official results in Checker.

    renderResidual("baselineR", snapshot.baselineResidual);
    renderResidual("stress1R", snapshot.stress1Residual);
    renderResidual("stress2R", snapshot.stress2Residual);

    setText(
        "baselineQ",
        formatRatio(snapshot.baselineDti, income)
    );

    setText(
        "stress1Q",
        formatRatio(snapshot.stress1Dti, income)
    );

    setText(
        "stress2Q",
        formatRatio(snapshot.stress2Dti, income)
    );
}

// ================= MONTHLY ANALYSIS =================

function renderMonthlyState(hasSnapshot) {
    document.querySelectorAll("[data-scenario]")
        .forEach(button => {
            const active =
                button.dataset.scenario === selectedScenario;

            button.classList.toggle("active", active);

            button.setAttribute(
                "aria-pressed",
                String(active)
            );
        });

    setText(
        "monthlyMessage",
        hasSnapshot
            ? "Monthly residual, DTI and repayment schedule are not provided by the current API."
            : "No monthly analysis available."
    );

    setText("worstMonth", "Unavailable");
}

// ================= POLICY =================

function renderPolicy(snapshot) {
    setText("maxDti", percent(snapshot.maxDtiLimit));

    setText(
        "minResidual",
        money(snapshot.minResidualLimit)
    );

    const status = String(
        snapshot.policyStatus || ""
    ).toUpperCase();

    setText("policyStatus", status || "—");

    $("policyStatus").classList.toggle(
        "aff-positive",
        status === "PASS"
    );

    $("policyStatus").classList.toggle(
        "aff-negative",
        status === "FAIL"
    );

    $("policyStatus").classList.toggle(
        "aff-conditional",
        status === "CONDITIONAL"
    );

    const notes = [
        snapshot.policyNotes,
        "Backend assessment only. Not a credit approval.",
        "Declared living expenses: " + money(snapshot.declaredLivingExpenses) + ".",
        "Living expense floor: " + money(snapshot.floorLivingExpenses) + ".",
        "Proposed loan amount: " + money(snapshot.proposedLoanAmount) + ".",
        "Proposed loan tenor: " + (
            snapshot.proposedLoanTenorMonths == null
                ? "Unavailable"
                : snapshot.proposedLoanTenorMonths + " months"
        ) + "."
    ].filter(Boolean);

    const income = number(snapshot.eligibleNetIncome);

    if (income !== null && income <= 0) {
        notes.push(
            "DTI is undefined for non-positive income. " +
            "Backend policy status requires verification."
        );
    }

    notes.push(
        "Monthly breakdown and bank repayment schedule " +
        "verification are not available in this snapshot."
    );

    setText("policyNotes", notes.join(" "));

    setText(
        "calculationInfo",
        `Formula: ${snapshot.formulaVersion || "—"} | ` +
        `Calculated by: ${snapshot.calculatedBy || "—"} | ` +
        `Created: ${formatDate(snapshot.createdAt)}`
    );
}

// ================= RENDER SNAPSHOT =================

let currentSnapshot = null;

function renderSnapshot(snapshot) {
    currentSnapshot = snapshot;

    renderFinancialInputs(snapshot);
    renderScenarios(snapshot);
    renderMonthlyState(true);
    renderPolicy(snapshot);
}

// ================= LOAD ANALYSIS =================

async function loadAnalysis(id) {
    const currentRequest = ++requestId;

    selectedCase = cases.find(item => item.id === id) || null;

    currentSnapshot = null;

    resetAnalysis();
    renderCaseInfo(selectedCase);

    updateCaseContext(selectedCase);

    if (!selectedCase) {
        showMessage(
            cases.length
                ? "Select a case to view affordability results."
                : "No submitted cases available."
        );

        return;
    }

    showMessage("Loading affordability results...");

    try {
        const snapshots = await getSnapshots(selectedCase.id);

        // Prevent outdated responses from replacing another case.
        if (currentRequest !== requestId) return;

        if (!snapshots.length) {
            showMessage(
                "No affordability assessment has been created for this case."
            );

            return;
        }

        const validSnapshots = snapshots.filter(
            item => item?.dossierId === id && number(item.snapshotVersion) !== null
        );

        if (!validSnapshots.length) {
            throw new Error("Snapshot does not match selected case.");
        }

        const latest = [...validSnapshots].sort(
            (a, b) =>
                Number(b.snapshotVersion) -
                Number(a.snapshotVersion)
        )[0];

        renderSnapshot(latest);

        showMessage(
            "Latest stored assessment loaded. Read-only Checker view. " +
            "The API does not identify the associated dossier submission version."
        );

    } catch (error) {
        if (currentRequest !== requestId) return;

        console.error("Affordability error:", error);

        showMessage(
            "Unable to load affordability results. Please refresh.",
            true
        );
    }
}

// ================= LOAD CASES =================

async function loadCases() {
    ++requestId;

    $("refreshBtn").disabled = true;
    $("caseSelect").disabled = true;

    currentSnapshot = null;

    resetAnalysis();
    renderCaseInfo(null);

    showMessage("Loading cases...");

    try {
        const previousId =
            $("caseSelect").value || getSelectedId();

        const data = await getCases();

        cases = data.filter(
            item => item?.id && String(item.status || "").toUpperCase() !== "DRAFT"
        );

        renderCaseOptions();

        const exists = cases.some(
            item => item.id === previousId
        );

        $("caseSelect").value = exists ? previousId : "";

        await loadAnalysis($("caseSelect").value);

    } catch (error) {
        console.error("Unable to load cases:", error);

        cases = [];
        selectedCase = null;

        renderCaseOptions();

        showMessage(
            "Unable to load cases. Check the backend connection.",
            true
        );

    } finally {
        $("refreshBtn").disabled = false;
        $("caseSelect").disabled = false;
    }
}

// ================= INITIALIZE =================

async function initializePage() {
    const authorized = await requireRole("checker");

    if (!authorized) return;

    window.lucide?.createIcons();

    $("caseSelect").addEventListener("change", event => {
        loadAnalysis(event.target.value);
    });

    $("refreshBtn").addEventListener("click", loadCases);

    document.querySelectorAll("[data-scenario]")
        .forEach(button => {
            button.addEventListener("click", () => {
                selectedScenario = button.dataset.scenario;

                renderMonthlyState(Boolean(currentSnapshot));
            });
        });

    await Promise.all([
        loadCurrentUser(),
        loadCases()
    ]);
}

window.addEventListener("DOMContentLoaded", () => {
    initializePage().catch(error => {
        console.error(error);

        showMessage(
            "Unable to initialize Affordability Analysis.",
            true
        );
    });
});
