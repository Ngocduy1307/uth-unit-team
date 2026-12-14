import { requireRole } from "../services/auth-guard.js";

import {
    getCheckerDashboard,
    getCurrentUser
} from "../services/checker-api.js";

const $ = id => document.getElementById(id);

// ================= INITIALIZATION =================

window.addEventListener("DOMContentLoaded", async () => {

    if (window.lucide) {
        window.lucide.createIcons();
    }

    showLoading();

    // Kiểm tra quyền Checker
    const authorized = await requireRole("checker");

    if (!authorized) return;

    // View All
    document.querySelector(".view-all")
        ?.addEventListener("click", () => {
            window.location.href = "./customer-cases.html";
        });

    // Lấy thông tin nhân viên
    try {
        const user = await getCurrentUser();

        const userName = document.querySelector(
            ".user-info strong"
        );

        if (userName) {
            userName.textContent =
                user.fullName ||
                user.employeeId ||
                "Checker";
        }

    } catch (error) {
        console.error("User API error:", error);
    }

    // Lấy dữ liệu Dashboard
    try {
        const data = await getCheckerDashboard();

        renderStatistics(data.statistics);

        renderReviewQueue(data.reviewQueue);

        console.log(
            "Checker Dashboard API loaded successfully"
        );

    } catch (error) {

        console.error("Dashboard API error:", error);

        showError();
    }
});

// ================= LOADING =================

function showLoading() {

    const ids = [
        "pendingReview",
        "inReview",
        "changesRequested",
        "completedCases",
        "totalCases",
        "legendPending",
        "legendReview",
        "legendChanges",
        "legendCompleted"
    ];

    ids.forEach(id => {
        if ($(id)) {
            $(id).textContent = "--";
        }
    });

    $("caseChart").style.background = "#e5e7eb";

    renderMessage("Loading cases...");
}

// ================= STATISTICS =================

function renderStatistics(data) {

    const total =
        data.pendingReview +
        data.inReview +
        data.changesRequested +
        data.completedCases;

    const format = value =>
        String(value).padStart(2, "0");

    $("pendingReview").textContent =
        format(data.pendingReview);

    $("inReview").textContent =
        format(data.inReview);

    $("changesRequested").textContent =
        format(data.changesRequested);

    $("completedCases").textContent =
        format(data.completedCases);

    $("totalCases").textContent = total;

    $("legendPending").textContent =
        format(data.pendingReview);

    $("legendReview").textContent =
        format(data.inReview);

    $("legendChanges").textContent =
        format(data.changesRequested);

    $("legendCompleted").textContent =
        format(data.completedCases);

    renderChart(data, total);
}

// ================= DONUT CHART =================

function renderChart(data, total) {

    const chart = $("caseChart");

    if (total === 0) {
        chart.style.background = "#e5e7eb";
        return;
    }

    const pending =
        data.pendingReview / total * 100;

    const review =
        pending + data.inReview / total * 100;

    const changes =
        review + data.changesRequested / total * 100;

    chart.style.background = `
        conic-gradient(
            #ffc38b 0% ${pending}%,
            #8bdcff ${pending}% ${review}%,
            #d26aff ${review}% ${changes}%,
            #a9ff87 ${changes}% 100%
        )
    `;
}

// ================= REVIEW QUEUE =================

function renderReviewQueue(cases) {

    const tbody = $("reviewQueue");

    tbody.replaceChildren();

    if (!cases.length) {

        renderMessage("No cases waiting for review.");

        return;
    }

    // Sắp xếp hồ sơ cập nhật gần nhất
    const sortedCases = [...cases].sort((a, b) =>
        (Date.parse(b.updatedAt) || 0) -
        (Date.parse(a.updatedAt) || 0)
    );

    // Dashboard hiển thị tối đa 3 hồ sơ
    sortedCases.slice(0, 3).forEach(item => {

        const row = document.createElement("tr");

        // Case ID và Customer Name
        const caseCell = document.createElement("td");

        const caseId = document.createElement("strong");

        caseId.textContent =
            item.applicationId || item.id;

        const customer = document.createElement("small");

        customer.textContent =
            item.applicantName || "Unknown";

        caseCell.append(caseId, customer);

        // Maker
        const makerCell = document.createElement("td");

        makerCell.textContent = item.makerId || "--";

        // Status
        const statusCell = document.createElement("td");

        const badge = document.createElement("span");

        const inReview = item.status === "IN_REVIEW";

        badge.className = inReview
            ? "status review-status"
            : "status pending-status";

        badge.textContent = inReview
            ? "In Review"
            : "Pending";

        statusCell.append(badge);

        // Action
        const actionCell = document.createElement("td");

        const button = document.createElement("button");

        button.type = "button";

        button.className = "review-btn";

        button.textContent = inReview
            ? "Continue"
            : "Review";

        button.addEventListener("click", () => {

            const params = new URLSearchParams({
                id: item.id
            });

            window.location.href =
                `./case-details.html?${params.toString()}`;
        });

        actionCell.append(button);

        row.append(
            caseCell,
            makerCell,
            statusCell,
            actionCell
        );

        tbody.append(row);
    });
}

// ================= EMPTY STATE =================

function renderMessage(message) {

    const tbody = $("reviewQueue");

    tbody.replaceChildren();

    const row = document.createElement("tr");

    const cell = document.createElement("td");

    cell.colSpan = 4;

    cell.style.textAlign = "center";

    cell.style.padding = "30px";

    cell.textContent = message;

    row.append(cell);

    tbody.append(row);
}

// ================= ERROR STATE =================

function showError() {

    renderMessage(
        "Unable to load dashboard data. Please try again."
    );
}