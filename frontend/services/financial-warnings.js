// KAN-404: display-only interpretation of Backend evidence and status.
// Unknown is not zero; Blocked is not a credit rejection.
export const flag = value => String(value ?? "").trim().toUpperCase();
export const hasNumber = value => (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value));
const arr = value => Array.isArray(value) ? value : [];
const issue = (level, text) => ({ level, text });
const describe = value => typeof value === "string" ? value : value && [value.domain, value.code, value.period, value.description || value.message, value.requiredAction].filter(v => typeof v === "string" || typeof v === "number").join(" · ");
const reasons = (values, level) => arr(values).map(describe).filter(Boolean).map(text => issue(level, text));
const blockedOutcome = value => ["BLOCKED","INSUFFICIENT_EVIDENCE","OUT_OF_SCOPE","HOLD_INSUFFICIENT_EVIDENCE","ROUTE_OUT_OF_SCOPE","ROUTE_MANUAL_REVIEW","MANUAL_REVIEW"].includes(flag(value));
export function incomeIssues(summary) {
    if (!summary) return [issue("Unknown","Income summary unavailable.")];
    const out = [];
    const status = flag(summary.dmnGateStatus);
    if (["INSUFFICIENT_EVIDENCE","NEEDS_MAKER_CONFIRMATION","BLOCKED"].includes(status)) out.push(issue("Blocked",summary.dmnGateMessage || status));
    else if (!["READY","READY_FOR_AFFORDABILITY"].includes(status)) out.push(issue("Unknown",summary.dmnGateMessage || "Income readiness has not been confirmed."));
    if (!hasNumber(summary.eligibleMonthlyIncome)) out.push(issue("Unknown","Eligible monthly income was not returned."));
    else if (Number(summary.eligibleMonthlyIncome)<=0) out.push(issue("Blocked","Positive eligible income is not available for affordability submission."));
    if (!hasNumber(summary.verifiedMonths) || !hasNumber(summary.requiredMonths)) out.push(issue("Unknown","Verified income coverage was not returned."));
    else if (Number(summary.verifiedMonths)<Number(summary.requiredMonths) && status!=="INSUFFICIENT_EVIDENCE") out.push(issue("Blocked","Income evidence covers "+summary.verifiedMonths+"/"+summary.requiredMonths+" required months."));
    if (arr(summary.monthlyBreakdown).some(m=>!hasNumber(m?.eligibleAmount))) out.push(issue("Unknown","One or more monthly eligible income values are missing."));
    return out;
}
export function obligationIssues(summary) {
    if (!summary) return [issue("Unknown","Expense and debt records unavailable.")];
    const out=[];
    for (const [key,label,fields] of [
        ["expenses","Expense",["amount","monthlyEquivalent"]],
        ["debts","Debt",["monthlyPayment","outstandingBalance"]],
        ["payrollDeductions","Payroll deduction",["amount"]]
    ]) {
        if (!Array.isArray(summary[key]) || !summary[key].length) out.push(issue("Unknown",label+" register has no returned records; this does not establish zero actual obligations."));
        else if (summary[key].some(row=>fields.some(field=>!hasNumber(row?.[field])))) out.push(issue("Unknown",label+" register contains missing amounts."));
    }
    if (["totalMonthlyExpenses","totalMonthlyDebtPayments","totalPayrollDeductions","totalMonthlyObligations"].some(k=>!hasNumber(summary[k]))) out.push(issue("Unknown","One or more financial totals are unavailable."));
    return out;
}
export function calculationIssues(snapshot, source) {
    if (!snapshot) return [issue("Unknown","No stored calculation selected. Results have not been established.")];
    const calc = source==="v2" ? snapshot.calculationResult : snapshot;
    if (!calc) return [issue("Unknown","Calculation result is missing.")];
    const out=[];
    const outcome=flag(source==="snapshots"?calc.policyStatus:calc.policyOutcome);
    const status=flag(calc.status || snapshot.calculationStatus);
    if (blockedOutcome(outcome)) out.push(issue("Blocked","Backend policy outcome: "+outcome+"."));
    else if (!outcome || ["UNKNOWN","PENDING","NOT_EVALUATED"].includes(outcome)) out.push(issue("Unknown","Policy outcome not established."));
    if (["STALE","FAILED","BLOCKED"].includes(status) || snapshot.stale===true || ["SUPERSEDED","REOPENED"].includes(flag(snapshot.lifecycleState))) out.push(issue("Blocked","This stored result is not current or usable for formal release ("+(snapshot.stale===true?"STALE":status||snapshot.lifecycleState)+")."));
    else if (status==="NOT_CALCULATED") out.push(issue("Unknown","No calculation has been completed."));
    if (calc.failureReason) out.push(issue("Blocked",String(calc.failureReason)));
    out.push(...reasons(calc.blockingReasons,"Blocked"),...reasons(calc.blockingRuleHits,"Blocked"));
    if (source==="v2") {
        const validation=snapshot.validationReport, ledger=snapshot.incomeLedgerResult;
        if (validation?.canProceedToFormalCalculation===false) out.push(issue("Blocked","Backend input validation prevents formal calculation."));
        out.push(...reasons(validation?.errors,"Blocked"),...reasons(validation?.warnings,"Warning"));
        if (ledger?.ledgerReady===false) out.push(issue("Blocked","Six-month income ledger is not ready."));
        out.push(...reasons(ledger?.blockingReasons,"Blocked"));
        for (const month of arr(ledger?.monthlyEntries)) if (flag(month?.status)==="MISSING_UNKNOWN") out.push(issue("Unknown","Income ledger month "+(typeof month.month==="string"?month.month:month.month?.year && month.month?.monthValue?month.month.year+"-"+String(month.month.monthValue).padStart(2,"0"):"unavailable")+": MISSING_UNKNOWN."));
    }
    return out;
}
export function gateIssues(gate, missing="Formal release gate unavailable or unconfirmed.") {
    if (!gate || typeof gate.formalReleaseAllowed !== "boolean") return [issue("Unknown",missing)];
    const out=[];
    if (gate.formalReleaseAllowed===false) out.push(issue("Blocked","Formal release not allowed"+(gate.decision?" ("+gate.decision+")":"")+"."));
    out.push(...reasons(gate.blockedReasons,"Blocked"),...reasons(gate.advisoryWarnings,"Warning"));
    return out;
}
export function warningPanel(issues) {
    const valid=issues.filter(v=>v && v.text);
    if(!valid.length)return null;
    const panel=document.createElement("div");
    panel.className="kan404-warnings";
    panel.setAttribute("role","status");
    for(const level of ["Blocked","Unknown","Warning"]){
        const messages=[...new Set(valid.filter(v=>v.level===level).map(v=>v.text))];
        if(!messages.length)continue;
        const group=document.createElement("div");
        group.className="kan404-warning kan404-"+level.toLowerCase();
        const heading=document.createElement("strong");heading.textContent=level;
        const list=document.createElement("ul");
        for(const msg of messages){const li=document.createElement("li");li.textContent=msg;list.append(li);}
        group.append(heading,list);panel.append(group);
    }
    return panel;
}
export function showFinancialWarnings(anchor, issues, key) {
    if(!anchor)return;
    const id="kan404-"+key;
    document.getElementById(id)?.remove();
    const panel=warningPanel(issues);
    if(panel){panel.id=id;anchor.after(panel);}
}
