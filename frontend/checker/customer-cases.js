
// ================= IMPORT API =================

import {
    getCheckerReviewQueue,
    getCurrentUser
} from "../services/checker-api.js";

import {
    requireRole
} from "../services/auth-guard.js";

// ================= STATE =================

let cases = [];
let currentPage = 1;
let isLoading = false;
let hasError = false;

const pageSize = 5;

const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const tableBody = document.getElementById("queueTableBody");

const prevPage = document.getElementById("prevPage");
const nextPage = document.getElementById("nextPage");

const refreshData = document.getElementById("refreshData");
const resetFilter = document.getElementById("resetFilter");
const dataStatus = document.getElementById("dataStatus");

const statusClasses = {
    "Pending Review": "status-pending",
    "In Review": "status-review",
    "Changes Requested": "status-returned"
};

const statusLabels = {
    PENDING_APPROVAL: "Pending Review",
    PENDING_REVIEW: "Pending Review",
    IN_REVIEW: "In Review",
    CHANGES_REQUESTED: "Changes Requested"
};
const assessmentFilter = document.getElementById("assessmentFilter");

const assessmentLabels = {
    POLICY_MET: { text: "Đạt chính sách", cls: "policy-met" },
    POLICY_EXCEPTION: { text: "Ngoại lệ chính sách", cls: "policy-exception" },
    INSUFFICIENT_EVIDENCE: { text: "Thiếu bằng chứng", cls: "insufficient-evidence" },
    OUT_OF_SCOPE: { text: "Ngoài phạm vi", cls: "out-of-scope" },
    NOT_EVALUATED: { text: "Chưa đánh giá", cls: "not-evaluated" }
};

// ================= MAP API DATA =================

function mapDossier(item) {

    const normalizedStatus = String(item.status || "")
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_");
    const rawAssessment =
            item.policyStatus ||
            item.assessmentStatus ||
            item.evaluationStatus ||
            item.policyResult ||
            "";
    const normalizedAssessment = String(rawAssessment)
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "_");
    const assessment = assessmentLabels[normalizedAssessment]
        ? normalizedAssessment
        : "NOT_EVALUATED";

    return {
        id: String(item.id),

        applicationId:
            item.applicationId || item.id,

        customer:
            item.applicantName || "Unknown",

        maker:
            item.makerId || "Unavailable",

        version: item.version ?? null,

        updatedAt:
            item.updatedAt || null,

        status:
            statusLabels[normalizedStatus] ||
            "Unknown Status",
        assessment
    };
    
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
        month: "2-digit",
        year: "numeric",
        timeZone: "Asia/Ho_Chi_Minh"
    }).format(date);
}

// ================= CURRENT USER =================

async function loadCurrentUser() {

    const checkerName =
        document.getElementById("checkerName");

    try {

        const user = await getCurrentUser();

        checkerName.textContent =
            user?.employeeId ||
            user?.fullName ||
            "Checker";

    } catch (error) {

        console.error(
            "Cannot load current user:",
            error
        );

        checkerName.textContent = "Checker";
    }
}

// ================= STATISTICS =================

function renderStatistics() {

    const counts = {
        pendingCount: "Pending Review",
        reviewCount: "In Review",
        returnedCount: "Changes Requested"
    };

    Object.entries(counts).forEach(([id, status]) => {

        const element = document.getElementById(id);

        if (isLoading || hasError) {
            element.textContent = "--";
            return;
        }

        const count = cases.filter(
            item => item.status === status
        ).length;

        element.textContent =
            String(count).padStart(2, "0");
    });
}

// ================= SEARCH =================

function normalizeText(value) {

    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

function getFilteredCases() {

    const keyword = normalizeText(searchInput.value);
    const selectedStatus = statusFilter.value;
    const selectedAssessment = assessmentFilter.value;

    return cases.filter(item => {

        const searchableText = normalizeText(
            `${item.id} ${item.applicationId}
             ${item.customer} ${item.maker}`
        );

        const matchesSearch =
            searchableText.includes(keyword);

        const matchesStatus =
            selectedStatus === "All" ||
            item.status === selectedStatus;

        const matchesAssessment =
            selectedAssessment === "All" ||
            item.assessment === selectedAssessment;

        return matchesSearch && matchesStatus && matchesAssessment;
    });
}

// ================= ACTION LABEL =================

function getActionLabel(status) {

    switch (status) {

        case "Pending Review":
            return "Review";

        case "In Review":
            return "Continue";

        default:
            return "View Details";
    }
}

// ================= EMPTY STATE =================

function renderMessage(message) {

    tableBody.replaceChildren();

    const row = tableBody.insertRow();
    const cell = row.insertCell();

    cell.colSpan = 8;
    cell.className = "empty-state";
    cell.textContent = message;
}

// ================= ACTIVE CARD =================

function updateActiveCards() {

    document.querySelectorAll(".queue-card")
        .forEach(card => {

            const active =
                card.dataset.status === statusFilter.value;

            card.classList.toggle("active", active);

            card.setAttribute(
                "aria-pressed",
                String(active)
            );
        });
}

// ================= RENDER TABLE =================

function renderTable() {

    const resultCount =
        document.getElementById("resultCount");

    const pageNumber =
        document.getElementById("pageNumber");

    // Loading state
    if (isLoading) {

        renderMessage("Loading cases...");

        resultCount.textContent = "Loading cases...";
        pageNumber.textContent = "1 / 1";

        prevPage.disabled = true;
        nextPage.disabled = true;

        return;
    }

    // API error state
    if (hasError) {

        renderMessage(
            "Unable to load cases. Please click Refresh to try again."
        );

        resultCount.textContent = "Data unavailable";
        pageNumber.textContent = "1 / 1";

        prevPage.disabled = true;
        nextPage.disabled = true;

        return;
    }

    const filteredCases = getFilteredCases();

    const totalPages = Math.max(
        1,
        Math.ceil(filteredCases.length / pageSize)
    );

    currentPage = Math.min(currentPage, totalPages);

    const start = (currentPage - 1) * pageSize;

    const visibleCases = filteredCases.slice(
        start,
        start + pageSize
    );

    tableBody.replaceChildren();

    if (visibleCases.length === 0) {

        renderMessage(
            cases.length === 0
                ? "No cases waiting for review."
                : "No cases match your search."
        );

    } else {

        visibleCases.forEach(item => {

            const row = tableBody.insertRow();

            // Case ID
            const idCell = row.insertCell();

            idCell.className = "case-id";
            idCell.textContent = item.applicationId;
            idCell.title = item.id;

            // Customer
            row.insertCell().textContent =
                item.customer;

            // Maker
            row.insertCell().textContent =
                item.maker;

            // Version
            const versionCell = row.insertCell();
            const version = document.createElement("span");

            version.className = "version-badge";
            version.textContent = item.version == null ? "Unavailable" : "V" + item.version;

            version.title = item.version != null ? "" :
                "Analysis version is not provided by the current API.";

            versionCell.append(version);

            // Last updated
            row.insertCell().textContent =
                formatDate(item.updatedAt);

            // Status
            const statusCell = row.insertCell();
            const status = document.createElement("span");

            status.className =
                `queue-status ${statusClasses[item.status] || ""}`;

            status.textContent = item.status;

            statusCell.append(status);

            const assessmentCell = row.insertCell();
            const assessmentInfo = assessmentLabels[item.assessment] || assessmentLabels.NOT_EVALUATED;
            const assessmentBadge = document.createElement("span");
            assessmentBadge.className = `queue-assessment ${assessmentInfo.cls}`;
            assessmentBadge.textContent = assessmentInfo.text;
            assessmentCell.append(assessmentBadge);

            // Action
            const actionCell = row.insertCell();
            const action = document.createElement("a");

            action.className = "queue-action";

            const params = new URLSearchParams({
                id: item.id
            });

            action.href =
                `./case-details.html?${params.toString()}`;

            action.textContent =
                getActionLabel(item.status);

            const arrowIcon = document.createElement("i");

            arrowIcon.dataset.lucide = "arrow-right";

            action.append(arrowIcon);
            actionCell.append(action);
        });
    }

    // Result count
    const first =
        filteredCases.length === 0 ? 0 : start + 1;

    const last = Math.min(
        start + pageSize,
        filteredCases.length
    );

    resultCount.textContent =
        `Showing ${first}-${last} of ${filteredCases.length} cases`;

    pageNumber.textContent =
        `${currentPage} / ${totalPages}`;

    prevPage.disabled = currentPage === 1;
    nextPage.disabled = currentPage >= totalPages;

    updateActiveCards();

    window.lucide?.createIcons();
}

// ================= FILTER CONTROLS =================

function setFiltersDisabled(disabled) {

    searchInput.disabled = disabled;
    statusFilter.disabled = disabled;
    resetFilter.disabled = disabled;
    assessmentFilter.disabled = disabled;

    document.querySelectorAll(".queue-card")
        .forEach(card => {
            card.disabled = disabled;
        });
}

// ================= LOAD API DATA =================

async function loadReviewQueue() {

    if (isLoading) {
        return;
    }

    isLoading = true;
    hasError = false;

    currentPage = 1;

    dataStatus.textContent = "Loading...";

    refreshData.disabled = true;

    setFiltersDisabled(true);

    renderStatistics();
    renderTable();

    try {

        const dossiers =
            await getCheckerReviewQueue();

        cases = dossiers.map(mapDossier);

        dataStatus.textContent = "Live data";

        console.log(
            "Checker Review Queue API loaded successfully",
            cases.length,
            "cases"
        );

    } catch (error) {

        console.error(
            "Review Queue API error:",
            error
        );

        cases = [];
        hasError = true;

        dataStatus.textContent = "API Error";

    } finally {

        isLoading = false;

        refreshData.disabled = false;

        setFiltersDisabled(hasError);

        renderStatistics();
        renderTable();
    }
}

// ================= EVENTS =================

function bindEvents() {

    searchInput.addEventListener("input", () => {

        currentPage = 1;
        renderTable();
    });

    statusFilter.addEventListener("change", () => {

        currentPage = 1;
        renderTable();
    });

    resetFilter.addEventListener("click", () => {

        searchInput.value = "";
        statusFilter.value = "All";
        assessmentFilter.value = "All";

        currentPage = 1;

        renderTable();
    });

    refreshData.addEventListener("click", () => {

        loadReviewQueue();
    });

    document.querySelectorAll(".queue-card")
        .forEach(card => {

            card.addEventListener("click", () => {

                statusFilter.value =
                    statusFilter.value === card.dataset.status
                        ? "All"
                        : card.dataset.status;

                currentPage = 1;

                renderTable();
            });
        });

    prevPage.addEventListener("click", () => {

        if (currentPage > 1) {

            currentPage--;
            renderTable();
        }
    });

    assessmentFilter.addEventListener("change", () => {
        currentPage = 1;
        renderTable();
    });

    nextPage.addEventListener("click", () => {

        const totalPages = Math.ceil(
            getFilteredCases().length / pageSize
        );

        if (currentPage < totalPages) {

            currentPage++;
            renderTable();
        }
    });
}

// ================= INITIALIZE =================

async function initializePage() {

    window.lucide?.createIcons();

    const authorized = await requireRole("checker");

    if (!authorized) {
        return;
    }

    bindEvents();

    await Promise.all([
        loadCurrentUser(),
        loadReviewQueue()
    ]);
}

document.addEventListener(
    "DOMContentLoaded",
    initializePage
);
