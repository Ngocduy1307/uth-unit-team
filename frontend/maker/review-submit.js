import { requireRole } from '../services/auth-guard.js?v=20261216';
import {
  fetchAllDossiers,
  fetchDossierDocuments,
  fetchDossierReviewDetail,
  fetchIncomeReconciliation,
  submitDossier,
} from '../services/api.js?v=20261216';

const $ = id => document.getElementById(id);

const setText = (id, value) => {
  const el = $(id);
  if (el) {
    el.textContent = value ?? '';
  }
};

const money = val => Number(val || 0).toLocaleString('vi-VN') + 'đ';

let dossiers = [];
let activeDossierId = null;
let activeDossier = null;
let activeSummary = null;

function setStatus(message, isError = false) {
  const el = $('submitStatusMsg');
  if (!el) {
    return;
  }
  el.textContent = message || '';
  el.className = isError ? 'norm-status error' : 'norm-status';
}

function isLocked(status) {
  return status === 'PENDING_APPROVAL' || status === 'APPROVED';
}

function syncApprovalControls() {
  const badge = $('dossierStatusBadge');
  const feedback = $('checkerFeedbackMsg');
  const submitBtn = $('submitForApprovalBtn');

  if (!activeDossier) {
    if (badge) badge.hidden = true;
    if (feedback) feedback.hidden = true;
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  const st = activeDossier.status || 'DRAFT';
  if (badge) {
    badge.hidden = false;
    badge.textContent = st;
    badge.className = `badge dossier-status-badge status-${st.toLowerCase()}`;
  }

  if (feedback) {
    if (activeDossier.checkerComment) {
      feedback.hidden = false;
      feedback.textContent = `Checker: ${activeDossier.checkerComment}`;
    } else {
      feedback.hidden = true;
      feedback.textContent = '';
    }
  }

  const hasEligible = Number(activeSummary?.eligibleMonthlyIncome || 0) > 0;
  if (submitBtn) {
    submitBtn.disabled = isLocked(st) || !hasEligible;
  }
}

function renderReviewSources(sources) {
  const tbody = $('reviewSourcesRows');
  if (!tbody) {
    return;
  }
  tbody.replaceChildren();
  if (!sources || !sources.length) {
    const r = tbody.insertRow();
    const c = r.insertCell();
    c.colSpan = 5;
    c.textContent = 'Chưa có nguồn thu nhập. Hãy chuẩn hóa sao kê tại Income Analysis.';
    return;
  }
  for (const s of sources) {
    const r = tbody.insertRow();
    r.insertCell().textContent = s.source || s.sourceKey;
    r.insertCell().textContent = money(s.monthlyAmount);
    r.insertCell().textContent = s.evidence || '-';
    r.insertCell().textContent = s.status || '-';
    r.insertCell().textContent = s.note || '-';
  }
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
        <span><strong>Payroll:</strong> ${recon.payrollCount} bản ghi (TB ${money(recon.averageMonthlyPayroll)}/tháng)</span>
        <span><strong>Bank Credits:</strong> ${recon.bankCreditsCount} giao dịch (TB ${money(recon.averageMonthlyBankCredits)}/tháng)</span>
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
        r.insertCell().textContent = money(p.netSalary);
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
        r.insertCell().textContent = money(bc.amount);
        r.insertCell().textContent = bc.normalizedCategory || bc.classification || '';
        r.insertCell().textContent = bc.normalizedDescription || bc.description || '';
      }
    }
  }
}

function renderDocuments(docs) {
  const tbody = $('documentsRows');
  if (!tbody) {
    return;
  }
  tbody.replaceChildren();
  if (!docs || !docs.length) {
    const r = tbody.insertRow();
    const c = r.insertCell();
    c.colSpan = 5;
    c.textContent = 'Chưa có tài liệu đính kèm.';
    return;
  }
  for (const doc of docs) {
    const r = tbody.insertRow();
    r.insertCell().textContent = doc.documentType || 'OTHER';
    r.insertCell().textContent = doc.fileName || '';
    const kb = doc.fileSize ? `${Math.max(1, Math.round(doc.fileSize / 1024))} KB` : '-';
    r.insertCell().textContent = kb;
    r.insertCell().textContent = doc.uploadedBy || '-';
    r.insertCell().textContent = doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleString('vi-VN') : '-';
  }
}

async function loadDossierDetails(dossierId) {
  if (!dossierId) {
    return;
  }
  activeDossierId = dossierId;
  try {
    setStatus('Đang tải tổng hợp hồ sơ...');
    const [detail, recon, docs] = await Promise.all([
      fetchDossierReviewDetail(dossierId),
      fetchIncomeReconciliation(dossierId).catch(() => null),
      fetchDossierDocuments(dossierId).catch(() => []),
    ]);

    activeDossier = detail?.dossier || null;
    activeSummary = detail?.incomeSummary || null;

    setText('eligibleIncome', money(activeSummary?.eligibleMonthlyIncome));
    setText('verifiedMonths', `${activeSummary?.verifiedMonths ?? 0}/${activeSummary?.requiredMonths || 6}`);
    setText('dmnGateText', activeSummary?.dmnGateMessage || activeSummary?.dmnGateStatus || 'Chưa có dữ liệu');
    setText(
      'loanSummary',
      activeDossier
        ? `${activeDossier.applicantName || ''} · Vay ${money(activeDossier.requestedAmount)} (${activeDossier.requestedTenorMonths || '-'} tháng)`
        : '-'
    );

    const editLink = $('editIncomeLink');
    if (editLink) {
      editLink.href = `./income-analysis.html?dossierId=${encodeURIComponent(dossierId)}`;
    }

    renderReviewSources(activeSummary?.incomeSources || []);
    renderReconciliation(recon);
    renderDocuments(docs);
    syncApprovalControls();
    setStatus(`Đã tải hồ sơ ${activeDossier?.applicationId || dossierId}.`);
  } catch (err) {
    setStatus(`Lỗi tải hồ sơ: ${err.message}`, true);
  }
}

async function loadDossierList() {
  try {
    dossiers = await fetchAllDossiers();
    const select = $('dossierSelect');
    if (!select) {
      return;
    }
    select.replaceChildren();
    if (!dossiers.length) {
      select.add(new Option('Chưa có hồ sơ nào', ''));
      activeDossier = null;
      activeSummary = null;
      syncApprovalControls();
      return;
    }

    for (const d of dossiers) {
      select.add(new Option(`${d.applicationId || d.id} · ${d.applicantName || 'N/A'} (${d.status})`, d.id));
    }

    const requestedId = new URLSearchParams(location.search).get('dossierId');
    if (requestedId && dossiers.some(d => d.id === requestedId)) {
      select.value = requestedId;
    } else if (activeDossierId && dossiers.some(d => d.id === activeDossierId)) {
      select.value = activeDossierId;
    }

    await loadDossierDetails(select.value);
  } catch (err) {
    setStatus(`Không thể tải danh sách hồ sơ: ${err.message}`, true);
  }
}

async function init() {
  const ok = await requireRole('maker');
  if (!ok) {
    return;
  }

  $('dossierSelect')?.addEventListener('change', e => {
    loadDossierDetails(e.target.value);
  });

  $('refreshDossiersBtn')?.addEventListener('click', () => {
    loadDossierList();
  });

  $('submitForApprovalBtn')?.addEventListener('click', () => {
    if (!activeDossierId) {
      return;
    }
    setText('submitConfirmError', '');
    setText(
      'submitConfirmMessage',
      `Gửi hồ sơ ${activeDossier?.applicationId || activeDossierId} (Eligible Income: ${money(activeSummary?.eligibleMonthlyIncome)}) sang Checker phê duyệt?`
    );
    $('submitConfirmDialog')?.showModal();
  });

  $('cancelSubmitConfirmBtn')?.addEventListener('click', () => {
    $('submitConfirmDialog')?.close();
  });

  $('confirmSubmitBtn')?.addEventListener('click', async () => {
    if (!activeDossierId) {
      return;
    }
    const btn = $('confirmSubmitBtn');
    setText('submitConfirmError', '');
    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Đang gửi...';
      }
      const updated = await submitDossier(activeDossierId);
      activeDossier = updated;
      $('submitConfirmDialog')?.close();
      await loadDossierList();
      setStatus(`Đã gửi duyệt hồ sơ ${updated.applicationId || activeDossierId} thành công (${updated.status}).`);
    } catch (err) {
      setText('submitConfirmError', `Lỗi: ${err.message}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Xác nhận gửi duyệt';
      }
    }
  });

  await loadDossierList();
  window.lucide?.createIcons();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
