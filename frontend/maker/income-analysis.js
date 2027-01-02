import { incomeIssues, showFinancialWarnings, hasNumber } from "../services/financial-warnings.js?v=kan404";
import { requireRole } from '../services/auth-guard.js?v=20261214c';
import { fetchAllDossiers, fetchDossiersByStatus, fetchDossierById, fetchIncomeSummary, fetchIncomeReconciliation, fetchTransactions, updateIncomeSourceStatus, updateTransaction, normalizeStatements, matchIncome, createPayrollRecord } from '../services/api.js?v=20261214c';
import { formatCaseId, getDisplayCaseId } from "../services/format.js";
const $ = id => document.getElementById(id), text = (id, v) => { $(id).textContent = v ?? '' }, money = v => v == null || String(v).trim() === '' || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('vi-VN', {maximumFractionDigits: 0}) + ' VND';
let id = '', dossier = null, summary = null, selected = null, revision = 0, busy = false;
const locked = () => ['PENDING_APPROVAL', 'APPROVED', 'PENDING_REVIEW', 'COMPLETED'].includes(dossier?.status);
const ready = () => ['READY', 'READY_FOR_AFFORDABILITY'].includes(summary?.dmnGateStatus) && hasNumber(summary.verifiedMonths) && hasNumber(summary.requiredMonths) && Number(summary.requiredMonths)>0 && Number(summary.verifiedMonths)>=Number(summary.requiredMonths) && Number(summary.eligibleMonthlyIncome)>0;
const notice = (msg, error = false) => { text('normStatusMsg', msg); $('normStatusMsg').className = 'norm-status' + (error ? ' error' : ''); text('saveNotice', msg) };
function setNormalizationStatus(status, message) {
    const el = $('normStatusMsg');

    el.textContent = message;
    el.className = `norm-status norm-${status}`;
    el.dataset.status = status;

    text('saveNotice', message);
}
function button(label, fn, cls = '') { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; b.onclick = fn; return b }
function row(body, values) { const r = body.insertRow(); for (const v of values) { const c = r.insertCell(); if (v instanceof Node) c.append(v); else c.textContent = v ?? '—' } return r }
function empty(body, n, msg) { body.replaceChildren(); const c = body.insertRow().insertCell(); c.colSpan = n; c.textContent = msg }
function controls() { for (const k of ['normalizeBtn', 'addPayrollBtn']) $(k).disabled = busy || !dossier || locked(); $('loadTxBtn').disabled = busy || !id; $('continueBtn').disabled = busy || !ready(); $('saveChanges').disabled = busy || !summary; $('caseSelect').disabled = busy; }
function closeMenu() { $('incomeActionMenu').hidden = true; selected = null }
function render() {
    closeMenu(); showFinancialWarnings($('warning'), id ? incomeIssues(summary) : [], 'income'); text('eligible', money(summary?.eligibleMonthlyIncome)); text('months', summary ? `${summary.verifiedMonths ?? 'Unknown'}/${summary.requiredMonths ?? 'Unknown'}` : '—'); text('missing', summary?.dmnGateMessage || summary?.dmnGateStatus || ''); const badge = $('dossierStatusBadge'); badge.hidden = !dossier; badge.textContent = dossier?.status || ''; badge.className = 'badge dossier-status-badge status-' + String(dossier?.status || '').toLowerCase(); text('checkerFeedbackMsg', dossier?.checkerComment); $('checkerFeedbackMsg').hidden = !dossier?.checkerComment;
    const body = $('sources'); body.replaceChildren(); const sources = summary?.incomeSources || []; if (!sources.length) empty(body, 5, 'No income sources available.'); for (const s of sources) { const label = ({ VERIFIED: 'Verified', EXCLUDED: 'Excluded', NEEDS_REVIEW: 'Needs Review' })[s.status] || s.status || 'Unknown'; const badge = document.createElement('span'); badge.className = 'badge ' + label.toLowerCase().replaceAll(' ', '-'); badge.textContent = label; const action = button('⋯', e => { e.stopPropagation(); selected = s; const m = $('incomeActionMenu'); m.hidden = false; const r = e.currentTarget.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(r.right - 220, innerWidth - 228)) + 'px'; m.style.top = Math.max(8, Math.min(r.bottom + 5, innerHeight - m.offsetHeight - 8)) + 'px'; for (const b of m.querySelectorAll('button')) b.disabled = (busy || locked()) && b.dataset.action !== 'evidence' }, 'action-button'); row(body, [s.source || s.sourceKey, money(s.monthlyAmount), button(s.evidence || 'View evidence', () => evidence(s), 'evidence'), badge, action]); }
    const warnings = sources.filter(s => s.status === 'NEEDS_REVIEW').map(s => s.note || `Review ${s.source || s.sourceKey}`); text('warningText', warnings.join(' · ')); $('warning').hidden = !warnings.length;
    const months = [...(summary?.monthlyBreakdown || [])].sort((a,b) => String(a.month).localeCompare(String(b.month))); const head = $('ledgerHead'); head.replaceChildren(); for (const v of ['Month', ...months.map(m => m.month)]) { const th = document.createElement('th'); th.textContent = v; head.append(th) } const ledger = $('ledger'); ledger.replaceChildren(); if (months.length) { row(ledger, ['Eligible Income', ...months.map(m => money(m.eligibleAmount))]); row(ledger, ['Total Credits', ...months.map(m => money(m.totalCreditAmount))]); } else empty(ledger, 1, summary ? 'No monthly records returned.' : 'Monthly income data unavailable.'); drawChart(months); controls(); window.lucide?.createIcons();
}
function drawChart(months) { const root = $('chart'); root.replaceChildren(); if (!months.length) { root.textContent = 'No monthly income data available.'; return } const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 960 200'); root.append(svg); const add = (tag, attrs, label) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (label != null) e.textContent = label; svg.append(e) }; const max = Math.max(1, ...months.map(m => Number(m.eligibleAmount) || 0)); for (let i = 0; i <= 5; i++) { const y = 160 - i * 26; add('line', { x1: 70, x2: 940, y1: y, y2: y, stroke: '#dce1ea' }); add('text', { x: 60, y: y + 4, 'text-anchor': 'end', 'font-size': 12 }, (max * i / 5 / 1e6).toFixed(1) + 'M') } months.forEach((m, i) => { const x = 100 + i * 800 / Math.max(1, months.length - 1); add('text', { x, y: 185, 'text-anchor': 'middle', 'font-size': 12 }, m.month); if (!hasNumber(m.eligibleAmount)) return; const y = 160 - 130 * Number(m.eligibleAmount) / max; add('circle', { cx: x, cy: y, r: 5, fill: '#159bdb' }); add('text', { x, y: y - 10, 'text-anchor': 'middle', 'font-size': 12 }, (Number(m.eligibleAmount) / 1e6).toFixed(2) + 'M') }) }
function evidence(s) { text('evidenceName', s.evidence || 'Evidence'); text('evidenceInfo', `${s.source || s.sourceKey} · ${money(s.monthlyAmount)}`); $('reviewLink').href = './document-review.html?caseId=' + encodeURIComponent(id); $('evidenceDialog').showModal() }
let editing = null; function edit(s) { editing = s; text('editorTitle', 'Review Income Source'); $('source').value = s.source || s.sourceKey; $('amount').value = s.monthlyAmount ?? 0; $('evidence').value = s.evidence || 'Evidence'; $('status').value = s.status === 'EXCLUDED' ? 'Excluded' : 'Verified'; $('note').value = s.note || ''; $('editor').showModal() }
async function action(fn) { if (busy || !id) return; busy = true; controls(); try { await fn() } catch (e) { notice(e.message, true) } finally { busy = false; controls() } }
async function update(s, status, note = '') { if (locked()) return; await action(async () => { summary = checkedIncome(await updateIncomeSourceStatus(id, s.sourceKey, status, note), id); render(); notice('Income source saved to server.'); $('editor').close() }) }
$('incomeActionMenu').onclick = e => { const a = e.target.closest('[data-action]')?.dataset.action, s = selected; closeMenu(); if (!s) return; if (a === 'evidence') evidence(s); else if (!locked() && !busy) { if (a === 'edit') edit(s); if (a === 'verify' && confirm('Verify this income source?')) update(s, 'VERIFIED'); if (a === 'exclude' && confirm('Exclude this income source?')) update(s, 'EXCLUDED') } };
$('incomeForm').onsubmit = e => { e.preventDefault(); if (editing) update(editing, $('status').value.toUpperCase(), $('note').value.trim()) }; $('cancel').onclick = () => $('editor').close(); $('closeEvidence').onclick = () => $('evidenceDialog').close(); document.addEventListener('click', closeMenu); window.addEventListener('scroll', closeMenu, true); window.addEventListener('resize', closeMenu); document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu() });
const categories = ['SALARY', 'OTHER_INCOME', 'DEBT_REPAYMENT', 'LIVING_EXPENSE', 'INTERNAL_TRANSFER'];
function transactions(items) { const body = $('normTransactions'); body.replaceChildren(); if (!items?.length) empty(body, 7, 'No transactions available.'); for (const t of items || []) { const select = document.createElement('select'); select.className = 'norm-select'; for (const c of new Set([t.normalizedCategory, ...categories].filter(Boolean))) select.add(new Option(c, c)); select.value = t.normalizedCategory || ''; select.disabled = locked(); const save = button('Save', () => action(async () => { if (locked()) return; await updateTransaction(t.id, { normalizedCategory: select.value, isAccepted: t.isAccepted ?? true, adjustmentReason: 'Maker updated category' }); summary = checkedIncome(await matchIncome(id), id); render(); transactions(await fetchTransactions(id)); notice('Transaction saved.') }), 'btn-sm'); save.disabled = locked(); row(body, [t.transactionDate, money(t.amount), t.direction, t.normalizedDescription || t.description, select, t.isDuplicate ? 'DUPLICATE' : t.isAnomaly ? 'ANOMALY' : 'OK', save]) } }
function reconciliation(r) { const p = $('payrollRows'), b = $('bankCreditsRows'); p.replaceChildren(); b.replaceChildren(); for (const v of r?.payrollRecords || []) row(p, [v.payPeriod, v.employerName, money(v.netSalary), v.source]); for (const v of r?.bankCredits || []) row(b, [v.transactionDate, money(v.amount), v.normalizedCategory || v.classification, v.normalizedDescription || v.description]); if (!p.rows.length) empty(p, 4, 'No payroll records.'); if (!b.rows.length) empty(b, 4, 'No bank credits.'); $('reconciliationSummary').hidden = !r; text('reconciliationSummary', r ? `Payroll: ${r.payrollCount ?? (Array.isArray(r.payrollRecords) ? r.payrollRecords.length : 'Unknown')} · Bank credits: ${r.bankCreditsCount ?? (Array.isArray(r.bankCredits) ? r.bankCredits.length : 'Unknown')} · Matching: ${r.matchingReady === true ? 'Ready' : r.matchingReady === false ? 'Waiting data' : 'Unknown'}` : '') }
function checkedIncome(data, dossierId) {
    if (!data || data.dossierId !== dossierId ||
        !Array.isArray(data.monthlyBreakdown) || !Array.isArray(data.incomeSources) ||
        [...data.monthlyBreakdown, ...data.incomeSources].some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
        throw new Error('Invalid income summary for the selected case.');
    }
    return data;
}
async function getIncome(dossierId) {
    return checkedIncome(await fetchIncomeSummary(dossierId), dossierId);
}
async function load() { const seq = ++revision; id = $('caseSelect').value; dossier = null; summary = null; $('dossierIdInput').value = id; $('externalCaseIdInput').value = ''; $('normSummary').hidden = true; reconciliation(null); transactions([]); render(); if (!id) { $('externalCaseIdInput').value = ''; return; } const d = await fetchDossierById(id); if (seq !== revision) return; if (d?.id !== id) throw new Error('Unexpected dossier response.'); dossier = d; $('externalCaseIdInput').value = d?.externalCaseId || ''; render(); const results = await Promise.allSettled([getIncome(id), fetchTransactions(id), fetchIncomeReconciliation(id)]); if (seq !== revision) return; if (results[0].status === 'fulfilled') summary = results[0].value; render(); if (results[1].status === 'fulfilled') transactions(results[1].value); if (results[2].status === 'fulfilled') reconciliation(results[2].value); const errors = results.filter(r => r.status === 'rejected'); notice(errors.length ? errors.map(r => r.reason?.message || 'Unable to load data').join(' · ') : 'Case loaded.', !!errors.length) }
$('caseSelect').onchange = () => action(load); $('loadTxBtn').onclick = () => action(load); $('saveChanges').onclick = () => action(async () => { summary = await getIncome(id); render(); notice('Server data refreshed. Changes are saved when each action succeeds.') }); $('continueBtn').onclick = () => { if (ready() && !busy) location.href = './expenses-liabilities.html?caseId=' + encodeURIComponent(id) };
$('normalizeBtn').onclick = async () => {
    if (busy || !id || locked()) return;

    const externalCaseId = $('externalCaseIdInput').value.trim();

    if (!externalCaseId) {
        setNormalizationStatus(
            'failed',
            'Please enter the DATA_AI external case ID.'
        );
        return;
    }

    if (!confirm('Normalize statements for this case?')) return;

    busy = true;
    controls();

    setNormalizationStatus(
        'processing',
        'Processing... Statements are being normalized.'
    );

    try {
        const result = await normalizeStatements(id, {
            fetchFromDataAi: true,
            externalCaseId
        });

        setNormalizationStatus(
            'completed',
            'Transaction normalization completed successfully.'
        );

        transactions(result.transactions || []);

        $('normSummary').hidden = false;
        text(
            'normSummary',
            `Transactions: ${result.totalTransactions ?? 0} · ` +
            `Duplicates: ${result.duplicateCount ?? 0} · ` +
            `Months: ${result.monthsCovered ?? 0}`
        );

        try {
            summary = checkedIncome(await matchIncome(id), id);
            reconciliation(await fetchIncomeReconciliation(id));
            render();
        } catch (error) {
            summary = null; render();
            setNormalizationStatus('failed', 'Transactions normalized, but income matching or reconciliation could not be refreshed: ' + error.message);
        }

    } catch (error) {
        setNormalizationStatus(
            'failed',
            `Normalization failed: ${error.message}`
        );

    } finally {
        busy = false;
        controls();
    }
};
$('addPayrollBtn').onclick = () => { if (!locked() && !busy && id) { $('payrollForm').reset(); $('payrollPeriod').value = ''; $('payrollNetSalary').value = ''; text('payrollError', ''); $('payrollDialog').showModal() } }; $('cancelPayrollBtn').onclick = () => $('payrollDialog').close(); $('payrollForm').onsubmit = e => { e.preventDefault(); action(async () => { if (locked()) return; const gross = $('payrollGrossSalary').value; await createPayrollRecord(id, { employerName: $('payrollEmployer').value.trim(), payPeriod: $('payrollPeriod').value, netSalary: Number($('payrollNetSalary').value), ...(gross ? { grossSalary: Number(gross) } : {}), notes: $('payrollNotes').value.trim() }); $('payrollDialog').close(); reconciliation(await fetchIncomeReconciliation(id)); summary = checkedIncome(await matchIncome(id), id); render(); notice('Payroll saved.') }) };
async function init() {
    if (!await requireRole('maker')) return;
    controls();
    try {
        let list = await fetchAllDossiers().catch(() => []);
        if (!Array.isArray(list) || !list.length) list = await fetchDossiersByStatus('DRAFT');
        const sel = $('caseSelect');
        sel.replaceChildren(new Option('Select a case', ''));
        const createCaseOption = d => {
            const fullId = getDisplayCaseId(d);
            const label = `${formatCaseId(fullId)}${d.applicantId ? ` – ${d.applicantId}` : ''}`;
            const opt = new Option(label, d.id);
            opt.title = fullId;
            return opt;
        };

        for (const d of list || []) {
            sel.add(createCaseOption(d));
        }
        const requested = new URLSearchParams(location.search).get('caseId');
        if (requested) {
            if (!Array.from(sel.options).some(o => o.value === requested)) {
                const d = await fetchDossierById(requested);
                if (d?.id) sel.add(createCaseOption(d));
            }
            sel.value = requested;
        }
        if (sel.value) {
            id = sel.value;
            await action(load);
        } else {
            render();
        }
    } catch (e) {
        notice(e.message, true);
    }
}
$('caseSelect').onchange = () => { id = $('caseSelect').value; if (id) action(load); else load().catch(e => notice(e.message, true)) };
init().catch(e => notice(e.message, true));
