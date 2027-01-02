import { incomeIssues, gateIssues, showFinancialWarnings, hasNumber } from "../services/financial-warnings.js?v=kan404";
import { requireRole } from '../services/auth-guard.js';
import { apiRequest } from '../services/api.js';
import { getTabAuth } from '../auth-config.js';
import { formatVnd, renderScenarioWorkspace } from '../services/affordability-results.js?v=kan405';
import { formatCaseId, getDisplayCaseId } from "../services/format.js";

const $ = id => document.getElementById(id);
const amount = formatVnd;
const numeric = value => Number(value || 0);
let activeDossierId = null;
let dossierDetail = null;
let caseRequest=0, resultRequest=0, resultVersions=[];

function notify(message, error = false) {
    $('statusMessage').textContent = message || '';
    $('statusMessage').classList.toggle('error', error);
}
function listOf(value) {
    if (Array.isArray(value)) return value;
    if (Array.isArray(value?.content)) return value.content;
    if (Array.isArray(value?.items)) return value.items;
    return [];
}
function addCells(tbody, values) {
    const row = tbody.insertRow();
    values.forEach(value => row.insertCell().textContent = value ?? '—');
}
function percent(value) {
    return value == null || value === '' || !Number.isFinite(Number(value)) ? '—' : new Intl.NumberFormat('vi-VN',{style:'percent',maximumFractionDigits:2}).format(Number(value));
}
function baselineRatio(snapshot) {
    const income=snapshot?.eligibleNetIncome;
    return income!=null && income!=='' && Number.isFinite(Number(income)) && Number(income)<=0 ? 'Không xác định' : percent(snapshot?.baselineDti);
}
function showSnapshot(snapshot) {
    const body = $('snapshotRows');
    body.replaceChildren();
    if (!snapshot) {
        addCells(body, ['No assessment snapshot', '—', 'Run the calculation after the required information is available.']);
        $('eligibleIncome').textContent = amount(dossierDetail?.incomeSummary?.eligibleMonthlyIncome);
        $('baselineResidual').textContent = '—';
        $('baselineDti').textContent = 'DTI: —';
        $('policyStatus').textContent = 'Not assessed';
        $('policyStatus').className = 'badge';
        return;
    }
    [
        ['Eligible net income', amount(snapshot.eligibleNetIncome), 'Verified income used in the calculation'],
        ['Declared living expenses', amount(snapshot.declaredLivingExpenses), 'Declared by the applicant'],
        ['Minimum living expenses', amount(snapshot.floorLivingExpenses), 'Floor value supplied for evaluation'],
        ['Effective living expenses', amount(snapshot.effectiveLivingExpenses), 'Applied living expense amount'],
        ['Existing debt service', amount(snapshot.existingDebtService), 'Obligations included in DTI'],
        ['Proposed loan amount', amount(snapshot.proposedLoanAmount), `${snapshot.proposedLoanTenorMonths ?? '—'} months`],
        ['Proposed monthly payment', amount(snapshot.proposedLoanPayment), 'Calculated installment'],
        ['Baseline residual', amount(snapshot.baselineResidual), 'Residual after expenses and debt payments'],
        ['Baseline DTI', baselineRatio(snapshot), 'Stored baseline ratio'],
        ['Stress 1 residual', amount(snapshot.stress1Residual), 'Stored stress settings'],
        ['Stress 1 DTI', percent(snapshot.stress1Dti), 'Stored stress settings'],
        ['Stress 2 residual', amount(snapshot.stress2Residual), 'Stored stress settings'],
        ['Stress 2 DTI', percent(snapshot.stress2Dti), 'Stored stress settings'],
        ['Maximum DTI limit', percent(snapshot.maxDtiLimit), 'Policy threshold'],
        ['Minimum residual limit', amount(snapshot.minResidualLimit), 'Policy threshold']
    ].forEach(row => addCells(body, row));

    $('eligibleIncome').textContent = amount(snapshot.eligibleNetIncome);
    $('baselineResidual').textContent = amount(snapshot.baselineResidual);
    $('baselineDti').textContent = `DTI: ${baselineRatio(snapshot)}`;
    $('policyStatus').textContent = snapshot.policyStatus || 'Unknown';
    $('policyStatus').className = `badge ${String(snapshot.policyStatus).toUpperCase() === 'PASS' ? 'pass' : String(snapshot.policyStatus).toUpperCase() === 'FAIL' ? 'fail' : 'review'}`;
}
function showObligations(items) {
    const body = $('obligationRows');
    body.replaceChildren();
    if (!items.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 6;
        cell.textContent = 'No existing obligations recorded for this case.';
        return;
    }
    items.forEach(item => addCells(body, [
        item.institutionName, item.obligationType, amount(item.monthlyPayment),
        amount(item.totalBalance), item.source, item.isIncludedInDti ? 'Yes' : 'No'
    ]));
}
function showHistory(items) {
    const body = $('historyRows');
    body.replaceChildren();
    if (!items.length) {
        const row = body.insertRow();
        const cell = row.insertCell();
        cell.colSpan = 5;
        cell.textContent = 'No assessment history.';
        return;
    }
    items.sort((a, b) => numeric(b.snapshotVersion) - numeric(a.snapshotVersion))
        .forEach(item => addCells(body, [
            `V${item.snapshotVersion ?? '—'}`,
            item.createdAt ? new Date(item.createdAt).toLocaleString() : '—',
            amount(item.baselineResidual), baselineRatio(item), item.policyStatus
        ]));
}
function resultVersion(item,source) {
    return source==="snapshots"?item.snapshotVersion:item.analysisVersion;
}
function resultPath(id,source) {
    const key=encodeURIComponent(id);
    return source==="v2"?"/financial/v2/dossiers/"+key+"/versions":"/dossiers/"+key+"/"+source;
}
function resetResults(message) {
    ++resultRequest; resultVersions=[]; showFinancialWarnings($("resultMessage"), [], "maker-gate");
    $("resultVersion").replaceChildren(new Option("Select version",""));$("resultVersion").disabled=true;
    $("resultMessage").textContent=message;
    renderScenarioWorkspace($("scenarioWorkspace"),null,$("resultSource").value);
}
async function showStoredResult() {
    const source=$("resultSource").value;
    const item=resultVersions.find(v=>String(resultVersion(v,source))===$("resultVersion").value);
    renderScenarioWorkspace($("scenarioWorkspace"),item||null,source);
    const ticket=++resultRequest, id=activeDossierId;
    showFinancialWarnings($("resultMessage"), [], "maker-gate");
    if (source!=="v2" || !item || !id) return;
    if (item!==resultVersions[0]) {
        showFinancialWarnings($("resultMessage"), gateIssues(null,"Formal gate is available only for the latest V2 version."), "maker-gate"); return;
    }
    try {
        const gate=await apiRequest(resultPath(id,"v2")+"/latest/gate-status");
        if(ticket!==resultRequest || activeDossierId!==id)return;
        const matched=gate?.dossierId===id && String(gate.analysisVersion)===String(item.analysisVersion) && item.inputSnapshotId && gate.inputSnapshotId===item.inputSnapshotId;
        showFinancialWarnings($("resultMessage"),matched?gateIssues(gate):gateIssues(null,"Formal gate does not match the selected V2 version."),"maker-gate");
    } catch(error) {
        if(ticket!==resultRequest || activeDossierId!==id)return;
        showFinancialWarnings($("resultMessage"),gateIssues(null,"Formal gate unavailable"+(error.status?" (HTTP "+error.status+")":"")+"."),"maker-gate");
    }
}
async function loadStoredResults(id, autoSelect=false) {
    resetResults(id?"Loading stored results…":"Select a case to load stored results.");
    if(!id)return;
    const ticket=resultRequest;
    let source=$("resultSource").value;
    try{
        const read = async selected => {
            const data = await apiRequest(resultPath(id,selected));
            if(!Array.isArray(data)||data.some(v=>!v||String(v.dossierId)!==String(id)||resultVersion(v,selected)==null||!Number.isInteger(Number(resultVersion(v,selected)))))throw new Error("Invalid stored result response.");
            return data;
        };
        let list=await read(source);
        if(ticket!==resultRequest||activeDossierId!==id)return;
        if(autoSelect && !list.length){
            for(const candidate of ["v2","calculations","snapshots"].filter(s=>s!==source)){
                const alternative=await read(candidate);
                if(ticket!==resultRequest||activeDossierId!==id)return;
                if(alternative.length){
                    source=candidate;
                    $("resultSource").value=candidate;
                    list=alternative;
                    break;
                }
            }
        }
        resultVersions=[...list].sort((a,b)=>Number(resultVersion(b,source))-Number(resultVersion(a,source)));
        if(!list.length){$("resultMessage").textContent="No stored results in this source.";return;}
        const select=$("resultVersion");select.replaceChildren();
        for(const item of resultVersions)select.add(new Option("V"+resultVersion(item,source)+(item===resultVersions[0]?" (latest)":"")+(item.stale?" · stale":""),String(resultVersion(item,source))));
        select.value=String(resultVersion(resultVersions[0],source));select.disabled=false;
        $("resultMessage").textContent="Loaded stored Backend results. Source-specific versions are not interchangeable.";
        showStoredResult();
    }catch(error){
        if(ticket!==resultRequest)return;
        $("resultMessage").textContent="Selected source unavailable: "+(error.message||"Request failed.");
    }
}
async function loadCase(id) {
    const ticket=++caseRequest;
    activeDossierId=id||null;dossierDetail=null; showFinancialWarnings($("statusMessage"), [], "maker-income");
    $("evaluateBtn").disabled=true;$("addObligationBtn").disabled=true;
    $("incomeMeta").textContent="—";showSnapshot(null);showObligations([]);showHistory([]);
    resetResults("Select a case to load stored results.");
    if(!id){notify("Select a case.");return;}
    $("reviewSubmitLink").href="./review-submit.html?dossierId="+encodeURIComponent(id);
    notify("Loading case details, obligations and assessment snapshots...");
    const storedRequest=loadStoredResults(id,true);
    try {
        const [detail, obligations, snapshots] = await Promise.all([
            apiRequest("/dossiers/"+encodeURIComponent(id)+"/review-detail"),
            apiRequest("/dossiers/"+encodeURIComponent(id)+"/obligations"),
            apiRequest("/dossiers/"+encodeURIComponent(id)+"/snapshots")
        ]);
        if(ticket!==caseRequest)return;
        if(!detail?.dossier||String(detail.dossier.id)!==String(id))throw new Error("Unexpected case response.");
        dossierDetail=detail; showFinancialWarnings($("statusMessage"),incomeIssues(detail.incomeSummary),"maker-income");
        const snapshotList=listOf(snapshots);
        showObligations(listOf(obligations));showHistory(snapshotList);
        $("incomeMeta").textContent=inRangeText(dossierDetail.incomeSummary);
        const latest=snapshotList.reduce((best,item)=>!best||numeric(item.snapshotVersion)>numeric(best.snapshotVersion)?item:best,null);
        showSnapshot(latest);
        const editable=["DRAFT","REJECTED"].includes(String(dossierDetail.dossier.status||"").toUpperCase());
        $("evaluateBtn").disabled=!editable;$("addObligationBtn").disabled=!editable;
        notify("Loaded case " + formatCaseId(getDisplayCaseId(dossierDetail.dossier)) + ".");
    } catch(error) {
        if(ticket!==caseRequest)return;
        dossierDetail=null;
        notify("Unable to load legacy case data: "+error.message,true);
        $("snapshotRows").replaceChildren();addCells($("snapshotRows"),["Unable to load","—",error.message]);
    }
    await storedRequest;
    window.lucide?.createIcons();
}
function inRangeText(summary) {
    return (summary?.verifiedMonths??"—")+"/"+(summary?.requiredMonths??"—")+" verified months";
}
async function loadCases() {
    activeDossierId=null;dossierDetail=null;++caseRequest; showFinancialWarnings($("statusMessage"), [], "maker-income");
    $('evaluateBtn').disabled=true;$('addObligationBtn').disabled=true;
    showSnapshot(null);showObligations([]);showHistory([]);resetResults('Loading dossiers…');
    notify('Loading dossiers...');
    const response = await apiRequest('/dossiers');
    const dossiers = listOf(response);
    const select = $('dossierSelect');
    select.replaceChildren();
    if (!dossiers.length) {
        select.add(new Option('No dossiers available', ''));
        notify('Backend returned no dossiers.');
        return;
    }
    dossiers.forEach(dossier => {
        const shortId = formatCaseId(getDisplayCaseId(dossier));
        select.add(new Option(
            `${shortId}${dossier.applicantId ? ` · ${dossier.applicantId}` : ''}${dossier.status ? ` · ${dossier.status}` : ''}`,
            dossier.id
        ));
    });
    const params = new URLSearchParams(location.search);
    const queryId = params.get('caseId') || params.get('dossierId');
    select.value = dossiers.some(d => d.id === queryId) ? queryId : dossiers[0].id;
    await loadCase(select.value);
}
async function submitObligation(event) {
    event.preventDefault();
    if (!activeDossierId || !dossierDetail?.dossier || !['DRAFT','REJECTED'].includes(String(dossierDetail.dossier.status||'').toUpperCase())) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
        dossierId: activeDossierId,
        institutionName: String(data.get('institutionName')).trim(),
        obligationType: String(data.get('obligationType')).trim().toUpperCase(),
        monthlyPayment: Number(data.get('monthlyPayment')),
        totalBalance: Number(data.get('totalBalance')),
        remainingTenorMonths: data.get('remainingTenorMonths') ? Number(data.get('remainingTenorMonths')) : null,
        interestRate: data.get('interestRate') ? Number(data.get('interestRate')) : null,
        source: data.get('source'),
        isDuplicated: false,
        isIncludedInDti: form.elements.isIncludedInDti.checked,
        notes: String(data.get('notes') || '').trim()
    };
    $('saveObligation').disabled = true;
    try {
        await apiRequest('/obligations', { method: 'POST', body: JSON.stringify(payload) });
        $('obligationDialog').close();
        form.reset();
        form.elements.isIncludedInDti.checked = true;
        notify('Obligation added successfully.');
        await loadCase(activeDossierId);
    } catch (error) {
        notify(`Unable to add obligation: ${error.message}`, true);
    } finally {
        $('saveObligation').disabled = false;
    }
}
async function submitEvaluation(event) {
    event.preventDefault();
    if (!activeDossierId || !dossierDetail?.dossier || !['DRAFT','REJECTED'].includes(String(dossierDetail.dossier.status||'').toUpperCase())) return;
    const floor = Number(new FormData(event.currentTarget).get('floorLivingExpenses'));
    if (!Number.isFinite(floor) || floor < 0) {
        notify('Enter a valid minimum living-expense floor.', true);
        return;
    }
    const dossier = dossierDetail.dossier;
    const income = dossierDetail.incomeSummary || {};
    const auth = getTabAuth() || {};
    if (![income.eligibleMonthlyIncome,dossier.monthlyDeclaredLivingExpense,dossier.requestedAmount,dossier.requestedTenorMonths,dossier.proposedInterestRate].every(hasNumber)) {
        notify("Unknown: one or more required calculation inputs are missing. Complete the source data before calculating.", true);
        return;
    }
    const payload = {
        dossierId: activeDossierId,
        eligibleNetIncome: numeric(income.eligibleMonthlyIncome),
        declaredLivingExpenses: numeric(dossier.monthlyDeclaredLivingExpense),
        floorLivingExpenses: floor,
        proposedLoanAmount: numeric(dossier.requestedAmount),
        proposedLoanTenorMonths: numeric(dossier.requestedTenorMonths),
        proposedInterestRate: numeric(dossier.proposedInterestRate),
        calculatedBy: auth.employeeId || 'MAK001'
    };
    if (!payload.proposedLoanAmount || !payload.proposedLoanTenorMonths || !payload.proposedInterestRate) {
        notify('Loan amount, tenor or interest rate is missing from the dossier. Please check the case data before evaluating.', true);
        return;
    }
    $('confirmEvaluate').disabled = true;
    try {
        await apiRequest('/financial/evaluate', { method: 'POST', body: JSON.stringify(payload) });
        $('evaluateDialog').close();
        event.currentTarget.reset();
        notify('Assessment calculated and saved. Reloading the latest snapshot...');
        await loadCase(activeDossierId);
    } catch (error) {
        notify(`Unable to calculate affordability: ${error.message}`, true);
    } finally {
        $('confirmEvaluate').disabled = false;
    }
}
async function init() {
    if (!await requireRole('maker')) return;
    const auth = getTabAuth();
    if (auth?.employeeId) $('makerId').textContent = auth.employeeId;
    renderScenarioWorkspace($('scenarioWorkspace'),null,$('resultSource').value);
    $('resultSource').addEventListener('change',()=>loadStoredResults(activeDossierId));
    $('resultVersion').addEventListener('change',showStoredResult);
    $('dossierSelect').addEventListener('change', e => loadCase(e.target.value));
    $('refreshBtn').addEventListener('click', () => loadCases().catch(e => notify(e.message, true)));
    $('addObligationBtn').addEventListener('click', () => $('obligationDialog').showModal());
    $('cancelObligation').addEventListener('click', () => $('obligationDialog').close());
    $('obligationForm').addEventListener('submit', submitObligation);
    $('evaluateBtn').addEventListener('click', () => $('evaluateDialog').showModal());
    $('cancelEvaluate').addEventListener('click', () => $('evaluateDialog').close());
    $('evaluateForm').addEventListener('submit', submitEvaluation);
    $('historyBtn').addEventListener('click', () => $('historyPanel').hidden = !$('historyPanel').hidden);
    try { await loadCases(); } catch (error) { notify(`Unable to load dossiers: ${error.message}`, true); }
    window.lucide?.createIcons();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();