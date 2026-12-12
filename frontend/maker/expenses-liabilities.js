(() => {
    const $ = id => document.getElementById(id);

    const key = 'finsight-expenses-v2';
    const floor = 7000000;

    // =========================
    // MOCK CASE DATA
    // =========================

    const cases = [
        ['CASE-003', 'Le Van C'],
        ['CASE-005', 'Nguyen Van A'],
        ['CASE-004', 'Tran Thi B'],
        ['CASE-002', 'Pham Minh D']
    ];

    const categories = [
        'Housing',
        'Food',
        'Transport',
        'Utilities',
        'Others'
    ];

    const months = [
        'Dec 2026',
        'Jan 2027',
        'Feb 2027',
        'Mar 2027',
        'Apr 2027',
        'May 2027'
    ];

    const statuses = [
        'Verified',
        'Needs Review',
        'Excluded'
    ];

    const number = n => n.toLocaleString('en-US');
    const money = n => number(n) + ' VND';

    const defaults = () => ({
        expenses: categories.map((name, i) => ({
            name,
            amount: [
                3000000,
                2000000,
                1000000,
                1000000,
                1000000
            ][i]
        })),

        debts: [
            {
                name: 'Personal Loan',
                amount: 2000000,
                maturity: '2028-12-31',
                evidence: 'Personal_Loan.pdf',
                status: 'Verified'
            },
            {
                name: 'Credit Card',
                amount: 1000000,
                maturity: '2027-06-30',
                evidence: 'Credit_Card.pdf',
                status: 'Needs Review'
            }
        ]
    });

    const records = Object.fromEntries(
        cases.map(([id]) => [id, defaults()])
    );

    const validAmount = n =>
        Number.isSafeInteger(n) &&
        n >= 0 &&
        n <= 999999999999;

    // =========================
    // LOAD SAVED DRAFT
    // =========================

    try {
        const stored = JSON.parse(
            localStorage.getItem(key) || '{}'
        );

        for (const [id] of cases) {
            const r = stored[id];

            if (
                r &&
                Array.isArray(r.expenses) &&
                r.expenses.length === 5 &&
                Array.isArray(r.debts) &&
                [...r.expenses, ...r.debts].every(
                    x =>
                        typeof x.name === 'string' &&
                        validAmount(x.amount)
                ) &&
                r.debts.every(
                    x =>
                        statuses.includes(x.status) &&
                        typeof x.evidence === 'string' &&
                        /^\d{4}-\d{2}-\d{2}$/.test(x.maturity)
                )
            ) {
                records[id] = r;
            }
        }
    } catch {
        $('notice').textContent =
            'Saved draft could not be loaded.';
    }

    // =========================
    // CASE SELECT
    // =========================

    for (const [id, name] of cases) {
        $('caseSelect').add(
            new Option(`${id} – ${name}`, id)
        );
    }

    const requested = new URLSearchParams(
        location.search
    ).get('caseId');

    if (cases.some(([id]) => id === requested)) {
        $('caseSelect').value = requested;
    }

    const current = () =>
        records[$('caseSelect').value];

    let editing = null;
    let selected = null;
    let trigger = null;

    const menu = $('actionMenu');

    // =========================
    // HELPER FUNCTIONS
    // =========================

    function button(text, cls, fn) {
        const b = document.createElement('button');

        b.type = 'button';
        b.textContent = text;
        b.className = cls;

        b.addEventListener('click', fn);

        return b;
    }

    function badge(status, label = status) {
        const b = document.createElement('span');

        b.className =
            'badge ' +
            status.toLowerCase().replaceAll(' ', '-');

        b.textContent = label;

        return b;
    }

    function dirty() {
        $('notice').textContent = 'Unsaved changes';
    }

    // =========================
    // CHECK POTENTIAL DUPLICATES
    // =========================

    function duplicates() {
        const debts = current().debts.filter(
            d => d.status !== 'Excluded'
        );

        return debts.flatMap((a, i) =>
            debts.slice(i + 1)
                .filter(b =>
                    a.name.trim().toLowerCase() ===
                    b.name.trim().toLowerCase() ||

                    a.evidence.trim().toLowerCase() ===
                    b.evidence.trim().toLowerCase()
                )
                .map(b => [a, b])
        );
    }

    // =========================
    // CALCULATE TOTALS
    // =========================

    function totals() {
        const r = current();

        // Declared living expenses
        const expenses = r.expenses.reduce(
            (a, x) => a + x.amount,
            0
        );

        // Apply policy expense floor
        const applied = Math.max(expenses, floor);

        // Include verified and unverified liabilities
        // Exclude liabilities marked as Excluded
        const debts = r.debts
            .filter(x => x.status !== 'Excluded')
            .reduce((a, x) => a + x.amount, 0);

        const pending = r.debts.some(
            x => x.status === 'Needs Review'
        );

        const possible = duplicates().length > 0;

        // Update statistics
        $('expenseCard').textContent = money(applied);

        $('expenseTotal').textContent = money(applied);

        $('debtCard').textContent = money(debts);

        $('debtTotal').textContent =
            money(debts) +
            (pending || possible ? ' (Provisional)' : '');

        $('outflowCard').textContent =
            money(applied + debts);

        // Provisional labels
        document.querySelectorAll('.provisional')
            .forEach(el => {
                el.textContent = pending || possible
                    ? '(Provisional)'
                    : '';
            });

        // Warning message
        $('warning').hidden = !pending && !possible;

        $('warningText').textContent = [
            pending
                ? 'Verify unreviewed debt payments.'
                : '',

            possible
                ? 'Resolve potential duplicate debts.'
                : ''
        ].filter(Boolean).join(' ');
    }

    // =========================
    // MONTHLY OBLIGATION SCHEDULE
    // =========================

    function renderSchedule() {
        const head = $('scheduleHead');

        head.replaceChildren();

        const headerRow = head.insertRow();

        for (const label of [
            'Liability / Month',
            ...months
        ]) {
            const th = document.createElement('th');

            th.textContent = label;

            headerRow.append(th);
        }

        const body = $('schedule');

        body.replaceChildren();

        const totals = Array(6).fill(0);

        for (const d of current().debts.filter(
            d => d.status !== 'Excluded'
        )) {
            const row = body.insertRow();

            row.insertCell().append(
                d.name + ' ',

                badge(
                    d.status,

                    d.status === 'Needs Review'
                        ? 'Pending Verification'
                        : d.status
                )
            );

            months.forEach((_, i) => {
                const month = new Date(
                    Date.UTC(2026, 11 + i, 1)
                ).toISOString().slice(0, 10);

                const active = d.maturity >= month;

                const verified =
                    d.status === 'Verified';

                const amount = active
                    ? d.amount
                    : 0;

                row.insertCell().textContent = verified
                    ? number(amount)
                    : '–';

                if (verified) {
                    totals[i] += amount;
                }
            });
        }

        // Total verified obligation
        const row = body.insertRow();

        row.className = 'summary';

        row.insertCell().textContent =
            'Total Verified Obligation';

        totals.forEach(n => {
            row.insertCell().textContent = number(n);
        });
    }

    // =========================
    // RENDER PAGE
    // =========================

    function render() {
        closeMenu();

        $('expenses').replaceChildren();
        $('debts').replaceChildren();

        // Render monthly living expenses
        for (const item of current().expenses) {
            const row = $('expenses').insertRow();

            row.insertCell().textContent = item.name;

            const input = document.createElement('input');

            input.inputMode = 'numeric';

            input.value = number(item.amount);

            input.setAttribute(
                'aria-label',
                item.name + ' monthly amount in VND'
            );

            input.addEventListener('input', () => {
                item.amount = Number(
                    input.value
                        .replace(/\D/g, '')
                        .slice(0, 12)
                ) || 0;

                input.value = number(item.amount);

                dirty();

                totals();
            });

            row.insertCell().append(input);
        }

        // Render existing liabilities
        for (const d of current().debts) {
            const row = $('debts').insertRow();

            // Liability name
            row.insertCell().textContent = d.name;

            // Monthly payment
            row.insertCell().textContent =
                number(d.amount);

            // Maturity date
            row.insertCell().textContent =
                d.maturity.split('-').reverse().join('/');

            // Evidence
            row.insertCell().append(
                button(
                    d.evidence,
                    'evidence',
                    () => showEvidence(d)
                )
            );

            // Status
            row.insertCell().append(
                badge(d.status)
            );

            // Action button
            const action = button(
                '',
                'action-button',
                () => openMenu(action, d)
            );

            action.innerHTML =
                '<i data-lucide="ellipsis"></i>';

            action.setAttribute(
                'aria-label',
                'Actions for ' + d.name
            );

            action.setAttribute(
                'aria-expanded',
                'false'
            );

            row.insertCell().append(action);
        }

        totals();

        renderSchedule();

        window.lucide?.createIcons();
    }

    // =========================
    // ACTION DROPDOWN
    // =========================

    function closeMenu() {
        menu.hidden = true;

        trigger?.setAttribute(
            'aria-expanded',
            'false'
        );

        trigger = null;
        selected = null;
    }

    function openMenu(b, d) {
        // Toggle current menu
        if (trigger === b && !menu.hidden) {
            closeMenu();
            return;
        }

        closeMenu();

        trigger = b;
        selected = d;

        menu.hidden = false;

        b.setAttribute('aria-expanded', 'true');

        const r = b.getBoundingClientRect();

        // Horizontal position
        menu.style.left = Math.max(
            8,

            Math.min(
                r.right - menu.offsetWidth,
                innerWidth - menu.offsetWidth - 8
            )
        ) + 'px';

        // Vertical position
        menu.style.top = Math.max(
            8,

            r.bottom + 6 + menu.offsetHeight >
                innerHeight - 8

                ? r.top - menu.offsetHeight - 6

                : r.bottom + 6
        ) + 'px';
    }

    // =========================
    // ACTION MENU EVENTS
    // =========================

    menu.addEventListener('click', e => {
        const action = e.target.closest(
            '[data-action]'
        )?.dataset.action;

        if (!action || !selected) return;

        const d = selected;

        closeMenu();

        // Edit Liability
        if (action === 'edit') {
            openEditor(d);
        }

        // View Evidence
        if (action === 'evidence') {
            showEvidence(d);
        }

        // Verify Liability
        if (
            action === 'verify' &&
            confirm(
                'Confirm the evidence and monthly payment for ' +
                d.name + '?'
            )
        ) {
            d.status = 'Verified';

            dirty();

            render();
        }

        // Exclude Liability
        if (
            action === 'exclude' &&
            confirm(
                'Exclude ' +
                d.name +
                ' from existing debt payments?'
            )
        ) {
            d.status = 'Excluded';

            dirty();

            render();
        }
    });

    // Close menu when clicking outside
    document.addEventListener('click', e => {
        if (
            !menu.contains(e.target) &&
            !e.target.closest('.action-button')
        ) {
            closeMenu();
        }
    });

    // Close menu when pressing Escape
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !menu.hidden) {
            const b = trigger;

            closeMenu();

            b?.focus();
        }
    });

    // Close menu when scrolling or resizing
    window.addEventListener(
        'scroll',
        closeMenu,
        true
    );

    window.addEventListener(
        'resize',
        closeMenu
    );

    // =========================
    // ADD / EDIT LIABILITY
    // =========================

    function openEditor(d = null) {
        editing = d;

        $('editorTitle').textContent = d
            ? 'Edit Liability'
            : 'Add Liability';

        $('debtName').value = d?.name || '';

        $('debtAmount').value = d?.amount ?? '';

        $('maturity').value = d?.maturity || '';

        $('evidence').value = d?.evidence || '';

        $('reviewStatus').value =
            d?.status || 'Needs Review';

        $('review').showModal();
    }

    // Save liability information
    $('reviewForm').addEventListener('submit', e => {
        e.preventDefault();

        const data = {
            name: $('debtName').value.trim(),

            amount: Number(
                $('debtAmount').value
            ),

            maturity: $('maturity').value,

            evidence: $('evidence').value.trim(),

            status: $('reviewStatus').value
        };

        // Validate information
        if (
            !data.name ||
            !data.evidence ||
            !data.maturity ||
            !validAmount(data.amount)
        ) {
            alert(
                'Please enter valid liability information.'
            );

            return;
        }

        // Confirm verification
        if (
            data.status === 'Verified' &&
            !confirm(
                'Confirm that you have checked the liability evidence?'
            )
        ) {
            return;
        }

        // Update existing liability
        if (editing) {
            Object.assign(editing, data);
        } else {
            // Add new liability
            current().debts.push(data);
        }

        $('review').close();

        dirty();

        render();
    });

    // =========================
    // VIEW EVIDENCE
    // =========================

    function showEvidence(d) {
        $('detailsTitle').textContent =
            'Evidence Details';

        $('detailsText').textContent =
            `${d.evidence}\n` +
            `${d.name} · ${money(d.amount)}\n` +
            'Demo only: original file is not available on this page.';

        $('duplicateList').replaceChildren();

        $('details').showModal();
    }

    // =========================
    // REVIEW DUPLICATES
    // =========================

    $('duplicates').addEventListener('click', () => {
        const pairs = duplicates();

        $('detailsTitle').textContent =
            'Review Duplicates';

        $('duplicateList').replaceChildren();

        $('detailsText').textContent = pairs.length
            ? 'Possible matches by liability name or evidence filename. Check the evidence before excluding a debt.'

            : 'No matching names or evidence filenames found. Manual verification is still required.';

        for (const [a, b] of pairs) {
            const p = document.createElement('p');

            p.textContent =
                `${a.name} (${money(a.amount)}) / ` +
                `${b.name} (${money(b.amount)})`;

            $('duplicateList').append(p);

            for (const d of [a, b]) {
                $('duplicateList').append(
                    button(
                        'Review ' + d.name,
                        '',
                        () => {
                            $('details').close();

                            openEditor(d);
                        }
                    )
                );
            }
        }

        $('details').showModal();
    });

    // =========================
    // SAVE DRAFT
    // =========================

    function save() {
        try {
            localStorage.setItem(
                key,
                JSON.stringify(records)
            );

            $('notice').textContent =
                'Draft saved on this browser.';

            return true;

        } catch {
            $('notice').textContent =
                'Unable to save draft. Check browser storage settings.';

            return false;
        }
    }

    // =========================
    // EVENT LISTENERS
    // =========================

    // Change customer case
    $('caseSelect').addEventListener('change', () => {
        $('notice').textContent = '';

        render();
    });

    // Add liability
    $('add').addEventListener('click', () => {
        openEditor();
    });

    // Cancel editor
    $('cancel').addEventListener('click', () => {
        $('review').close();
    });

    // Close evidence / duplicates dialog
    $('closeDetails').addEventListener('click', () => {
        $('details').close();
    });

    // Save draft
    $('save').addEventListener('click', save);

    // Continue to Affordability Analysis
    $('continue').addEventListener('click', () => {
        const pending = current().debts.some(
            d => d.status === 'Needs Review'
        );

        if (
            (pending || duplicates().length) &&
            !confirm(
                'Some liabilities still need review. Continue with provisional values?'
            )
        ) {
            return;
        }

        if (save()) {
            location.href =
                './affordability-analysis.html?caseId=' +
                encodeURIComponent(
                    $('caseSelect').value
                );
        }
    });

    // =========================
    // INITIAL RENDER
    // =========================

    render();

})();