
// ================= IMPORT =================

import {
    requireRole
} from "../services/auth-guard.js";

import {
    apiRequest
} from "../services/api.js";

// ================= DEMO DATA =================

// Only three sample records.
// Replace with backend audit API later.

const auditLogs = [
    {
        id: "LOG-003",
        timestamp: "2026-12-11T10:30:00+07:00",
        user: "MK001",
        role: "Maker",
        activity: "Case submitted",
        category: "Case Management",
        target: "CASE-027",
        status: "Success",
        description:
            "Maker submitted the case for Checker review."
    },
    {
        id: "LOG-002",
        timestamp: "2026-12-10T09:45:00+07:00",
        user: "CK001",
        role: "Checker",
        activity: "Review completed",
        category: "Review",
        target: "CASE-025",
        status: "Success",
        description:
            "Checker completed the analysis review."
    },
    {
        id: "LOG-001",
        timestamp: "2026-12-10T08:15:00+07:00",
        user: "MK003",
        role: "Maker",
        activity: "Login failed",
        category: "Authentication",
        target: "Authentication Service",
        status: "Failed",
        description:
            "A login attempt was unsuccessful."
    }
];

// ================= STATE =================

let currentPage = 1;

const pageSize = 5;

const $ = id => document.getElementById(id);

// ================= CURRENT ADMIN =================

async function loadCurrentUser() {

    try {

        const user = await apiRequest("/auth/me");

        $("adminName").textContent =
            user?.fullName ||
            user?.employeeId ||
            "Admin";

    } catch (error) {

        console.error(
            "Cannot load admin profile:",
            error
        );
    }
}

// ================= STATISTICS =================

function renderStatistics() {

    const total = auditLogs.length;

    const successful = auditLogs.filter(

        item => item.status === "Success"

    ).length;

    const failed = auditLogs.filter(

        item => item.status === "Failed"

    ).length;

    $("totalActivities").textContent =
        String(total).padStart(2, "0");

    $("successfulActivities").textContent =
        String(successful).padStart(2, "0");

    $("failedActivities").textContent =
        String(failed).padStart(2, "0");
}

// ================= FORMAT DATE =================

function formatDateTime(value) {

    if (!value) {

        return "Unavailable";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {

        return "Unavailable";
    }

    return new Intl.DateTimeFormat("en-GB", {

        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Asia/Ho_Chi_Minh"

    }).format(date);
}

// ================= DATE KEY =================

// Convert timestamp to YYYY-MM-DD in Vietnam timezone.

function getDateKey(value) {

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {

        return "";
    }

    const parts = new Intl.DateTimeFormat("en-CA", {

        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: "Asia/Ho_Chi_Minh"

    }).formatToParts(date);

    const result = Object.fromEntries(

        parts.map(part => [part.type, part.value])

    );

    return `${result.year}-${result.month}-${result.day}`;
}

// ================= NORMALIZE TEXT =================

function normalizeText(value) {

    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

// ================= FILTER VALIDATION =================

function validateDateRange() {

    const from = $("fromDate").value;

    const to = $("toDate").value;

    const invalid =
        Boolean(from && to && from > to);

    $("filterMessage").hidden = !invalid;

    $("filterMessage").textContent = invalid
        ? "From date must not be later than To date."
        : "";

    return !invalid;
}

// ================= SEARCH & FILTER =================

function getFilteredLogs() {

    if (!validateDateRange()) {

        return [];
    }

    const keyword =
        normalizeText($("searchInput").value);

    const role =
        $("roleFilter").value;

    const category =
        $("categoryFilter").value;

    const status =
        $("statusFilter").value;

    const from =
        $("fromDate").value;

    const to =
        $("toDate").value;

    return auditLogs.filter(item => {

        const searchableText = normalizeText(

            `${item.id}
             ${item.user}
             ${item.role}
             ${item.activity}
             ${item.category}
             ${item.target}
             ${item.description}`

        );

        const dateKey =
            getDateKey(item.timestamp);

        const matchesSearch =
            searchableText.includes(keyword);

        const matchesRole =
            role === "All" ||
            item.role === role;

        const matchesCategory =
            category === "All" ||
            item.category === category;

        const matchesStatus =
            status === "All" ||
            item.status === status;

        const matchesDate =
            (!from || (dateKey && dateKey >= from)) &&
            (!to || (dateKey && dateKey <= to));

        return matchesSearch &&
               matchesRole &&
               matchesCategory &&
               matchesStatus &&
               matchesDate;

    }).sort((a, b) =>

        Date.parse(b.timestamp) -
        Date.parse(a.timestamp)

    );
}

// ================= STATUS BADGE =================

function createStatusBadge(status) {

    const classes = {

        Success: "ra-status-success",

        Failed: "ra-status-failed"
    };

    const badge =
        document.createElement("span");

    badge.className =
        `ra-badge ${classes[status] || "ra-status-unknown"}`;

    badge.textContent =
        status || "Unknown";

    return badge;
}

// ================= ROLE BADGE =================

function createRoleBadge(role) {

    const classes = {

        Maker: "ra-role-maker",

        Checker: "ra-role-checker",

        Admin: "ra-role-admin"
    };

    const badge =
        document.createElement("span");

    badge.className =
        `ra-role ${classes[role] || "ra-role-unknown"}`;

    badge.textContent =
        role || "Unknown";

    return badge;
}

// ================= RENDER TABLE =================

function renderLogs() {

    const body =
        $("auditTableBody");

    const filtered =
        getFilteredLogs();

    const totalPages = Math.max(

        1,

        Math.ceil(filtered.length / pageSize)

    );

    currentPage =
        Math.min(currentPage, totalPages);

    const start =
        (currentPage - 1) * pageSize;

    const visible = filtered.slice(

        start,

        start + pageSize

    );

    body.replaceChildren();

    if (visible.length === 0) {

        const row = body.insertRow();

        const cell = row.insertCell();

        cell.colSpan = 8;

        cell.className = "ra-empty";

        cell.textContent =
            "No audit records found.";

    } else {

        visible.forEach(item => {

            const row =
                body.insertRow();

            // Log ID

            const idCell =
                row.insertCell();

            idCell.className = "ra-log-id";

            idCell.textContent = item.id;

            // Timestamp

            row.insertCell().textContent =
                formatDateTime(item.timestamp);

            // User

            row.insertCell().textContent =
                item.user;

            // Role

            row.insertCell().append(

                createRoleBadge(item.role)

            );

            // Activity

            row.insertCell().textContent =
                item.activity;

            // Category

            row.insertCell().textContent =
                item.category;

            // Status

            row.insertCell().append(

                createStatusBadge(item.status)

            );

            // Action

            const button =
                document.createElement("button");

            button.type = "button";

            button.className = "ra-view-btn";

            button.setAttribute(
                "aria-label",
                `View details for ${item.id}`
            );

            const icon =
                document.createElement("i");

            icon.dataset.lucide = "eye";

            button.append(icon, "View");

            button.addEventListener(

                "click",

                () => showAuditDetails(item)

            );

            row.insertCell().append(button);
        });
    }

    // Result count

    const first =
        filtered.length === 0
            ? 0
            : start + 1;

    const last =
        Math.min(start + pageSize, filtered.length);

    $("resultCount").textContent =
        `Showing ${first}-${last} of ${filtered.length} activities`;

    // Pagination

    $("pageNumber").textContent =
        `${currentPage} / ${totalPages}`;

    $("prevPage").disabled =
        currentPage === 1;

    $("nextPage").disabled =
        currentPage >= totalPages;

    // Disable export when no records match.

    $("exportCsv").disabled =
        filtered.length === 0;

    window.lucide?.createIcons();
}

// ================= AUDIT DETAILS =================

function showAuditDetails(item) {

    $("dialogLogId").textContent =
        item.id;

    $("dialogStatus").replaceChildren(

        document.createTextNode("Status:"),

        createStatusBadge(item.status)

    );

    const details = [

        ["Log ID", item.id],

        ["Timestamp", formatDateTime(item.timestamp)],

        ["User", item.user],

        ["Role", item.role],

        ["Activity", item.activity],

        ["Category", item.category],

        ["Target", item.target],

        ["Access", "Read Only"]
    ];

    const container =
        $("dialogDetails");

    container.replaceChildren();

    details.forEach(([label, value]) => {

        const detail =
            document.createElement("div");

        detail.className =
            "ra-detail-item";

        const labelElement =
            document.createElement("span");

        labelElement.textContent =
            label;

        const valueElement =
            document.createElement("strong");

        valueElement.textContent =
            value ?? "Unavailable";

        detail.append(

            labelElement,

            valueElement

        );

        container.append(detail);
    });

    $("dialogDescription").textContent =
        item.description || "No description available.";

    $("auditDialog").showModal();

    window.lucide?.createIcons();
}

// ================= CSV CELL ESCAPING =================

function escapeCsv(value) {

    let text = String(value ?? "");

    // Reduce spreadsheet formula injection risk.

    if (/^[\s]*[=+\-@]/.test(text) ||
        /^[\t\r\n]/.test(text)) {

        text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
}

// ================= EXPORT CSV =================

function exportCsv() {

    const filtered =
        getFilteredLogs();

    if (filtered.length === 0) {

        return;
    }

    const headers = [

        "Log ID",

        "Timestamp (ISO 8601)",

        "User",

        "Role",

        "Activity",

        "Category",

        "Target",

        "Status",

        "Description",

        "Data Source"
    ];

    const rows = filtered.map(item => [

        item.id,

        item.timestamp,

        item.user,

        item.role,

        item.activity,

        item.category,

        item.target,

        item.status,

        item.description,

        "Demo"
    ]);

    const csv = [

        headers,

        ...rows

    ].map(row =>

        row.map(escapeCsv).join(",")

    ).join("\r\n");

    const blob = new Blob(

        ["\uFEFF", csv],

        {
            type: "text/csv;charset=utf-8;"
        }
    );

    const url =
        URL.createObjectURL(blob);

    const link =
        document.createElement("a");

    const date =
        getDateKey(new Date());

    link.href = url;

    link.download =
        `finsight-audit-demo-${date}.csv`;

    document.body.append(link);

    link.click();

    link.remove();

    setTimeout(() => {

        URL.revokeObjectURL(url);

    }, 1000);
}

// ================= RESET FILTERS =================

function resetFilters() {

    $("searchInput").value = "";

    $("roleFilter").value = "All";

    $("categoryFilter").value = "All";

    $("statusFilter").value = "All";

    $("fromDate").value = "";

    $("toDate").value = "";

    currentPage = 1;

    renderLogs();
}

// ================= EVENTS =================

function bindEvents() {

    $("searchInput").addEventListener(

        "input",

        () => {

            currentPage = 1;

            renderLogs();
        }
    );

    [
        "roleFilter",
        "categoryFilter",
        "statusFilter",
        "fromDate",
        "toDate"

    ].forEach(id => {

        $(id).addEventListener(

            "change",

            () => {

                currentPage = 1;

                renderLogs();
            }
        );
    });

    // Reset

    $("resetFilter").addEventListener(

        "click",

        resetFilters

    );

    // Previous page

    $("prevPage").addEventListener(

        "click",

        () => {

            if (currentPage > 1) {

                currentPage--;

                renderLogs();
            }
        }
    );

    // Next page

    $("nextPage").addEventListener(

        "click",

        () => {

            const totalPages = Math.ceil(

                getFilteredLogs().length / pageSize

            );

            if (currentPage < totalPages) {

                currentPage++;

                renderLogs();
            }
        }
    );

    // Export

    $("exportCsv").addEventListener(

        "click",

        exportCsv

    );

    // Close dialog

    $("closeDialog").addEventListener(

        "click",

        () => $("auditDialog").close()

    );

    $("doneDialog").addEventListener(

        "click",

        () => $("auditDialog").close()

    );
}

// ================= INITIALIZE =================

async function initializePage() {

    // Admin authorization

    const authorized =
        await requireRole("admin");

    if (!authorized) {

        return;
    }

    $("auditWorkspace").hidden = false;

    renderStatistics();

    renderLogs();

    bindEvents();

    window.lucide?.createIcons();

    await loadCurrentUser();

    console.log(

        "Admin Reports & Audit loaded successfully (Demo mode)"

    );
}

document.addEventListener(

    "DOMContentLoaded",

    initializePage

);
