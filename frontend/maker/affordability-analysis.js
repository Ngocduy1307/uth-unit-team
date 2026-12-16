import { requireRole } from '../services/auth-guard.js?v=20261216';
import {
  fetchAllDossiers,
  fetchDossierReviewDetail,
} from '../services/api.js?v=20261216';

const $ = id => document.getElementById(id);
const money = val => Math.round(Number(val || 0)).toLocaleString('vi-VN') + 'đ';

function setText(id, val) {
  const el = $(id);
  if (el) {
    el.textContent = val ?? '';
  }
}

function estimateMonthlyInstallment(principal, tenorMonths, annualRatePercent) {
  const p = Number(principal || 0);
  const n = Number(tenorMonths || 0);
  if (p <= 0 || n <= 0) {
    return 0;
  }
  const r = Number(annualRatePercent || 0) / 100 / 12;
  if (r <= 0) {
    return p / n;
  }
  const factor = Math.pow(1 + r, n);
  return (p * r * factor) / (factor - 1);
}

async function loadAffordability(dossierId) {
  if (!dossierId) {
    return;
  }
  const link = $('goReviewSubmitLink');
  if (link) {
    link.href = `./review-submit.html?dossierId=${encodeURIComponent(dossierId)}`;
  }

  try {
    setText('affStatusMsg', 'Đang tính toán chỉ số khả năng trả nợ...');
    const detail = await fetchDossierReviewDetail(dossierId);
    const d = detail?.dossier || {};
    const summary = detail?.incomeSummary || {};
    const txs = detail?.transactions || [];

    const income = Number(summary.eligibleMonthlyIncome || 0);
    const livingExpense = Number(d.monthlyDeclaredLivingExpense || 0);

    let debtRepaymentTotal = 0;
    const distinctMonths = new Set();
    for (const tx of txs) {
      if (tx.transactionDate) {
        distinctMonths.add(String(tx.transactionDate).slice(0, 7));
      }
      if ((tx.normalizedCategory || '').toUpperCase() === 'DEBT_REPAYMENT') {
        debtRepaymentTotal += Number(tx.amount || 0);
      }
    }
    const monthlyDebt = distinctMonths.size > 0 ? debtRepaymentTotal / distinctMonths.size : 0;
    const proposedInstallment = estimateMonthlyInstallment(
      d.requestedAmount,
      d.requestedTenorMonths,
      d.proposedInterestRate
    );
    const residual = income - livingExpense - monthlyDebt - proposedInstallment;
    const dti = income > 0 ? (((monthlyDebt + proposedInstallment) / income) * 100).toFixed(1) + '%' : 'N/A';

    setText('affIncome', money(income));
    setText('affMonths', `${summary.verifiedMonths ?? 0}/${summary.requiredMonths || 6} months (${summary.dmnGateStatus || '-'})`);
    setText('affResidual', money(residual));
    setText('affDti', `DTI (G): ${dti}`);

    const tbody = $('affBreakdownRows');
    if (tbody) {
      tbody.replaceChildren();
      const rows = [
        ['Thu nhập hợp lệ hàng tháng (I)', money(income), summary.dmnGateMessage || 'Từ nguồn đã xác minh'],
        ['Chi phí sinh hoạt khai báo (E)', money(livingExpense), 'Chi phí sinh hoạt hàng tháng'],
        ['Nghĩa vụ trả nợ hiện hữu (O)', money(monthlyDebt), 'Trung bình giao dịch DEBT_REPAYMENT trên sao kê'],
        ['Khoản trả nợ đề xuất (P)', money(proposedInstallment), `Vay ${money(d.requestedAmount)} / ${d.requestedTenorMonths || '-'} tháng (${d.proposedInterestRate || 8.5}%/năm)`],
        ['Thu nhập còn lại (Residual R = I - E - O - P)', money(residual), residual >= 0 ? 'Dương (đủ khả năng trả nợ)' : 'Âm (vượt khả năng chi trả)'],
        ['Tỷ lệ nợ trên thu nhập (DTI = (O + P) / I)', dti, 'Chỉ số DTI ước tính'],
      ];
      for (const [label, value, note] of rows) {
        const r = tbody.insertRow();
        r.insertCell().textContent = label;
        r.insertCell().textContent = value;
        r.insertCell().textContent = note;
      }
    }
    setText('affStatusMsg', `Đã cập nhật phân tích cho hồ sơ ${d.applicationId || dossierId}.`);
  } catch (err) {
    setText('affStatusMsg', `Lỗi tải dữ liệu: ${err.message}`);
  }
}

async function init() {
  const ok = await requireRole('maker');
  if (!ok) {
    return;
  }

  const select = $('dossierSelect');
  const loadList = async () => {
    const list = await fetchAllDossiers();
    if (!select) return;
    select.replaceChildren();
    if (!list.length) {
      select.add(new Option('Chưa có hồ sơ nào', ''));
      return;
    }
    for (const d of list) {
      select.add(new Option(`${d.applicationId || d.id} · ${d.applicantName || 'N/A'} (${d.status})`, d.id));
    }
    const reqId = new URLSearchParams(location.search).get('dossierId');
    if (reqId && list.some(d => d.id === reqId)) {
      select.value = reqId;
    }
    await loadAffordability(select.value);
  };

  select?.addEventListener('change', e => loadAffordability(e.target.value));
  $('refreshBtn')?.addEventListener('click', loadList);

  await loadList();
  window.lucide?.createIcons();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
