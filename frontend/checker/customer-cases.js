
// ================= DEMO DATA =================

const cases = [
    {
        id: "CASE-027",
        customer: "Nguyen Van A",
        maker: "Maker01",
        version: "V2",
        submittedDate: "2026-12-11",
        status: "Pending Review"
    },
    {
        id: "CASE-026",
        customer: "Tran Thi B",
        maker: "Maker02",
        version: "V1",
        submittedDate: "2026-12-10",
        status: "Pending Review"
    },
    {
        id: "CASE-025",
        customer: "Le Van C",
        maker: "Maker01",
        version: "V1",
        submittedDate: "2026-12-10",
        status: "In Review"
    },
    {
        id: "CASE-024",
        customer: "Pham Thi D",
        maker: "Maker02",
        version: "V2",
        submittedDate: "2026-12-09",
        status: "Changes Requested"
    },
    {
        id: "CASE-023",
        customer: "Hoang Van E",
        maker: "Maker01",
        version: "V1",
        submittedDate: "2026-12-08",
        status: "Pending Review"
    },
    {
        id: "CASE-022",
        customer: "Vo Thi F",
        maker: "Maker03",
        version: "V1",
        submittedDate: "2026-12-07",
        status: "In Review"
    }
];

// ================= STATE =================

let currentPage = 1;
const pageSize = 5;

const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");
const tableBody = document.getElementById("queueTableBody");

const prevPage = document.getElementById("prevPage");
const nextPage = document.getElementById("nextPage");

const statusClasses = {
    "Pending Review": "status-pending",
    "In Review": "status-review",
    "Changes Requested": "status-returned"
};

// ================= STATISTICS =================

function renderStatistics() {

    const counts = {
        pendingCount: "Pending Review",
        reviewCount: "In Review",
        returnedCount: "Changes Requested"
    };

    Object.entries(counts).forEach(([id, status]) => {

        const count = cases.filter(
            item => item.status === status
        ).length;

        document.getElementById(id).textContent =
            String(count).padStart(2, "0");
    });
}

// ================= SEARCH =================

function normalizeText(value) {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

function getFilteredCases() {

    const keyword = normalizeText(searchInput.value);
    const selectedStatus = statusFilter.value;

    return cases.filter(item => {

        const searchableText = normalizeText(
            `${item.id} ${item.customer} ${item.maker}`
        );

        const matchesSearch =
            searchableText.includes(keyword);

        const matchesStatus =
            selectedStatus === "All" ||
            item.status === selectedStatus;

        return matchesSearch && matchesStatus;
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

// ================= RENDER TABLE =================

function renderTable() {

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

        const row = tableBody.insertRow();
        const cell = row.insertCell();

        cell.colSpan = 7;
        cell.className = "empty-state";
        cell.textContent = "No cases found.";

    } else {

        visibleCases.forEach(item => {

            const row = tableBody.insertRow();

            // Case ID
            const idCell = row.insertCell();

            idCell.className = "case-id";
            idCell.textContent = item.id;

            // Customer
            row.insertCell().textContent = item.customer;

            // Maker
            row.insertCell().textContent = item.maker;

            // Frozen version
            const versionCell = row.insertCell();
            const version = document.createElement("span");

            version.className = "version-badge";

            const lockIcon = document.createElement("i");
            lockIcon.dataset.lucide = "lock-keyhole";

            version.append(
                lockIcon,
                `Frozen ${item.version}`
            );

            versionCell.append(version);

            // Submitted date
            row.insertCell().textContent =
                item.submittedDate
                    .split("-")
                    .reverse()
                    .join("/");

            // Status
            const statusCell = row.insertCell();
            const status = document.createElement("span");

            status.className =
                `queue-status ${statusClasses[item.status]}`;

            status.textContent = item.status;

            statusCell.append(status);

            // Action
            const actionCell = row.insertCell();
            const action = document.createElement("a");

            action.className = "queue-action";

            const params = new URLSearchParams({
                id: item.id,
                version: item.version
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

    document.getElementById("resultCount").textContent =
        `Showing ${first}-${last} of ${filteredCases.length} cases`;

    document.getElementById("pageNumber").textContent =
        `${currentPage} / ${totalPages}`;

    prevPage.disabled = currentPage === 1;
    nextPage.disabled = currentPage >= totalPages;

    // Active statistics card
    document.querySelectorAll(".queue-card").forEach(card => {

        const active =
            card.dataset.status === statusFilter.value;

        card.classList.toggle("active", active);
        card.setAttribute("aria-pressed", String(active));
    });

    window.lucide?.createIcons();
}

// ================= EVENTS =================

searchInput.addEventListener("input", () => {
    currentPage = 1;
    renderTable();
});

statusFilter.addEventListener("change", () => {
    currentPage = 1;
    renderTable();
});

document.getElementById("resetFilter")
    .addEventListener("click", () => {

        searchInput.value = "";
        statusFilter.value = "All";
        currentPage = 1;

        renderTable();
    });

document.querySelectorAll(".queue-card").forEach(card => {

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

nextPage.addEventListener("click", () => {

    const totalPages = Math.ceil(
        getFilteredCases().length / pageSize
    );

    if (currentPage < totalPages) {
        currentPage++;
        renderTable();
    }
});

// ================= INITIALIZE =================

renderStatistics();
renderTable();
