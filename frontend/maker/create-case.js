
import { apiRequest } from "../services/api.js";

import { requireRole } from "../services/auth-guard.js";

const $ = id => document.getElementById(id);

const form = $("createCaseForm");
const amount = $("requestAmount");
const livingExpense = $("livingExpense");
const createBtn = $("createBtn");
const cancelBtn = $("cancelBtn");
const message = $("formMessage");

let currentMaker = null;
let submitting = false;

// ================= INITIALIZE =================

async function init() {

    window.lucide?.createIcons();

    createBtn.disabled = true;

    const authorized = await requireRole("maker");

    if (!authorized) return;

    try {

        // Get current authenticated user
        const data = await apiRequest("/auth/me");

        currentMaker = data?.user ?? data;

        if (!currentMaker?.id) {
            throw new Error("Maker information is unavailable.");
        }

        $("makerEmployeeId").textContent =
            currentMaker.employeeId || currentMaker.id;

        createBtn.disabled = false;

    } catch (error) {

        showMessage(
            "Unable to load Maker information: " + error.message,
            "error"
        );

    }
}

// ================= NOTIFICATION =================

function showMessage(text, type = "error") {

    message.textContent = text;
    message.className = type;

}

// ================= FORMAT MONEY =================

function formatMoneyInput(input) {

    input.addEventListener("input", () => {

        const value = input.value.replace(/\D/g, "");

        input.value = value.replace(
            /\B(?=(\d{3})+(?!\d))/g,
            ","
        );

    });

}

formatMoneyInput(amount);
formatMoneyInput(livingExpense);

// Convert formatted amount to number
function parseMoney(value) {

    return Number(value.replaceAll(",", ""));

}

// ================= CANCEL =================

cancelBtn.addEventListener("click", () => {

    if (submitting) return;

    const confirmed = confirm(
        "Are you sure you want to cancel this case?"
    );

    if (confirmed) {

        window.location.href = "./customer-cases.html";

    }

});

// ================= APPLICATION ID =================

function generateApplicationId() {

    return "APP-" + crypto.randomUUID();

}

// ================= CREATE CASE =================

form.addEventListener("submit", async event => {

    event.preventDefault();

    if (submitting || !currentMaker) return;

    showMessage("");

    // Get form values
    const caseData = {

        applicationId: generateApplicationId(),

        applicantId: $("customerId").value.trim(),

        applicantName: $("fullName").value.trim(),

        bankCode: $("bankCode").value.trim().toUpperCase(),

        makerId: currentMaker.id,

        loanProduct: $("applicationType").value,

        requestedAmount: parseMoney(amount.value),

        requestedTenorMonths: Number($("loanTerm").value),

        proposedInterestRate:
            Number($("interestRate").value) / 100,

        monthlyDeclaredLivingExpense:
            parseMoney(livingExpense.value)

    };

    // Validate required fields
    if (
        !caseData.applicantId ||
        !caseData.applicantName ||
        !caseData.bankCode ||
        !caseData.makerId ||
        !caseData.loanProduct ||
        !Number.isSafeInteger(caseData.requestedAmount) ||
        caseData.requestedAmount <= 0 ||
        !Number.isInteger(caseData.requestedTenorMonths) ||
        caseData.requestedTenorMonths <= 0 ||
        $("interestRate").value === "" ||
        !Number.isFinite(caseData.proposedInterestRate) ||
        caseData.proposedInterestRate < 0 ||
        caseData.proposedInterestRate > 1 ||
        livingExpense.value.trim() === "" ||
        !Number.isSafeInteger(caseData.monthlyDeclaredLivingExpense) ||
        caseData.monthlyDeclaredLivingExpense < 0
    ) {

        showMessage(
            "Please complete all required fields correctly.",
            "error"
        );

        return;

    }

    submitting = true;
    createBtn.disabled = true;
    cancelBtn.disabled = true;

    createBtn.textContent = "Creating...";

    let created = false;

    try {

        // POST API: Create dossier
        const result = await apiRequest("/dossiers", {

            method: "POST",

            body: JSON.stringify(caseData)

        });

        created = true;

        showMessage(
            "Case created successfully!",
            "success"
        );

        alert(
            "Case created successfully!\n" +
            "Case ID: " + (result?.id ?? "Not returned")
        );

        // Redirect to Customer Cases
        window.location.href = "./customer-cases.html";

    } catch (error) {

        console.error("Create case error:", error.message);

        showMessage(
            "Unable to create case: " + error.message,
            "error"
        );

    } finally {

        if (!created) {

            submitting = false;
            createBtn.disabled = false;
            cancelBtn.disabled = false;

            createBtn.innerHTML = `
                Create Case
                <i data-lucide="arrow-right"></i>
            `;

            window.lucide?.createIcons();

        }

    }

});

// ================= START =================

init();
