import { gateIssues, showFinancialWarnings } from "../services/financial-warnings.js?v=kan404";
import { apiRequest, formatApiError, submitDossier, fetchFinancialGateStatus } from '../services/api.js?v=20261214c';
import { requireRole } from '../services/auth-guard.js?v=20261214c';
import { getTabAuth } from '../auth-config.js?v=20261214c';
import { formatCaseId, getDisplayCaseId } from "../services/format.js";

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

const formatDateTime = value => {
    if (!value) return 'Not frozen';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? 'Not available'
        : date.toLocaleString('vi-VN');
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
    calculation: null,
    gate: null,
    gateMessage: "",
    submitIssue: null,
    loading: false,
    documents: null,
    obligations: null,
    calcErrors: [], // Lưu lỗi từ dịch vụ tính toán (KAN-291)
    busy: false,
    requestId: 0,
    reviewHistory: [],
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

function setWarning(messages, options = {}) {
    const box = $('warningBox');
    const titleEl = $('warningTitle');
    const listEl = $('warningList');
    if (!box) return;

    const items = Array.isArray(messages) ? messages.filter(Boolean) : [];
    const {
        type = 'warning', // 'error' | 'warning' | 'ok'
        title = type === 'error'
            ? 'Lỗi dịch vụ tính toán'
            : type === 'ok'
                ? 'Hồ sơ đủ điều kiện trình duyệt'
                : 'Hồ sơ chưa đủ điều kiện trình duyệt'
    } = options;

    box.hidden = items.length === 0 && type !== 'ok';
    box.className = `submission-alert is-${type}`;

    if (titleEl) titleEl.textContent = title;

    if (listEl) {
        listEl.replaceChildren();
        items.forEach(text => {
            const li = document.createElement('li');
            li.textContent = text;
            listEl.append(li);
        });
    } else {
        // Fallback nếu HTML vẫn đang dùng thẻ #warningText cũ
        val('warningText', items.join(' • '));
    }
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
        'maxDsr',
        'submittedAnalysisVersion',
        'frozenAt',
        'dossierVersion',
        'calculationVersion',
        'calculationStatus',
        'gateStatus'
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

    val('gateStatus', 'Not available');
    showFinancialWarnings($('gateDetails'), [], 'submit-gate');
    val('gateDetails', 'Select a case to view the separate V2 formal calculation gate.');
    setWarning([]);
    renderReviewHistory();
}

function renderReviewHistory() {
    const container = $('reviewHistoryList');
    if (!container) return;

    container.replaceChildren();

    const items = [...state.reviewHistory].sort(
        (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );

    if (!items.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-history';
        empty.textContent = 'No status history recorded yet.';
        container.append(empty);
        return;
    }

    items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'history-item';

        const header = document.createElement('div');
        header.className = 'history-header';

        const action = document.createElement('strong');
        action.textContent = item.action || 'UPDATED';

        const time = document.createElement('small');
        time.textContent = formatDateTime(item.timestamp);

        header.append(action, time);

        const actor = document.createElement('div');
        actor.className = 'history-actor';
        const role = item.actorRole ? ` (${item.actorRole})` : '';
        actor.textContent = `Người thực hiện: ${item.actorId || 'System'}${role}`;

        row.append(header, actor);

        if (item.note) {
            const note = document.createElement('p');
            note.className = 'history-note';
            note.textContent = item.note;
            row.append(note);
        }

        container.append(row);
    });
}

function render() {
    clean();

    const dossier = state.dossier;

    if (!dossier) {
        $('saveDraft').disabled = true;
        $('submitCase').disabled = true;
        $('makerNotes').disabled = true;
        $('refreshCase').disabled = state.loading;
        $('caseSelect').disabled = state.busy || state.cases.length === 0;

        setWarning(['Select a case to review.']);

        window.lucide?.createIcons();
        return;
    }

    // 1. Customer and dossier information (mask applicantName)
    const fullId = getDisplayCaseId(dossier);
    val('customerName', dossier.applicantId || formatCaseId(fullId));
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
    const calc = state.calculation;
    const documents = state.documents;
    const obligations = state.obligations;

    // 2. Eligible income & version / frozen metadata
    const eligible =
        calc?.eligibleNetIncome ?? income?.eligibleMonthlyIncome;

    val('eligibleIncome', money(eligible));

    const submittedVer = dossier.submittedAnalysisVersion ?? calc?.analysisVersion;
    const frozenText = dossier.frozenAt
        ? ` • Frozen: ${formatDateTime(dossier.frozenAt)}`
        : '';

    val(
        'analysisVersion',
        submittedVer != null
            ? `v${submittedVer} – ${dossier.status || 'Draft'}${frozenText}`
            : 'No analysis'
    );
    val(
        'submittedAnalysisVersion',
        dossier.submittedAnalysisVersion != null
            ? `v${dossier.submittedAnalysisVersion}`
            : 'Not available'
    );
    val('frozenAt', formatDateTime(dossier.frozenAt));
    val('dossierVersion', dossier.version);
    val('calculationVersion', calc?.dossierVersion);
    val('calculationStatus', calc?.status);
    val('gateStatus', state.gate?.decision || 'Unknown');
    showFinancialWarnings($('gateDetails'),gateIssues(state.gate,state.gateMessage || 'No V2 gate result available.'),'submit-gate');
    val('gateDetails', state.gate ? [
        'V2 analysis v' + state.gate.analysisVersion,
        'Formal release: ' + (state.gate.formalReleaseAllowed ? 'Allowed' : 'Not allowed'),
        ...asArray(state.gate.blockedReasons).map(r => [r.code, r.description, r.requiredAction].filter(Boolean).join(' · ')),
        ...asArray(state.gate.advisoryWarnings)
    ].join(' | ') : state.gateMessage || 'No V2 result available.');

    // 3. Financial assessment: only stored KAN-209 results for KAN-220 submission.
    if (calc) {
        val('livingExpenses', money(calc.effectiveLivingExpenses));
        val('existingDebt', money(calc.existingDebtService));
        val('proposedPayment', money(calc.proposedLoanPayment));
        const base = asArray(calc.scenarios).find(v => v.scenarioType === 'BASE');
        const stress = asArray(calc.scenarios).filter(v => ['STRESS_1', 'STRESS_2'].includes(v.scenarioType));
        const ratio = v => v?.adjustedIncome != null && Number(v.adjustedIncome) <= 0 ? 'Không xác định' : percent(v?.dtiQt);
        val('residualCash', money(base?.residualRt));
        val('dsrValue', ratio(base));
        const residuals = stress.map(v => v.residualRt).filter(v => v != null && Number.isFinite(Number(v)));
        const dtis = stress.filter(v => Number(v.adjustedIncome) > 0).map(v => v.dtiQt).filter(v => v != null && Number.isFinite(Number(v)));
        val('worstResidual', residuals.length ? money(Math.min(...residuals.map(Number))) : 'Not available');
        val('maxDsr', dtis.length ? percent(Math.max(...dtis.map(Number))) : stress.some(v => v.adjustedIncome != null && Number(v.adjustedIncome) <= 0) ? 'Không xác định' : 'Not available');
    }

    // 4. Document checklist
    if (documents === null) {
        setCheck('document', 'Unavailable', 'amber');
    } else if (documents.length === 0) {
        setCheck('document', 'Missing documents', 'red', 'circle-x');
    } else {
        setCheck(
            'document',
            `${documents.length} uploaded`,
            'green',
            'circle-check'
        );
    }

    // 5. Income checklist
    const verifiedMonths = Number(income?.verifiedMonths ?? 0);
    const requiredMonths = Number(income?.requiredMonths ?? 0);

    const hasIncome =
        income?.eligibleMonthlyIncome != null &&
        Number(income.eligibleMonthlyIncome) > 0;

    const completeIncome =
        income != null &&
        hasIncome &&
        requiredMonths > 0 &&
        verifiedMonths >= requiredMonths &&
        income.dmnGateStatus === "READY";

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
    } else {
        setCheck('income', 'Unavailable', 'amber');
    }

    // 6. Expenses and liabilities
    if (obligations !== null) {
        setCheck('expense', 'Records loaded', 'amber');
    } else {
        setCheck('expense', 'Needs review', 'amber');
    }

    // 7. Affordability checklist: use the same stored calculation status as the submit API.
    const currentCalculation = calc && ['VALID','FROZEN'].includes(calc.status) &&
        calc.stale === false && calc.dossierVersion != null && dossier.version != null &&
        String(calc.dossierVersion) === String(dossier.version);
    const frozen = dossier.submittedAnalysisVersion != null &&
        calc?.analysisVersion === dossier.submittedAnalysisVersion && calc?.status === 'FROZEN';
    if (!calc) {
        setCheck('affordability', 'No calculation', 'amber');
        setPolicy('Calculation required', 'A stored KAN-209 calculation is required for Submit Review.');
    } else {
        const usable = currentCalculation || frozen;
        setCheck('affordability', frozen ? 'Frozen' : currentCalculation ? 'Current version' : calc.status || 'Invalid', usable ? 'green' : 'red', usable ? 'circle-check' : 'circle-x');
        const policy = calc.policyOutcome || 'Not available';
        setPolicy('Policy outcome: ' + policy,
            calc.failureReason || (usable ? 'Stored KAN-209 result. Policy outcome is not a Checker decision.' : 'Calculation is stale, failed or does not match the current dossier version. Recalculate before submission.'),
            usable ? 'amber' : 'red');
    }

    // 8. Submission conditions & KAN-291 warning/error summary
    const editable = ['DRAFT', 'REJECTED', 'REOPENED'].includes(
        String(dossier.status || '').toUpperCase()
    );

    const blockers = [];

    if (!editable) {
        blockers.push(`Trạng thái hồ sơ hiện tại (${dossier.status || 'UNKNOWN'}) không cho phép Maker trình duyệt.`);
    }
    if (documents === null) {
        blockers.push('Chưa xác minh được chứng từ do dịch vụ tài liệu lỗi.');
    } else if (documents.length === 0) {
        blockers.push('Hồ sơ chưa có chứng từ đính kèm.');
    }
    if (!completeIncome) {
        blockers.push(
            income?.dmnGateMessage || `Thu nhập chưa đủ điều kiện (${verifiedMonths}/${requiredMonths || "—"} tháng đã xác minh).`
        );
    }
    if (dossier.version == null) blockers.push('Không có phiên bản hồ sơ để kiểm tra If-Match.');
    if (!calc) {
        blockers.push('Chưa có kết quả tính toán KAN-209. Cần kết quả từ API /calculations, không phải Legacy Snapshot.');
    } else if (!currentCalculation) {
        blockers.push('Kết quả tính toán chưa hợp lệ hoặc không khớp phiên bản hồ sơ. Cần tính lại trước khi trình duyệt.');
    }
    if (calc && !['BASE','STRESS_1','STRESS_2'].every(type => asArray(calc.scenarios).some(v => v.scenarioType === type))) {
        blockers.push('Kết quả KAN-209 chưa có đủ ba kịch bản.');
    }
    if (obligations === null) {
        blockers.push('Chưa hoàn tất kiểm tra nghĩa vụ nợ và chi phí.');
    }

    $('saveDraft').disabled = state.busy || state.loading || !editable;
    $('makerNotes').disabled = state.busy || state.loading || !editable;
    $('caseSelect').disabled = state.busy || state.cases.length === 0;
    $('refreshCase').disabled = state.busy || state.loading;
    $('submitCase').disabled = state.busy || state.loading || blockers.length > 0 || state.calcErrors.length > 0 || Boolean(state.submitIssue);

    const allIssues = [...state.calcErrors, ...blockers];

    if (!editable && !state.submitIssue) {
        setWarning([
            'Trạng thái hiện tại: ' + dossier.status + '. Hồ sơ chỉ đọc đối với Maker.',
            ...state.calcErrors
        ], {type: 'warning', title: 'Hồ sơ không mở cho trình duyệt'});
    } else if (state.submitIssue) {
        setWarning([state.submitIssue, ...allIssues], {type: 'error', title: 'Trình duyệt chưa được xác nhận — Refresh để kiểm tra lại'});
    } else if (state.calcErrors.length > 0) {
        setWarning(allIssues, {
            type: 'error',
            title: 'Lỗi dịch vụ tính toán — Vui lòng thử lại trước khi trình duyệt'
        });
    } else if (blockers.length > 0) {
        setWarning(blockers, {
            type: 'warning',
            title: 'Blocked — Hồ sơ chưa đủ điều kiện trình duyệt'
        });
    } else {
        setWarning(['Tất cả kiểm tra bắt buộc đã sẵn sàng để gửi Checker.'], {
            type: 'ok',
            title: 'Hồ sơ đủ điều kiện trình duyệt'
        });
    }

    window.lucide?.createIcons();
    renderReviewHistory();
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
            const fullId = getDisplayCaseId(item);
            const opt = new Option(
                `${formatCaseId(fullId)}${item.applicantId ? ` – ${item.applicantId}` : ''}`,
                item.id
            );
            opt.title = fullId;
            select.add(opt);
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
    state.calculation = null;
    state.gate = null;
    state.gateMessage = '';
    state.submitIssue = null;
    state.loading = Boolean(id);
    state.documents = null;
    state.obligations = null;
    state.calcErrors = [];
    state.reviewHistory = [];

    $('submitCase').disabled = true;
    $('saveDraft').disabled = true;
    $('refreshCase').disabled = Boolean(id);
    $('makerNotes').disabled = true;
    $('makerNotes').value = '';
    render();

    if (!id) {
        document.querySelector('.review-content')?.classList.remove('is-loading');
        render();
        return;
    }

    setNotice('Loading case data from Backend...');
    document.querySelector('.review-content')?.classList.add('is-loading');

    const path = `/dossiers/${encodeURIComponent(id)}`;

    const results = await Promise.allSettled([
        apiRequest(`${path}/review-detail`),
        apiRequest(`${path}/calculations`),
        apiRequest(`${path}/documents`),
        apiRequest(`${path}/obligations/summary`),
        fetchFinancialGateStatus(id)
    ]);

    if (currentRequest !== state.requestId) return;

    const [review, calculations, docs, debts, gate] = results;
    state.loading = false;
    document.querySelector('.review-content')?.classList.remove('is-loading');
    $('refreshCase').disabled = false;

    const list = value => Array.isArray(value) && value.every(item => item && typeof item === 'object' && !Array.isArray(item));
    const reviewData = review.status === 'fulfilled' ? review.value : null;
    if (reviewData?.dossier?.id !== id) {
        const msg = 'Unable to load review detail: ' + (review.reason?.message || 'Invalid dossier response');
        setNotice(msg, true);
        state.calcErrors.push(msg);
        render();
        return;
    }
    state.dossier = reviewData.dossier;
    state.income = reviewData.incomeSummary?.dossierId === id ? reviewData.incomeSummary : null;
    state.transactions = asArray(reviewData.transactions);
    state.reviewHistory = asArray(reviewData.reviewHistory);
    if (!state.income) state.calcErrors.push('Không thể xác minh dữ liệu thu nhập của hồ sơ.');

    if (calculations.status === 'fulfilled' && list(calculations.value) &&
        calculations.value.every(c => c.dossierId === id && Number.isInteger(c.analysisVersion))) {
        const rows = [...calculations.value].sort((a,b) => b.analysisVersion - a.analysisVersion);
        state.calculation = state.dossier.submittedAnalysisVersion != null &&
            !['DRAFT','REJECTED','REOPENED'].includes(state.dossier.status)
            ? rows.find(c => c.analysisVersion === state.dossier.submittedAnalysisVersion) || null
            : rows[0] || null;
    } else state.calcErrors.push('Không thể tải kết quả KAN-209: ' + (calculations.reason?.message || 'Invalid response'));

    state.documents = docs.status === 'fulfilled' && list(docs.value) ? docs.value : null;
    if (state.documents === null) state.calcErrors.push('Không thể kiểm tra chứng từ: ' + (docs.reason?.message || 'Invalid response'));

    const summary = debts.status === 'fulfilled' ? debts.value : null;
    if (summary?.dossierId === id && summary.dossierVersion != null &&
        state.dossier.version != null && String(summary.dossierVersion) === String(state.dossier.version) &&
        ['expenses','debts','payrollDeductions','repaymentSchedules'].every(key => list(summary[key]))) {
        state.obligations = summary;
    } else state.calcErrors.push('Không thể xác minh chi phí và nghĩa vụ nợ đúng phiên bản hồ sơ: ' + (debts.reason?.message || 'Invalid response or version mismatch'));

    // KAN-417 V2 gate is separate from KAN-220, whose Backend freezes KAN-209.
    // Do not conflate version IDs or require a V2 snapshot for the KAN-220 submission endpoint.
    if (gate.status === 'fulfilled' && gate.value?.dossierId === id &&
        Number.isInteger(gate.value.analysisVersion) && typeof gate.value.formalReleaseAllowed === 'boolean') {
        state.gate = gate.value;
    } else {
        state.gateMessage = gate.reason?.status === 404 ? 'No V2 formal gate result for this case.' :
            'V2 formal gate unavailable: ' + (gate.reason?.message || 'Invalid response');
    }

    try { $('makerNotes').value = localStorage.getItem(noteKey(id)) || ''; } catch { $('makerNotes').value = ''; }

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

    setNotice(state.calcErrors.length
        ? 'Some required information could not be verified. Refresh to retry.'
        : 'Case information loaded from Backend.');
    document.querySelector('.review-content')?.classList.remove('is-loading');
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

// Submit dossier to Checker with If-Match and 403/412/5xx handling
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
        `Submit ${formatCaseId(getDisplayCaseId(dossier))} to Checker? This will change the case status and lock the snapshot. Maker notes are NOT sent to Backend.`
    );

    if (!confirmed) return;

    state.busy = true;
    render();

    const ifMatch = dossier.etag ?? dossier.version;

    try {
        const latest = await apiRequest('/dossiers/' + encodeURIComponent(dossier.id) + '/calculations/latest');
        if (latest?.dossierId !== dossier.id || latest.analysisVersion !== state.calculation?.analysisVersion ||
            latest.stale !== false || !['VALID','FROZEN'].includes(latest.status) ||
            String(latest.dossierVersion) !== String(dossier.version)) {
            throw new Error('Calculation version changed. Refresh and review before submitting.');
        }
        const result = await submitDossier(dossier.id, ifMatch);

        if (
            result?.id !== dossier.id ||
            String(result?.status || '').toUpperCase() !== 'PENDING_APPROVAL' ||
            result.submittedAnalysisVersion !== state.calculation?.analysisVersion || !result.frozenAt
        ) {
            throw new Error(
                'Submission response did not confirm PENDING_APPROVAL. Refresh and verify the case status.'
            );
        }

        state.dossier = result;
        state.calculation = {...latest, status: "FROZEN"};

        setNotice(
            `Đã gửi duyệt thành công (PENDING_APPROVAL). Analysis Version: ${result.submittedAnalysisVersion ?? 'N/A'}, Frozen At: ${formatDateTime(result.frozenAt)}.`
        );

    } catch (error) {
        state.submitIssue = formatApiError(error, 'Submission could not be confirmed. Refresh before retrying.');
        if (error.status === 403) {
            const msg = formatApiError(error, '403 Forbidden: Bạn không có quyền gửi hồ sơ này.');
            setNotice(msg, true);
            setWarning([msg], {
                type: 'error',
                title: '403 Forbidden'
            });
        } else if (error.status === 409 || error.status === 412) {
            const msg = formatApiError(error);
            setNotice(msg, true);
            setWarning([msg], {
                type: 'error',
                title: `${error.status} Conflict / Precondition Failed`
            });
        } else if (error.status === 400) {
            const msg = formatApiError(error);
            setNotice(msg, true);
            setWarning([msg], {
                type: 'warning',
                title: 'Chưa đủ điều kiện gửi duyệt (KAN-311)'
            });
        } else if (error.status >= 500) {
            const msg = `Dịch vụ tính toán/xử lý trình duyệt đang gặp sự cố (${error.status}): ${error.message}`;
            setNotice(msg, true);
            setWarning([msg], {
                type: 'error',
                title: 'Lỗi hệ thống khi trình duyệt'
            });
        } else {
            const msg = `Unable to submit case: ${error.message}`;
            setNotice(msg, true);
            setWarning([msg], {
                type: 'error',
                title: 'Trình duyệt thất bại'
            });
        }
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
    $('refreshCase').addEventListener('click', () => loadCase($('caseSelect').value));

    await loadCases();
}

init().catch(error => {
    setNotice(`Page error: ${error.message}`, true);
});