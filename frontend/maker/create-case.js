
document.addEventListener("DOMContentLoaded", () => {

    // Initialize icons
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const $ = id => document.getElementById(id);

    const form = $("createCaseForm");
    const amount = $("requestAmount");

    // Format loan amount
    amount.addEventListener("input", () => {

        const value = amount.value.replace(/\D/g, "");

        amount.value = value.replace(
            /\B(?=(\d{3})+(?!\d))/g,
            ","
        );

    });

    // Cancel
    $("cancelBtn").addEventListener("click", () => {

        const confirmed = confirm(
            "Are you sure you want to cancel this case?"
        );

        if (confirmed) {
            window.location.href = "./dashboard.html";
        }

    });

    // Create case
    form.addEventListener("submit", event => {

        event.preventDefault();

        const caseData = {

            caseId: "DEMO-" + Date.now(),

            fullName: $("fullName").value.trim(),

            customerId: $("customerId").value.trim(),

            phone: $("phone").value.trim(),

            applicationType: $("applicationType").value,

            requestAmount: Number(
                amount.value.replaceAll(",", "")
            ),

            loanTerm: Number($("loanTerm").value),

            purpose: $("purpose").value,

            notes: $("notes").value.trim(),

            status: "Draft",

            createdAt: new Date().toISOString()

        };

        // Validate required fields
        if (
            !caseData.fullName ||
            !caseData.customerId ||
            !caseData.applicationType ||
            !Number.isSafeInteger(caseData.requestAmount) ||
            caseData.requestAmount <= 0 ||
            !caseData.loanTerm
        ) {
            alert("Please complete all required fields correctly.");
            return;
        }

        // Demo notification
        alert(
            "Demo case created successfully!\n" +
            "Case ID: " + caseData.caseId
        );

        // TODO: Connect Create Case API

        // Redirect after successful API response
        // window.location.href =
        //     "./document-upload.html?caseId=" +
        //     encodeURIComponent(caseData.caseId);

    });

});
