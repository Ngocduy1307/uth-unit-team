import { requireRole } from '../services/auth-guard.js';
import { apiRequest } from '../services/api.js';
import { getTabAuth } from '../auth-config.js';

const $ = id => document.getElementById(id);
const amount = value => value == null ? '—' : `${Math.round(Number(value)).toLocaleString('vi-VN')} ₫`;
const numeric = value => Number(value || 0);
let activeDossierId = null;
let dossierDetail = null;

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
    return value == null ? '—' : `${(numeric(value) * 100).toFixed(1)}%`;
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
        ['Baseline DTI', percent(snapshot.baselineDti), 'Backend policy limit'],
        ['Stress 1 residual', amount(snapshot.stress1Residual), 'Income reduced by 20%'],
        ['Stress 1 DTI', percent(snapshot.stress1Dti), 'Income reduced by 20%'],
        ['Stress 2 residual', amount(snapshot.stress2Residual), 'Income -20%, expenses +10%'],
        ['Stress 2 DTI', percent(snapshot.stress2Dti), 'Income -20%, expenses +10%'],
        ['Maximum DTI limit', percent(snapshot.maxDtiLimit), 'Policy threshold'],
        ['Minimum residual limit', amount(snapshot.minResidualLimit), 'Policy threshold']
    ].forEach(row => addCells(body, row));

    $('eligibleIncome').textContent = amount(snapshot.eligibleNetIncome);
    $('baselineResidual').textContent = amount(snapshot.baselineResidual);
    $('baselineDti').textContent = `DTI: ${percent(snapshot.baselineDti)}`;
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
            amount(item.baselineResidual), percent(item.baselineDti), item.policyStatus
        ]));
}
async function loadCase(id) {
    if (!id) return;
    activeDossierId = id;
    $('reviewSubmitLink').href = `./review-submit.html?dossierId=${encodeURIComponent(id)}`;
    $('evaluateBtn').disabled = true;
    notify('Loading case details, obligations and assessment snapshots...');
    try {
        const [detail, obligations, snapshots] = await Promise.all([
            apiRequest(`/dossiers/${encodeURIComponent(id)}/review-detail`),
            apiRequest(`/dossiers/${encodeURIComponent(id)}/obligations`),
            apiRequest(`/dossiers/${encodeURIComponent(id)}/snapshots`)
        ]);
        dossierDetail = detail || {};
        const obligationList = listOf(obligations);
        const snapshotList = listOf(snapshots);
        showObligations(obligationList);
        showHistory(snapshotList);
        $('incomeMeta').textContent = `${dossierDetail.incomeSummary?.verifiedMonths ?? 0}/${dossierDetail.incomeSummary?.requiredMonths ?? 6} verified months`;
        const latest = snapshotList.reduce((best, item) =>
            !best || numeric(item.snapshotVersion) > numeric(best.snapshotVersion) ? item : best, null);
        showSnapshot(latest);
        $('evaluateBtn').disabled = !dossierDetail.dossier;
        notify(`Loaded case ${dossierDetail.dossier?.applicationId || id}.`);
    } catch (error) {
        notify(`Unable to load case: ${error.message}`, true);
        $('snapshotRows').replaceChildren();
        addCells($('snapshotRows'), ['Unable to load', '—', error.message]);
    }
    window.lucide?.createIcons();
}
async function loadCases() {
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
    dossiers.forEach(dossier => select.add(new Option(
        `${dossier.applicationId || dossier.id}${dossier.applicantId ? ` · ${dossier.applicantId}` : ''}${dossier.status ? ` · ${dossier.status}` : ''}`,
        dossier.id
    )));
    const params = new URLSearchParams(location.search);
    const queryId = params.get('caseId') || params.get('dossierId');
    select.value = dossiers.some(d => d.id === queryId) ? queryId : dossiers[0].id;
    await loadCase(select.value);
}
async function submitObligation(event) {
    event.preventDefault();
    if (!activeDossierId) return;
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
    if (!activeDossierId || !dossierDetail?.dossier) return;
    const floor = Number(new FormData(event.currentTarget).get('floorLivingExpenses'));
    if (!Number.isFinite(floor) || floor < 0) {
        notify('Enter a valid minimum living-expense floor.', true);
        return;
    }
    const dossier = dossierDetail.dossier;
    const income = dossierDetail.incomeSummary || {};
    const auth = getTabAuth() || {};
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