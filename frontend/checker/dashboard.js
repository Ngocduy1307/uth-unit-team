import { requireRole } from "../services/auth-guard.js";
window.addEventListener("DOMContentLoaded",  async () => {

    // Initialize Lucide icons
    if (window.lucide) {
        window.lucide.createIcons();
    }

    // Temporary demo data
    const statistics = {
        pendingReview: 12,
        inReview: 8,
        changesRequested: 3,
        completedCases: 25
    };

    renderStatistics(statistics);

    console.log("Checker Dashboard loaded successfully");
});

function renderStatistics(data) {

    const total =
        data.pendingReview +
        data.inReview +
        data.changesRequested +
        data.completedCases;

    const format = value =>
        String(value).padStart(2, "0");

    document.getElementById("pendingReview").textContent =
        format(data.pendingReview);

    document.getElementById("inReview").textContent =
        format(data.inReview);

    document.getElementById("changesRequested").textContent =
        format(data.changesRequested);

    document.getElementById("completedCases").textContent =
        format(data.completedCases);

    document.getElementById("totalCases").textContent = total;

    document.getElementById("legendPending").textContent =
        format(data.pendingReview);

    document.getElementById("legendReview").textContent =
        format(data.inReview);

    document.getElementById("legendChanges").textContent =
        format(data.changesRequested);

    document.getElementById("legendCompleted").textContent =
        format(data.completedCases);

    renderChart(data, total);
}

function renderChart(data, total) {

    const chart = document.getElementById("caseChart");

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
document.addEventListener("DOMContentLoaded", () => {

    document.querySelector(".view-all")
        ?.addEventListener("click", () => {
            window.location.href = "./customer-cases.html";
        });
});