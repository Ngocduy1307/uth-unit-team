import { apiRequest, formatApiError, submitDossier } from '../services/api.js?v=20261214c';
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
    snapshot: null,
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
        'frozenAt'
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
    const snapshot = state.snapshot;
    const documents = state.documents;
    const obligations = state.obligations;

    // 2. Eligible income & version / frozen metadata
    const eligible =
        income?.eligibleMonthlyIncome ??
        snapshot?.eligibleNetIncome;

    val('eligibleIncome', money(eligible));

    const submittedVer = dossier.submittedAnalysisVersion ?? snapshot?.snapshotVersion;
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
    } else {
        setCheck('income', 'Unavailable', 'amber');
    }

    // 6. Expenses and liabilities
    if (snapshot && obligations !== null) {
        setCheck('expense', 'Review figures', 'amber');
    } else {
        setCheck('expense', 'Needs review', 'amber');
    }

    // 7. Affordability checklist
    if (!snapshot) {
        setCheck('affordability', 'No evaluation', 'amber');

        setPolicy(
            'Insufficient Evidence',
            'A saved financial assessment is required before review.'
        );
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
            `Thu nhập chưa đủ điều kiện (${verifiedMonths}/${requiredMonths} tháng đã xác minh).`
        );
    }
    if (!snapshot) {
        blockers.push('Chưa có kết quả phân tích khả năng trả nợ (Affordability Snapshot).');
    }
    if (obligations === null) {
        blockers.push('Chưa hoàn tất kiểm tra nghĩa vụ nợ và chi phí.');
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

    const allIssues = [...state.calcErrors, ...blockers];

    if (state.calcErrors.length > 0) {
        setWarning(allIssues, {
            type: 'error',
            title: 'Lỗi dịch vụ tính toán — Vui lòng thử lại trước khi trình duyệt'
        });
    } else if (blockers.length > 0) {
        setWarning(blockers, {
            type: 'warning',
            title: 'Hồ sơ chưa đủ điều kiện trình duyệt'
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
    state.snapshot = null;
    state.documents = null;
    state.obligations = null;
    state.calcErrors = [];
    state.reviewHistory = [];

    $('submitCase').disabled = true;
    $('saveDraft').disabled = true;

    if (!id) {
        render();
        return;
    }

    setNotice('Loading case data from Backend...');
    document.querySelector('.review-content')?.classList.add('is-loading');

    const path = `/dossiers/${encodeURIComponent(id)}`;

    const results = await Promise.allSettled([
        apiRequest(`${path}/review-detail`),
        apiRequest(`${path}/snapshots`),
        apiRequest(`${path}/documents`),
        apiRequest(`${path}/obligations`)
    ]);

    if (currentRequest !== state.requestId) return;

    const [review, snapshot, docs, debts] = results;

    state.calcErrors = [];

    if (snapshot.status === 'rejected') {
        state.calcErrors.push(
            `Dịch vụ tính toán tài chính (Snapshots) báo lỗi: ${snapshot.reason?.message || 'Không phản hồi'}`
        );
    }
    if (docs.status === 'rejected') {
        state.calcErrors.push(
            `Không thể kiểm tra danh sách chứng từ: ${docs.reason?.message || 'Lỗi dịch vụ'}`
        );
    }
    if (debts.status === 'rejected') {
        state.calcErrors.push(
            `Không thể tải nghĩa vụ nợ (Obligations): ${debts.reason?.message || 'Lỗi dịch vụ'}`
        );
    }

    // Review detail contains dossier, incomeSummary and transactions.
    if (
        review.status !== 'fulfilled' ||
        !review.value ||
        !review.value.dossier
    ) {
        const msg = `Unable to load review detail: ${
            review.reason?.message || 'Invalid response'
        }`;
        setNotice(msg, true);
        state.calcErrors.unshift(msg);
        render();
        return;
    }

    const detail = review.value;

    state.dossier = detail.dossier;
    state.income = detail.incomeSummary || null;
    state.transactions = asArray(detail.transactions);
    state.reviewHistory = asArray(detail.reviewHistory);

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

    const ifMatch = dossier.etag ?? dossier.version ?? '';

    try {
        const result = await submitDossier(dossier.id, ifMatch);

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
            `Đã gửi duyệt thành công (PENDING_APPROVAL). Analysis Version: ${result.submittedAnalysisVersion ?? 'N/A'}, Frozen At: ${formatDateTime(result.frozenAt)}.`
        );

    } catch (error) {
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

    await loadCases();
}

init().catch(error => {
    setNotice(`Page error: ${error.message}`, true);
});