document.addEventListener("DOMContentLoaded", () => {

    // Initialize icons
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const form = document.getElementById("createCaseForm");
    const cancelBtn = document.getElementById("cancelBtn");

    // Cancel button
    cancelBtn.addEventListener("click", () => {

        const confirmed = confirm(
            "Are you sure you want to cancel this case?"
        );

        if (confirmed) {
            window.location.href = "dashboard.html";
        }

    });

    // Create case
    form.addEventListener("submit", (event) => {

        event.preventDefault();

        const caseData = {

            caseId: "DEMO-" + Date.now(),

            fullName:
                document.getElementById("fullName").value.trim(),

            customerId:
                document.getElementById("customerId").value.trim(),

            phone:
                document.getElementById("phone").value.trim(),

            email:
                document.getElementById("email").value.trim(),

            applicationType:
                document.getElementById("applicationType").value,

            requestAmount:
                Number(document.getElementById("requestAmount").value),

            loanTerm:
                Number(document.getElementById("loanTerm").value),

            purpose:
                document.getElementById("purpose").value.trim(),

            notes:
                document.getElementById("notes").value.trim(),

            status: "Draft",

            createdAt: new Date().toISOString()

        };

        // Validate required information
        if (
            !caseData.fullName ||
            !caseData.customerId ||
            !caseData.applicationType ||
            caseData.requestAmount <= 0 ||
            !caseData.loanTerm
        ) {
            alert("Please complete all required fields.");
            return;
        }

        // Demo notification
        alert(
            "Demo case created successfully!\n" +
            "Case ID: " + caseData.caseId
        );

        // Enable after Document Upload is implemented
        // window.location.href = "document-upload.html";

    });

});