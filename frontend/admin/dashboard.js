
// ================= AUTHENTICATION =================

import {
    requireRole
} from "../services/auth-guard.js?v=20261214c";

import {
    apiRequest
} from "../services/api.js?v=20261214c";

// ================= DEMO DATA =================

const dashboardData = {

    statistics: {
        totalUsers: 24,
        totalCases: 128,
        activeWorkflows: 32,
        workflowIncidents: 2
    },

    caseOverview: [
        {
            label: "In Progress",
            value: 40,
            color: "#5478df"
        },
        {
            label: "In Review",
            value: 32,
            color: "#ad8be9"
        },
        {
            label: "Completed",
            value: 48,
            color: "#76c7a1"
        },
        {
            label: "Changes Requested",
            value: 8,
            color: "#efb478"
        }
    ],

    userDistribution: [
        {
            label: "Maker",
            value: 14,
            color: "#5478df"
        },
        {
            label: "Checker",
            value: 8,
            color: "#ad8be9"
        },
        {
            label: "Admin",
            value: 2,
            color: "#76c7a1"
        }
    ],

    recentActivities: [
        {
            user: "Maker01",
            role: "Maker",
            activity: "Submitted CASE-027 for review",
            time: "14 Dec 2026, 10:30",
            status: "Success"
        },
        {
            user: "Checker02",
            role: "Checker",
            activity: "Completed review for CASE-025",
            time: "14 Dec 2026, 09:45",
            status: "Success"
        },
        {
            user: "Admin01",
            role: "Admin",
            activity: "Updated employee role",
            time: "14 Dec 2026, 09:15",
            status: "Success"
        },
        {
            user: "Maker02",
            role: "Maker",
            activity: "Uploaded supporting documents",
            time: "13 Dec 2026, 16:20",
            status: "Success"
        }
    ]
};

// ================= CURRENT USER =================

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

    const statistics = dashboardData.statistics;

    Object.entries(statistics).forEach(([id, value]) => {

        const element = document.getElementById(id);

        if (element) {

            element.textContent =
                String(value).padStart(2, "0");
        }
    });
}

// ================= CASE OVERVIEW =================

function renderCaseOverview() {

    const data = dashboardData.caseOverview;

    const total = data.reduce(
        (sum, item) => sum + item.value,
        0
    );

    const donut =
        document.getElementById("caseDonut");

    const legend =
        document.getElementById("caseLegend");

    document.getElementById("chartTotal").textContent =
        total;

    legend.replaceChildren();

    let currentAngle = 0;

    const segments = [];

    data.forEach(item => {

        const percentage =
            total > 0 ? item.value / total : 0;

        const endAngle =
            currentAngle + percentage * 360;

        segments.push(
            `${item.color} ${currentAngle}deg ${endAngle}deg`
        );

        currentAngle = endAngle;

        // Legend item
        const row = document.createElement("div");

        row.className = "legend-item";

        const dot = document.createElement("span");

        dot.className = "legend-dot";
        dot.style.background = item.color;

        const label = document.createElement("span");

        label.textContent = item.label;

        const value = document.createElement("strong");

        value.textContent = item.value;

        row.append(dot, label, value);

        legend.append(row);
    });

    donut.style.background =
        total > 0
            ? `conic-gradient(${segments.join(", ")})`
            : "#ececf3";
}

// ================= USER DISTRIBUTION =================

function renderUserDistribution() {

    const container =
        document.getElementById("userDistribution");

    const data = dashboardData.userDistribution;

    const total = data.reduce(
        (sum, item) => sum + item.value,
        0
    );

    container.replaceChildren();

    data.forEach(item => {

        const percentage =
            total > 0
                ? item.value / total * 100
                : 0;

        const wrapper = document.createElement("div");

        const label = document.createElement("div");

        label.className = "user-bar-label";

        const name = document.createElement("span");

        name.textContent = item.label;

        const count = document.createElement("strong");

        count.textContent =
            `${item.value} (${percentage.toFixed(1)}%)`;

        label.append(name, count);

        const track = document.createElement("div");

        track.className = "user-bar-track";

        const fill = document.createElement("div");

        fill.className = "user-bar-fill";

        fill.style.width = `${percentage}%`;
        fill.style.background = item.color;

        track.append(fill);

        wrapper.append(label, track);

        container.append(wrapper);
    });
}

// ================= RECENT ACTIVITIES =================

function renderRecentActivities() {

    const tableBody =
        document.getElementById("activityTableBody");

    tableBody.replaceChildren();

    dashboardData.recentActivities.forEach(item => {

        const row = tableBody.insertRow();

        row.insertCell().textContent = item.user;
        row.insertCell().textContent = item.role;
        row.insertCell().textContent = item.activity;
        row.insertCell().textContent = item.time;

        const statusCell = row.insertCell();

        const status = document.createElement("span");

        status.className = "activity-status";
        status.textContent = item.status;

        statusCell.append(status);
    });
}

// ================= INITIALIZE =================

async function initializeDashboard() {

    const authorized = await requireRole("admin");

    if (!authorized) {
        return;
    }

    document.getElementById("adminWorkspace").hidden =
        false;

    renderStatistics();
    renderCaseOverview();
    renderUserDistribution();
    renderRecentActivities();

    window.lucide?.createIcons();

    await loadCurrentUser();

    console.log(
        "Admin Dashboard loaded successfully (Demo mode)"
    );
}

document.addEventListener(
    "DOMContentLoaded",
    initializeDashboard
);
