
import { requireRole } from '../services/auth-guard.js?v=20261214c';
import {
  createDossier,
  createPayrollRecord,
  fetchDossierById,
  fetchDossiersByStatus,
  fetchIncomeReconciliation,
  fetchIncomeSummary,
  fetchTransactions,
  matchIncome,
  normalizeStatements,
  submitDossier,
  updateIncomeSourceStatus,
  updateTransaction,
} from '../services/api.js?v=20261214c';

(() => {
  const $ = id => document.getElementById(id);
  const setText = (id, value) => {
    const el = $(id);
    if (el) {
      el.textContent = value ?? '';
    }
  };
  const setHtml = (id, value) => {
    const el = $(id);
    if (el) {
      el.innerHTML = value ?? '';
    }
  };

  async function init() {
    const ok = await requireRole('maker');
    if (!ok) {
      return;
    }

  // =========================
  // MOCK CASE DATA
  // =========================

  const cases = [
    {
      id: 'CASE-003',
      name: 'Le Van C',
      base: 25000000,
      history: [22, 23, 24, 24, null, 25]
    },
    {
      id: 'CASE-005',
      name: 'Nguyen Van A',
      base: 22000000,
      history: [20, 21, 21, 22, 22, 22]
    },
    {
      id: 'CASE-004',
      name: 'Tran Thi B',
      base: 15000000,
      history: [14, 14, null, 15, 15, 15]
    },
    {
      id: 'CASE-002',
      name: 'Pham Minh D',
      base: 18000000,
      history: [16, 17, 17, 18, 18, 18]
    }
  ].map(c => ({
    ...c,
    sources: [
      {
        source: 'Basic Salary',
        amount: c.base,
        evidence: 'Salary_01.pdf',
        status: 'Verified',
        note: ''
      },
      {
        source: 'Variable Pay',
        amount: 3000000,
        evidence: 'Salary_01.pdf',
        status: 'Needs Review',
        note: 'Confirm whether variable pay is recurring'
      },
      {
        source: 'Reimbursement',
        amount: 2000000,
        evidence: 'Statement.pdf',
        status: 'Excluded',
        note: ''
      }
    ]
  }));

  const months = [
    'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'
  ];

  const fullMonths = [
    'June',
    'July',
    'August',
    'September',
    'October',
    'November'
  ];

  const money = n =>
    n.toLocaleString('en-US') + 'đ';

  let editing = null;
  let activeRealSummary = null;
  let activeDossierId = null;
  let activeDossierStatus = null;
  let activeCheckerComment = null;

  function isDossierLocked() {
    return activeDossierStatus === 'PENDING_APPROVAL' || activeDossierStatus === 'APPROVED';
  }

  function syncDossierApprovalBar() {
    const badge = $('dossierStatusBadge');
    const feedback = $('checkerFeedbackMsg');
    const submitBtn = $('submitForApprovalBtn');
    const normalizeBtn = $('normalizeBtn');
    const addBtn = $('add');
    const addPayrollBtn = $('addPayrollBtn');

    if (!activeDossierId) {
      if (badge) badge.hidden = true;
      if (feedback) feedback.hidden = true;
      if (submitBtn) submitBtn.disabled = true;
      if (normalizeBtn) normalizeBtn.disabled = false;
      if (addBtn) addBtn.disabled = false;
      if (addPayrollBtn) addPayrollBtn.disabled = true;
      return;
    }

    const st = activeDossierStatus || 'DRAFT';
    if (badge) {
      badge.hidden = false;
      badge.textContent = st;
      badge.className = `badge dossier-status-badge status-${st.toLowerCase()}`;
    }

    if (feedback) {
      if (activeCheckerComment) {
        feedback.hidden = false;
        feedback.textContent = `Checker: ${activeCheckerComment}`;
      } else {
        feedback.hidden = true;
        feedback.textContent = '';
      }
    }

    const locked = isDossierLocked();
    if (normalizeBtn) normalizeBtn.disabled = locked;
    if (addBtn) addBtn.disabled = locked;
    if (addPayrollBtn) addPayrollBtn.disabled = locked;
    const hasEligible = Number(activeRealSummary?.eligibleMonthlyIncome || 0) > 0;
    if (submitBtn) submitBtn.disabled = locked || !hasEligible;
  }

  const STATUS_LABELS = {
    VERIFIED: 'Verified',
    NEEDS_REVIEW: 'Needs Review',
    EXCLUDED: 'Excluded',
  };

  function formatStatusLabel(status) {
    return STATUS_LABELS[status] || status || 'Needs Review';
  }

  function toApiStatus(label) {
    const upper = String(label || '').trim().toUpperCase().replaceAll(' ', '_');
    return upper === 'VERIFIED' || upper === 'EXCLUDED' ? upper : 'VERIFIED';
  }

  // =========================
  // CASE SELECT
  // =========================

  for (const c of cases) {
    $('caseSelect').add(
      new Option(`${c.id} · ${c.name}`, c.id)
    );
  }

  const requested = new URLSearchParams(
    location.search
  ).get('caseId');

  if (cases.some(c => c.id === requested)) {
    $('caseSelect').value = requested;
  }

  const current = () =>
    cases.find(c => c.id === $('caseSelect').value);

  // =========================
  // CREATE BUTTON
  // =========================

  function button(text, cls, fn) {
    const b = document.createElement('button');

    b.type = 'button';
    b.textContent = text;
    b.className = cls;

    b.addEventListener('click', fn);

    return b;
  }

  // =========================
  // RENDER INCOME ANALYSIS
  // =========================

  function renderRealIncomeSummary(summary) {
    setText('eligible', money(Number(summary.eligibleMonthlyIncome || 0)));

    const verified = summary.verifiedMonths ?? 0;
    const required = summary.requiredMonths || 6;
    setText('months', `${verified}/${required}`);

    if (summary.dmnGateStatus === 'INSUFFICIENT_EVIDENCE') {
      setText('missing', `Insufficient Evidence (< ${required} months)`);
    } else if (summary.dmnGateStatus === 'NEEDS_MAKER_CONFIRMATION') {
      setText('missing', 'Needs Maker confirmation on pending sources');
    } else {
      setText('missing', 'READY_FOR_AFFORDABILITY (All statements verified)');
    }

    const sourcesBody = $('sources');
    const sources = summary.incomeSources || [];

    if (sourcesBody) {
      sourcesBody.replaceChildren();

      if (!sources.length) {
        const emptyRow = sourcesBody.insertRow();
        const emptyCell = emptyRow.insertCell();
        emptyCell.colSpan = 4;
        emptyCell.textContent = 'Chưa có nguồn thu nào từ hồ sơ này.';
      } else {
        for (const s of sources) {
          const row = sourcesBody.insertRow();
          row.insertCell().textContent = s.source || s.sourceKey;
          row.insertCell().textContent = money(Number(s.monthlyAmount || 0));

          row.insertCell().append(
            button(
              s.evidence || 'DATA_AI Statement',
              'evidence',
              () => showEvidence({
                source: s.source || s.sourceKey,
                amount: Number(s.monthlyAmount || 0),
                evidence: s.evidence || 'DATA_AI Statement',
              })
            )
          );

          const label = formatStatusLabel(s.status);
          const statusCell = row.insertCell();
          const wrap = document.createElement('div');
          wrap.className = 'source-status-actions';

          wrap.append(
            button(
              label,
              'badge ' + label.toLowerCase().replaceAll(' ', '-'),
              () => openEditor({
                sourceKey: s.sourceKey,
                source: s.source || s.sourceKey,
                amount: Number(s.monthlyAmount || 0),
                evidence: s.evidence || 'DATA_AI Statement',
                status: label,
                note: s.note || '',
              })
            )
          );

          const locked = isDossierLocked();
          const verifyBtn = button(
            'Verify',
            'btn-inline-action btn-inline-verify',
            () => handleSourceStatusChange(s.sourceKey, 'VERIFIED')
          );
          verifyBtn.disabled = locked || s.status === 'VERIFIED';

          const excludeBtn = button(
            'Exclude',
            'btn-inline-action btn-inline-exclude',
            () => handleSourceStatusChange(s.sourceKey, 'EXCLUDED')
          );
          excludeBtn.disabled = locked || s.status === 'EXCLUDED';

          wrap.append(verifyBtn, excludeBtn);
          statusCell.append(wrap);
        }
      }
    }

    const warnings = [];
    if (summary.dmnGateStatus === 'INSUFFICIENT_EVIDENCE' && summary.dmnGateMessage) {
      warnings.push(summary.dmnGateMessage);
    }
    for (const s of sources) {
      if (s.status === 'NEEDS_REVIEW') {
        warnings.push(s.note || `Review ${s.source || s.sourceKey}`);
      }
    }
    setText('warning', warnings.length ? '⚠ ' + warnings.join(' · ') : '');

    const breakdown = summary.monthlyBreakdown || [];
    const chartValues = breakdown.map(b => Number((Number(b.eligibleAmount || 0) / 1000000).toFixed(2)));
    const chartLabels = breakdown.map(b => b.month || '');
    drawChart(chartValues, chartLabels);
  }

  function render() {
    syncDossierApprovalBar();
    if (activeRealSummary) {
      renderRealIncomeSummary(activeRealSummary);
      return;
    }

    const c = current();

    // Calculate eligible monthly income
    const eligibleIncome = c.sources
      .filter(s => s.status === 'Verified')
      .reduce((sum, s) => sum + s.amount, 0);

    setText('eligible', money(eligibleIncome));

    // Months verified
    setText('months', c.history.filter(v => v !== null).length + '/6');

    // Missing statements
    const missing = fullMonths.filter(
      (m, i) => c.history[i] === null
    );

    setText(
      'missing',
      missing.length
        ? missing.join(', ') + ' statement missing'
        : 'All statements available'
    );

    // Render income sources
    const sourcesBody = $('sources');
    if (sourcesBody) {
      sourcesBody.replaceChildren();

      for (const s of c.sources) {
        const row = sourcesBody.insertRow();

        // Source
        row.insertCell().textContent = s.source;

        // Monthly amount
        row.insertCell().textContent = money(s.amount);

        // Evidence
        row.insertCell().append(
          button(
            s.evidence,
            'evidence',
            () => showEvidence(s)
          )
        );

        // Status
        row.insertCell().append(
          button(
            s.status,
            'badge ' +
              s.status.toLowerCase().replaceAll(' ', '-'),
            () => openEditor(s)
          )
        );
      }
    }

    // Income review warning
    const pending = c.sources.filter(
      s => s.status === 'Needs Review'
    );

    setText(
      'warning',
      pending.length
        ? '⚠ ' + pending
            .map(s => s.note || `Review ${s.source}`)
            .join(' · ')
        : ''
    );

    // Render monthly income chart
    drawChart(c.history);
  }

  // =========================
  // ADD / EDIT INCOME
  // =========================

  function openEditor(s = null) {
    editing = s;

    $('editorTitle').textContent = s
      ? 'Review Income Source'
      : 'Add Income';

    $('source').value = s?.source || '';
    $('amount').value = s?.amount ?? '';
    $('evidence').value = s?.evidence || '';
    $('status').value = s?.status || 'Needs Review';
    $('note').value = s?.note || '';

    $('editor').showModal();
  }

  // Save income source
  $('incomeForm').addEventListener('submit', async e => {
    e.preventDefault();

    const source = $('source').value.trim();
    const evidence = $('evidence').value.trim();

    if (!source || !evidence) {
      alert('Please enter a source and evidence filename.');
      return;
    }

    if (activeRealSummary && activeDossierId && editing?.sourceKey) {
      const apiStatus = toApiStatus($('status').value);
      const noteVal = $('note').value.trim();
      try {
        const res = await updateIncomeSourceStatus(activeDossierId, editing.sourceKey, apiStatus, noteVal);
        activeRealSummary = res;
        $('editor').close();
        render();
        setNormStatus(`Đã cập nhật ${editing.sourceKey} -> ${apiStatus}.`);
      } catch (err) {
        setNormStatus(`Lỗi cập nhật trạng thái nguồn thu: ${err.message}`, true);
      }
      return;
    }

    const data = {
      source,
      amount: Number($('amount').value),
      evidence,
      status: $('status').value,
      note: $('note').value.trim()
    };

    if (editing) {
      Object.assign(editing, data);
    } else {
      current().sources.push(data);
    }

    $('editor').close();

    render();
  });

  // =========================
  // VIEW EVIDENCE
  // =========================

  function showEvidence(s) {
    $('evidenceName').textContent = s.evidence;

    const ownerLabel = activeDossierId ? `Dossier ${activeDossierId}` : current().name;
    $('evidenceInfo').textContent =
      `${s.source} · ${money(s.amount)} · ${ownerLabel}`;

    $('reviewLink').href =
      'document-review.html?caseId=' +
      encodeURIComponent(activeDossierId || current().id);

    $('evidenceDialog').showModal();
  }

  // =========================
  // MONTHLY INCOME CHART
  // =========================

  function drawChart(values, labels = months) {
    const valid = values.filter(v => v !== null && v !== undefined && Number.isFinite(v));
    const maxRaw = valid.length ? Math.max(...valid) : 30;
    const top = maxRaw <= 30 ? 30 : Math.ceil(maxRaw / 10) * 10;
    const step = top === 30 ? 5 : top / 5;
    const count = values.length;
    const spacing = count > 1 ? Math.min(100, 500 / (count - 1)) : 0;
    const x = i => (count <= 1 ? 325 : 75 + i * spacing);
    const y = v => 175 - (Math.max(0, v) / top) * 135;

    let svg = `
      <svg
        viewBox="0 0 650 220"
        role="img"
        aria-label="Monthly eligible income in million VND; missing months have no data"
        xmlns="http://www.w3.org/2000/svg">
    `;

    // Horizontal grid lines
    for (let v = step; v <= top + 0.001; v += step) {
      const tick = Math.round(v * 10) / 10;
      svg += `
        <line
          x1="48"
          y1="${y(tick)}"
          x2="620"
          y2="${y(tick)}"
          stroke="#e1e5ed"
        />

        <text
          x="40"
          y="${y(tick) + 4}"
          text-anchor="end"
          font-size="11"
          fill="#334155">
          ${tick}M
        </text>
      `;
    }

    // Chart axes
    svg += `
      <path
        d="M48 40V175H620"
        fill="none"
        stroke="#94a3b8"
      />

      <text
        x="13"
        y="110"
        transform="rotate(-90 13 110)"
        text-anchor="middle"
        font-size="11">
        Million VND
      </text>
    `;

    if (!values.length) {
      svg += `
        <text
          x="334"
          y="115"
          text-anchor="middle"
          font-size="12"
          fill="#64748b">
          Chưa có dữ liệu thu nhập theo tháng
        </text>
      `;
      setHtml('chart', svg + '</svg>');
      return;
    }

    // Monthly data
    values.forEach((v, i) => {
      // Month label
      svg += `
        <text
          x="${x(i)}"
          y="198"
          text-anchor="middle"
          font-size="12">
          ${labels[i] ?? ''}
        </text>
      `;

      // Missing month
      if (v === null || v === undefined) {
        svg += `
          <text
            x="${x(i)}"
            y="169"
            text-anchor="middle"
            font-size="11"
            fill="#64748b">
            No data
          </text>
        `;

        return;
      }

      // Connect consecutive data points
      if (i && values[i - 1] !== null && values[i - 1] !== undefined) {
        svg += `
          <line
            x1="${x(i - 1)}"
            y1="${y(values[i - 1])}"
            x2="${x(i)}"
            y2="${y(v)}"
            stroke="#78c7ed"
            stroke-width="2"
          />
        `;
      }

      // Data point and value
      svg += `
        <circle
          cx="${x(i)}"
          cy="${y(v)}"
          r="4"
          fill="#39a9e7"
        />

        <text
          x="${x(i)}"
          y="${y(v) - 13}"
          text-anchor="middle"
          font-size="11">
          ${v}M
        </text>
      `;
    });

    setHtml('chart', svg + '</svg>');
  }

  // =========================
  // EVENT LISTENERS
  // =========================

  // Change customer case
  $('caseSelect').addEventListener('change', () => {
    activeRealSummary = null;
    activeDossierId = null;
    activeDossierStatus = null;
    activeCheckerComment = null;
    render();
  });

  // Add income
  $('add').addEventListener('click', () => {
    openEditor();
  });

  // Cancel income editor
  $('cancel').addEventListener('click', () => {
    $('editor').close();
  });

  // Close evidence dialog
  $('closeEvidence').addEventListener('click', () => {
    $('evidenceDialog').close();
  });

  // =========================
  // INITIAL RENDER
  // =========================

  const NORMALIZED_CATEGORIES = [
    'SALARY',
    'OTHER_INCOME',
    'DEBT_REPAYMENT',
    'LIVING_EXPENSE',
    'INTERNAL_TRANSFER',
  ];

  function setNormStatus(message, isError = false) {
    const el = $('normStatusMsg');
    if (!el) {
      return;
    }
    el.textContent = message;
    el.className = isError ? 'norm-status error' : 'norm-status';
  }

  function renderNormalizedSummary(summary) {
    const box = $('normSummary');
    if (!box) {
      return;
    }
    if (!summary) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.innerHTML = `
      <span><strong>Source:</strong> ${summary.sourceSystem}</span>
      <span><strong>Total:</strong> ${summary.totalTransactions}</span>
      <span><strong>Duplicates:</strong> ${summary.duplicateCount}</span>
      <span><strong>Anomalies:</strong> ${summary.anomalyCount}</span>
      <span><strong>Months:</strong> ${summary.monthsCovered}</span>
      <span><strong>6-Month Continuity:</strong> ${summary.hasSixMonthContinuity ? 'PASS' : 'FAIL'} (${summary.continuityNotes || ''})</span>
    `;
  }

  function renderReconciliation(recon) {
    const sumBox = $('reconciliationSummary');
    const payrollBody = $('payrollRows');
    const bankBody = $('bankCreditsRows');

    if (sumBox) {
      if (!recon) {
        sumBox.hidden = true;
      } else {
        sumBox.hidden = false;
        sumBox.innerHTML = `
          <span><strong>Payroll:</strong> ${recon.payrollCount} bản ghi (TB ${money(Number(recon.averageMonthlyPayroll || 0))}/tháng)</span>
          <span><strong>Bank Credits:</strong> ${recon.bankCreditsCount} giao dịch (TB ${money(Number(recon.averageMonthlyBankCredits || 0))}/tháng)</span>
          <span><strong>Matching Ready:</strong> ${recon.matchingReady ? 'READY' : 'WAITING_DATA'}</span>
        `;
      }
    }

    if (payrollBody) {
      payrollBody.replaceChildren();
      const items = recon?.payrollRecords || [];
      if (!items.length) {
        const r = payrollBody.insertRow();
        const c = r.insertCell();
        c.colSpan = 4;
        c.textContent = 'Chưa có dữ liệu Payroll.';
      } else {
        for (const p of items) {
          const r = payrollBody.insertRow();
          r.insertCell().textContent = p.payPeriod || '';
          r.insertCell().textContent = p.employerName || '';
          r.insertCell().textContent = money(Number(p.netSalary || 0));
          r.insertCell().textContent = p.source || 'MANUAL';
        }
      }
    }

    if (bankBody) {
      bankBody.replaceChildren();
      const credits = recon?.bankCredits || [];
      if (!credits.length) {
        const r = bankBody.insertRow();
        const c = r.insertCell();
        c.colSpan = 4;
        c.textContent = 'Chưa có giao dịch Bank Credits.';
      } else {
        for (const bc of credits) {
          const r = bankBody.insertRow();
          r.insertCell().textContent = bc.transactionDate || '';
          r.insertCell().textContent = money(Number(bc.amount || 0));
          r.insertCell().textContent = bc.normalizedCategory || bc.classification || '';
          r.insertCell().textContent = bc.normalizedDescription || bc.description || '';
        }
      }
    }
  }

  async function loadReconciliation(dossierId) {
    if (!dossierId) {
      renderReconciliation(null);
      return;
    }
    try {
      const recon = await fetchIncomeReconciliation(dossierId);
      renderReconciliation(recon);
    } catch {
      renderReconciliation(null);
    }
  }

  async function loadRealIncomeSummary(dossierId, runMatch = false) {
    if (!dossierId) {
      return;
    }
    activeDossierId = dossierId;
    const dossier = await fetchDossierById(dossierId);
    activeDossierStatus = dossier?.status || 'DRAFT';
    activeCheckerComment = dossier?.checkerComment || null;

    const shouldRunMatch = runMatch && !isDossierLocked();
    const summary = shouldRunMatch
      ? await matchIncome(dossierId)
      : await fetchIncomeSummary(dossierId);
    activeRealSummary = summary;
    render();
    await loadReconciliation(dossierId);
  }

  $('addPayrollBtn')?.addEventListener('click', () => {
    if (!activeDossierId || isDossierLocked()) {
      return;
    }
    setText('payrollError', '');
    $('payrollDialog')?.showModal();
  });

  $('cancelPayrollBtn')?.addEventListener('click', () => {
    $('payrollDialog')?.close();
  });

  $('payrollForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activeDossierId) {
      return;
    }
    const saveBtn = $('savePayrollBtn');
    setText('payrollError', '');
    const grossVal = $('payrollGrossSalary')?.value?.trim();
    const payload = {
      employerName: $('payrollEmployer').value.trim(),
      payPeriod: $('payrollPeriod').value.trim(),
      netSalary: Number($('payrollNetSalary').value),
      ...(grossVal ? { grossSalary: Number(grossVal) } : {}),
      notes: $('payrollNotes').value.trim(),
    };
    try {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Đang lưu...';
      }
      await createPayrollRecord(activeDossierId, payload);
      $('payrollDialog')?.close();
      await loadReconciliation(activeDossierId);
      setNormStatus(`Đã lưu bản ghi Payroll kỳ ${payload.payPeriod} cho hồ sơ ${activeDossierId}.`);
    } catch (err) {
      setText('payrollError', `Lỗi: ${err.message}`);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Lưu Payroll';
      }
    }
  });

  function openSubmitConfirmDialog() {
    if (!activeDossierId) {
      return;
    }
    $('submitConfirmError').textContent = '';
    $('submitConfirmMessage').textContent =
      `Gửi hồ sơ ${activeDossierId} (Eligible Income: ${money(Number(activeRealSummary?.eligibleMonthlyIncome || 0))}) sang Checker phê duyệt? Sau khi gửi, hồ sơ sẽ bị khóa chỉnh sửa.`;
    $('submitConfirmDialog').showModal();
  }

  $('submitForApprovalBtn')?.addEventListener('click', openSubmitConfirmDialog);

  $('cancelSubmitConfirmBtn').addEventListener('click', () => {
    $('submitConfirmDialog').close();
  });

  $('confirmSubmitBtn').addEventListener('click', async () => {
    if (!activeDossierId) {
      return;
    }
    const btn = $('confirmSubmitBtn');
    const errEl = $('submitConfirmError');
    errEl.textContent = '';
    try {
      btn.disabled = true;
      btn.textContent = 'Đang gửi...';
      const updated = await submitDossier(activeDossierId);
      activeDossierStatus = updated.status;
      activeCheckerComment = updated.checkerComment || null;
      $('submitConfirmDialog').close();
      render();
      const items = await fetchTransactions(activeDossierId);
      renderNormalizedTransactions(items, activeDossierId);
      setNormStatus(`Đã gửi duyệt hồ sơ ${activeDossierId} thành công (${updated.status}). Hồ sơ đã được khóa chỉnh sửa.`);
    } catch (err) {
      errEl.textContent = `Lỗi: ${err.message}`;
      setNormStatus(`Không thể gửi duyệt: ${err.message}`, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Xác nhận gửi duyệt';
    }
  });

  async function handleSourceStatusChange(sourceKey, newStatus) {
    if (!activeDossierId) {
      return;
    }
    try {
      setNormStatus(`Đang cập nhật trạng thái nguồn thu ${sourceKey} -> ${newStatus}...`);
      const res = await updateIncomeSourceStatus(activeDossierId, sourceKey, newStatus);
      activeRealSummary = res;
      render();
      setNormStatus(`Đã cập nhật ${sourceKey} thành ${newStatus}. Eligible Income: ${money(Number(res.eligibleMonthlyIncome || 0))}`);
    } catch (err) {
      setNormStatus(`Lỗi cập nhật trạng thái nguồn thu: ${err.message}`, true);
    }
  }

  function renderNormalizedTransactions(items, dossierIdForRefresh = null) {
    const tbody = $('normTransactions');
    tbody.replaceChildren();

    if (!items || !items.length) {
      const row = tbody.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 7;
      cell.textContent = 'Không có giao dịch nào cho hồ sơ này.';
      return;
    }

    for (const tx of items) {
      const row = tbody.insertRow();
      row.insertCell().textContent = tx.transactionDate || '';
      row.insertCell().textContent = Number(tx.amount || 0).toLocaleString('vi-VN') + ' VND';
      row.insertCell().textContent = tx.direction || '';
      row.insertCell().textContent = tx.normalizedDescription || tx.description || '';

      const catCell = row.insertCell();
      const select = document.createElement('select');
      select.className = 'norm-select';
      select.disabled = isDossierLocked();
      for (const cat of NORMALIZED_CATEGORIES) {
        const opt = new Option(cat, cat);
        if (tx.normalizedCategory === cat) {
          opt.selected = true;
        }
        select.add(opt);
      }
      catCell.append(select);

      const flagCell = row.insertCell();
      if (tx.isDuplicate) {
        const dup = document.createElement('span');
        dup.className = 'badge-flag badge-dup';
        dup.textContent = 'DUPLICATE';
        dup.title = tx.duplicateGroupId || 'Duplicate transaction';
        flagCell.append(dup);
      }
      if (tx.isAnomaly) {
        const anom = document.createElement('span');
        anom.className = 'badge-flag badge-anom';
        anom.textContent = 'ANOMALY';
        anom.title = tx.anomalyReason || 'Anomaly detected';
        flagCell.append(anom);
      }
      if (!tx.isDuplicate && !tx.isAnomaly) {
        const ok = document.createElement('span');
        ok.className = 'badge-flag badge-ok';
        ok.textContent = 'OK';
        flagCell.append(ok);
      }

      const actionCell = row.insertCell();
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-sm';
      saveBtn.textContent = 'Lưu';
      saveBtn.disabled = isDossierLocked();
      saveBtn.addEventListener('click', async () => {
        try {
          saveBtn.disabled = true;
          await updateTransaction(tx.id, {
            normalizedCategory: select.value,
            isAccepted: tx.isAccepted ?? true,
            adjustmentReason: 'Maker updated category via Income Analysis UI',
          });
          const targetDossierId = dossierIdForRefresh || tx.dossierId || $('dossierIdInput').value.trim();
          if (targetDossierId) {
            await loadRealIncomeSummary(targetDossierId, true);
          }
          setNormStatus(`Đã cập nhật giao dịch ${tx.id} thành ${select.value}.`);
        } catch (err) {
          setNormStatus(`Lỗi cập nhật: ${err.message}`, true);
        } finally {
          saveBtn.disabled = false;
        }
      });
      actionCell.append(saveBtn);
    }
  }

  async function loadExistingDossierId() {
    try {
      const list = await fetchDossiersByStatus('DRAFT');
      if (Array.isArray(list) && list.length > 0 && !$('dossierIdInput').value.trim()) {
        $('dossierIdInput').value = list[0].id;
      }
    } catch {
    }
  }

  function createManualTxRow(defaults = {}) {
    const tr = document.createElement('tr');

    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.required = true;
    dateInput.value = defaults.transactionDate || new Date().toISOString().slice(0, 10);

    const amountInput = document.createElement('input');
    amountInput.type = 'number';
    amountInput.min = '1';
    amountInput.step = '1';
    amountInput.required = true;
    amountInput.value = defaults.amount || 25000000;

    const dirSelect = document.createElement('select');
    dirSelect.add(new Option('CREDIT', 'CREDIT'));
    dirSelect.add(new Option('DEBIT', 'DEBIT'));
    if (defaults.direction) {
      dirSelect.value = defaults.direction;
    }

    const descInput = document.createElement('input');
    descInput.type = 'text';
    descInput.required = true;
    descInput.maxLength = 255;
    descInput.placeholder = 'CTY ABC TRA LUONG THANG...';
    descInput.value = defaults.description || '';

    const catSelect = document.createElement('select');
    catSelect.add(new Option('Tự động', ''));
    for (const cat of NORMALIZED_CATEGORIES) {
      catSelect.add(new Option(cat, cat));
    }
    if (defaults.category) {
      catSelect.value = defaults.category;
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-remove-row';
    removeBtn.textContent = '×';
    removeBtn.title = 'Xóa dòng';
    removeBtn.addEventListener('click', () => {
      if ($('manualTxRows').children.length > 1) {
        tr.remove();
      }
    });

    for (const el of [dateInput, amountInput, dirSelect, descInput, catSelect, removeBtn]) {
      tr.insertCell().append(el);
    }
    $('manualTxRows').append(tr);
  }

  $('manualIntakeBtn').addEventListener('click', () => {
    $('manualIntakeError').textContent = '';
    if (!$('manualTxRows').children.length) {
      createManualTxRow({
        transactionDate: '2026-06-05',
        amount: 25000000,
        direction: 'CREDIT',
        description: 'CTY ABC TRA LUONG THANG 06/2026',
        category: 'SALARY',
      });
    }
    $('manualIntakeDialog').showModal();
  });

  $('addManualTxRowBtn').addEventListener('click', () => {
    createManualTxRow();
  });

  $('cancelManualIntakeBtn').addEventListener('click', () => {
    $('manualIntakeDialog').close();
  });

  $('manualIntakeForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = $('manualIntakeError');
    errorEl.textContent = '';
    const submitBtn = $('submitManualIntakeBtn');

    const rows = Array.from($('manualTxRows').querySelectorAll('tr'));
    if (!rows.length) {
      errorEl.textContent = 'Vui lòng thêm ít nhất 1 giao dịch sao kê.';
      return;
    }

    const transactions = rows.map((tr) => {
      const inputs = tr.querySelectorAll('input, select');
      const categoryVal = inputs[4].value.trim();
      return {
        transactionDate: inputs[0].value,
        amount: Number(inputs[1].value),
        direction: inputs[2].value,
        description: inputs[3].value.trim(),
        ...(categoryVal ? { category: categoryVal } : {}),
      };
    });

    try {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang lưu...';
      setNormStatus('Đang tạo Dossier thủ công và chuẩn hóa giao dịch...');

      const created = await createDossier({
        applicantName: $('manualFullName').value.trim(),
        applicantId: $('manualCitizenId').value.trim(),
        declaredMonthlyIncome: Number($('manualDeclaredIncome').value),
        requestedAmount: Number($('manualLoanAmount').value),
        requestedTenorMonths: Number($('manualLoanTenor').value),
        externalCaseId: null,
        intakeSource: 'MANUAL',
      });

      $('dossierIdInput').value = created.id;

      const res = await normalizeStatements(created.id, {
        source: 'MANUAL',
        transactions,
      });

      renderNormalizedSummary(res);
      renderNormalizedTransactions(res.transactions || [], created.id);
      await loadRealIncomeSummary(created.id, true);
      setNormStatus(`Đã lưu & chuẩn hóa thành công hồ sơ thủ công ${created.id} (${res.totalTransactions} giao dịch).`);
      $('manualIntakeDialog').close();
    } catch (err) {
      errorEl.textContent = `Lỗi: ${err.message}`;
      setNormStatus(`Lỗi nhập thủ công: ${err.message}`, true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Lưu & Chuẩn hóa';
    }
  });

  $('createDemoDossierBtn').addEventListener('click', async () => {
    try {
      setNormStatus('Đang tạo Dossier mẫu trên Backend...');
      const created = await createDossier({
        applicationId: 'DEMO-CASE-' + Date.now(),
        applicantId: '079201009999',
        applicantName: 'Nguyen Van An (DEMO)',
        bankCode: 'DEMO-BANK',
        makerId: 'maker01',
        loanProduct: 'PERSONAL_UNSECURED',
        requestedAmount: 80000000,
        requestedTenorMonths: 24,
        proposedInterestRate: 8.5,
        monthlyDeclaredLivingExpense: 6000000,
      });
      $('dossierIdInput').value = created.id;
      setNormStatus(`Đã tạo Dossier mới: ${created.id}`);
    } catch (err) {
      setNormStatus(`Không thể tạo Dossier (hãy chắc chắn đã đăng nhập Maker): ${err.message}`, true);
    }
  });

  $('loadTxBtn').addEventListener('click', async () => {
    const dossierId = $('dossierIdInput').value.trim();
    if (!dossierId) {
      setNormStatus('Vui lòng nhập hoặc tạo Dossier ID trước.', true);
      return;
    }
    try {
      setNormStatus('Đang tải giao dịch từ Backend...');
      const items = await fetchTransactions(dossierId);
      await loadRealIncomeSummary(dossierId, false);
      renderNormalizedTransactions(items, dossierId);
      setNormStatus(`Đã tải ${items.length} giao dịch.`);
    } catch (err) {
      setNormStatus(`Lỗi tải giao dịch: ${err.message}`, true);
    }
  });

  $('normalizeBtn').addEventListener('click', async () => {
    const dossierId = $('dossierIdInput').value.trim();
    if (!dossierId) {
      setNormStatus('Vui lòng nhập hoặc tạo Dossier ID trước.', true);
      return;
    }
    const useDataAi = $('fetchFromDataAiCheckbox').checked;
    const externalCaseId = $('externalCaseIdInput').value.trim();
    const payload = useDataAi
      ? { fetchFromDataAi: true, externalCaseId }
      : {
          transactions: [
            { transactionDate: '2026-01-05', amount: 25000000, description: 'CTY ABC TRA LUONG T01/2026' },
            { transactionDate: '2026-02-05', amount: 25000000, description: 'CTY ABC TRA LUONG T02/2026' },
            { transactionDate: '2026-03-05', amount: 25000000, description: 'CTY ABC TRA LUONG T03/2026' },
            { transactionDate: '2026-04-05', amount: -3500000, description: 'THANH TOAN THE TIN DUNG FE CREDIT' },
            { transactionDate: '2026-05-05', amount: -2000000, description: 'CHUYEN KHOAN NOI BO' },
            { transactionDate: '2026-06-05', amount: 25000000, description: 'CTY ABC TRA LUONG T06/2026' },
          ],
        };

    try {
      setNormStatus('Đang gọi API chuẩn hóa sao kê...');
      const res = await normalizeStatements(dossierId, payload);
      renderNormalizedSummary(res);
      renderNormalizedTransactions(res.transactions || [], dossierId);
      await loadRealIncomeSummary(dossierId, true);
      setNormStatus(`Chuẩn hóa thành công (${res.totalTransactions} giao dịch).`);
    } catch (err) {
      setNormStatus(`Lỗi chuẩn hóa sao kê: ${err.message}`, true);
    }
  });

  render();
  loadExistingDossierId();

  // Initialize Lucide icons
  window.lucide?.createIcons();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
