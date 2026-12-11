
const $ = id => document.getElementById(id);

// Mock data
const customers = {
  'CASE-005': 'Le Van C',
  'CASE-025': 'Le Van C',
  'CASE-024': 'Nguyen Van A',
  'CASE-023': 'Tran Thi B',
  'CASE-022': 'Pham Thi D'
};

const records = {};
let type = 'salary';


// Initialize document data
for (const [id, name] of Object.entries(customers)) {
  records[id] = {
    salary: {
      file: 'Salary_01.pdf',
      ocrStatus: 'Completed',
      fields: [
        ['Employee Name', name, 98],
        ['Salary Period', '10/2026', 95],
        ['Net Salary (VND)', '30,000,000', 72]
      ],
      state: 'Not verified'
    },

    bank: {
      file: 'Bank_Statement_01.pdf',
      ocrStatus: 'Completed',
      fields: [
        ['Account Holder', name, 99],
        ['Statement Period', '10/2026', 96],
        ['Total Credits (VND)', '32,000,000', 76]
      ],
      state: 'Not verified'
    }
  };

  $('caseSelect').add(
    new Option(`${id} · ${name}`, id)
  );
}

// Get Case ID from URL
const requested = new URLSearchParams(
  location.search
).get('caseId');

if (Object.hasOwn(customers, requested)) {
  $('caseSelect').value = requested;
}

// Get current document
const current = () =>
  records[$('caseSelect').value][type];

// Render document information
function render() {
  const doc = current();
  const name = customers[$('caseSelect').value];

  $('filename').textContent = doc.file;

  // Original document preview
  $('original').innerHTML = type === 'salary'
    ? `
      <h3>ABC Company Limited</h3>
      <strong>Payroll Slip</strong>
      <p>Salary Period: 10/2026</p>
      <hr>

      <p>Employee Name: <strong>${name}</strong></p>

      <table>
        <thead>
          <tr>
            <th>Earnings</th>
            <th>Amount (VND)</th>
          </tr>
        </thead>

        <tbody>
          <tr>
            <td>Basic Salary</td>
            <td>25,000,000</td>
          </tr>
          <tr>
            <td>Allowance</td>
            <td>5,000,000</td>
          </tr>
          <tr>
            <th>Net Salary</th>
            <th>30,000,000</th>
          </tr>
        </tbody>
      </table>
    `
    : `
      <h3>ABC Bank</h3>
      <strong>Bank Statement</strong>
      <p>Statement Period: 10/2026</p>
      <hr>

      <p>Account Holder: <strong>${name}</strong></p>

      <table>
        <thead>
          <tr>
            <th>Transaction</th>
            <th>Amount (VND)</th>
          </tr>
        </thead>

        <tbody>
          <tr>
            <td>Salary Credit</td>
            <td>30,000,000</td>
          </tr>
          <tr>
            <td>Other Credit</td>
            <td>2,000,000</td>
          </tr>
          <tr>
            <th>Total Credits</th>
            <th>32,000,000</th>
          </tr>
        </tbody>
      </table>
    `;

  // Render AI-extracted information
  $('fields').replaceChildren();

  doc.fields.forEach(field => {
    const row = document.createElement('tr');

    // Highlight low confidence
    if (field[2] < 80) {
      row.className = 'low';
    }

    const label = row.insertCell();
    label.textContent = field[0];

    const input = document.createElement('input');

    input.value = field[1];
    input.setAttribute('aria-label', field[0]);
    input.required = true;

    // Update extracted value
    input.addEventListener('input', () => {
      field[1] = input.value;
      doc.state = 'Edited · verification required';
      doc.reason = '';

      showState();
    });

    row.insertCell().append(input);

    row.insertCell().textContent = field[2] + '%';

    $('fields').append(row);
  });

  // Display confidence warning
  $('warning').textContent = doc.fields.some(
    field => field[2] < 80
  )
    ? 'Check highlighted values against the original document.'
    : '';

  // Update active tab
  document.querySelectorAll('[data-type]').forEach(button => {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.type === type)
    );
  });

  showState();
}

// Display document review status
function showState() {
  const doc = current();

  $('reviewState').textContent =
    doc.state + (doc.reason ? ' — ' + doc.reason : '');
}

// Change customer case
$('caseSelect').addEventListener('change', render);

// Switch Salary Slip / Bank Statement
document.querySelectorAll('[data-type]').forEach(button => {
  button.addEventListener('click', () => {
    type = button.dataset.type;
    render();
  });
});

// Open Flag for Review dialog
$('flag').addEventListener('click', () => {
  $('reason').value = current().reason || '';
  $('flagDialog').showModal();
});

// Close dialog
$('cancel').addEventListener('click', () => {
  $('flagDialog').close();
});

// Confirm Flag for Review
$('flagForm').addEventListener('submit', event => {
  event.preventDefault();

  const reason = $('reason').value.trim();

  if (!reason) {
    $('reason').focus();
    return;
  }

  current().state = 'Flagged for review';
  current().reason = reason;

  $('flagDialog').close();

  showState();
});

// Verify Information
$('verify').addEventListener('click', () => {
  const inputs = [
    ...$('fields').querySelectorAll('input')
  ];

  const empty = inputs.find(
    input => !input.value.trim()
  );

  // Validate required fields
  if (empty) {
    empty.focus();

    $('reviewState').textContent =
      'Please complete all fields before verifying.';

    return;
  }

  // Confirm verification
  const confirmed = confirm(
    'Confirm that you have checked all extracted values against the original document?'
  );

  if (!confirmed) {
    return;
  }

  current().state = 'Verified by Maker01';
  current().reason = '';

  showState();
});

// Initial render
render();
