import { requireRole } from "../services/auth-guard.js?v=20261214c";
window.addEventListener("DOMContentLoaded",  async () => {
    const ok = await requireRole("admin");
    if (!ok) {
        return;
    }

    // Initialize Lucide icons
    if (window.lucide) {
        window.lucide.createIcons();
    }

    // Temporary demo data
    const statistics = {
        totalUsers: 18,
        totalCases: 156,
        pendingReview: 28,
        completedCases: 128
    };

    renderStatistics(statistics);

    console.log("Admin Dashboard loaded successfully");
});

// ================= STATISTICS =================

function renderStatistics(data) {

    document.getElementById("totalUsers").textContent =
        data.totalUsers;

    document.getElementById("totalCases").textContent =
        data.totalCases;

    document.getElementById("pendingReview").textContent =
        data.pendingReview;

    document.getElementById("completedCases").textContent =
        data.completedCases;

    document.getElementById("chartTotal").textContent =
        data.totalCases;

    document.getElementById("legendCompleted").textContent =
        data.completedCases;

    document.getElementById("legendPending").textContent =
        data.pendingReview;

    renderChart(data);
}

// ================= DONUT CHART =================

function renderChart(data) {

    const chart = document.getElementById("caseChart");

    const total =
        data.completedCases + data.pendingReview;

    if (total === 0) {
        chart.style.background = "#e5e7eb";
        return;
    }

    const completedPercentage =
        data.completedCases / total * 100;

    chart.style.background = `
        conic-gradient(
            #a9fa91 0% ${completedPercentage}%,
            #ffd6b8 ${completedPercentage}% 100%
        )
    `;
}
