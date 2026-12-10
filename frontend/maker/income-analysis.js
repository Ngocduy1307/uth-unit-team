
(() => {
  const $ = id => document.getElementById(id);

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

  function render() {
    const c = current();

    // Calculate eligible monthly income
    const eligibleIncome = c.sources
      .filter(s => s.status === 'Verified')
      .reduce((sum, s) => sum + s.amount, 0);

    $('eligible').textContent = money(eligibleIncome);

    // Months verified
    $('months').textContent =
      c.history.filter(v => v !== null).length + '/6';

    // Missing statements
    const missing = fullMonths.filter(
      (m, i) => c.history[i] === null
    );

    $('missing').textContent = missing.length
      ? missing.join(', ') + ' statement missing'
      : 'All statements available';

    // Render income sources
    $('sources').replaceChildren();

    for (const s of c.sources) {
      const row = $('sources').insertRow();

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

    // Income review warning
    const pending = c.sources.filter(
      s => s.status === 'Needs Review'
    );

    $('warning').textContent = pending.length
      ? '⚠ ' + pending
          .map(s => s.note || `Review ${s.source}`)
          .join(' · ')
      : '';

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
  $('incomeForm').addEventListener('submit', e => {
    e.preventDefault();

    const source = $('source').value.trim();
    const evidence = $('evidence').value.trim();

    if (!source || !evidence) {
      alert('Please enter a source and evidence filename.');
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

    $('evidenceInfo').textContent =
      `${s.source} · ${money(s.amount)} · ${current().name}`;

    $('reviewLink').href =
      'document-review.html?caseId=' +
      encodeURIComponent(current().id);

    $('evidenceDialog').showModal();
  }

  // =========================
  // MONTHLY INCOME CHART
  // =========================

  function drawChart(values) {
    const x = i => 75 + i * 100;
    const y = v => 175 - (v - 5) * 5.4;

    let svg = `
      <svg
        viewBox="0 0 650 220"
        role="img"
        aria-label="Monthly eligible income in million VND; missing months have no data"
        xmlns="http://www.w3.org/2000/svg">
    `;

    // Horizontal grid lines
    for (let v = 5; v <= 30; v += 5) {
      svg += `
        <line
          x1="48"
          y1="${y(v)}"
          x2="620"
          y2="${y(v)}"
          stroke="#e1e5ed"
        />

        <text
          x="40"
          y="${y(v) + 4}"
          text-anchor="end"
          font-size="11"
          fill="#334155">
          ${v}M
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

    // Monthly data
    values.forEach((v, i) => {
      // Month label
      svg += `
        <text
          x="${x(i)}"
          y="198"
          text-anchor="middle"
          font-size="12">
          ${months[i]}
        </text>
      `;

      // Missing month
      if (v === null) {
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
      if (i && values[i - 1] !== null) {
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

    $('chart').innerHTML = svg + '</svg>';
  }

  // =========================
  // EVENT LISTENERS
  // =========================

  // Change customer case
  $('caseSelect').addEventListener('change', render);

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

  render();

  // Initialize Lucide icons
  window.lucide?.createIcons();
})();
