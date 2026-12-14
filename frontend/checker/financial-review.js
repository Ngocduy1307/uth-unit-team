
// ==================================================
// FINSIGHT AI - CHECKER FINANCIAL REVIEW
// W05-05 - Financial Input Review
// Demo frontend only
// ==================================================


// ================= CASE INFORMATION =================

const financialCase = {
    id: "CASE-027",
    customer: "Nguyen Van A",
    version: "V2",
    maker: "Maker01",
    checker: "Checker01",
    requestedAmount: 80000000,
    requestedTerm: 24,
    currency: "VND",

    // Illustrative forecast dates only
    forecastStart: "2026-12",
    firstInstallmentMonth: "2027-01",

    policyVersion: null,
    expenseFloor: null,
    householdSize: 3,
    applicantShare: null
};


// ================= INCOME LEDGER =================

const incomeLedger = [
    {
        month: "2026-06",
        income: 25000000,
        excluded: 0,
        eligible: 25000000,
        reason: "—",
        source: "Income_6M.pdf · Page 1"
    },
    {
        month: "2026-07",
        income: 25000000,
        excluded: 0,
        eligible: 25000000,
        reason: "—",
        source: "Income_6M.pdf · Page 2"
    },
    {
        month: "2026-08",
        income: 25000000,
        excluded: 0,
        eligible: 25000000,
        reason: "—",
        source: "Income_6M.pdf · Page 3"
    },
    {
        month: "2026-09",
        income: 27000000,
        excluded: 2000000,
        eligible: 25000000,
        reason: "Non-recurring bonus",
        source: "Income_6M.pdf · Page 4"
    },
    {
        month: "2026-10",
        income: 25000000,
        excluded: 0,
        eligible: 25000000,
        reason: "—",
        source: "Income_6M.pdf · Page 5"
    },
    {
        month: "2026-11",
        income: 25000000,
        excluded: 0,
        eligible: 25000000,
        reason: "—",
        source: "Income_6M.pdf · Page 6"
    }
];


// ================= EXPENSE CATEGORIES =================

const expenses = [
    {
        category: "Housing",
        declared: 3000000,
        verified: 3000000,
        reviewed: 3000000,
        source: "Declaration.pdf · Page 1"
    },
    {
        category: "Food",
        declared: 3000000,
        verified: 3000000,
        reviewed: 3000000,
        source: "Declaration.pdf · Page 1"
    },
    {
        category: "Utilities",
        declared: 1000000,
        verified: 1000000,
        reviewed: 1000000,
        source: "Declaration.pdf · Page 2"
    },
    {
        category: "Transportation",
        declared: 1500000,
        verified: 1500000,
        reviewed: 1500000,
        source: "Declaration.pdf · Page 2"
    },
    {
        category: "Other Expenses",
        declared: 1500000,
        verified: 1500000,
        reviewed: 1500000,
        source: "Declaration.pdf · Page 3"
    }
];


// ================= LIABILITY REGISTER =================

const liabilities = [
    {
        id: "DEBT-001",
        type: "Consumer Loan",
        lender: "Bank A",
        declared: 2000000,
        verified: 2000000,
        monthlyPayment: 2000000,
        currency: "VND",
        firstDueMonth: "2026-12",
        maturity: "2028-12",
        dueDay: 15,
        paymentBasis: "Fixed monthly installment",
        source: "Debt_Statement.pdf · Page 1",
        included: true
    },
    {
        id: "DEBT-002",
        type: "Personal Loan",
        lender: "Bank B",
        declared: 1000000,
        verified: 1000000,
        monthlyPayment: 1000000,
        currency: "VND",
        firstDueMonth: "2026-12",
        maturity: "2027-12",
        dueDay: 20,
        paymentBasis: "Payroll loan deduction",
        source: "Debt_Statement.pdf · Page 2",
        included: true
    }
];


// ================= PAYROLL DEDUCTION =================

const payrollDeduction = {
    id: "PAYROLL-001",
    type: "Loan Repayment",
    amount: 1000000,
    linkedDebtId: "DEBT-002",
    source: "Income_6M.pdf · Page 6",
    additionalDebtAmount: 0,
    makerDecision: "Same obligation",
    matchBasis: "Illustrative Maker-confirmed debt reference"
};


// ================= PROPOSED LOAN SCHEDULE =================

// Only six illustrative installments.
// Missing installments must remain unknown.
// This array is not a bank-issued schedule.

const proposedSchedule = [
    {
        dueDate: "2027-01-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    },
    {
        dueDate: "2027-02-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    },
    {
        dueDate: "2027-03-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    },
    {
        dueDate: "2027-04-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    },
    {
        dueDate: "2027-05-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    },
    {
        dueDate: "2027-06-05",
        principal: 3500000,
        interest: 1400000,
        charges: 100000
    }
];


// ================= REVIEW CHECKLIST =================

const checklistItems = [
    {
        key: "income",
        label: "Reviewed income sources and exclusion reasons"
    },
    {
        key: "expenseCategories",
        label: "Reviewed living expense categories and applicant share"
    },
    {
        key: "expensePolicy",
        label: "Reviewed applicable expense floor and policy"
    },
    {
        key: "liabilities",
        label: "Reviewed existing liability register"
    },
    {
        key: "obligationSchedule",
        label: "Reviewed monthly obligations and maturity dates"
    },
    {
        key: "deduplication",
        label: "Reviewed payroll deduction and debt deduplication"
    },
    {
        key: "proposedSchedule",
        label: "Reviewed proposed repayment schedule"
    },
    {
        key: "monthlyBuckets",
        label: "Reviewed monthly financial input buckets"
    },
    {
        key: "validation",
        label: "Reviewed unresolved financial validation issues"
    }
];

const sectionNames = {
    income: "Income Review",
    expenses: "Living Expenses Review",
    debts: "Existing Debt Review",
    schedule: "Proposed Repayment Review",
    buckets: "Monthly Buckets Review"
};


// ================= PAGE STATE =================

const params = new URLSearchParams(window.location.search);

const caseId = params.get("id");
const caseVersion = params.get("version");

const storageKey =
    `checkerFinancialReview:${caseId}:${caseVersion}`;

const documentStorageKey =
    `checkerDocumentReview:${caseId}:${caseVersion}`;

let activeTab = "income";

let sectionDrafts = {};

let reviewState = {
    schemaVersion: 2,
    sections: {},
    checklist: {},
    notes: "",
    status: "IN_PROGRESS"
};


// ================= HELPERS =================

function el(id) {
    return document.getElementById(id);
}

function create(tag, className = "", text = null) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== null) {
        element.textContent = text;
    }

    return element;
}

function icon(name) {

    const element = document.createElement("i");

    element.dataset.lucide = name;

    return element;
}

function refreshIcons() {
    window.lucide?.createIcons();
}

function money(value) {

    if (value === null || value === undefined) {
        return "Not available";
    }

    return new Intl.NumberFormat("en-US").format(value);
}

function sum(items, key) {

    if (
        items.some(item =>
            !Number.isSafeInteger(item[key])
        )
    ) {
        return null;
    }

    const result = items.reduce(
        (total, item) => total + item[key],
        0
    );

    return Number.isSafeInteger(result)
        ? result
        : null;
}

function monthLabel(month) {

    if (!month) {
        return "Not available";
    }

    const date = new Date(`${month}-01T00:00:00Z`);

    return new Intl.DateTimeFormat("en-GB", {
        month: "short",
        year: "numeric",
        timeZone: "UTC"
    }).format(date);
}

function dateLabel(value) {

    if (!value) {
        return "Not available";
    }

    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC"
    }).format(
        new Date(`${value}T00:00:00Z`)
    );
}

function addMonths(month, count) {

    const [year, monthNumber] =
        month.split("-").map(Number);

    const date = new Date(
        Date.UTC(year, monthNumber - 1 + count, 1)
    );

    return date.toISOString().slice(0, 7);
}

function status(text, type = "neutral") {

    return create(
        "span",
        `status ${type}`,
        text
    );
}

function showMessage(message, type = "info") {

    const element = el("pageMessage");

    element.textContent = message;
    element.className = type;
    element.hidden = false;

    element.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
    });
}


// ================= FINANCIAL INPUT HELPERS =================

function getEligibleIncome() {

    const total = sum(incomeLedger, "eligible");

    if (total === null || incomeLedger.length !== 6) {
        return null;
    }

    // Demo average only.
    // Final precision and income policy belong to Backend.

    return total / incomeLedger.length;
}

function getReviewedExpenses() {
    return sum(expenses, "reviewed");
}

function getExistingDebt(month) {

    const activeDebts = liabilities.filter(item =>
        item.included &&
        month >= item.firstDueMonth &&
        month <= item.maturity
    );

    return sum(activeDebts, "monthlyPayment");
}

function getProposedPayment(item) {

    return sum(
        [
            { amount: item.principal },
            { amount: item.interest },
            { amount: item.charges }
        ],
        "amount"
    );
}

function getProposedPaymentForMonth(month) {

    const payments = proposedSchedule.filter(
        item => item.dueDate.slice(0, 7) === month
    );

    if (!payments.length) {

        // No supplied schedule is not the same as zero.
        return null;
    }

    return sum(
        payments.map(item => ({
            amount: getProposedPayment(item)
        })),
        "amount"
    );
}


// ================= MONTHLY BUCKETS =================

function buildMonthlyBuckets() {

    const buckets = [];

    // Include the pre-installment month and all 24
    // requested installment months.

    for (
        let index = 0;
        index <= financialCase.requestedTerm;
        index++
    ) {

        const month = addMonths(
            financialCase.forecastStart,
            index
        );

        buckets.push({
            month,
            income: getEligibleIncome(),
            expenses: getReviewedExpenses(),
            debt: getExistingDebt(month),
            proposed: getProposedPaymentForMonth(month)
        });
    }

    return buckets;
}


// ================= VALIDATION RULES =================

function getValidationIssues() {

    const issues = [];

    const add = (
        code,
        category,
        title,
        description,
        severity,
        blocking,
        source
    ) => {

        issues.push({
            code,
            category,
            title,
            description,
            severity,
            blocking,
            source
        });
    };


    // 1. Income coverage

    const uniqueIncomeMonths = new Set(
        incomeLedger.map(item => item.month)
    );

    const expectedIncomeMonths = Array.from(
        { length: 6 },
        (_, index) => addMonths("2026-06", index)
    );

    const incomeCoverageValid =
        incomeLedger.length === 6 &&
        uniqueIncomeMonths.size === 6 &&
        expectedIncomeMonths.every(
            month => uniqueIncomeMonths.has(month)
        );

    add(
        "INCOME_COVERAGE",
        "Coverage",
        "Income Ledger Coverage",
        incomeCoverageValid
            ? "Six expected monthly income records are present."
            : "Income ledger has missing or duplicate months.",
        incomeCoverageValid ? "success" : "danger",
        !incomeCoverageValid,
        "Income ledger"
    );


    // 2. Income arithmetic

    const invalidIncome = incomeLedger.some(item =>
        !Number.isSafeInteger(item.income) ||
        !Number.isSafeInteger(item.excluded) ||
        !Number.isSafeInteger(item.eligible) ||
        item.excluded < 0 ||
        item.eligible < 0 ||
        item.income - item.excluded !== item.eligible
    );

    if (invalidIncome) {

        add(
            "INCOME_CONFLICT",
            "Conflicting Data",
            "Income Amount Mismatch",
            "Eligible income does not match the supplied income and exclusions.",
            "danger",
            true,
            "Income ledger"
        );
    }


    // 3. Bank statement coverage

    add(
        "BANK_STATEMENT_PENDING",
        "Missing Evidence",
        "Bank Statement Verification",
        "Six-month bank statement coverage remains unverified.",
        "warning",
        true,
        "Bank_6M.pdf"
    );


    // 4. Expense policy

    if (
        financialCase.expenseFloor === null ||
        financialCase.policyVersion === null
    ) {

        add(
            "EXPENSE_POLICY_MISSING",
            "Missing Data",
            "Expense Floor and Policy",
            "Approved expense floor and applicable policy version are unavailable.",
            "warning",
            true,
            "Bank expense policy"
        );
    }

    if (financialCase.applicantShare === null) {

        add(
            "APPLICANT_SHARE_MISSING",
            "Missing Data",
            "Applicant Expense Share",
            "The applicant's confirmed share of household expenses is missing.",
            "warning",
            true,
            "Customer declaration"
        );
    }


    // 5. Expense values

    expenses.forEach(item => {

        const values = [
            item.declared,
            item.verified,
            item.reviewed
        ];

        if (
            values.some(value =>
                !Number.isSafeInteger(value) ||
                value < 0
            )
        ) {

            add(
                `EXPENSE_MISSING_${item.category}`,
                "Missing or Invalid Data",
                `${item.category} Expense`,
                "One or more expense amounts are missing or invalid.",
                "danger",
                true,
                item.source
            );

        } else if (item.declared !== item.verified) {

            add(
                `EXPENSE_CONFLICT_${item.category}`,
                "Conflicting Data",
                `${item.category} Expense Difference`,
                "Declared and verified amounts differ. Maker explanation is required.",
                "warning",
                true,
                item.source
            );
        }
    });


    // 6. Duplicate debt identifiers

    const uniqueDebtIds = new Set(
        liabilities.map(item => item.id)
    );

    if (uniqueDebtIds.size !== liabilities.length) {

        add(
            "DUPLICATE_DEBT_ID",
            "Duplicate Data",
            "Duplicate Liability Records",
            "The liability register contains repeated debt identifiers.",
            "danger",
            true,
            "Liability register"
        );
    }


    // 7. Debt values and maturity

    liabilities.forEach(item => {

        if (
            !Number.isSafeInteger(item.monthlyPayment) ||
            item.monthlyPayment < 0 ||
            !item.maturity ||
            !item.firstDueMonth ||
            item.maturity < item.firstDueMonth ||
            item.currency !== "VND"
        ) {

            add(
                `DEBT_INVALID_${item.id}`,
                "Missing or Invalid Data",
                `${item.id} Obligation Data`,
                "Payment, maturity, currency or schedule information is incomplete.",
                "danger",
                true,
                item.source
            );
        }

        if (item.declared !== item.verified) {

            add(
                `DEBT_CONFLICT_${item.id}`,
                "Conflicting Data",
                `${item.id} Payment Difference`,
                "Declared and verified monthly payments differ.",
                "warning",
                true,
                item.source
            );
        }
    });


    // 8. Payroll deduction reconciliation

    const linkedDebt = liabilities.find(
        item => item.id === payrollDeduction.linkedDebtId
    );

    const payrollMatch =
        linkedDebt &&
        linkedDebt.included &&
        linkedDebt.monthlyPayment === payrollDeduction.amount &&
        payrollDeduction.makerDecision === "Same obligation" &&
        payrollDeduction.additionalDebtAmount === 0;

    add(
        "PAYROLL_RECONCILIATION",
        "Duplicate Data",
        "Payroll Deduction Reconciliation",
        payrollMatch
            ? "Demo Maker mapping links the payroll deduction to DEBT-002. No additional debt is counted."
            : "Payroll deduction does not reconcile with the linked debt.",
        payrollMatch ? "success" : "danger",
        !payrollMatch,
        payrollDeduction.source
    );


    // 9. Proposed schedule coverage

    const expectedScheduleMonths = Array.from(
        { length: financialCase.requestedTerm },
        (_, index) => addMonths(
            financialCase.firstInstallmentMonth,
            index
        )
    );

    const missingScheduleMonths =
        expectedScheduleMonths.filter(
            month => !proposedSchedule.some(
                item => item.dueDate.slice(0, 7) === month
            )
        );

    if (missingScheduleMonths.length > 0) {

        add(
            "SCHEDULE_INCOMPLETE",
            "Missing Data",
            "Proposed Schedule Coverage",
            `${missingScheduleMonths.length} installment months are missing.`,
            "warning",
            true,
            "Proposed repayment schedule"
        );
    }


    // 10. Proposed schedule values

    const invalidPayments = proposedSchedule.some(item =>
        [item.principal, item.interest, item.charges]
            .some(value =>
                !Number.isSafeInteger(value) ||
                value < 0
            )
    );

    if (invalidPayments) {

        add(
            "INVALID_PAYMENT",
            "Invalid Data",
            "Invalid Repayment Amount",
            "The schedule contains missing or invalid payment components.",
            "danger",
            true,
            "Proposed repayment schedule"
        );
    }


    // 11. Principal reconciliation

    const principalTotal = sum(
        proposedSchedule,
        "principal"
    );

    if (
        principalTotal !== null &&
        (
            principalTotal > financialCase.requestedAmount ||
            (
                missingScheduleMonths.length === 0 &&
                principalTotal !== financialCase.requestedAmount
            )
        )
    ) {

        add(
            "PRINCIPAL_MISMATCH",
            "Conflicting Data",
            "Principal Total Mismatch",
            "The supplied principal does not reconcile with the requested loan amount.",
            "danger",
            true,
            "Loan application and repayment schedule"
        );
    }


    // 12. Bank-issued source

    add(
        "SCHEDULE_SOURCE_PENDING",
        "Missing Evidence",
        "Bank-issued Schedule",
        "The proposed schedule is illustrative. A complete authorized bank schedule is required.",
        "warning",
        true,
        "Proposed repayment schedule"
    );


    // 13. Timing and pre-installment obligations

    add(
        "TIMING_PENDING",
        "Missing Data",
        "Payment Timing Verification",
        "Confirm actual disbursement date, salary payment dates, arrears and obligations before the first installment.",
        "warning",
        true,
        "Monthly financial buckets"
    );

    return issues;
}


// ================= TABLE COMPONENT =================

function appendTable(
    container,
    title,
    description,
    headers,
    rows,
    moneyColumns = [],
    footer = null
) {

    const section = create("section", "table-section");

    section.append(
        create("h3", "", title),
        create("p", "", description)
    );

    const wrapper = create(
        "div",
        "financial-table-wrapper"
    );

    const table = create(
        "table",
        "financial-table"
    );

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    headers.forEach((header, index) => {

        const th = create(
            "th",
            moneyColumns.includes(index)
                ? "money-cell"
                : "",
            header
        );

        th.scope = "col";

        headerRow.append(th);
    });

    thead.append(headerRow);

    const tbody = document.createElement("tbody");

    function makeRow(values) {

        const tr = document.createElement("tr");

        values.forEach((value, index) => {

            const td = document.createElement("td");

            if (moneyColumns.includes(index)) {

                td.classList.add("money-cell");

                td.textContent = money(value);

                if (value === null || value === undefined) {
                    td.classList.add("missing-value");
                }

            } else if (value instanceof HTMLElement) {

                td.append(value);

            } else {

                td.textContent = value ?? "Not available";
            }

            tr.append(td);
        });

        return tr;
    }

    rows.forEach(row => {
        tbody.append(makeRow(row));
    });

    table.append(thead, tbody);

    if (footer) {

        const tfoot = document.createElement("tfoot");

        tfoot.append(makeRow(footer));

        table.append(tfoot);
    }

    wrapper.append(table);
    section.append(wrapper);
    container.append(section);
}


// ================= DETAIL COMPONENT =================

function appendDetails(container, items) {

    const grid = create("div", "detail-grid");

    items.forEach(([label, value]) => {

        const item = create("div", "detail-item");

        item.append(
            create("span", "", label),
            create("strong", "", value ?? "Not available")
        );

        grid.append(item);
    });

    container.append(grid);
}

function appendNote(container, text) {

    const note = create("div", "financial-note");

    note.append(
        icon("info"),
        create("span", "", text)
    );

    container.append(note);
}


// ================= CASE SUMMARY =================

function renderSummary() {

    el("caseId").textContent =
        financialCase.id;

    el("customerName").textContent =
        financialCase.customer;

    el("caseVersion").textContent =
        `Frozen ${financialCase.version}`;

    el("totalIncome").textContent =
        money(getEligibleIncome());

    el("totalExpenses").textContent =
        money(getReviewedExpenses());

    el("totalDebts").textContent =
        money(
            getExistingDebt(financialCase.forecastStart)
        );

    el("totalPayment").textContent =
        money(
            getProposedPaymentForMonth(
                financialCase.firstInstallmentMonth
            )
        );
}


// ================= TAB 1 - INCOME =================

function renderIncome(container) {

    appendTable(
        container,
        "Monthly Income Ledger",
        "Review eligible income and exclusions for the six-month evidence period. Amounts in VND.",
        [
            "Period",
            "Income",
            "Excluded",
            "Eligible Income",
            "Evidence Reference"
        ],
        incomeLedger.map(item => [
            monthLabel(item.month),
            item.income,
            item.excluded,
            item.eligible,
            item.source
        ]),
        [1, 2, 3],
        [
            "6-Month Total",
            sum(incomeLedger, "income"),
            sum(incomeLedger, "excluded"),
            sum(incomeLedger, "eligible"),
            ""
        ]
    );

    appendTable(
        container,
        "Excluded Income",
        "Review Maker exclusion reasons and evidence.",
        [
            "Period",
            "Excluded Amount",
            "Reason",
            "Source"
        ],
        incomeLedger
            .filter(item => item.excluded > 0)
            .map(item => [
                monthLabel(item.month),
                item.excluded,
                item.reason,
                item.source
            ]),
        [1]
    );

    appendDetails(container, [
        [
            "Eligible Monthly Income",
            `${money(getEligibleIncome())} VND`
        ],
        [
            "Income Basis",
            "After tax and non-debt deductions, before debt service"
        ],
        [
            "Evidence Period",
            "June - November 2026"
        ],
        [
            "Verification Status",
            "Provisional - Bank statement pending"
        ]
    ]);

    appendNote(
        container,
        "The six-month average is illustrative. Final eligible income must follow the approved income policy and verified evidence."
    );
}


// ================= TAB 2 - EXPENSES =================

function renderExpenses(container) {

    appendTable(
        container,
        "Living Expense Categories",
        "Compare declared, verified and Maker-reviewed expenses. Amounts in VND per month.",
        [
            "Category",
            "Declared",
            "Verified",
            "Difference",
            "Reviewed",
            "Evidence Reference"
        ],
        expenses.map(item => [
            item.category,
            item.declared,
            item.verified,
            Number.isSafeInteger(item.declared) &&
            Number.isSafeInteger(item.verified)
                ? item.verified - item.declared
                : null,
            item.reviewed,
            item.source
        ]),
        [1, 2, 3, 4],
        [
            "Monthly Total",
            sum(expenses, "declared"),
            sum(expenses, "verified"),
            sum(expenses, "declared") !== null &&
            sum(expenses, "verified") !== null
                ? sum(expenses, "verified") -
                  sum(expenses, "declared")
                : null,
            sum(expenses, "reviewed"),
            ""
        ]
    );

    appendDetails(container, [
        [
            "Household Size",
            `${financialCase.householdSize} members · Demo`
        ],
        [
            "Applicant Share",
            financialCase.applicantShare === null
                ? "Not confirmed"
                : String(financialCase.applicantShare)
        ],
        [
            "Reviewed Ordinary Expenses",
            `${money(getReviewedExpenses())} VND`
        ],
        [
            "Approved Expense Floor",
            financialCase.expenseFloor === null
                ? "Not available"
                : `${money(financialCase.expenseFloor)} VND`
        ],
        [
            "Applicable Policy Version",
            financialCase.policyVersion ?? "Not available"
        ],
        [
            "Final Policy-adjusted Expense",
            "Pending policy verification"
        ]
    ]);

    appendNote(
        container,
        "Checker must verify household size, applicant share and the approved expense floor. Missing declarations cannot be silently replaced with a minimum expense value."
    );
}


// ================= TAB 3 - DEBTS =================

function renderDebts(container) {

    appendTable(
        container,
        "Existing Liability Register",
        "Review declared and verified debt obligations. Amounts in VND.",
        [
            "Debt ID",
            "Type",
            "Lender",
            "Declared",
            "Verified",
            "Monthly Payment",
            "Maturity",
            "Evidence"
        ],
        liabilities.map(item => [
            item.id,
            item.type,
            item.lender,
            item.declared,
            item.verified,
            item.monthlyPayment,
            monthLabel(item.maturity),
            item.source
        ]),
        [3, 4, 5],
        [
            "Total",
            "",
            "",
            sum(liabilities, "declared"),
            sum(liabilities, "verified"),
            getExistingDebt(financialCase.forecastStart),
            "",
            ""
        ]
    );


    // Payment basis and due dates

    appendTable(
        container,
        "Monthly Payment Basis",
        "Review the payment method, currency and due-date information.",
        [
            "Debt ID",
            "Payment Basis",
            "Currency",
            "Due Day",
            "Maturity"
        ],
        liabilities.map(item => [
            item.id,
            item.paymentBasis,
            item.currency,
            `Day ${item.dueDay}`,
            monthLabel(item.maturity)
        ])
    );


    // Payroll deduction

    appendTable(
        container,
        "Payroll Deduction Review",
        "Check whether a payroll deduction represents an existing debt.",
        [
            "Deduction",
            "Amount",
            "Linked Debt",
            "Additional Debt",
            "Source"
        ],
        [
            [
                payrollDeduction.type,
                payrollDeduction.amount,
                payrollDeduction.linkedDebtId,
                payrollDeduction.additionalDebtAmount,
                payrollDeduction.source
            ]
        ],
        [1, 3]
    );


    // Deduplication

    appendTable(
        container,
        "Debt Deduplication",
        "Inspect Maker's reconciliation of repeated obligations across evidence sources.",
        [
            "Primary Debt",
            "Additional Evidence",
            "Match Basis",
            "Maker Decision",
            "Treatment"
        ],
        [
            [
                payrollDeduction.linkedDebtId,
                payrollDeduction.id,
                payrollDeduction.matchBasis,
                payrollDeduction.makerDecision,
                status("Count Once", "success")
            ]
        ]
    );


    // Existing obligation schedule

    const monthlyRows = buildMonthlyBuckets().map(item => {

        const amounts = liabilities.map(debt =>
            debt.included &&
            item.month >= debt.firstDueMonth &&
            item.month <= debt.maturity
                ? debt.monthlyPayment
                : 0
        );

        return [
            monthLabel(item.month),
            ...amounts,
            item.debt
        ];
    });

    appendTable(
        container,
        "Existing Obligation Schedule",
        "Illustrative monthly obligations carried through the supplied maturity months.",
        [
            "Month",
            ...liabilities.map(item => item.id),
            "Total Debt Payment"
        ],
        monthlyRows,
        liabilities.map((_, index) => index + 1)
            .concat(liabilities.length + 1)
    );

    appendNote(
        container,
        "The displayed obligation schedule assumes fixed monthly payments until maturity. Production must use verified due dates, arrears and bank-confirmed payment schedules. Matching amounts alone do not prove two records represent the same debt."
    );
}


// ================= TAB 4 - REPAYMENT =================

function renderSchedule(container) {

    appendDetails(container, [
        [
            "Requested Loan Amount",
            `${money(financialCase.requestedAmount)} VND`
        ],
        [
            "Requested Loan Term",
            `${financialCase.requestedTerm} months`
        ],
        [
            "Schedule Source",
            "Illustrative demo fixture"
        ],
        [
            "Supplied Installment Months",
            `${new Set(
                proposedSchedule.map(
                    item => item.dueDate.slice(0, 7)
                )
            ).size} / ${financialCase.requestedTerm}`
        ],
        [
            "Product Version",
            "Not available"
        ],
        [
            "Schedule Status",
            "Incomplete"
        ]
    ]);

    appendTable(
        container,
        "Proposed Repayment Schedule",
        "Review the supplied principal, interest and mandatory charges by due date.",
        [
            "Due Date",
            "Principal",
            "Interest",
            "Mandatory Charges",
            "Total Payment",
            "Source"
        ],
        proposedSchedule.map(item => [
            dateLabel(item.dueDate),
            item.principal,
            item.interest,
            item.charges,
            getProposedPayment(item),
            "Demo schedule"
        ]),
        [1, 2, 3, 4],
        [
            "Supplied Subtotal",
            sum(proposedSchedule, "principal"),
            sum(proposedSchedule, "interest"),
            sum(proposedSchedule, "charges"),
            sum(
                proposedSchedule.map(item => ({
                    payment: getProposedPayment(item)
                })),
                "payment"
            ),
            ""
        ]
    );

    appendNote(
        container,
        "Only six illustrative installment months are supplied. Missing future payments remain unknown. Checker cannot generate repayment schedules, change interest rates or approve the proposed loan."
    );
}


// ================= TAB 5 - MONTHLY BUCKETS =================

function renderBuckets(container) {

    const buckets = buildMonthlyBuckets();

    appendTable(
        container,
        "Monthly Financial Input Buckets",
        "Review I, E, D and P for each forecast month. All amounts are provisional and expressed in VND.",
        [
            "Month",
            "Income (I)",
            "Expenses (E)",
            "Existing Debt (D)",
            "Proposed Payment (P)",
            "Input Status"
        ],
        buckets.map(item => [
            monthLabel(item.month),
            item.income,
            item.expenses,
            item.debt,
            item.proposed,
            item.proposed === null
                ? status("Missing Schedule", "warning")
                : status("Provisional", "info")
        ]),
        [1, 2, 3, 4]
    );

    appendDetails(container, [
        [
            "Forecast Start",
            monthLabel(financialCase.forecastStart)
        ],
        [
            "First Proposed Installment",
            monthLabel(financialCase.firstInstallmentMonth)
        ],
        [
            "Forecast Buckets",
            `${buckets.length} calendar months`
        ],
        [
            "Pre-installment Obligations",
            "Included for inspection"
        ],
        [
            "Salary Payment Timing",
            "Not confirmed"
        ],
        [
            "Arrears Verification",
            "Pending"
        ]
    ]);

    appendNote(
        container,
        "Monthly Buckets prepare the financial inputs for the next analysis stage. Unknown amounts are not treated as zero. Residual cash, debt service ratio and stress scenarios are outside this screen."
    );
}


// ================= TAB NAVIGATION =================

function captureSectionDraft() {

    sectionDrafts[activeTab] = {
        decision: el("sectionDecision").value,
        notes: el("sectionNotes").value
    };
}

function switchTab(tabName, capture = true) {

    const renderers = {
        income: renderIncome,
        expenses: renderExpenses,
        debts: renderDebts,
        schedule: renderSchedule,
        buckets: renderBuckets
    };

    if (!renderers[tabName]) {
        return;
    }

    if (capture) {
        captureSectionDraft();
    }

    activeTab = tabName;

    document.querySelectorAll(
        ".financial-tab"
    ).forEach(button => {

        const selected =
            button.dataset.tab === activeTab;

        button.classList.toggle("active", selected);

        button.setAttribute(
            "aria-selected",
            String(selected)
        );
    });

    const container = el("tabContent");

    container.replaceChildren();

    renderers[activeTab](container);

    renderSectionReview();

    refreshIcons();
}


// ================= VALIDATION DISPLAY =================

function renderValidation() {

    const issues = getValidationIssues();

    const container = el("validationList");

    container.replaceChildren();

    const blockingCount = issues.filter(
        item => item.blocking
    ).length;

    el("validationCount").textContent =
        `${blockingCount} Blocking Issues`;

    el("validationCount").className =
        `status ${blockingCount ? "warning" : "success"}`;

    issues.forEach(item => {

        const box = create(
            "div",
            `validation-item ${item.severity}`
        );

        const content = document.createElement("div");

        content.append(
            create(
                "strong",
                "",
                `${item.category} · ${item.title}`
            ),
            create("p", "", item.description),
            create(
                "small",
                "",
                `Source: ${item.source} · ${
                    item.blocking
                        ? "Blocks completion"
                        : "Non-blocking check"
                }`
            )
        );

        box.append(
            icon(
                item.severity === "success"
                    ? "check-circle"
                    : "triangle-alert"
            ),
            content
        );

        container.append(box);
    });

    refreshIcons();
}


// ================= LOCAL STORAGE =================

function loadState() {

    try {

        const saved = JSON.parse(
            sessionStorage.getItem(storageKey)
        );

        if (!saved) {
            return;
        }

        if (saved.schemaVersion === 2) {

            reviewState = {
                ...reviewState,
                ...saved
            };

        } else {

            // Preserve previous notes and return state.
            // Old checklist decisions are not reused
            // because the review scope has changed.

            reviewState.notes = saved.notes || "";

            if (saved.status === "CORRECTION_REQUESTED") {

                reviewState.status =
                    "CORRECTION_REQUESTED";
            }

            showMessage(
                "Previous review notes retained. Updated checklist requires a new review.",
                "info"
            );
        }

    } catch {

        showMessage(
            "Unable to load previous local review.",
            "error"
        );
    }
}

function persistState(nextState) {

    const state = {
        ...nextState,
        schemaVersion: 2,
        caseId,
        caseVersion,
        reviewer: financialCase.checker,
        updatedAt: new Date().toISOString()
    };

    try {

        sessionStorage.setItem(
            storageKey,
            JSON.stringify(state)
        );

        reviewState = state;

        return true;

    } catch {

        showMessage(
            "Unable to save local review state.",
            "error"
        );

        return false;
    }
}

function getDocumentReviewStatus() {

    try {

        const state = JSON.parse(
            sessionStorage.getItem(documentStorageKey)
        );

        return state?.sectionState || "IN_PROGRESS";

    } catch {

        return "IN_PROGRESS";
    }
}

function isLocked() {

    return (
        reviewState.status === "CONFIRMED" ||
        reviewState.status === "CORRECTION_REQUESTED" ||
        getDocumentReviewStatus() === "CHANGES_REQUESTED"
    );
}


// ================= SECTION REVIEW =================

function renderSectionReview() {

    const saved = reviewState.sections[activeTab] || {};

    const draft = sectionDrafts[activeTab] || saved;

    el("sectionReviewTitle").textContent =
        sectionNames[activeTab];

    el("sectionDecision").value =
        draft.decision || "";

    el("sectionNotes").value =
        draft.notes || "";

    const badge = el("sectionStatus");

    if (saved.decision === "CHECKED") {

        badge.textContent = "Checked";
        badge.className = "status success";

    } else if (saved.decision === "ISSUE_FOUND") {

        badge.textContent = "Issue Found";
        badge.className = "status warning";

    } else {

        badge.textContent = "Not Reviewed";
        badge.className = "status neutral";
    }

    updateNoteCounts();
}

function saveSectionReview() {

    if (isLocked()) {
        return;
    }

    const decision = el("sectionDecision").value;

    const notes = el("sectionNotes").value.trim();

    if (!decision) {

        showMessage(
            "Please select a section review finding.",
            "error"
        );

        return;
    }

    if (decision === "ISSUE_FOUND" && !notes) {

        showMessage(
            "Please describe the identified issue.",
            "error"
        );

        el("sectionNotes").focus();

        return;
    }

    const section = {
        decision,
        notes,
        reviewedAt: new Date().toISOString()
    };

    const nextState = {
        ...reviewState,
        sections: {
            ...reviewState.sections,
            [activeTab]: section
        }
    };

    if (persistState(nextState)) {

        sectionDrafts[activeTab] = section;

        renderSectionReview();

        showMessage(
            `${sectionNames[activeTab]} saved locally.`,
            "success"
        );
    }
}


// ================= CHECKLIST =================

function renderChecklist() {

    const container = el("reviewChecklist");

    container.replaceChildren();

    checklistItems.forEach(item => {

        const label = create(
            "label",
            "checklist-item"
        );

        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";

        checkbox.dataset.check = item.key;

        checkbox.checked = Boolean(
            reviewState.checklist[item.key]
        );

        checkbox.addEventListener(
            "change",
            updateChecklistProgress
        );

        label.append(
            checkbox,
            create("span", "", item.label)
        );

        container.append(label);
    });

    el("checkerNotes").value =
        reviewState.notes || "";

    updateChecklistProgress();

    updateNoteCounts();
}

function collectChecklist() {

    const checklist = {};

    document.querySelectorAll(
        "[data-check]"
    ).forEach(input => {

        checklist[input.dataset.check] =
            input.checked;
    });

    return checklist;
}

function updateChecklistProgress() {

    const checklist = collectChecklist();

    const checked = checklistItems.filter(
        item => checklist[item.key]
    ).length;

    const total = checklistItems.length;

    el("checklistCount").textContent =
        `${checked} / ${total}`;

    el("reviewProgressBar").style.width =
        `${checked / total * 100}%`;
}

function updateNoteCounts() {

    el("sectionNoteCount").textContent =
        `${el("sectionNotes").value.length} / 500`;

    el("overallNoteCount").textContent =
        `${el("checkerNotes").value.length} / 1000`;
}

function collectReviewInputs() {

    return {
        checklist: collectChecklist(),
        notes: el("checkerNotes").value.trim()
    };
}


// ================= REVIEW ACTIONS =================

function saveOverallReview() {

    if (isLocked()) {
        return;
    }

    const nextState = {
        ...reviewState,
        ...collectReviewInputs()
    };

    if (persistState(nextState)) {

        showMessage(
            "Overall checklist and notes saved locally. Save each section review separately.",
            "success"
        );
    }
}

function applyReviewLock() {

    const locked = isLocked();

    [
        "sectionDecision",
        "sectionNotes",
        "saveSection",
        "checkerNotes",
        "saveReview",
        "requestCorrection",
        "confirmReview"
    ].forEach(id => {

        el(id).disabled = locked;
    });

    document.querySelectorAll(
        "[data-check]"
    ).forEach(input => {

        input.disabled = locked;
    });
}

function requestCorrection() {

    if (isLocked()) {
        return;
    }

    const inputs = collectReviewInputs();

    if (!inputs.notes) {

        showMessage(
            "Enter an overall correction reason before requesting correction.",
            "error"
        );

        el("checkerNotes").focus();

        return;
    }

    if (!window.confirm(
        "Record a local correction request for this frozen case version?"
    )) {
        return;
    }

    const nextState = {
        ...reviewState,
        ...inputs,
        status: "CORRECTION_REQUESTED",
        correctionReason: inputs.notes,
        blockingIssues: getValidationIssues()
            .filter(item => item.blocking)
            .map(item => item.code)
    };

    if (persistState(nextState)) {

        applyReviewLock();

        showMessage(
            "Correction request recorded locally. This version is now read-only in this demo. No Backend or Maker notification has been sent.",
            "success"
        );
    }
}

function hasUnsavedSectionChanges() {

    captureSectionDraft();

    return Object.entries(sectionDrafts).some(
        ([key, draft]) => {

            const saved =
                reviewState.sections[key] || {};

            return (
                (draft.decision || "") !==
                    (saved.decision || "") ||
                (draft.notes || "").trim() !==
                    (saved.notes || "").trim()
            );
        }
    );
}

function confirmFinancialReview() {

    if (isLocked()) {
        return;
    }

    const inputs = collectReviewInputs();

    if (hasUnsavedSectionChanges()) {

        showMessage(
            "Save all edited section review findings before completion.",
            "error"
        );

        return;
    }

    const allSectionsChecked =
        Object.keys(sectionNames).every(key =>
            reviewState.sections[key]?.decision === "CHECKED"
        );

    if (!allSectionsChecked) {

        showMessage(
            "All five financial sections must be reviewed without unresolved Checker findings.",
            "error"
        );

        return;
    }

    const allChecklistChecked =
        checklistItems.every(
            item => inputs.checklist[item.key]
        );

    if (!allChecklistChecked) {

        showMessage(
            "Complete the financial review checklist first.",
            "error"
        );

        return;
    }

    if (getDocumentReviewStatus() !== "CONFIRMED") {

        showMessage(
            "Document Review must be confirmed before Financial Review can be completed.",
            "error"
        );

        return;
    }

    const blockingIssues = getValidationIssues().filter(
        item => item.blocking
    );

    if (blockingIssues.length > 0) {

        showMessage(
            `Financial Review cannot be completed. ${blockingIssues.length} material validation issues remain unresolved.`,
            "error"
        );

        return;
    }

    const nextState = {
        ...reviewState,
        ...inputs,
        status: "CONFIRMED"
    };

    if (persistState(nextState)) {

        applyReviewLock();

        showMessage(
            "Financial Review completed locally. This is not a credit approval.",
            "success"
        );
    }
}


// ================= NAVIGATION =================

function backToDocuments() {

    const query = new URLSearchParams({
        id: caseId,
        version: caseVersion
    });

    window.location.href =
        `./document-review.html?${query.toString()}`;
}


// ================= INITIALIZATION =================

function initializePage() {

    if (!caseId || !caseVersion) {

        showMessage(
            "Select a case from the Review Queue first.",
            "error"
        );

        return;
    }

    if (
        caseId !== financialCase.id ||
        caseVersion !== financialCase.version
    ) {

        showMessage(
            "Financial demo data is available only for CASE-027, Frozen V2.",
            "info"
        );

        return;
    }

    loadState();

    el("financialWorkspace").hidden = false;

    renderSummary();

    renderValidation();

    renderChecklist();

    switchTab("income", false);

    document.querySelectorAll(
        ".financial-tab"
    ).forEach(button => {

        button.addEventListener("click", () => {

            switchTab(button.dataset.tab);
        });
    });

    el("sectionNotes").addEventListener(
        "input",
        updateNoteCounts
    );

    el("checkerNotes").addEventListener(
        "input",
        updateNoteCounts
    );

    el("saveSection").addEventListener(
        "click",
        saveSectionReview
    );

    el("saveReview").addEventListener(
        "click",
        saveOverallReview
    );

    el("requestCorrection").addEventListener(
        "click",
        requestCorrection
    );

    el("confirmReview").addEventListener(
        "click",
        confirmFinancialReview
    );

    el("backToDocuments").addEventListener(
        "click",
        backToDocuments
    );

    applyReviewLock();

    if (getDocumentReviewStatus() === "CHANGES_REQUESTED") {

        showMessage(
            "Document correction has been requested. This frozen financial version is available for viewing only.",
            "info"
        );

    } else if (
        reviewState.status === "CORRECTION_REQUESTED"
    ) {

        showMessage(
            "Financial correction requested - local demo state.",
            "info"
        );

    } else if (
        reviewState.status === "CONFIRMED"
    ) {

        showMessage(
            "Financial Review completed - local demo state.",
            "success"
        );
    }

    refreshIcons();
}

document.addEventListener(
    "DOMContentLoaded",
    initializePage
);
