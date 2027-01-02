// KAN-405: local presentation only. Never changes records, totals or permissions.
const tables = {
    payrollRows: {label:"Payroll", columns:[0,1,2,3], filter:0, filterLabel:"Pay period"},
    bankCreditsRows: {label:"Bank credits", columns:[0,1,2,3], filter:2, filterLabel:"Category"},
    debts: {label:"Debt register", columns:[0,1,2,3,4,5,6], filter:6, filterLabel:"Status"},
    schedule: {label:"Repayment schedule", filter:6, filterLabel:"Status"},
    reconciliationBody: {label:"Monthly reconciliation", filter:0, filterLabel:"Month"},
    payrollBody: {label:"Payroll"},
    bankCreditsBody: {label:"Bank credits"},
    matchingBody: {label:"Matched records", filter:6, filterLabel:"Match status"},
    unmatchedPayrollBody: {label:"Unmatched payroll"},
    unmatchedCreditsBody: {label:"Unmatched bank credits"},
    liabilitiesBody: {label:"Debt register", filter:6, filterLabel:"Status"},
    repaymentBody: {label:"Repayment schedule", filter:6, filterLabel:"Status"}
};
function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
}
const normalized = value => String(value || "").normalize("NFC").trim().toLocaleLowerCase();
export function mountTableTools(body, config) {
    if (!body || body.dataset.kan405Tools) return;
    const table = body.closest("table");
    if (!table) return;
    body.dataset.kan405Tools = "true";
    const wrapper = table.parentElement;
    const toolbar = element("div", "kan405-tools");
    const search = element("input");
    search.type = "search";
    search.placeholder = "Search records";
    search.setAttribute("aria-label", "Search " + config.label);
    const filter = config.filter == null ? null : element("select");
    if (filter) filter.setAttribute("aria-label", config.label + ": " + config.filterLabel);
    const reset = element("button", "kan405-reset", "Clear");
    reset.type = "button";
    const count = element("span", "kan405-count");
    count.setAttribute("role", "status");
    toolbar.append(search);
    if (filter) toolbar.append(filter);
    toolbar.append(reset, count);
    wrapper.before(toolbar);
    wrapper.classList.add("kan405-table");
    const records = () => Array.from(body.rows).filter(row => row.cells.length > 1 && !Array.from(row.cells).some(cell => cell.colSpan > 1));
    const valueAt = row => row.cells[config.filter]?.textContent.trim() || "—";
    function refresh() {
        const rows = records();
        if (filter) {
            const previous = filter.value;
            const values = [...new Set(rows.map(valueAt))].sort((a,b)=>a.localeCompare(b));
            filter.replaceChildren(new Option("All " + config.filterLabel.toLowerCase(), ""));
            values.forEach(value => filter.add(new Option(value, value)));
            filter.value = values.includes(previous) ? previous : "";
        }
        const query = normalized(search.value);
        let visible = 0;
        rows.forEach(row => {
            const cells = config.columns ? config.columns.map(i => row.cells[i]) : Array.from(row.cells);
            const searchable = normalized(cells.map(cell => cell?.textContent || "").join(" "));
            const match = searchable.includes(query) && (!filter?.value || valueAt(row) === filter.value);
            row.hidden = !match;
            if (match) visible++;
        });
        count.textContent = rows.length ? visible + " of " + rows.length + " records" + (visible ? "" : " · No matching records") : "No records to filter";
        search.disabled = !rows.length;
        if (filter) filter.disabled = !rows.length;
        reset.disabled = !search.value && !filter?.value;
    }
    function clear() { search.value = ""; if (filter) filter.value = ""; refresh(); }
    search.addEventListener("input", refresh);
    filter?.addEventListener("change", refresh);
    reset.addEventListener("click", clear);
    document.getElementById("caseSelect")?.addEventListener("change", clear);
    new MutationObserver(refresh).observe(body, {childList:true, subtree:true, characterData:true});
    refresh();
}
for (const [id, config] of Object.entries(tables)) {
    mountTableTools(document.getElementById(id), config);
}
