
// ================= IMPORTS =================

import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

// ================= STATE =================

const $ = id => document.getElementById(id);

let cases = [];
let selectedCase = null;
let selectedScenario = "baseline";
let requestId = 0;
let versions = [], activeSource = "calculations", currentSnapshot = null, selectionId = 0;

// ================= API =================

async function getCases() {
    const data = await apiRequest("/dossiers");

    if (!Array.isArray(data)) {
        throw new Error("Invalid dossier response.");
    }

    return data;
}

function sourcePath(id, source) {
    const encoded=encodeURIComponent(id);
    return source==="v2" ? "/financial/v2/dossiers/"+encoded+"/versions" :
        "/dossiers/"+encoded+"/"+source;
}
function versionOf(item, source=activeSource) {
    return source==="snapshots" ? item.snapshotVersion : item.analysisVersion;
}
async function getVersions(id, source) {
    const data=await apiRequest(sourcePath(id,source));
    if(!Array.isArray(data)||data.some(item=>!item||item.dossierId!==id||!Number.isInteger(Number(versionOf(item,source)))||versionOf(item,source)==null))
        throw new Error("Invalid version history response.");
    return [...data].sort((a,b)=>Number(versionOf(b,source))-Number(versionOf(a,source)));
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

    setText("inputsMessage","");
    $("v2Details").hidden = true;
    setText("gateMessage","Not available.");
    setText("gateDetails","");
    setText("explanationMessage","");
    setText("explanationText","");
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

const scenarioKeys={baseline:["BASELINE","BASE"],stress1:["STRESS_1","STRESS1"],stress2:["STRESS_2","STRESS2"]};
function scenarioFrom(snapshot,key,source=activeSource){
    const keys=scenarioKeys[key];
    if(source==="calculations")return Array.isArray(snapshot?.scenarios)?
        snapshot.scenarios.find(s=>keys.includes(String(s?.scenarioType||"").toUpperCase())):null;
    if(source==="v2"){
        const scenarios=snapshot?.calculationResult?.scenarios;
        return keys.map(k=>scenarios?.[k]).find(Boolean)||null;
    }
    return null;
}
function exactRatio(value,undefinedFlag=false) {
    if(undefinedFlag===true)return "Undefined";
    const n=number(value?.numerator),d=number(value?.denominator);
    // Formatting only; no policy comparisons or recalculation of official values.
    return n!==null&&d!==null&&d>0 ? percent(n/d) : "—";
}
function monthText(value){
    if(typeof value==="string")return value;
    if(value&&Number.isInteger(value.year)&&Number.isInteger(value.monthValue))return value.year+"-"+String(value.monthValue).padStart(2,"0");
    return "—";
}
function renderMonthlyState(hasSnapshot) {
    document.querySelectorAll("[data-scenario]").forEach(button=>{
        const active=button.dataset.scenario===selectedScenario;
        button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active));
    });
    const body=$("monthlyRows");body.replaceChildren();
    const scenario=hasSnapshot&&activeSource==="v2"?scenarioFrom(currentSnapshot,selectedScenario):null;
    const list=scenario?.monthlyResults;
    if(!Array.isArray(list)||!list.length){
        const row=document.createElement("tr"),td=document.createElement("td");
        td.colSpan=7;td.className="aff-empty";
        td.textContent=hasSnapshot?"Monthly breakdown unavailable from this result.":"No monthly analysis available.";
        row.append(td);body.append(row);setText("worstMonth","Unavailable");return;
    }
    for(const m of list){
        const row=document.createElement("tr");
        for(const value of [monthText(m.month),money(m.adjustedIncome),money(m.effectiveExpense),money(m.existingDebtService),money(m.proposedLoanPayment),money(m.displayResidualVnd??m.exactResidual),exactRatio(m.exactRatio,m.ratioUndefined)]){
            const td=document.createElement("td");td.textContent=value;row.append(td);
        }
        body.append(row);
    }
    setText("worstMonth",Array.isArray(scenario.minResidualMonths)&&scenario.minResidualMonths.length?scenario.minResidualMonths.map(monthText).join(", "):"Unavailable");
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

function renderStored(snapshot) {
    currentSnapshot=null;
    resetAnalysis();
    currentSnapshot=snapshot;
    if(activeSource==="snapshots"){
        renderFinancialInputs(snapshot);renderScenarios(snapshot);renderPolicy(snapshot);
        renderMonthlyState(true);
        setText("inputsMessage","Stored legacy snapshot; associated submission version is not supplied.");
        return;
    }
    setText("snapshotVersion","V"+snapshot.analysisVersion);
    if(activeSource==="calculations"){
        renderFinancialInputs({...snapshot,snapshotVersion:snapshot.analysisVersion});
        for(const key of Object.keys(scenarioKeys)){
            const s=scenarioFrom(snapshot,key);
            renderResidual(key+"R",s?.residualRt);
            setText(key+"Q",s&&number(s.adjustedIncome)!==null&&number(s.adjustedIncome)<=0?"Undefined":percent(s?.dtiQt));
        }
        setText("policyStatus",snapshot.policyOutcome);
        setText("policyNotes",[snapshot.status?"Result status: "+snapshot.status:"",snapshot.stale?"Stale result. Verify current data.":"",snapshot.failureReason,snapshot.dossierVersion!=null?"Source dossier version: "+snapshot.dossierVersion:"","Policy thresholds not supplied by this response. Backend result only."].filter(Boolean).join(" · "));
        setText("calculationInfo","Policy: "+(snapshot.policyVersionCode||snapshot.policyVersionId||"—")+" | Created by: "+(snapshot.createdBy||"—")+" | "+formatDate(snapshot.createdAt));
        setText("inputsMessage","KAN-209 stored inputs and scenario results.");
    }else{
        const base=scenarioFrom(snapshot,"baseline");
        const months=Array.isArray(base?.monthlyResults)?base.monthlyResults:[];
        const m=months[0];
        if(m){
            setText("eligibleIncome",money(m.adjustedIncome));setText("livingExpenses",money(m.effectiveExpense));
            setText("existingDebt",money(m.existingDebtService));setText("proposedPayment",money(m.proposedLoanPayment));
        }
        setText("inputsMessage",m?"V2 cards show the first stored baseline month ("+monthText(m.month)+"). Scenario comparison shows worst residual and maximum defined ratio, which may occur in different months.":"No baseline monthly inputs available.");
        for(const key of Object.keys(scenarioKeys)){
            const s=scenarioFrom(snapshot,key);
            renderResidual(key+"R",s?.displayMinResidualVnd??s?.minResidual);
            setText(key+"Q",exactRatio(s?.maxRatio,!s?.maxRatio&&Boolean(s?.undefinedRatioMonths?.length)));
        }
        setText("policyStatus",snapshot.calculationResult?.policyOutcome);
        const notes=[snapshot.lifecycleState?"Lifecycle: "+snapshot.lifecycleState:"",snapshot.changeReason,
            ...(Array.isArray(snapshot.calculationResult?.blockingReasons)?snapshot.calculationResult.blockingReasons:[]),
            "Policy limit fields unavailable. Exact ratios are formatted for display only."];
        setText("policyNotes",notes.filter(Boolean).join(" · "));
        setText("calculationInfo",["Policy: "+(snapshot.policyVersion||"—"),"Code: "+(snapshot.codeVersion||"—"),"Input hash: "+(snapshot.inputHash||"—"),"Run: "+(snapshot.calculationRunId||"—"),"Created: "+formatDate(snapshot.createdAt)].join(" | "));
        $("v2Details").hidden=false;
    }
    renderMonthlyState(true);
}
function sameSnapshot(report,snapshot){
    return report?.dossierId===snapshot.dossierId&&String(report.analysisVersion)===String(snapshot.analysisVersion)&&
        Boolean(snapshot.inputSnapshotId)&&report.inputSnapshotId===snapshot.inputSnapshotId;
}
async function showVersion(){
    const turn=++selectionId,request=requestId;
    const chosen=versions.find(v=>String(versionOf(v))===$("versionSelect").value);
    if(!chosen)return;
    renderStored(chosen);
    if(activeSource!=="v2")return;
    const latest=versions[0];
    if(chosen!==latest){
        setText("gateMessage","Gate and explanation endpoints are latest-version only.");
        setText("explanationMessage","Select the newest V2 version to view explanation.");return;
    }
    setText("gateMessage","Loading latest gate...");
    setText("explanationMessage","Loading latest explanation...");
    const base=sourcePath(chosen.dossierId,"v2")+"/latest";
    const [gate,explanation]=await Promise.allSettled([apiRequest(base+"/gate-status"),apiRequest(base+"/explanation")]);
    if(turn!==selectionId||request!==requestId||currentSnapshot!==chosen)return;
    if(gate.status==="fulfilled"&&sameSnapshot(gate.value,chosen)){
        const g=gate.value;
        setText("gateMessage",["Decision: "+(g.decision||"—"),"Formal release: "+(g.formalReleaseAllowed===true?"Allowed":g.formalReleaseAllowed===false?"Not allowed":"Unavailable"),"Provisional only: "+(g.provisionalOnly===true?"Yes":g.provisionalOnly===false?"No":"Unavailable")].join(" · "));
        const reasons=Array.isArray(g.blockedReasons)?g.blockedReasons:[];
        const warnings=Array.isArray(g.advisoryWarnings)?g.advisoryWarnings:[];
        setText("gateDetails",[...reasons.map(r=>[r.domain,r.code,monthText(r.period),r.description,r.requiredAction].filter(Boolean).join(" · ")),...warnings].join("\n"));
    }else setText("gateMessage","Gate unavailable or does not match the selected snapshot.");
    if(explanation.status==="fulfilled"&&sameSnapshot(explanation.value,chosen)&&Boolean(chosen.inputHash)&&Boolean(chosen.calculationRunId)&&explanation.value.inputHash===chosen.inputHash&&explanation.value.calculationRunId===chosen.calculationRunId){
        const e=explanation.value;
        setText("explanationMessage","Backend explanation · Template "+(e.templateVersion||"—"));
        setText("explanationText",e.renderedNarrative||[e.incomeBridgeSection,e.excludedItemsSection,e.liabilityAndEvidenceGapsSection,e.scenarioNarrativeSection,e.complianceNotice].filter(Boolean).join("\n\n")||"No narrative returned.");
    }else setText("explanationMessage","Explanation unavailable or does not match the selected snapshot.");
}
async function loadAnalysis(id){
    const ticket=++requestId;
    ++selectionId;
    activeSource=$("sourceSelect").value;
    selectedCase=cases.find(item=>item.id===id)||null;
    versions=[];currentSnapshot=null;selectedScenario="baseline";
    $("versionSelect").replaceChildren(new Option("Select a version",""));$("versionSelect").disabled=true;
    resetAnalysis();renderCaseInfo(selectedCase);updateCaseContext(selectedCase);
    setText("sourceMessage",selectedCase?"Loading version history...":"Select a case to load stored results.");
    if(!selectedCase){showMessage(cases.length?"Select a case to view affordability results.":"No submitted cases available.");return;}
    showMessage("Loading affordability results...");
    try{
        const list=await getVersions(id,activeSource);
        if(ticket!==requestId)return;
        versions=list;
        if(!list.length){setText("sourceMessage","No versions returned for this source.");showMessage("No stored results in this source.");return;}
        const select=$("versionSelect");
        select.replaceChildren();
        for(const item of list)select.add(new Option("V"+versionOf(item)+(item===list[0]?" (latest)":"")+(item.stale?" · stale":""),String(versionOf(item))));
        select.value=String(versionOf(list[0]));select.disabled=false;
        setText("sourceMessage",list.length+" stored version(s). Source-specific history; version numbers are not interchangeable.");
        showMessage("Stored assessment loaded. Read-only Checker view.");
        await showVersion();
    }catch(error){
        if(ticket!==requestId)return;
        console.error("Affordability error:",error);
        setText("sourceMessage","Selected source unavailable. Choose another source or refresh.");
        showMessage("Unable to load affordability results. Please refresh.",true);
    }
}

// ================= LOAD CASES =================

async function loadCases() {
    ++requestId;

    $("refreshBtn").disabled = true;
    $("caseSelect").disabled = true;
    $("sourceSelect").disabled = true;
    $("versionSelect").disabled = true;
    versions=[]; ++selectionId;
    $("versionSelect").replaceChildren(new Option("Select a version",""));
    setText("sourceMessage","Loading cases...");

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
        setText("sourceMessage","Case list unavailable.");

        showMessage(
            "Unable to load cases. Check the backend connection.",
            true
        );

    } finally {
        $("refreshBtn").disabled = false;
        $("caseSelect").disabled = false;
        $("sourceSelect").disabled = false;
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
    $("sourceSelect").addEventListener("change",()=>loadAnalysis($("caseSelect").value));
    $("versionSelect").addEventListener("change",showVersion);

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
