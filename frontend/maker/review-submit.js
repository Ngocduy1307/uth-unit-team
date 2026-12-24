
import { apiRequest } from '../services/api.js?v=20261214c';
import { requireRole } from '../services/auth-guard.js?v=20261214c';
import { getTabAuth } from '../auth-config.js?v=20261214c';

const $ = id => document.getElementById(id);

const money = value => {
    if (value == null || value === '' || !Number.isFinite(Number(value))) {
        return 'Not available';
    }

    return `${Number(value).toLocaleString('en-US', {
        maximumFractionDigits: 2
    })} VND`;
};

const percent = ratio => {
    if (ratio == null || !Number.isFinite(Number(ratio))) {
        return 'Not available';
    }

    return `${(Number(ratio) * 100).toFixed(2).replace(/\.00$/, '')}%`;
};

const formatDate = value => {
    if (!value) return 'Not available';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? 'Not available'
        : date.toLocaleDateString('vi-VN');
};

const val = (id, text) => {
    const element = $(id);
    if (element) element.textContent = text ?? 'Not available';
};

const asArray = value => Array.isArray(value) ? value : [];

const state = {
    dossier: null,
    income: null,
    transactions: [],
    snapshot: null,
    documents: null,
    obligations: null,
    busy: false,
    requestId: 0,
    cases: []
};

function caseUrl(page) {
    const id = state.dossier?.id || $('caseSelect').value;
    return `./${page}.html?caseId=${encodeURIComponent(id)}`;
}

function noteKey(id) {
    const user = getTabAuth()?.employeeId || 'maker';
    return `finsight-review-notes-v1:${user}:${id}`;
}

function setNotice(text, error = false) {
    val('pageNotice', text);

    if ($('pageNotice')) {
        $('pageNotice').style.color = error ? '#a92c33' : '#47607b';
    }
}


function setCheck(name, label, tone, icon = 'circle-alert') {
    const status = $(`${name}State`);

    if (status) {
        status.textContent = label;
        status.className = `state ${tone}`;
    }

    const target = $(`${name}Icon`);

    if (target) {
        target.setAttribute('data-lucide', icon);

        const iconClass =
            tone === 'green' ? 'passed' :
            tone === 'red' ? 'failed' : '';

        target.setAttribute('class', iconClass);
    }
}

function setPolicy(title, description, tone = 'amber') {
    val('policyTitle', title);
    val('policyText', description);

    if ($('policyMessage')) {
        $('policyMessage').className = `policy-message ${tone}`;
    }
}

function setWarning(messages) {
    if ($('warningBox')) {
        $('warningBox').hidden = messages.length === 0;
    }

    val('warningText', messages.join(' • '));
}

function clean() {
    [
        'customerName',
        'customerId',
        'loanProduct',
        'loanAmount',
        'loanTerm',
        'createdDate',
        'eligibleIncome',
        'livingExpenses',
        'existingDebt',
        'proposedPayment',
        'residualCash',
        'dsrValue',
        'worstResidual',
        'maxDsr'
    ].forEach(id => val(id, 'Not available'));

    val('analysisVersion', 'Not available');

    setCheck('document', 'Not checked', 'amber');
    setCheck('income', 'Not checked', 'amber');
    setCheck('expense', 'Not checked', 'amber');
    setCheck('affordability', 'Not checked', 'violet', 'clock-3');

    setPolicy(
        'Awaiting analysis',
        'A verified financial assessment is not available for this case.'
    );

    setWarning([]);
}

function render() {
    clean();

    const dossier = state.dossier;

    if (!dossier) {
        $('saveDraft').disabled = true;
        $('submitCase').disabled = true;

        setWarning(['Select a case to review.']);

        window.lucide?.createIcons();
        return;
    }

    // 1. Customer and dossier information
   // val('customerName', dossier.applicantName);
    val('customerId', dossier.applicantId);
    val('loanProduct', dossier.loanProduct);
    val('loanAmount', money(dossier.requestedAmount));

    val(
        'loanTerm',
        dossier.requestedTenorMonths == null
            ? 'Not available'
            : `${dossier.requestedTenorMonths} months`
    );

    val('createdDate', formatDate(dossier.createdAt));

    const income = state.income;
    const snapshot = state.snapshot;
    const documents = state.documents;
    const obligations = state.obligations;

    // 2. Eligible income
    const eligible =
        income?.eligibleMonthlyIncome ??
        snapshot?.eligibleNetIncome;

    val('eligibleIncome', money(eligible));

    val(
        'analysisVersion',
        snapshot?.snapshotVersion != null
            ? `v${snapshot.snapshotVersion} – ${dossier.status || 'Draft'}`
            : 'No analysis'
    );

    // 3. Financial assessment
    if (snapshot) {
        val('livingExpenses', money(snapshot.effectiveLivingExpenses));
        val('existingDebt', money(snapshot.existingDebtService));
        val('proposedPayment', money(snapshot.proposedLoanPayment));
        val('residualCash', money(snapshot.baselineResidual));
        val('dsrValue', percent(snapshot.baselineDti));

        const residuals = [
            snapshot.stress1Residual,
            snapshot.stress2Residual
        ].filter(v => v != null && Number.isFinite(Number(v)));

        const dtis = [
            snapshot.stress1Dti,
            snapshot.stress2Dti
        ].filter(v => v != null && Number.isFinite(Number(v)));

        val(
            'worstResidual',
            residuals.length
                ? money(Math.min(...residuals.map(Number)))
                : 'Not available'
        );

        val(
            'maxDsr',
            dtis.length
                ? percent(Math.max(...dtis.map(Number)))
                : 'Not available'
        );
    }

    const warnings = [];

    // 4. Document checklist
    if (documents === null) {
        setCheck('document', 'Unavailable', 'amber');
        warnings.push('Cannot verify uploaded documents');
    } else if (documents.length === 0) {
        setCheck('document', 'Missing documents', 'red', 'circle-x');
        warnings.push('No supporting documents uploaded');
    } else {
        setCheck(
            'document',
            `${documents.length} uploaded`,
            'green',
            'circle-check'
        );

        warnings.push(
            'Uploaded documents still require OCR/review verification'
        );
    }

    // 5. Income checklist
    const verifiedMonths = Number(income?.verifiedMonths ?? 0);
    const requiredMonths = Number(income?.requiredMonths ?? 6);

    const hasIncome =
        eligible != null &&
        Number(eligible) > 0;

    const completeIncome =
        income != null &&
        hasIncome &&
        requiredMonths > 0 &&
        verifiedMonths >= requiredMonths;

    if (completeIncome) {
        setCheck(
            'income',
            `${verifiedMonths}/${requiredMonths} months verified`,
            'green',
            'circle-check'
        );
    } else if (income !== null) {
        setCheck(
            'income',
            `${verifiedMonths}/${requiredMonths} months verified`,
            'amber'
        );

        warnings.push('Eligible income needs verification');
    } else {
        setCheck('income', 'Unavailable', 'amber');
        warnings.push('Income summary is not available');
    }

    // 6. Expenses and liabilities
    if (snapshot && obligations !== null) {
        setCheck('expense', 'Review figures', 'amber');

        warnings.push(
            'Confirm expenses and liabilities against evidence'
        );
    } else {
        setCheck('expense', 'Needs review', 'amber');

        warnings.push(
            'Expense/debt assessment is not available or incomplete'
        );
    }

    // 7. Affordability checklist
    if (!snapshot) {
        setCheck('affordability', 'No evaluation', 'amber');

        setPolicy(
            'Insufficient Evidence',
            'A saved financial assessment is required before review.'
        );

        warnings.push('Affordability evaluation has not been saved');
    } else {
        const policy = String(
            snapshot.policyStatus || ''
        ).toUpperCase();

        const tone =
            policy === 'PASS' ? 'green' :
            policy === 'FAIL' ? 'red' : 'amber';

        setCheck(
            'affordability',
            policy || 'Provisional',
            tone,
            policy === 'PASS' ? 'circle-check' : 'clock-3'
        );

        setPolicy(
            policy === 'PASS'
                ? 'Policy Met (Provisional)'
                : policy === 'FAIL'
                    ? 'Policy Not Met'
                    : 'Conditional / Provisional',

            snapshot.policyNotes ||
                (policy === 'PASS'
                    ? 'Calculated criteria passed. Evidence still requires Maker/Checker verification.'
                    : 'Review the financial analysis and policy result.'),

            tone
        );
    }

    // 8. Submission conditions
    const editable = ['DRAFT', 'REJECTED'].includes(
        String(dossier.status || '').toUpperCase()
    );

    if (!editable) {
        warnings.push(
            `Case status ${dossier.status || 'unknown'} does not allow Maker submission`
        );
    }

    $('saveDraft').disabled = state.busy || !editable;

    // Backend remains the final authority.
    $('submitCase').disabled =
        state.busy ||
        !editable ||
        !completeIncome ||
        documents === null ||
        documents.length === 0 ||
        !snapshot ||
        obligations === null;

    setWarning(warnings);

    window.lucide?.createIcons();
}

// Load dossier list
async function loadCases() {
    setNotice('Loading cases...');
    $('caseSelect').disabled = true;

    try {
        let rows = await apiRequest('/dossiers');

        if (!Array.isArray(rows)) {
            throw new Error('Invalid dossier list');
        }

        if (rows.length === 0) {
            rows = asArray(
                await apiRequest('/dossiers?status=DRAFT')
            );
        }

        state.cases = rows;

        const select = $('caseSelect');

        select.replaceChildren(
            new Option(
                rows.length ? 'Select a case' : 'No cases available',
                ''
            )
        );

        rows.forEach(item => {
            select.add(
                new Option(
                    `${item.applicationId || String(item.id).slice(0, 8)}${item.applicantId ? ` – ${item.applicantId}` : ''}`,
                    item.id
                )
            );
        });

        select.disabled = rows.length === 0;

        const params = new URLSearchParams(location.search);
        const requested = params.get('caseId') || params.get('dossierId');

        const chosen =
            rows.find(c => c.id === requested)?.id ||
            rows[0]?.id;

        if (chosen) {
            select.value = chosen;
            await loadCase(chosen);
        } else {
            setNotice('No dossiers found. Create a case first.');
            render();
        }
    } catch (error) {
        setNotice(`Cannot load cases: ${error.message}`, true);
        render();
    }
}

// Load selected dossier and related data
async function loadCase(id) {
    const currentRequest = ++state.requestId;

    state.dossier = null;
    state.income = null;
    state.transactions = [];
    state.snapshot = null;
    state.documents = null;
    state.obligations = null;

    $('submitCase').disabled = true;
    $('saveDraft').disabled = true;

    if (!id) {
        render();
        return;
    }

    setNotice('Loading case data from Backend...');

    const path = `/dossiers/${encodeURIComponent(id)}`;

    const results = await Promise.allSettled([
        apiRequest(`${path}/review-detail`),
        apiRequest(`${path}/snapshots`),
        apiRequest(`${path}/documents`),
        apiRequest(`${path}/obligations`)
    ]);

    if (currentRequest !== state.requestId) return;

    const [review, snapshot, docs, debts] = results;

    // Review detail contains dossier, incomeSummary and transactions.
    if (
        review.status !== 'fulfilled' ||
        !review.value ||
        !review.value.dossier
    ) {
        setNotice(
            `Unable to load review detail: ${
                review.reason?.message || 'Invalid response'
            }`,
            true
        );

        render();
        return;
    }

    const detail = review.value;

    state.dossier = detail.dossier;
    state.income = detail.incomeSummary || null;
    state.transactions = asArray(detail.transactions);

    const snapshotRows =
        snapshot.status === 'fulfilled' && Array.isArray(snapshot.value)
            ? snapshot.value
            : [];

    state.snapshot = snapshotRows[0] || null;

    state.documents =
        docs.status === 'fulfilled' && Array.isArray(docs.value)
            ? docs.value
            : null;

    state.obligations =
        debts.status === 'fulfilled' && Array.isArray(debts.value)
            ? debts.value
            : null;

    $('makerNotes').value =
        localStorage.getItem(noteKey(id)) || '';

    updateCounter();

    const pages = [
        'document-review',
        'income-analysis',
        'expenses-liabilities',
        'affordability-analysis'
    ];

    ['document', 'income', 'expense', 'affordability']
        .forEach((section, index) => {
            $(`${section}Link`).href = caseUrl(pages[index]);
        });

    const failed = [
        snapshot,
        docs,
        debts
    ].filter(item => item.status === 'rejected').length;

    setNotice(
        failed
            ? `${failed} section(s) could not be loaded. Missing information is not treated as zero.`
            : 'Case information loaded from Backend.'
    );

    render();
}

function updateCounter() {
    val(
        'noteCounter',
        `${$('makerNotes').value.length} / 500`
    );
}

// Save Maker Notes locally
function saveNotes() {
    if (!state.dossier) return;

    try {
        localStorage.setItem(
            noteKey(state.dossier.id),
            $('makerNotes').value
        );

        setNotice(
            'Draft notes saved in this browser only (not sent to Backend).'
        );
    } catch (error) {
        setNotice(
            `Unable to save draft locally: ${error.message}`,
            true
        );
    }
}

// Submit dossier to Checker
async function submit() {
    if (
        !state.dossier ||
        $('submitCase').disabled ||
        state.busy
    ) {
        return;
    }

    const dossier = state.dossier;

    const confirmed = window.confirm(
        `Submit ${dossier.applicationId || dossier.id} to Checker? This will change the case status. Maker notes are NOT sent to Backend.`
    );

    if (!confirmed) return;

    state.busy = true;
    render();

    try {
        const result = await apiRequest(
            `/dossiers/${encodeURIComponent(dossier.id)}/submit`,
            {
                method: 'POST'
            }
        );

        if (
            String(result?.status || '').toUpperCase() !==
            'PENDING_APPROVAL'
        ) {
            throw new Error(
                'Submission response did not confirm PENDING_APPROVAL. Refresh and verify the case status.'
            );
        }

        state.dossier = result;

        setNotice(
            'Submitted to Checker successfully. Status: PENDING_APPROVAL.'
        );

    } catch (error) {
        setNotice(
            `Unable to submit case: ${error.message}`,
            true
        );
    } finally {
        state.busy = false;
        render();
    }
}

// Initialize page
async function init() {
    const allowed = await requireRole('maker');

    if (!allowed) return;

    const auth = getTabAuth();

    val('userName', auth?.employeeId || 'Maker');

    $('caseSelect').addEventListener('change', event => {
        const id = event.target.value;

        const url = new URL(location.href);

        if (id) {
            url.searchParams.set('caseId', id);
        } else {
            url.searchParams.delete('caseId');
        }

        history.replaceState(null, '', url);

        loadCase(id);
    });

    $('makerNotes').addEventListener('input', updateCounter);

    $('saveDraft').addEventListener('click', saveNotes);
    $('submitCase').addEventListener('click', submit);

    await loadCases();
}

init().catch(error => {
    setNotice(`Page error: ${error.message}`, true);
});