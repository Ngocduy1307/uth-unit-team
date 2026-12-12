(() => {

    const $ = id => document.getElementById(id);

    // =========================
    // STORAGE KEYS
    // =========================

    const expenseKey = 'finsight-expenses-v2';

    const draftKey = 'finsight-affordability-v1';

    // =========================
    // MOCK POLICY PARAMETERS
    // =========================

    const policy = {
        maxDsr: 40,
        minResidual: 0,
        expenseFloor: 7000000
    };

    // =========================
    // MOCK CASE DATA
    // =========================

    const cases = [
        {
            id: 'CASE-003',
            name: 'Le Van C',
            income: 25000000,
            expenses: 8000000,
            existingDebt: 3000000,
            loanTerm: 12,
            installment: 4000000
        },
        {
            id: 'CASE-005',
            name: 'Nguyen Van A',
            income: 22000000,
            expenses: 7000000,
            existingDebt: 2500000,
            loanTerm: 24,
            installment: 3500000
        },
        {
            id: 'CASE-004',
            name: 'Tran Thi B',
            income: 15000000,
            expenses: 6500000,
            existingDebt: 2000000,
            loanTerm: 12,
            installment: 3000000
        },
        {
            id: 'CASE-002',
            name: 'Pham Minh D',
            income: 18000000,
            expenses: 7500000,
            existingDebt: 4000000,
            loanTerm: 36,
            installment: 3500000
        }
    ];

    // =========================
    // ANALYSIS MONTHS
    // =========================

    const months = [
        'Dec 2026',
        'Jan 2027',
        'Feb 2027'
    ];

    const monthDates = [
        '2026-12-01',
        '2027-01-01',
        '2027-02-01'
    ];

    // =========================
    // FORMAT FUNCTIONS
    // =========================

    const number = n =>
        n.toLocaleString('en-US');

    const money = n =>
        number(n) + ' VND';

    const percent = n =>
        Number.isFinite(n)
            ? Number(n.toFixed(2)) + '%'
            : 'N/A';

    const validAmount = n =>
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= 999999999999;

    // =========================
    // LOAD EXPENSE DATA
    // =========================

    function loadStorage(key) {

        try {

            return JSON.parse(
                localStorage.getItem(key) || '{}'
            ) || {};

        } catch {

            return {};

        }

    }

    // =========================
    // CASE SELECT
    // =========================

    for (const c of cases) {

        $('caseSelect').add(
            new Option(
                `${c.id} – ${c.name}`,
                c.id
            )
        );

    }

    // Get case ID from previous page
    const requested = new URLSearchParams(
        location.search
    ).get('caseId');

    if (cases.some(c => c.id === requested)) {

        $('caseSelect').value = requested;

    }

    const current = () =>
        cases.find(
            c => c.id === $('caseSelect').value
        );

    // =========================
    // GET ANALYSIS INPUT
    // =========================

    function getInput() {

        const c = current();

        const savedExpenses = loadStorage(expenseKey);

        const record = savedExpenses[c.id];

        let expenses = c.expenses;

        let existingDebt = c.existingDebt;

        let provisional = true;

        let activeDebts = null;

        // Load saved monthly living expenses
        if (
            Array.isArray(record?.expenses) &&
            record.expenses.length === 5 &&
            record.expenses.every(
                x => validAmount(x.amount)
            )
        ) {

            expenses = record.expenses.reduce(
                (sum, item) => sum + item.amount,
                0
            );

        }

        // Apply policy expense floor
        expenses = Math.max(
            expenses,
            policy.expenseFloor
        );

        // Load saved existing liabilities
        if (
            Array.isArray(record?.debts) &&
            record.debts.every(
                d =>
                    validAmount(d.amount) &&
                    typeof d.name === 'string' &&
                    typeof d.evidence === 'string' &&
                    /^\d{4}-\d{2}-\d{2}$/.test(d.maturity) &&
                    [
                        'Verified',
                        'Needs Review',
                        'Excluded'
                    ].includes(d.status)
            )
        ) {

            activeDebts = record.debts.filter(
                d => d.status !== 'Excluded'
            );

            // Calculate current active debt payments
            existingDebt = activeDebts
                .filter(
                    d => d.maturity >= monthDates[0]
                )
                .reduce(
                    (sum, d) => sum + d.amount,
                    0
                );

            // Check potential duplicates
            const duplicate = activeDebts.some(
                (a, i) =>
                    activeDebts.slice(i + 1).some(
                        b =>
                            a.name.trim().toLowerCase() ===
                            b.name.trim().toLowerCase() ||

                            a.evidence.trim().toLowerCase() ===
                            b.evidence.trim().toLowerCase()
                    )
            );

            provisional =
                duplicate ||
                activeDebts.some(
                    d => d.status === 'Needs Review'
                );

        }

        return {
            income: c.income,
            expenses,
            existingDebt,
            activeDebts,
            loanTerm: c.loanTerm,
            installment: c.installment,
            provisional
        };

    }

    // =========================
    // CALCULATE AFFORDABILITY
    // =========================

    function calculate(income, expenses, debt) {

        // Residual Cash
        const residual =
            income - expenses - debt;

        // Debt Service Ratio
        const dsr = income > 0
            ? (debt / income) * 100
            : null;

        return {
            income,
            expenses,
            debt,
            residual,
            dsr
        };

    }

    // =========================
    // MONTHLY AFFORDABILITY
    // =========================

    function getMonthlyResults(input) {

        return months.map((month, i) => {

            // Existing debt based on maturity date
            const existingDebt =
                input.activeDebts !== null

                    ? input.activeDebts
                        .filter(
                            d => d.maturity >= monthDates[i]
                        )
                        .reduce(
                            (sum, d) => sum + d.amount,
                            0
                        )

                    : input.existingDebt;

            // Proposed loan payment
            const proposedPayment =
                i < input.loanTerm
                    ? input.installment
                    : 0;

            const totalDebt =
                existingDebt + proposedPayment;

            return {
                month,
                existingDebt,
                proposedPayment,

                ...calculate(
                    input.income,
                    input.expenses,
                    totalDebt
                )
            };

        });

    }

    // =========================
    // STRESS TEST SCENARIOS
    // =========================

    function getScenarios(input, debt) {

        return [

            // Baseline
            {
                name: 'Baseline (Current)',
                icon: 'circle-check',
                className: 'baseline',

                ...calculate(
                    input.income,
                    input.expenses,
                    debt
                )
            },

            // Income decreases by 10%
            {
                name: 'Income -10%',
                icon: 'arrow-down',
                className: 'income-down',

                ...calculate(
                    Math.round(input.income * 0.9),
                    input.expenses,
                    debt
                )
            },

            // Income decreases by 10%
            // Expenses increase by 10%
            {
                name: 'Income -10% & Expenses +10%',
                icon: 'arrow-down-up',
                className: 'combined',

                ...calculate(
                    Math.round(input.income * 0.9),
                    Math.round(input.expenses * 1.1),
                    debt
                )
            }

        ];

    }

    // =========================
    // TABLE CELL HELPER
    // =========================

    function cell(row, value, negative = false) {

        const td = row.insertCell();

        td.textContent = value;

        if (negative) {

            td.classList.add('negative');

        }

        return td;

    }

    // =========================
    // RENDER STATISTICS
    // =========================

    function renderStats(input, baseline) {

        $('incomeCard').textContent =
            money(input.income);

        $('debtCard').textContent =
            money(baseline.debt);

        $('debtDetail').textContent =
            'Existing: ' +
            number(input.existingDebt) +
            ' + Proposed: ' +
            number(input.installment);

        $('residualCard').textContent =
            money(baseline.residual);

        $('residualCard').classList.toggle(
            'negative',
            baseline.residual < policy.minResidual
        );

        $('dsrCard').textContent =
            percent(baseline.dsr);

        $('dsrCard').classList.toggle(
            'negative',
            baseline.dsr === null ||
            baseline.dsr > policy.maxDsr
        );

        $('dsrDetail').textContent =
            '(' +
            number(baseline.debt) +
            ' / ' +
            number(input.income) +
            ')';

    }

    // =========================
    // RENDER PROPOSED LOAN
    // =========================

    function renderLoan(input) {

        $('loanTerm').textContent =
            input.loanTerm + ' months';

        $('installment').textContent =
            money(input.installment);

    }

    // =========================
    // RENDER MONTHLY TABLE
    // =========================

    function renderMonthly(results) {

        const body = $('monthlyBody');

        body.replaceChildren();

        for (const item of results) {

            const row = body.insertRow();

            cell(row, item.month);

            cell(row, number(item.income));

            cell(row, number(item.expenses));

            cell(row, number(item.existingDebt));

            cell(row, number(item.proposedPayment));

            cell(
                row,
                number(item.residual),
                item.residual < policy.minResidual
            );

            cell(
                row,
                percent(item.dsr),
                item.dsr === null ||
                item.dsr > policy.maxDsr
            );

        }

    }

    // =========================
    // RENDER STRESS TEST TABLE
    // =========================

    function renderScenarios(scenarios) {

        const body = $('scenarioBody');

        body.replaceChildren();

        for (const s of scenarios) {

            const row = body.insertRow();

            // Scenario name
            const nameCell = row.insertCell();

            nameCell.className = s.className;

            const wrapper =
                document.createElement('div');

            wrapper.className = 'scenario-name';

            const icon =
                document.createElement('i');

            icon.setAttribute(
                'data-lucide',
                s.icon
            );

            const text =
                document.createElement('span');

            text.textContent = s.name;

            wrapper.append(icon, text);

            nameCell.append(wrapper);

            // Monthly income
            cell(row, number(s.income));

            // Monthly expenses
            cell(row, number(s.expenses));

            // Total debt payments
            cell(row, number(s.debt));

            // Residual cash
            cell(
                row,
                number(s.residual),
                s.residual < policy.minResidual
            );

            // DSR
            cell(
                row,
                percent(s.dsr),
                s.dsr === null ||
                s.dsr > policy.maxDsr
            );

        }

    }

    // =========================
    // SCENARIO SUMMARY
    // =========================

    function renderSummary(scenarios) {

        // Find the lowest residual cash
        const worst = scenarios.reduce(
            (a, b) =>
                b.residual < a.residual
                    ? b
                    : a
        );

        $('worstResidual').textContent =
            money(worst.residual);

        $('worstScenario').textContent =
            '(' + worst.name + ')';

        $('worstResidual').classList.toggle(
            'negative',
            worst.residual < policy.minResidual
        );

        // Find maximum DSR
        const invalid = scenarios.some(
            s => s.dsr === null
        );

        if (invalid) {

            $('maximumDsr').textContent = 'N/A';

            $('maximumScenario').textContent =
                'Insufficient income data';

            $('maximumDsr').classList.add(
                'negative'
            );

            return;

        }

        const maxDsr = Math.max(
            ...scenarios.map(s => s.dsr)
        );

        // Get all scenarios with the maximum DSR
        const maxScenarios = scenarios
            .filter(
                s => Math.abs(s.dsr - maxDsr) < 0.000001
            )
            .map(s => s.name);

        $('maximumDsr').textContent =
            percent(maxDsr);

        $('maximumScenario').textContent =
            '(' + maxScenarios.join(' or ') + ')';

        $('maximumDsr').classList.toggle(
            'negative',
            maxDsr > policy.maxDsr
        );

    }

    // =========================
    // POLICY ASSESSMENT
    // =========================

    function evaluate(results) {

        const insufficient = results.some(
            s => s.dsr === null
        );

        if (insufficient) {

            return {
                status: 'pending',
                label: 'Insufficient Data',
                message:
                    'Income data is required to complete the analysis.'
            };

        }

        const passed = results.every(
            s =>
                s.dsr <= policy.maxDsr &&
                s.residual >= policy.minResidual
        );

        if (passed) {

            return {
                status: 'pass',
                label: 'Policy Met (illustrative)',
                message:
                    'All analysis results are within policy thresholds.'
            };

        }

        return {
            status: 'fail',
            label: 'Policy Not Met (illustrative)',
            message:
                'One or more analysis results exceed policy thresholds.'
        };

    }

    function renderPolicy(result, input) {

        $('dsrThreshold').textContent =
            '≤ ' + policy.maxDsr + '%';

        $('residualThreshold').textContent =
            '≥ ' + money(policy.minResidual);

        $('assessment').className =
            'assessment ' + result.status;

        $('assessmentBadge').textContent =
            result.label;

        $('assessmentText').textContent =
            result.message;

        // Provisional data warning
        $('warning').hidden =
            !input.provisional;

        $('warningText').textContent =
            'Existing debt data may be provisional. ' +
            'Verify liabilities and resolve potential ' +
            'duplicates before final submission.';

        // Block continuation only when data
        // is insufficient for analysis
        $('continue').disabled =
            result.status === 'pending';

    }

    // =========================
    // MAIN RENDER
    // =========================

    let analysis = null;

    function render() {

        const input = getInput();

        const monthly = getMonthlyResults(input);

        const baseline = monthly[0];

        // Display stress test for first month
        const scenarios = getScenarios(
            input,
            baseline.debt
        );

        // Evaluate stress tests across all 3 months
        const allScenarios = monthly.flatMap(
            m => getScenarios(input, m.debt)
        );

        const result = evaluate(allScenarios);

        // Store current analysis
        analysis = {
            caseId: current().id,
            input,
            monthly,
            scenarios,
            allScenarios,
            policy,
            assessment: result
        };

        // Update UI
        renderStats(input, baseline);

        renderLoan(input);

        renderMonthly(monthly);

        renderScenarios(scenarios);

        renderSummary(allScenarios);

        renderPolicy(result, input);

        // Initialize icons
        window.lucide?.createIcons();

    }

    // =========================
    // SAVE DRAFT
    // =========================

    function save() {

        try {

            const drafts = loadStorage(draftKey);

            drafts[current().id] = {
                ...analysis,
                status: 'Draft',
                savedAt: new Date().toISOString()
            };

            localStorage.setItem(
                draftKey,
                JSON.stringify(drafts)
            );

            $('notice').textContent =
                'Draft saved successfully on this browser.';

            return true;

        } catch {

            $('notice').textContent =
                'Unable to save draft. Please check browser storage.';

            return false;

        }

    }

    // =========================
    // EVENT LISTENERS
    // =========================

    // Change customer case
    $('caseSelect').addEventListener(
        'change',
        () => {

            $('notice').textContent = '';

            render();

        }
    );

    // Save Draft
    $('save').addEventListener(
        'click',
        save
    );

    // Continue to Review & Submit
    $('continue').addEventListener(
        'click',
        () => {

            if (
                analysis.assessment.status === 'pending'
            ) {

                return;

            }

            // Warn when policy is not met
            if (
                analysis.assessment.status === 'fail' &&
                !confirm(
                    'The analysis does not meet the illustrative ' +
                    'policy thresholds. Continue for further review?'
                )
            ) {

                return;

            }

            // Warn when existing debt is provisional
            if (
                analysis.input.provisional &&
                !confirm(
                    'Some liability data may still be provisional. ' +
                    'Continue to Review & Submit?'
                )
            ) {

                return;

            }

            // Save before navigating
            if (save()) {

                location.href =
                    './review-submit.html?caseId=' +
                    encodeURIComponent(current().id);

            }

        }
    );

    // =========================
    // INITIAL RENDER
    // =========================

    render();

})();