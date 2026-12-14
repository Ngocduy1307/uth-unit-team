
// ================= IMPORT =================

import {
    requireRole
} from "../services/auth-guard.js";

import {
    apiRequest
} from "../services/api.js";

// ================= DEMO CASE DATA =================

const cases = [
    {
        id: "CASE-027",
        customer: "Nguyen Van A",
        maker: "MK001",
        checker: "CK001",
        version: "V2",
        branch: "Head Office",
        product: "Personal Loan",
        amount: 80000000,
        tenor: 24,
        createdAt: "2026-12-09",
        updatedAt: "2026-12-11",
        status: "Pending Review"
    },
    {
        id: "CASE-026",
        customer: "Tran Thi B",
        maker: "MK003",
        checker: "CK002",
        version: "V1",
        branch: "HCMC Branch",
        product: "Personal Loan",
        amount: 120000000,
        tenor: 36,
        createdAt: "2026-12-08",
        updatedAt: "2026-12-10",
        status: "In Review"
    },
    {
        id: "CASE-025",
        customer: "Le Van C",
        maker: "MK001",
        checker: "CK001",
        version: "V1",
        branch: "Head Office",
        product: "Personal Loan",
        amount: 60000000,
        tenor: 12,
        createdAt: "2026-12-07",
        updatedAt: "2026-12-10",
        status: "Reviewed Complete"
    },
    {
        id: "CASE-024",
        customer: "Pham Thi D",
        maker: "MK003",
        checker: "CK002",
        version: "V2",
        branch: "HCMC Branch",
        product: "Personal Loan",
        amount: 90000000,
        tenor: 24,
        createdAt: "2026-12-06",
        updatedAt: "2026-12-09",
        status: "Changes Requested"
    },
    {
        id: "CASE-023",
        customer: "Hoang Van E",
        maker: "MK004",
        checker: null,
        version: "V1",
        branch: "Head Office",
        product: "Personal Loan",
        amount: 50000000,
        tenor: 12,
        createdAt: "2026-12-06",
        updatedAt: "2026-12-08",
        status: "In Progress"
    },
    {
        id: "CASE-022",
        customer: "Vo Thi F",
        maker: "MK005",
        checker: "CK002",
        version: "V1",
        branch: "HCMC Branch",
        product: "Personal Loan",
        amount: 100000000,
        tenor: 24,
        createdAt: "2026-12-05",
        updatedAt: "2026-12-07",
        status: "Pending Review"
    },
    {
        id: "CASE-021",
        customer: "Bui Van G",
        maker: "MK004",
        checker: "CK001",
        version: "V2",
        branch: "Head Office",
        product: "Personal Loan",
        amount: 150000000,
        tenor: 36,
        createdAt: "2026-12-04",
        updatedAt: "2026-12-06",
        status: "Reviewed Complete"
    },
    {
        id: "CASE-020",
        customer: "Do Thi H",
        maker: "MK005",
        checker: null,
        version: null,
        branch: "HCMC Branch",
        product: "Personal Loan",
        amount: 40000000,
        tenor: 12,
        createdAt: "2026-12-04",
        updatedAt: "2026-12-05",
        status: "Draft"
    }
];

// ================= STATUS CONFIGURATION =================

const STATUS_CLASSES = {
    "Draft": "cm-status-draft",
    "In Progress": "cm-status-progress",
    "Pending Review": "cm-status-pending",
    "In Review": "cm-status-review",
    "Changes Requested": "cm-status-returned",
    "Reviewed Complete": "cm-status-completed"
};

// In Progress is an aggregate monitoring category.

const IN_PROGRESS_STATUSES = [
    "In Progress",
    "In Review",
    "Changes Requested"
];

// ================= STATE =================

let currentPage = 1;

const pageSize = 5;

// ================= DOM ELEMENTS =================

const searchInput =
    document.getElementById("searchInput");

const statusFilter =
    document.getElementById("statusFilter");

const makerFilter =
    document.getElementById("makerFilter");

const checkerFilter =
    document.getElementById("checkerFilter");

const tableBody =
    document.getElementById("caseTableBody");

const prevPage =
    document.getElementById("prevPage");

const nextPage =
    document.getElementById("nextPage");

const caseDialog =
    document.getElementById("caseDialog");

// ================= CURRENT ADMIN =================

async function loadCurrentUser() {

    try {

        const user = await apiRequest("/auth/me");

        document.getElementById("adminName").textContent =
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

        totalCases: cases.length,

        progressCases: cases.filter(item =>
            IN_PROGRESS_STATUSES.includes(item.status)
        ).length,

        pendingCases: cases.filter(item =>
            item.status === "Pending Review"
        ).length,

        completedCases: cases.filter(item =>
            item.status === "Reviewed Complete"
        ).length
    };

    Object.entries(statistics).forEach(([id, value]) => {

        document.getElementById(id).textContent =
            String(value).padStart(2, "0");
    });

    document.getElementById("progressCases")
        .parentElement.title =
        "Includes In Progress, In Review and Changes Requested. Draft cases are excluded.";
}

// ================= FORMAT DATE =================

function formatDate(value) {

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
        timeZone: "Asia/Ho_Chi_Minh"

    }).format(date);
}

// ================= FORMAT MONEY =================

function formatMoney(value) {

    if (value === null ||
        value === undefined ||
        !Number.isFinite(Number(value))) {

        return "Unavailable";
    }

    return new Intl.NumberFormat("vi-VN", {

        style: "currency",
        currency: "VND",
        maximumFractionDigits: 0

    }).format(Number(value));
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

// ================= FILTER OPTIONS =================

function renderFilterOptions() {

    const makers = [...new Set(

        cases
            .map(item => item.maker)
            .filter(Boolean)

    )].sort();

    const checkers = [...new Set(

        cases
            .map(item => item.checker)
            .filter(Boolean)

    )].sort();

    function appendOptions(select, values) {

        values.forEach(value => {

            const option =
                document.createElement("option");

            option.value = value;

            option.textContent = value;

            select.append(option);
        });
    }

    appendOptions(makerFilter, makers);

    appendOptions(checkerFilter, checkers);

    const unassigned =
        document.createElement("option");

    unassigned.value = "Unassigned";

    unassigned.textContent = "Unassigned";

    checkerFilter.append(unassigned);
}

// ================= SEARCH & FILTER =================

function getFilteredCases() {

    const keyword =
        normalizeText(searchInput.value);

    const selectedStatus =
        statusFilter.value;

    const selectedMaker =
        makerFilter.value;

    const selectedChecker =
        checkerFilter.value;

    return cases.filter(item => {

        const searchableText = normalizeText(

            `${item.id}
             ${item.customer}
             ${item.maker ?? ""}
             ${item.checker ?? ""}
             ${item.branch}`

        );

        const matchesSearch =
            searchableText.includes(keyword);

        const matchesStatus =
            selectedStatus === "All" ||
            item.status === selectedStatus;

        const matchesMaker =
            selectedMaker === "All" ||
            item.maker === selectedMaker;

        const matchesChecker =
            selectedChecker === "All" ||
            (
                selectedChecker === "Unassigned"
                    ? !item.checker
                    : item.checker === selectedChecker
            );

        return matchesSearch &&
               matchesStatus &&
               matchesMaker &&
               matchesChecker;

    }).sort((a, b) =>

        new Date(b.updatedAt) -
        new Date(a.updatedAt)

    );
}

// ================= STATUS BADGE =================

function createStatusBadge(status) {

    const badge =
        document.createElement("span");

    badge.className =
        `cm-badge ${STATUS_CLASSES[status] || "cm-status-draft"}`;

    badge.textContent =
        status || "Unknown";

    return badge;
}

// ================= VERSION BADGE =================

function createVersionBadge(version) {

    const badge =
        document.createElement("span");

    badge.className =
        "cm-version";

    badge.textContent =
        version || "Unavailable";

    return badge;
}

// ================= RENDER CASE TABLE =================

function renderCases() {

    const filteredCases =
        getFilteredCases();

    const totalPages = Math.max(

        1,

        Math.ceil(
            filteredCases.length / pageSize
        )

    );

    currentPage = Math.min(
        currentPage,
        totalPages
    );

    const start =
        (currentPage - 1) * pageSize;

    const visibleCases = filteredCases.slice(
        start,
        start + pageSize
    );

    tableBody.replaceChildren();

    // ================= EMPTY STATE =================

    if (visibleCases.length === 0) {

        const row =
            tableBody.insertRow();

        const cell =
            row.insertCell();

        cell.colSpan = 8;

        cell.className =
            "cm-empty";

        cell.textContent =
            "No cases match your search.";

    } else {

        visibleCases.forEach(item => {

            const row =
                tableBody.insertRow();

            // Case ID

            const idCell =
                row.insertCell();

            idCell.className =
                "cm-case-id";

            idCell.textContent =
                item.id;

            // Customer

            row.insertCell().textContent =
                item.customer;

            // Maker

            row.insertCell().textContent =
                item.maker || "Unassigned";

            // Checker

            row.insertCell().textContent =
                item.checker || "Unassigned";

            // Version

            row.insertCell().append(

                createVersionBadge(item.version)

            );

            // Last Updated

            row.insertCell().textContent =
                formatDate(item.updatedAt);

            // Status

            row.insertCell().append(

                createStatusBadge(item.status)

            );

            // Action

            const actionCell =
                row.insertCell();

            const button =
                document.createElement("button");

            button.type = "button";

            button.className =
                "cm-view-btn";

            button.setAttribute(
                "aria-label",
                `View details for ${item.id}`
            );

            const icon =
                document.createElement("i");

            icon.dataset.lucide =
                "eye";

            button.append(
                icon,
                "View"
            );

            button.addEventListener(
                "click",
                () => showCaseDetails(item)
            );

            actionCell.append(button);
        });
    }

    // ================= RESULT COUNT =================

    const first =
        filteredCases.length === 0
            ? 0
            : start + 1;

    const last = Math.min(
        start + pageSize,
        filteredCases.length
    );

    document.getElementById("resultCount").textContent =
        `Showing ${first}-${last} of ${filteredCases.length} cases`;

    // ================= PAGINATION =================

    document.getElementById("pageNumber").textContent =
        `${currentPage} / ${totalPages}`;

    prevPage.disabled =
        currentPage === 1;

    nextPage.disabled =
        currentPage >= totalPages;

    window.lucide?.createIcons();
}

// ================= DETAIL GRID =================

function renderDetailGrid(containerId, details) {

    const container =
        document.getElementById(containerId);

    container.replaceChildren();

    details.forEach(([label, value]) => {

        const item =
            document.createElement("div");

        item.className =
            "cm-detail-item";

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
}

// ================= REVIEW PROGRESS =================

// This is an illustrative progress summary.
// It is not a real Camunda event history.

function getReviewSteps(status) {

    const steps = [

        {
            name: "Case Created",
            state: "complete",
            description: "Case record created"
        },
        {
            name: "Maker Preparation",
            state: "waiting",
            description: "Waiting for preparation"
        },
        {
            name: "Checker Review",
            state: "waiting",
            description: "Waiting for submission"
        },
        {
            name: "Reviewed Complete",
            state: "waiting",
            description: "Review not completed"
        }
    ];

    switch (status) {

        case "Draft":

            steps[1].state = "current";

            steps[1].description =
                "Draft preparation";

            break;

        case "In Progress":

            steps[1].state = "current";

            steps[1].description =
                "Maker is preparing the case";

            break;

        case "Pending Review":

            steps[1].state = "complete";

            steps[1].description =
                "Submitted for review";

            steps[2].state = "current";

            steps[2].description =
                "Waiting for Checker";

            break;

        case "In Review":

            steps[1].state = "complete";

            steps[1].description =
                "Submitted for review";

            steps[2].state = "current";

            steps[2].description =
                "Checker review in progress";

            break;

        case "Changes Requested":

            steps[1].state = "current";

            steps[1].description =
                "Maker correction required";

            steps[2].state = "returned";

            steps[2].description =
                "Checker requested changes";

            break;

        case "Reviewed Complete":

            steps[1].state = "complete";

            steps[1].description =
                "Maker preparation completed";

            steps[2].state = "complete";

            steps[2].description =
                "Checker review completed";

            steps[3].state = "complete";

            steps[3].description =
                "Analysis review completed";

            break;
    }

    return steps;
}

// ================= RENDER REVIEW PROGRESS =================

function renderReviewProgress(status) {

    const container =
        document.getElementById("reviewProgress");

    container.replaceChildren();

    const steps =
        getReviewSteps(status);

    const icons = {

        complete: "check",

        current: "clock",

        waiting: "circle",

        returned: "rotate-ccw"
    };

    steps.forEach(step => {

        const row =
            document.createElement("div");

        row.className =
            "cm-review-step";

        // Step icon

        const iconBox =
            document.createElement("div");

        iconBox.className =
            `cm-step-icon cm-step-${step.state}`;

        const icon =
            document.createElement("i");

        icon.dataset.lucide =
            icons[step.state];

        iconBox.append(icon);

        // Step information

        const information =
            document.createElement("div");

        information.className =
            "cm-step-info";

        const title =
            document.createElement("strong");

        title.textContent =
            step.name;

        const description =
            document.createElement("span");

        description.textContent =
            step.description;

        information.append(
            title,
            description
        );

        row.append(
            iconBox,
            information
        );

        container.append(row);
    });
}

// ================= SHOW CASE DETAILS =================

function showCaseDetails(item) {

    document.getElementById("dialogCaseId").textContent =
        item.id;

    // Current status

    const statusContainer =
        document.getElementById("detailStatus");

    statusContainer.replaceChildren(

        document.createTextNode("Current Status:"),

        createStatusBadge(item.status)

    );

    // General Information

    renderDetailGrid(

        "caseInformation",

        [
            ["Case ID", item.id],
            ["Customer Name", item.customer],
            ["Branch", item.branch],
            ["Loan Product", item.product],
            ["Requested Amount", formatMoney(item.amount)],
            ["Requested Tenor", `${item.tenor} months`],
            ["Version", item.version],
            ["Created Date", formatDate(item.createdAt)],
            ["Last Updated", formatDate(item.updatedAt)]
        ]
    );

    // Assigned Staff

    renderDetailGrid(

        "assignedStaff",

        [
            ["Assigned Maker", item.maker || "Unassigned"],
            ["Assigned Checker", item.checker || "Unassigned"]
        ]
    );

    // Review Progress

    renderReviewProgress(item.status);

    // Open dialog

    caseDialog.showModal();

    window.lucide?.createIcons();
}

// ================= RESET FILTERS =================

function resetFilters() {

    searchInput.value = "";

    statusFilter.value = "All";

    makerFilter.value = "All";

    checkerFilter.value = "All";

    currentPage = 1;

    renderCases();
}

// ================= EVENTS =================

function bindEvents() {

    // Search

    searchInput.addEventListener(

        "input",

        () => {

            currentPage = 1;

            renderCases();
        }
    );

    // Filters

    [
        statusFilter,
        makerFilter,
        checkerFilter

    ].forEach(filter => {

        filter.addEventListener(

            "change",

            () => {

                currentPage = 1;

                renderCases();
            }
        );
    });

    // Reset

    document.getElementById("resetFilter")
        .addEventListener(
            "click",
            resetFilters
        );

    // Previous page

    prevPage.addEventListener(

        "click",

        () => {

            if (currentPage > 1) {

                currentPage--;

                renderCases();
            }
        }
    );

    // Next page

    nextPage.addEventListener(

        "click",

        () => {

            const totalPages = Math.ceil(

                getFilteredCases().length / pageSize

            );

            if (currentPage < totalPages) {

                currentPage++;

                renderCases();
            }
        }
    );

    // Close details

    document.getElementById("closeDialog")
        .addEventListener("click", () => {

            caseDialog.close();
        });

    document.getElementById("doneDialog")
        .addEventListener("click", () => {

            caseDialog.close();
        });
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

    document.getElementById("caseWorkspace").hidden =
        false;

    // Render data

    renderStatistics();

    renderFilterOptions();

    renderCases();

    // Bind events

    bindEvents();

    window.lucide?.createIcons();

    // Load logged-in Admin

    await loadCurrentUser();

    console.log(
        "Admin Case Monitoring loaded successfully (Demo mode)"
    );
}

document.addEventListener(

    "DOMContentLoaded",

    initializePage

);
