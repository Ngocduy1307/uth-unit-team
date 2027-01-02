// KAN-406: presentation and comparisons only; never recalculate affordability.
const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
const present = value => value != null && String(value).trim() !== "";
const number = value => (typeof value === "number" || (typeof value === "string" && value.trim() !== ""))
    && Number.isFinite(Number(value)) ? Number(value) : null;
const code = value => present(value) ? String(value).trim().toUpperCase() : "";
const version = value => present(value) && !["UNKNOWN", "N/A"].includes(code(value))
    ? String(value).trim().replace(/^v/i, "") : null;
const policy = value => present(value) && !["UNKNOWN", "N/A"].includes(code(value))
    ? String(value).trim() : null;

export function reportMoney(value) {
    const n = number(value);
    return n === null ? "Unknown" : money.format(n) + " VND";
}

export function reportRatio(scenario) {
    const income = number(scenario?.adjustedIncome);
    const ratio = number(scenario?.dtiQt);
    return income === null || income <= 0 || ratio === null ? "Unknown" : percent.format(ratio);
}

export const reportScenarios = [
    { label: "Baseline", aliases: ["BASE", "BASELINE"] },
    { label: "Stress 1", aliases: ["STRESS_1", "STRESS1"] },
    { label: "Stress 2", aliases: ["STRESS_2", "STRESS2"] }
];

export function reportScenarioRows(report) {
    const rows = Array.isArray(report?.scenarios) ? report.scenarios : [];
    return reportScenarios.map(({ label, aliases }) => {
        const s = rows.find(row => aliases.includes(code(row?.scenarioType)));
        return [label, reportMoney(s?.adjustedIncome), reportMoney(s?.effectiveExpense),
            reportMoney(s?.totalDebtService), reportMoney(s?.residualRt), reportRatio(s),
            present(s?.policyStatus) ? String(s.policyStatus) : "Unknown"];
    });
}

// Compare only fields that actually exist in Case Details. Missing is not zero.
export function compareCaseReport(dossier, income, report) {
    const issues = [];
    const compare = (label, a, b, normalize) => {
        const left = normalize(a), right = normalize(b);
        if (left == null || right == null) {
            issues.push({ level: "Unknown", text: label + ": comparison unavailable." });
        } else if (left !== right) {
            issues.push({ level: "Warning", text: label + " differs between Case Details and Report Preview. Refresh the case before comparing reports." });
        }
    };
    const identity = v => present(v) ? String(v).trim() : null;
    compare("Application ID", dossier?.applicationId, report?.applicationId, identity);
    compare("Dossier version", dossier?.version, report?.dossierVersion, version);
    compare("Eligible monthly income", income?.eligibleMonthlyIncome, report?.eligibleMonthlyIncome, number);
    compare("Verified months", income?.verifiedMonths, report?.verifiedMonths, number);
    if (dossier?.submittedAnalysisVersion != null || report?.submittedAnalysisVersion != null) {
        compare("Submitted analysis version", dossier?.submittedAnalysisVersion, report?.submittedAnalysisVersion, version);
    }
    if (dossier?.submittedAnalysisVersion != null) {
        compare("Report analysis versus submitted analysis", dossier.submittedAnalysisVersion, report?.analysisVersion, version);
    }
    return issues;
}

// A matching version header is metadata evidence, not proof that PDF amounts match.
export function compareExportVersions(expected, actual) {
    if (!expected) return { status: "unverified", message: "No same-mode Report Preview available for version comparison." };
    const pairs = [
        ["Analysis version", version(expected.analysisVersion), version(actual?.analysisVersion)],
        ["Policy version", policy(expected.policyVersionCode), policy(actual?.policyVersion)]
    ];
    const mismatches = pairs.filter(([, a, b]) => a !== null && b !== null && a !== b).map(([label]) => label);
    if (mismatches.length) return { status: "mismatch", message: mismatches.join(" and ") + " differ from Report Preview. Refresh and reopen the preview before exporting." };
    if (pairs.some(([, a, b]) => a === null || b === null)) return { status: "unverified", message: "Analysis or policy version unavailable; PDF version match not verified." };
    return { status: "matched", message: "Analysis and policy versions match Report Preview. Financial values still require PDF comparison." };
}
