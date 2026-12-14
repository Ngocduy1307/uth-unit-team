
// ================= DEMO CASE DATA =================

const cases = [
    {
        id: "CASE-027",
        customer: "Nguyen Van A",
        customerId: "CUS-027",
        maker: "Maker01",
        version: "V2",
        submittedDate: "2026-12-11",
        status: "Pending Review",
        employment: "Employed",
        incomeType: "Salary",
        loanAmount: 80000000,
        loanTerm: 24,
        loanPurpose: "Personal Loan",
        documents: {
            total: 6,
            accepted: 5,
            pending: 1,
            flagged: 0
        }
    },
    {
        id: "CASE-026",
        customer: "Tran Thi B",
        customerId: "CUS-026",
        maker: "Maker02",
        version: "V1",
        submittedDate: "2026-12-10",
        status: "Pending Review",
        employment: "Employed",
        incomeType: "Salary",
        loanAmount: 100000000,
        loanTerm: 36,
        loanPurpose: "Personal Loan",
        documents: {
            total: 5,
            accepted: 4,
            pending: 1,
            flagged: 0
        }
    },
    {
        id: "CASE-025",
        customer: "Le Van C",
        customerId: "CUS-025",
        maker: "Maker01",
        version: "V1",
        submittedDate: "2026-12-10",
        status: "In Review",
        employment: "Employed",
        incomeType: "Salary",
        loanAmount: 60000000,
        loanTerm: 24,
        loanPurpose: "Personal Loan",
        documents: {
            total: 6,
            accepted: 6,
            pending: 0,
            flagged: 0
        }
    },
    {
        id: "CASE-024",
        customer: "Pham Thi D",
        customerId: "CUS-024",
        maker: "Maker02",
        version: "V2",
        submittedDate: "2026-12-09",
        status: "Changes Requested",
        employment: "Self-employed",
        incomeType: "Business Income",
        loanAmount: 120000000,
        loanTerm: 36,
        loanPurpose: "Personal Loan",
        documents: {
            total: 7,
            accepted: 5,
            pending: 1,
            flagged: 1
        }
    },
    {
        id: "CASE-023",
        customer: "Hoang Van E",
        customerId: "CUS-023",
        maker: "Maker01",
        version: "V1",
        submittedDate: "2026-12-08",
        status: "Pending Review",
        employment: "Employed",
        incomeType: "Salary",
        loanAmount: 50000000,
        loanTerm: 12,
        loanPurpose: "Personal Loan",
        documents: {
            total: 5,
            accepted: 5,
            pending: 0,
            flagged: 0
        }
    },
    {
        id: "CASE-022",
        customer: "Vo Thi F",
        customerId: "CUS-022",
        maker: "Maker03",
        version: "V1",
        submittedDate: "2026-12-07",
        status: "In Review",
        employment: "Employed",
        incomeType: "Salary",
        loanAmount: 90000000,
        loanTerm: 24,
        loanPurpose: "Personal Loan",
        documents: {
            total: 6,
            accepted: 5,
            pending: 1,
            flagged: 0
        }
    }
];

// ================= GET SELECTED CASE =================

const params = new URLSearchParams(window.location.search);

const selectedId = params.get("id");
const selectedVersion = params.get("version");

const selectedCase = cases.find(item =>
    item.id === selectedId &&
    item.version === selectedVersion
);

// ================= HELPERS =================

function setText(id, value) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = value ?? "--";
    }
}

function formatCurrency(value) {
    return new Intl.NumberFormat("en-US").format(value) + " VND";
}

function formatDate(value) {
    return value.split("-").reverse().join("/");
}

function formatCount(value) {
    return String(value).padStart(2, "0");
}

// ================= EMPTY STATE =================

function showEmptyState() {

    document.getElementById("caseContent").hidden = true;
    document.getElementById("emptyState").hidden = false;

    if (selectedId || selectedVersion) {
        setText(
            "emptyMessage",
            "The selected case or version was not found. Please return to the Review Queue."
        );
    }

    // Remove invalid or outdated selection
    sessionStorage.removeItem("checkerSelectedCase");

    window.lucide?.createIcons();
}

// ================= RENDER CASE =================

function renderCase(item) {

    document.getElementById("emptyState").hidden = true;
    document.getElementById("caseContent").hidden = false;

    // Case banner
    setText("caseId", item.id);
    setText("caseCustomer", item.customer);
    setText("caseVersion", `Frozen ${item.version}`);
    setText("caseStatus", item.status);

    const statusClasses = {
        "Pending Review": "status-pending",
        "In Review": "status-review",
        "Changes Requested": "status-returned"
    };

    document.getElementById("caseStatus").className =
        `status-badge ${statusClasses[item.status] || ""}`;

    // Customer information
    setText("customerName", item.customer);
    setText("customerId", item.customerId);
    setText("employment", item.employment);
    setText("incomeType", item.incomeType);

    // Loan information
    setText("loanAmount", formatCurrency(item.loanAmount));
    setText("loanTerm", `${item.loanTerm} months`);
    setText("loanPurpose", item.loanPurpose);

    // Submission information
    setText("submittedBy", item.maker);
    setText("submittedDate", formatDate(item.submittedDate));
    setText("submissionVersion", `Frozen ${item.version}`);

    // Evidence summary
    setText(
        "totalDocuments",
        formatCount(item.documents.total)
    );

    setText(
        "acceptedDocuments",
        formatCount(item.documents.accepted)
    );

    setText(
        "pendingDocuments",
        formatCount(item.documents.pending)
    );

    setText(
        "flaggedDocuments",
        formatCount(item.documents.flagged)
    );

    // Save selected case context for other Checker pages
    sessionStorage.setItem(
        "checkerSelectedCase",
        JSON.stringify({
            id: item.id,
            version: item.version
        })
    );

    // ================= REVIEW ACTION =================

    const startReview = document.getElementById("startReview");

    const reviewParams = new URLSearchParams({
        id: item.id,
        version: item.version
    });

    startReview.href =
        `./document-review.html?${reviewParams.toString()}`;

    if (item.status === "In Review") {

        setText("reviewButtonLabel", "Continue Review");

    } else if (item.status === "Changes Requested") {

        setText("reviewButtonLabel", "View Documents");

    } else {

        setText("reviewButtonLabel", "Start Review");
    }

    window.lucide?.createIcons();
}

// ================= INITIALIZE =================

if (selectedCase) {
    renderCase(selectedCase);
} else {
    showEmptyState();
}
