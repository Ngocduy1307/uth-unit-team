
(() => {

    const $ = id => document.getElementById(id);

    // =========================
    // MOCK DATA
    // =========================

    const cases = [
        {
            id: "CASE-003",
            name: "Le Van C",
            base: 25000000,
            history: [22, 23, 24, 24, null, 25]
        },
        {
            id: "CASE-005",
            name: "Nguyen Van A",
            base: 22000000,
            history: [20, 21, 21, 22, 22, 22]
        },
        {
            id: "CASE-004",
            name: "Tran Thi B",
            base: 15000000,
            history: [14, 14, null, 15, 15, 15]
        },
        {
            id: "CASE-002",
            name: "Pham Minh D",
            base: 18000000,
            history: [16, 17, 17, 18, 18, 18]
        }
    ].map(c => ({
        ...c,
        sources: [
            {
                source: "Basic Salary",
                amount: c.base,
                evidence: "Salary_01.pdf",
                status: "Verified",
                note: ""
            },
            {
                source: "Variable Pay",
                amount: 3000000,
                evidence: "Salary_01.pdf",
                status: "Needs Review",
                note: "Confirm whether variable pay is recurring."
            },
            {
                source: "Reimbursement",
                amount: 2000000,
                evidence: "Statement.pdf",
                status: "Excluded",
                note: ""
            }
        ]
    }));

    const months = [
        "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"
    ];

    const fullMonths = [
        "June", "July", "August",
        "September", "October", "November"
    ];

    const money = n =>
        n.toLocaleString("en-US") + " VND";

    let editing = null;
    let selectedIncome = null;
    let activeActionButton = null;

    const actionMenu = $("incomeActionMenu");

    // =========================
    // CASE SELECT
    // =========================

    cases.forEach(c => {
        $("caseSelect").add(
            new Option(`${c.id} – ${c.name}`, c.id)
        );
    });

    const requested = new URLSearchParams(
        location.search
    ).get("caseId");

    if (cases.some(c => c.id === requested)) {
        $("caseSelect").value = requested;
    }

    const current = () =>
        cases.find(c => c.id === $("caseSelect").value);

    // =========================
    // HELPERS
    // =========================

    function button(text, cls, fn) {
        const b = document.createElement("button");

        b.type = "button";
        b.textContent = text;
        b.className = cls;
        b.addEventListener("click", fn);

        return b;
    }

    function badge(status) {
        const span = document.createElement("span");

        span.className =
            "badge " +
            status.toLowerCase().replaceAll(" ", "-");

        span.textContent = status;

        return span;
    }

    function getEligibleIncome(c) {
        return c.sources
            .filter(s => s.status === "Verified")
            .reduce((sum, s) => sum + s.amount, 0);
    }

    function canContinue(c) {
        return (
            c.history.every(v => v !== null) &&
            c.sources.every(s => s.status !== "Needs Review") &&
            getEligibleIncome(c) > 0
        );
    }

    // =========================
    // RENDER PAGE
    // =========================

    function render() {

        closeActionMenu();

        const c = current();

        const eligibleIncome = getEligibleIncome(c);

        $("eligible").textContent = money(eligibleIncome);

        // Update latest verified month
        if (c.history[5] !== null) {
            c.history[5] = eligibleIncome / 1000000;
        }

        const verifiedMonths = c.history.filter(
            v => v !== null
        ).length;

        $("months").textContent = verifiedMonths + "/6";

        const missing = fullMonths.filter(
            (m, i) => c.history[i] === null
        );

        $("missing").textContent = missing.length
            ? missing.join(", ") + " statement missing"
            : "All months verified";

        // Income sources
        $("sources").replaceChildren();

        for (const s of c.sources) {

            const row = $("sources").insertRow();

            row.insertCell().textContent = s.source;

            row.insertCell().textContent = money(s.amount);

            row.insertCell().append(
                button(
                    s.evidence,
                    "evidence",
                    () => showEvidence(s)
                )
            );

            row.insertCell().append(
                badge(s.status)
            );

            const action = document.createElement("button");

            action.type = "button";
            action.className = "action-button";

            action.innerHTML = `
                <i data-lucide="ellipsis"></i>
            `;

            action.setAttribute(
                "aria-label",
                "Actions for " + s.source
            );

            action.setAttribute("aria-expanded", "false");

            action.addEventListener("click", event => {
                event.stopPropagation();

                openActionMenu(action, s);
            });

            row.insertCell().append(action);
        }

        // Warning
        const warnings = [];

        if (missing.length) {
            warnings.push(
                missing.join(", ") + " statement missing."
            );
        }

        const pending = c.sources.filter(
            s => s.status === "Needs Review"
        );

        if (pending.length) {
            warnings.push(
                pending.map(s => s.source).join(", ") +
                " needs verification."
            );
        }

        $("warning").hidden = warnings.length === 0;

        $("warningText").textContent = warnings.length
            ? warnings.join(" ") +
              " Please provide the required evidence."
            : "";

        // Chart and ledger
        drawChart(c.history);
        renderLedger(c.history);

        // Continue button
        $("continueBtn").disabled = !canContinue(c);

        window.lucide?.createIcons();
    }
    // =========================
    // INCOME ACTION MENU
    // =========================

    function openActionMenu(trigger, income) {

        // Close menu when clicking the same button
        if (
            activeActionButton === trigger &&
            !actionMenu.hidden
        ) {
            closeActionMenu();
            return;
        }

        closeActionMenu();

        selectedIncome = income;
        activeActionButton = trigger;

        actionMenu.hidden = false;

        trigger.setAttribute("aria-expanded", "true");

        // Calculate menu position
        const rect = trigger.getBoundingClientRect();

        const menuWidth = actionMenu.offsetWidth;
        const menuHeight = actionMenu.offsetHeight;

        let left = rect.right - menuWidth;
        let top = rect.bottom + 6;

        // Prevent menu from overflowing horizontally
        left = Math.max(
            8,
            Math.min(left, window.innerWidth - menuWidth - 8)
        );

        // Open upward if there is not enough space below
        if (top + menuHeight > window.innerHeight - 8) {
            top = rect.top - menuHeight - 6;
        }

        actionMenu.style.left = `${left}px`;
        actionMenu.style.top = `${Math.max(8, top)}px`;
    }

    function closeActionMenu() {

        actionMenu.hidden = true;

        if (activeActionButton) {
            activeActionButton.setAttribute(
                "aria-expanded",
                "false"
            );
        }

        selectedIncome = null;
        activeActionButton = null;
    }
    // =========================
    // HANDLE INCOME ACTIONS
    // =========================

    actionMenu.addEventListener("click", event => {

        const item = event.target.closest("[data-action]");

        if (!item || !selectedIncome) return;

        const income = selectedIncome;
        const action = item.dataset.action;

        closeActionMenu();

        switch (action) {

            // Edit Income
            case "edit":

                openEditor(income);

                break;

            // View Evidence
            case "evidence":

                showEvidence(income);

                break;

            // Verify Income
            case "verify":

                if (income.status === "Verified") return;

                if (!confirm(
                    `Have you verified the evidence for "${income.source}"?`
                )) return;

                income.status = "Verified";
                income.note = "";

                $("saveNotice").textContent = "Unsaved changes";

                render();

                break;

            // Exclude Income
            case "exclude":

                if (income.status === "Excluded") return;

                if (!confirm(
                    `Exclude "${income.source}" from eligible income?`
                )) return;

                income.status = "Excluded";
                income.note = "Excluded by Maker";

                $("saveNotice").textContent = "Unsaved changes";

                render();

                break;
        }
    });

    // =========================
    // ADD / EDIT INCOME
    // =========================

    function openEditor(s = null) {

        editing = s;

        $("editorTitle").textContent = s
            ? "Edit Income Source"
            : "Add Income";

        $("source").value = s?.source || "";
        $("amount").value = s?.amount ?? "";
        $("evidence").value = s?.evidence || "";
        $("status").value = s?.status || "Needs Review";
        $("note").value = s?.note || "";

        $("editor").showModal();
    }

    $("incomeForm").addEventListener("submit", e => {

        e.preventDefault();

        const source = $("source").value.trim();
        const evidence = $("evidence").value.trim();
        const amount = Number($("amount").value);

        if (
            !source ||
            !evidence ||
            !Number.isSafeInteger(amount) ||
            amount < 0
        ) {
            alert("Please enter valid income information.");
            return;
        }

        const data = {
            source,
            amount,
            evidence,
            status: $("status").value,
            note: $("note").value.trim()
        };

        if (editing) {
            Object.assign(editing, data);
        } else {
            current().sources.push(data);
        }

        $("editor").close();

        $("saveNotice").textContent = "Unsaved changes";

        render();
    });

    // =========================
    // EVIDENCE DETAILS
    // =========================

    function showEvidence(s) {

        $("evidenceName").textContent = s.evidence;

        $("evidenceInfo").textContent =
            `${s.source} · ${money(s.amount)} · ${current().name}`;

        $("reviewLink").href =
            "./document-review.html?caseId=" +
            encodeURIComponent(current().id);

        $("evidenceDialog").showModal();
    }

    // =========================
    // MONTHLY INCOME CHART
    // =========================

    function drawChart(values) {

        const max = Math.max(
            30,
            Math.ceil(
                Math.max(...values.filter(v => v !== null)) / 5
            ) * 5
        );

        const step = max / 6;

        const x = i => 130 + i * 150;
        const y = v => 160 - (v / max) * 130;

        let svg = `
            <svg viewBox="0 0 960 190"
                xmlns="http://www.w3.org/2000/svg"
                role="img"
                aria-label="Monthly eligible income in million VND">
        `;

        // Grid lines
        for (let i = 0; i <= 6; i++) {

            const v = i * step;

            svg += `
                <line
                    x1="60" y1="${y(v)}"
                    x2="940" y2="${y(v)}"
                    stroke="#dce1ea"
                />

                <text
                    x="50" y="${y(v) + 4}"
                    text-anchor="end"
                    font-size="12"
                    fill="#475569">
                    ${Number(v.toFixed(1))}M
                </text>
            `;
        }

        // Axes
        svg += `
            <path
                d="M60 30V160H940"
                fill="none"
                stroke="#94a3b8"
            />

            <text
                x="15" y="95"
                transform="rotate(-90 15 95)"
                text-anchor="middle"
                font-size="12">
                Million VND
            </text>
        `;

        // Data points
        values.forEach((v, i) => {

            svg += `
                <text
                    x="${x(i)}"
                    y="181"
                    text-anchor="middle"
                    font-size="13">
                    ${months[i]}
                </text>
            `;

            if (v === null) {

                svg += `
                    <rect
                        x="${x(i) - 32}"
                        y="127"
                        width="64"
                        height="22"
                        rx="11"
                        fill="#e5e7eb"
                    />

                    <text
                        x="${x(i)}"
                        y="142"
                        text-anchor="middle"
                        font-size="12"
                        fill="#64748b">
                        Missing
                    </text>
                `;

                return;
            }

            svg += `
                <circle
                    cx="${x(i)}"
                    cy="${y(v)}"
                    r="6"
                    fill="#159bdb"
                />

                <text
                    x="${x(i)}"
                    y="${y(v) - 13}"
                    text-anchor="middle"
                    font-size="13"
                    font-weight="600">
                    ${Number(v.toFixed(2))}M
                </text>
            `;
        });

        $("chart").innerHTML = svg + "</svg>";
    }

    // =========================
    // SIX-MONTH INCOME LEDGER
    // =========================

    function renderLedger(values) {

        const ledger = $("ledger");

        ledger.replaceChildren();

        const incomeRow = ledger.insertRow();
        const statusRow = ledger.insertRow();

        incomeRow.insertCell().textContent =
            "Eligible Income";

        statusRow.insertCell().textContent =
            "Verification Status";

        values.forEach(value => {

            incomeRow.insertCell().textContent =
                value === null
                    ? "Unknown"
                    : money(Math.round(value * 1000000));

            statusRow.insertCell().append(
                badge(
                    value === null
                        ? "Missing"
                        : "Verified"
                )
            );
        });
    }

    // =========================
    // SAVE CHANGES
    // =========================

    $("saveChanges").addEventListener("click", () => {

        // TODO: Connect Save Income Analysis API

        $("saveNotice").textContent =
            "Changes kept in demo mode until page refresh.";
    });

    // =========================
    // CONTINUE
    // =========================

    $("continueBtn").addEventListener("click", () => {

        const c = current();

        if (!canContinue(c)) return;

        const confirmed = confirm(
            "Continue to Expenses & Liabilities? " +
            "Demo changes will not be saved to the server."
        );

        if (!confirmed) return;

        window.location.href =
            "./expenses-liabilities.html?caseId=" +
            encodeURIComponent(c.id);
    });

    // =========================
    // EVENT LISTENERS
    // =========================

    $("caseSelect").addEventListener("change", () => {
        $("saveNotice").textContent = "";
        render();
    });

    $("add").addEventListener("click", () => {
        openEditor();
    });

    $("cancel").addEventListener("click", () => {
        $("editor").close();
    });

    $("closeEvidence").addEventListener("click", () => {
        $("evidenceDialog").close();
    });
    // Close menu when clicking outside
    document.addEventListener("click", event => {

        if (
            !actionMenu.contains(event.target) &&
            !event.target.closest(".action-button")
        ) {
            closeActionMenu();
        }

    });

    // Close menu when pressing Escape
    document.addEventListener("keydown", event => {

        if (event.key === "Escape" && !actionMenu.hidden) {

            const trigger = activeActionButton;

            closeActionMenu();

            trigger?.focus();
        }

    });

    // Close menu when scrolling
    window.addEventListener(
        "scroll",
        closeActionMenu,
        true
    );
    // Close menu when resizing
    window.addEventListener(
        "resize",
        closeActionMenu
    );

    // =========================
    // INITIAL RENDER
    // =========================

    render();

})();
