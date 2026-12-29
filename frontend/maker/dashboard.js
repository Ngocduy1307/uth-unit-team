import { apiRequest } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";

// ==============================
// DOM ELEMENTS
// ==============================

const byId = id => document.getElementById(id);

const taskList = byId("taskList");
const recentCaseRows = byId("recentCaseRows");

const supplementBanner = byId("supplementBanner");
const supplementMessage = byId("supplementMessage");

const notificationCount = byId("notificationCount");

const requestDialog = byId("requestDialog");
const requestList = byId("requestList");

const dashboardNotice = byId("dashboardNotice");

let cases = [];
let supplementCases = [];
let dashboardReady = false;

// ==============================
// STATUS CONFIGURATION
// ==============================

const STATUS_CONFIG = {

    NEEDS_SUPPLEMENT: {
        label: "Needs Supplement",
        className: "supplement-status"
    },

    IN_PROGRESS: {
        label: "In Progress",
        className: "progress-status"
    },

    PENDING_REVIEW: {
        label: "Pending Review",
        className: "pending-review-status"
    },

    PENDING: {
        label: "Pending",
        className: "pending-status"
    },

    COMPLETED: {
        label: "Completed",
        className: "complete-status"
    },

    COMPLETE: {
        label: "Completed",
        className: "complete-status"
    },

    NOT_UPLOADED: {
        label: "Not Uploaded",
        className: "not-uploaded-status"
    },

    REOPENED: {
        label: "Reopened",
        className: "reopened-status"
    },

    CHANGES_REQUESTED: {
        label: "Changes Requested",
        className: "changes-requested-status"
    }

};

function normalizeStatus(status) {

    return String(status || "")
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_");

}

function getStatusInfo(status) {

    const key = normalizeStatus(status);

    return STATUS_CONFIG[key] || {
        label: status || "Unknown",
        className: "default-status"
    };

}

function createStatus(status) {

    const info = getStatusInfo(status);

    const badge = document.createElement("span");

    badge.className = "status " + info.className;
    badge.textContent = info.label;

    return badge;

}

function getCaseId(item) {
    const applicationId = String(
        item.applicationId || ""
    ).trim();

    if (
        applicationId &&
        applicationId.toLowerCase() !== "string"
    ) {
        return applicationId;
    }

    return item.id || "Unknown";
}

// ==============================
// LOAD DASHBOARD DATA
// ==============================

async function loadDashboard() {

    dashboardReady = false;
    dashboardNotice.hidden = true;

    try {

        const data = await apiRequest("/dossiers");

        if (!Array.isArray(data)) {
            throw new Error("Invalid API response");
        }

        cases = data;

        // Cases requiring additional documents
        supplementCases = cases.filter(item =>
            normalizeStatus(item.status) ===
            "NEEDS_SUPPLEMENT"
        );

        dashboardReady = true;

        renderStatistics();
        renderNotifications();
        renderTasks();
        renderRecentCases();

    } catch (error) {

        console.error("Dashboard API error:", error);

        dashboardReady = false;
        cases = [];
        supplementCases = [];

        dashboardNotice.hidden = false;

        dashboardNotice.textContent =
            "Unable to load dashboard data: " +
            error.message;

        renderErrorState();

    }

}

// ==============================
// STATISTICS
// ==============================

function renderStatistics() {

    const total = cases.length;

    const progress = cases.filter(item =>
        [
            "IN_PROGRESS",
            "REOPENED",
            "CHANGES_REQUESTED",
            "NEEDS_SUPPLEMENT"
        ].includes(normalizeStatus(item.status))
    ).length;

    const pending = cases.filter(item =>
        normalizeStatus(item.status) === "PENDING_REVIEW"
    ).length;

    const completed = cases.filter(item =>
        [
            "COMPLETE",
            "COMPLETED"
        ].includes(normalizeStatus(item.status))
    ).length;

    byId("totalCases").textContent = total;

    byId("inProgress").textContent = progress;

    byId("pendingReview").textContent = pending;

    byId("completedCases").textContent = completed;

}

// ==============================
// SUPPLEMENT NOTIFICATIONS
// ==============================

function renderNotifications() {

    const count = supplementCases.length;

    supplementBanner.hidden = count === 0;

    notificationCount.hidden = count === 0;

    notificationCount.textContent = count;

    supplementMessage.textContent =
        count === 1
            ? "1 Case needs more documents"
            : `${count} Cases need more documents`;

    byId("notificationBtn").setAttribute(
        "aria-label",
        `Notifications: ${count} supplement requests`
    );

}

// ==============================
// MY TASKS
// ==============================

function renderTasks() {

    taskList.replaceChildren();

    const activeCases = cases.filter(item =>

        [
            "NEEDS_SUPPLEMENT",
            "NOT_UPLOADED",
            "IN_PROGRESS",
            "REOPENED",
            "CHANGES_REQUESTED"
        ].includes(normalizeStatus(item.status))

    );

    // Prioritize supplement requests
    activeCases.sort((a, b) => {

        const priority = item =>
            normalizeStatus(item.status) ===
            "NEEDS_SUPPLEMENT" ? 0 : 1;

        return priority(a) - priority(b);

    });

    const visibleTasks = activeCases.slice(0, 3);

    if (!visibleTasks.length) {

        const message = document.createElement("p");

        message.className = "empty-message";
        message.textContent = "No tasks available.";

        taskList.append(message);

        return;

    }

    for (const item of visibleTasks) {

        const status = normalizeStatus(item.status);

        const row = document.createElement("div");

        row.className = "task-row";

        const task = document.createElement("button");

        task.type = "button";
        task.className = "task-link";

        const fullId = getCaseId(item);
        const caseId = document.createElement("strong");

        caseId.textContent = formatCaseId(fullId);
        caseId.title = fullId;

        let description = "";

        switch (status) {

            case "NEEDS_SUPPLEMENT":

                description =
                    "Add missing documents";

                task.addEventListener("click", () => {
                    openRequests([item]);
                });

                break;

            case "NOT_UPLOADED":

                description =
                    "Upload required documents";

                task.addEventListener("click", () => {

                    location.href =
                        "./document-upload.html?caseId=" +
                        encodeURIComponent(item.id);

                });

                break;

            case "CHANGES_REQUESTED":

                description =
                    "Revise requested information";

                task.addEventListener("click", () => {
                    goToCustomerCases();
                });

                break;

            case "REOPENED":

                description =
                    "Continue reopened case";

                task.addEventListener("click", () => {
                    goToCustomerCases();
                });

                break;

            default:

                description =
                    "Continue case processing";

                task.addEventListener("click", () => {
                    goToCustomerCases();
                });

        }

        task.append(caseId, " · " + description);

        row.append(
            task,
            createStatus(item.status)
        );

        taskList.append(row);

    }

}

function goToCustomerCases() {

    location.href = "./customer-cases.html";

}

function formatCaseId(id) {
    if (!id) return "—";
    const str = String(id);
    if (str.length <= 14) return str; // Giữ nguyên nếu đã ngắn (VD: "string" hoặc mã mới)
    return `${str.slice(0, 12)}…`;
}

// ==============================
// RECENT CASES
// ==============================

function renderRecentCases() {

    recentCaseRows.replaceChildren();

    const recentCases = [...cases]
        .sort((a, b) => {

            const dateA =
                Date.parse(a.createdAt) || 0;

            const dateB =
                Date.parse(b.createdAt) || 0;

            return dateB - dateA;

        })
        .slice(0, 3);

    if (!recentCases.length) {

        showRecentMessage("No cases found.");

        return;

    }

    for (const item of recentCases) {

        const row = document.createElement("tr");

        // Cột Case ID rút gọn + hover xem full ID
        const fullId = getCaseId(item);
        const idCell = document.createElement("td");
        idCell.textContent = formatCaseId(fullId);
        idCell.title = fullId;
        row.append(idCell);

        // 2 cột tiếp theo: Applicant ID, Loan Product
        for (const value of [
            item.applicantId ?? "—",
            item.loanProduct ?? "—"
        ]) {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
        }

        const statusCell = document.createElement("td");

        statusCell.append(
            createStatus(item.status)
        );

        row.append(statusCell);

        recentCaseRows.append(row);

    }

}

function showRecentMessage(message) {

    recentCaseRows.replaceChildren();

    const row = recentCaseRows.insertRow();

    const cell = row.insertCell();

    cell.colSpan = 4;
    cell.className = "empty-message";
    cell.textContent = message;

}

// ==============================
// VIEW SUPPLEMENT REQUESTS
// ==============================

function openRequests(items = supplementCases) {

    requestList.replaceChildren();

    if (!dashboardReady || !items.length) {

        const message = document.createElement("p");

        message.className = "empty-message";

        message.textContent = dashboardReady
            ? "No supplement requests."
            : "Unable to load supplement requests.";

        requestList.append(message);

    }

    for (const item of items) {

        const card = document.createElement("section");

        card.className = "request-item";

        // Case header
        const header = document.createElement("div");

        header.className = "request-item-header";

        const fullId = getCaseId(item);
        const title = document.createElement("strong");

        title.textContent = formatCaseId(fullId);
        title.title = fullId;

        header.append(
            title,
            createStatus(item.status)
        );

        // Customerid
        const customer = document.createElement("p");

        customer.className = "request-customer";

        customer.textContent =
            item.applicantId ? `Applicant ID: ${item.applicantId}` : "Applicant ID: —";

        // Request content
        const content = document.createElement("div");

        content.className = "request-content";

        const heading = document.createElement("strong");

        heading.textContent = "Checker's request";

        const message = document.createElement("p");

        const checkerComment = String(
            item.checkerComment || ""
        ).trim();

        message.textContent = checkerComment
            || "Checker requested additional documents. Please review the case and upload the required files.";

        content.append(heading, message);

        // Actions
        const actions = document.createElement("div");

        actions.className = "request-actions";

        const viewCase = document.createElement("a");

        viewCase.className = "secondary-button";

        viewCase.textContent = "Customer Cases";

        viewCase.href = "./customer-cases.html";

        const upload = document.createElement("a");

        upload.className = "primary-button";

        upload.textContent = "Upload Documents";

        upload.href =
            "./document-upload.html?caseId=" +
            encodeURIComponent(item.id);

        actions.append(viewCase, upload);

        card.append(
            header,
            customer,
            content,
            actions
        );

        requestList.append(card);

    }

    if (!requestDialog.open) {
        requestDialog.showModal();
    }

}

// ==============================
// ERROR STATE
// ==============================

function renderErrorState() {

    const statIds = [
        "totalCases",
        "inProgress",
        "pendingReview",
        "completedCases"
    ];

    for (const id of statIds) {
        byId(id).textContent = "--";
    }

    supplementBanner.hidden = true;
    notificationCount.hidden = true;

    byId("notificationBtn").setAttribute(
        "aria-label",
        "Notifications unavailable"
    );

    taskList.replaceChildren();

    const message = document.createElement("p");

    message.className = "empty-message";

    message.textContent =
        "Unable to load tasks.";

    taskList.append(message);

    showRecentMessage(
        "Unable to load recent cases."
    );

}

// ==============================
// EVENT LISTENERS
// ==============================

byId("notificationBtn").addEventListener(
    "click",
    () => openRequests()
);

byId("viewRequestBtn").addEventListener(
    "click",
    () => openRequests()
);

byId("closeRequestIcon").addEventListener(
    "click",
    () => requestDialog.close()
);

byId("closeRequestBtn").addEventListener(
    "click",
    () => requestDialog.close()
);

// Close when clicking outside dialog
requestDialog.addEventListener("click", event => {

    if (event.target === requestDialog) {

        const rect =
            requestDialog.getBoundingClientRect();

        const outside =
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom;

        if (outside) {
            requestDialog.close();
        }

    }

});

// ==============================
// INITIALIZATION
// ==============================

window.addEventListener("DOMContentLoaded", async () => {

    // Check Maker authentication
    const ok = await requireRole("maker");

    if (!ok) {
        return;
    }

    // Initialize Lucide icons
    window.lucide?.createIcons();

    // Load dashboard data
    await loadDashboard();

    // Refresh when returning to Dashboard
    window.addEventListener("focus", () => {
        loadDashboard();
    });

    console.log("Maker Dashboard loaded successfully");

});
