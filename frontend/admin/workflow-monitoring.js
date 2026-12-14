
// ================= IMPORT =================

import {
    requireRole
} from "../services/auth-guard.js";

import {
    apiRequest
} from "../services/api.js";

// ================= DEMO PROCESS INSTANCES =================

const instances = [
    {
        id: "PI-10027",
        caseId: "CASE-027",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Checker Review",
        assignee: "CK001",
        startedAt: "2026-12-09T08:30:00+07:00",
        updatedAt: "2026-12-11T10:30:00+07:00",
        status: "Waiting"
    },
    {
        id: "PI-10026",
        caseId: "CASE-026",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Checker Review",
        assignee: "CK002",
        startedAt: "2026-12-08T09:00:00+07:00",
        updatedAt: "2026-12-10T14:15:00+07:00",
        status: "Active"
    },
    {
        id: "PI-10025",
        caseId: "CASE-025",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "End Process",
        assignee: null,
        startedAt: "2026-12-07T08:45:00+07:00",
        updatedAt: "2026-12-10T09:45:00+07:00",
        status: "Completed"
    },
    {
        id: "PI-10024",
        caseId: "CASE-024",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Maker Correction",
        assignee: "MK003",
        startedAt: "2026-12-06T10:00:00+07:00",
        updatedAt: "2026-12-09T15:20:00+07:00",
        status: "Waiting"
    },
    {
        id: "PI-10023",
        caseId: "CASE-023",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Financial Analysis",
        assignee: null,
        startedAt: "2026-12-06T08:15:00+07:00",
        updatedAt: "2026-12-08T11:20:00+07:00",
        status: "Incident"
    },
    {
        id: "PI-10022",
        caseId: "CASE-022",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Checker Review",
        assignee: "CK002",
        startedAt: "2026-12-05T09:30:00+07:00",
        updatedAt: "2026-12-07T13:00:00+07:00",
        status: "Waiting"
    },
    {
        id: "PI-10021",
        caseId: "CASE-021",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "End Process",
        assignee: null,
        startedAt: "2026-12-04T08:00:00+07:00",
        updatedAt: "2026-12-06T16:30:00+07:00",
        status: "Completed"
    },
    {
        id: "PI-10020",
        caseId: "CASE-020",
        process: "Income & Affordability Analysis",
        version: "V1",
        task: "Maker Preparation",
        assignee: "MK005",
        startedAt: "2026-12-04T10:30:00+07:00",
        updatedAt: "2026-12-05T14:00:00+07:00",
        status: "Waiting"
    }
];

// ================= DEMO INCIDENTS =================

const incidents = [
    {
        id: "INC-001",
        instanceId: "PI-10023",
        caseId: "CASE-023",
        task: "Financial Analysis",
        errorType: "Service Timeout",
        detectedAt: "2026-12-08T11:20:00+07:00",
        resolvedAt: null,
        status: "Open",
        description:
            "The financial analysis service did not respond within the expected time.",
        recommendation:
            "An authorized operator should investigate service availability before considering recovery."
    },
    {
        id: "INC-002",
        instanceId: "PI-10025",
        caseId: "CASE-025",
        task: "Document Processing",
        errorType: "Service Unavailable",
        detectedAt: "2026-12-07T09:10:00+07:00",
        resolvedAt: "2026-12-07T10:15:00+07:00",
        status: "Resolved",
        description:
            "The document processing service was temporarily unavailable.",
        recommendation:
            "The demo incident has been resolved."
    }
];

// ================= DEMO EVENT LOGS =================

const events = [
    {
        timestamp: "2026-12-11T10:30:00+07:00",
        instanceId: "PI-10027",
        caseId: "CASE-027",
        type: "Task Waiting",
        source: "Workflow Engine",
        description: "Waiting for Checker review."
    },
    {
        timestamp: "2026-12-10T14:15:00+07:00",
        instanceId: "PI-10026",
        caseId: "CASE-026",
        type: "Task Completed",
        source: "MK003",
        description: "Maker preparation completed."
    },
    {
        timestamp: "2026-12-10T09:45:00+07:00",
        instanceId: "PI-10025",
        caseId: "CASE-025",
        type: "Process Completed",
        source: "Workflow Engine",
        description: "Analysis review process completed."
    },
    {
        timestamp: "2026-12-09T15:20:00+07:00",
        instanceId: "PI-10024",
        caseId: "CASE-024",
        type: "Task Waiting",
        source: "CK002",
        description: "Case returned to Maker for correction."
    },
    {
        timestamp: "2026-12-09T08:30:00+07:00",
        instanceId: "PI-10027",
        caseId: "CASE-027",
        type: "Process Started",
        source: "Workflow Engine",
        description: "Analysis process instance started."
    },
    {
        timestamp: "2026-12-08T11:20:00+07:00",
        instanceId: "PI-10023",
        caseId: "CASE-023",
        type: "Incident Created",
        source: "Workflow Engine",
        description: "Financial analysis service timeout."
    },
    {
        timestamp: "2026-12-07T13:00:00+07:00",
        instanceId: "PI-10022",
        caseId: "CASE-022",
        type: "Task Waiting",
        source: "Workflow Engine",
        description: "Waiting for Checker review."
    },
    {
        timestamp: "2026-12-07T10:15:00+07:00",
        instanceId: "PI-10025",
        caseId: "CASE-025",
        type: "Incident Resolved",
        source: "Authorized Operator",
        description: "Document processing service restored."
    },
    {
        timestamp: "2026-12-07T09:10:00+07:00",
        instanceId: "PI-10025",
        caseId: "CASE-025",
        type: "Incident Created",
        source: "Workflow Engine",
        description: "Document processing service unavailable."
    },
    {
        timestamp: "2026-12-06T16:30:00+07:00",
        instanceId: "PI-10021",
        caseId: "CASE-021",
        type: "Process Completed",
        source: "Workflow Engine",
        description: "Analysis review process completed."
    }
];

// ================= STATUS CONFIGURATION =================

const STATUS_CLASSES = {
    Active: "wm-status-active",
    Waiting: "wm-status-waiting",
    Completed: "wm-status-completed",
    Incident: "wm-status-incident",
    Open: "wm-status-open",
    Resolved: "wm-status-resolved"
};

// ================= STATE =================

let currentPage = 1;

const pageSize = 5;

// ================= DOM HELPER =================

const $ = id => document.getElementById(id);

// ================= PANELS =================

const panels = {
    instances: $("instancesPanel"),
    incidents: $("incidentsPanel"),
    events: $("eventsPanel")
};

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

    const statistics = {

        totalInstances: instances.length,

        activeInstances: instances.filter(item =>

            ["Active", "Waiting"].includes(item.status)

        ).length,

        completedInstances: instances.filter(item =>

            item.status === "Completed"

        ).length,

        openIncidents: incidents.filter(item =>

            item.status === "Open"

        ).length
    };

    Object.entries(statistics).forEach(([id, value]) => {

        $(id).textContent =
            String(value).padStart(2, "0");

    });

    $("incidentTabCount").textContent =
        statistics.openIncidents;

    $("activeInstances").parentElement.title =
        "Includes active and waiting instances without an open incident.";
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

// ================= NORMALIZE TEXT =================

function normalizeText(value) {

    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

// ================= CREATE STATUS BADGE =================

function createStatusBadge(status) {

    const badge =
        document.createElement("span");

    badge.className =
        `wm-badge ${STATUS_CLASSES[status] || "wm-status-unknown"}`;

    badge.textContent =
        status || "Unknown";

    return badge;
}

// ================= CREATE VIEW BUTTON =================

function createViewButton(id, callback) {

    const button =
        document.createElement("button");

    button.type = "button";

    button.className = "wm-view-btn";

    button.setAttribute(
        "aria-label",
        `View details for ${id}`
    );

    const icon =
        document.createElement("i");

    icon.dataset.lucide = "eye";

    button.append(icon, "View");

    button.addEventListener(
        "click",
        callback
    );

    return button;
}

// ================= EMPTY STATE =================

function renderEmpty(body, columns, message) {

    const row = body.insertRow();

    const cell = row.insertCell();

    cell.colSpan = columns;

    cell.className = "wm-empty";

    cell.textContent = message;
}

// ================= FILTER PROCESS INSTANCES =================

function getFilteredInstances() {

    const keyword =
        normalizeText($("instanceSearch").value);

    const status =
        $("instanceStatusFilter").value;

    return instances.filter(item => {

        const text = normalizeText(

            `${item.id} ${item.caseId} ${item.task} ${item.assignee ?? ""}`

        );

        return text.includes(keyword) &&
            (
                status === "All" ||
                item.status === status
            );

    }).sort((a, b) =>

        Date.parse(b.updatedAt) -
        Date.parse(a.updatedAt)

    );
}

// ================= RENDER PROCESS INSTANCES =================

function renderInstances() {

    const body =
        $("instanceTableBody");

    const filtered =
        getFilteredInstances();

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

        renderEmpty(

            body,

            6,

            "No process instances found."

        );

    } else {

        visible.forEach(item => {

            const row =
                body.insertRow();

            // Instance ID

            const idCell =
                row.insertCell();

            idCell.className = "wm-id";

            idCell.textContent = item.id;

            // Case ID

            row.insertCell().textContent =
                item.caseId;

            // Current Task

            row.insertCell().textContent =
                item.task;

            // Started At

            row.insertCell().textContent =
                formatDateTime(item.startedAt);

            // Status

            row.insertCell().append(

                createStatusBadge(item.status)

            );

            // Action

            row.insertCell().append(

                createViewButton(

                    item.id,

                    () => showInstanceDetails(item)

                )

            );
        });
    }

    // Result count

    const first =
        filtered.length === 0
            ? 0
            : start + 1;

    const last =
        Math.min(start + pageSize, filtered.length);

    $("instanceResultCount").textContent =
        `Showing ${first}-${last} of ${filtered.length} instances`;

    // Pagination

    $("pageNumber").textContent =
        `${currentPage} / ${totalPages}`;

    $("prevPage").disabled =
        currentPage === 1;

    $("nextPage").disabled =
        currentPage >= totalPages;

    window.lucide?.createIcons();
}

// ================= FILTER INCIDENTS =================

function getFilteredIncidents() {

    const keyword =
        normalizeText($("incidentSearch").value);

    const status =
        $("incidentStatusFilter").value;

    return incidents.filter(item => {

        const text = normalizeText(

            `${item.id} ${item.caseId} ${item.instanceId} ${item.task} ${item.errorType}`

        );

        return text.includes(keyword) &&
            (
                status === "All" ||
                item.status === status
            );

    }).sort((a, b) =>

        Date.parse(b.detectedAt) -
        Date.parse(a.detectedAt)

    );
}

// ================= RENDER INCIDENTS =================

function renderIncidents() {

    const body =
        $("incidentTableBody");

    const filtered =
        getFilteredIncidents();

    body.replaceChildren();

    if (filtered.length === 0) {

        renderEmpty(

            body,

            7,

            "No incidents found."

        );

    } else {

        filtered.forEach(item => {

            const row =
                body.insertRow();

            // Incident ID

            const idCell =
                row.insertCell();

            idCell.className = "wm-id";

            idCell.textContent = item.id;

            // Case ID

            row.insertCell().textContent =
                item.caseId;

            // Failed Task

            row.insertCell().textContent =
                item.task;

            // Error Type

            row.insertCell().textContent =
                item.errorType;

            // Detected At

            row.insertCell().textContent =
                formatDateTime(item.detectedAt);

            // Status

            row.insertCell().append(

                createStatusBadge(item.status)

            );

            // Action

            row.insertCell().append(

                createViewButton(

                    item.id,

                    () => showIncidentDetails(item)

                )

            );
        });
    }

    $("incidentResultCount").textContent =
        `Showing ${filtered.length} incidents`;

    window.lucide?.createIcons();
}

// ================= FILTER EVENT LOGS =================

function getFilteredEvents() {

    const keyword =
        normalizeText($("eventSearch").value);

    const eventType =
        $("eventTypeFilter").value;

    return events.filter(item => {

        const text = normalizeText(

            `${item.instanceId} ${item.caseId} ${item.type} ${item.source} ${item.description}`

        );

        return text.includes(keyword) &&
            (
                eventType === "All" ||
                item.type === eventType
            );

    }).sort((a, b) =>

        Date.parse(b.timestamp) -
        Date.parse(a.timestamp)

    );
}

// ================= RENDER EVENT LOGS =================

function renderEvents() {

    const body =
        $("eventTableBody");

    const filtered =
        getFilteredEvents();

    body.replaceChildren();

    if (filtered.length === 0) {

        renderEmpty(

            body,

            6,

            "No workflow events found."

        );

    } else {

        filtered.forEach(item => {

            const row =
                body.insertRow();

            // Timestamp

            row.insertCell().textContent =
                formatDateTime(item.timestamp);

            // Instance ID

            const idCell =
                row.insertCell();

            idCell.className = "wm-id";

            idCell.textContent =
                item.instanceId;

            // Case ID

            row.insertCell().textContent =
                item.caseId;

            // Event Type

            row.insertCell().textContent =
                item.type;

            // Source

            row.insertCell().textContent =
                item.source;

            // Description

            const descriptionCell =
                row.insertCell();

            descriptionCell.className =
                "wm-description-cell";

            descriptionCell.textContent =
                item.description;
        });
    }

    $("eventResultCount").textContent =
        `Showing ${filtered.length} events`;
}

// ================= DETAIL DIALOG =================

function showDetails({

    title,
    subtitle,
    status,
    details,
    description

}) {

    $("dialogTitle").textContent =
        title;

    $("dialogSubtitle").textContent =
        subtitle;

    // Status

    $("dialogStatus").replaceChildren(

        document.createTextNode("Current Status:"),

        createStatusBadge(status)

    );

    // Details

    const container =
        $("dialogDetails");

    container.replaceChildren();

    details.forEach(([label, value]) => {

        const item =
            document.createElement("div");

        item.className =
            "wm-detail-item";

        const labelElement =
            document.createElement("span");

        labelElement.textContent =
            label;

        const valueElement =
            document.createElement("strong");

        valueElement.textContent =
            value ?? "Unavailable";

        item.append(
            labelElement,
            valueElement
        );

        container.append(item);
    });

    // Description

    const icon =
        document.createElement("i");

    icon.dataset.lucide = "info";

    const text =
        document.createElement("span");

    text.textContent =
        description;

    $("dialogDescription").replaceChildren(

        icon,

        text

    );

    $("workflowDialog").showModal();

    window.lucide?.createIcons();
}

// ================= INSTANCE DETAILS =================

function showInstanceDetails(item) {

    const relatedIncidents = incidents.filter(

        incident =>
            incident.instanceId === item.id &&
            incident.status === "Open"

    );

    let description =
        "This process instance is currently being monitored.";

    if (item.status === "Waiting") {

        description =
            "The process is waiting for a task. Waiting is not a technical incident.";

    } else if (item.status === "Completed") {

        description =
            "The analysis workflow has completed. This does not represent credit approval.";

    } else if (item.status === "Incident") {

        description =
            "A technical incident is blocking workflow execution. See the Incidents tab for details.";
    }

    showDetails({

        title: "Process Instance Details",

        subtitle: item.id,

        status: item.status,

        details: [
            ["Instance ID", item.id],
            ["Case ID", item.caseId],
            ["Process Name", item.process],
            ["Demo Process Version", item.version],
            ["Current Task", item.task],
            ["Assigned Staff", item.assignee || "Not assigned"],
            ["Started At", formatDateTime(item.startedAt)],
            ["Last Updated", formatDateTime(item.updatedAt)],
            ["Open Incidents", relatedIncidents.length]
        ],

        description
    });
}

// ================= INCIDENT DETAILS =================

function showIncidentDetails(item) {

    showDetails({

        title: "Incident Details",

        subtitle: item.id,

        status: item.status,

        details: [
            ["Incident ID", item.id],
            ["Process Instance", item.instanceId],
            ["Case ID", item.caseId],
            ["Failed Task", item.task],
            ["Error Type", item.errorType],
            ["Detected At", formatDateTime(item.detectedAt)],
            [
                "Resolved At",

                item.resolvedAt
                    ? formatDateTime(item.resolvedAt)
                    : "Not resolved"
            ]
        ],

        description:
            `${item.description} ${item.recommendation}`
    });
}

// ================= TAB NAVIGATION =================

function switchTab(tabName) {

    if (!Object.hasOwn(panels, tabName)) {

        return;
    }

    Object.entries(panels).forEach(([name, panel]) => {

        panel.hidden =
            name !== tabName;

    });

    document.querySelectorAll(".wm-tab")
        .forEach(button => {

            const active =
                button.dataset.tab === tabName;

            button.classList.toggle(
                "active",
                active
            );

            button.setAttribute(
                "aria-pressed",
                String(active)
            );
        });

    window.lucide?.createIcons();
}

// ================= RESET INSTANCE FILTERS =================

function resetInstanceFilters() {

    $("instanceSearch").value = "";

    $("instanceStatusFilter").value = "All";

    currentPage = 1;

    renderInstances();
}

// ================= EVENTS =================

function bindEvents() {

    // Tabs

    document.querySelectorAll(".wm-tab")
        .forEach(button => {

            button.addEventListener(

                "click",

                () => switchTab(button.dataset.tab)

            );
        });

    // Instance search

    $("instanceSearch").addEventListener(

        "input",

        () => {

            currentPage = 1;

            renderInstances();
        }
    );

    // Instance status

    $("instanceStatusFilter").addEventListener(

        "change",

        () => {

            currentPage = 1;

            renderInstances();
        }
    );

    // Reset filters

    $("resetInstances").addEventListener(

        "click",

        resetInstanceFilters

    );

    // Pagination

    $("prevPage").addEventListener(

        "click",

        () => {

            if (currentPage > 1) {

                currentPage--;

                renderInstances();
            }
        }
    );

    $("nextPage").addEventListener(

        "click",

        () => {

            const totalPages = Math.ceil(

                getFilteredInstances().length / pageSize

            );

            if (currentPage < totalPages) {

                currentPage++;

                renderInstances();
            }
        }
    );

    // Incident search and filter

    $("incidentSearch").addEventListener(

        "input",

        renderIncidents

    );

    $("incidentStatusFilter").addEventListener(

        "change",

        renderIncidents

    );

    // Event search and filter

    $("eventSearch").addEventListener(

        "input",

        renderEvents

    );

    $("eventTypeFilter").addEventListener(

        "change",

        renderEvents

    );

    // Close dialog

    $("closeDialog").addEventListener(

        "click",

        () => $("workflowDialog").close()

    );

    $("doneDialog").addEventListener(

        "click",

        () => $("workflowDialog").close()

    );
}

// ================= INITIALIZE =================

async function initializePage() {

    // Only Admin can access this page.

    const authorized =
        await requireRole("admin");

    if (!authorized) {

        return;
    }

    // Show workspace

    $("workflowWorkspace").hidden = false;

    // Render statistics and tables

    renderStatistics();

    renderInstances();

    renderIncidents();

    renderEvents();

    // Register events

    bindEvents();

    // Default tab

    switchTab("instances");

    window.lucide?.createIcons();

    // Load current Admin

    await loadCurrentUser();

    console.log(

        "Admin Workflow Monitoring loaded successfully (Demo mode)"

    );
}

document.addEventListener(

    "DOMContentLoaded",

    initializePage

);
