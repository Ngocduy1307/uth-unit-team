import { apiRequest } from "../services/api.js";
import { requireRole } from "../services/auth-guard.js";

const $ = id => document.getElementById(id);

const form = $("createCaseForm");
const amount = $("requestAmount");
const monthlySalary = $("monthlySalary");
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
        input.value = value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    });
}

formatMoneyInput(amount);
formatMoneyInput(monthlySalary);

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

// ================= AUTO IDs =================

function generateApplicationId() {
    return "APP-" + crypto.randomUUID();
}

function generateApplicantId() {
    return "CUS-" + crypto.randomUUID().slice(0, 8).toUpperCase();
}

// ================= CREATE CASE =================

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (submitting || !currentMaker) return;

    showMessage("");

    const caseData = {
        applicationId: generateApplicationId(),
        applicantId: generateApplicantId(),
        applicantName: $("fullName").value.trim(),
        dateOfBirth: $("dateOfBirth").value,
        gender: $("gender").value,
        idNumber: $("idNumber").value.trim(),
        mobilePhone: $("mobilePhone").value.trim(),
        email: $("email").value.trim() || null,
        currentAddress: $("currentAddress").value.trim(),

        employerName: $("employerName").value.trim(),
        workAddress: $("workAddress").value.trim() || null,

        declaredMonthlyIncome: parseMoney(monthlySalary.value),

        references: [
            {
                fullName: $("ref1Name").value.trim(),
                relationship: $("ref1Relationship").value.trim(),
                phone: $("ref1Phone").value.trim()
            },
            {
                fullName: $("ref2Name").value.trim(),
                relationship: $("ref2Relationship").value.trim(),
                phone: $("ref2Phone").value.trim()
            }
        ],

        makerId: currentMaker.id,
        loanProduct: $("applicationType").value,
        requestedAmount: parseMoney(amount.value),
        requestedTenorMonths: Number($("loanTerm").value),
        isShadow: Boolean($("isShadowInput")?.checked),
        shadowTenantId: $("isShadowInput")?.checked ? $("shadowTenantId").value.trim() : null
    };

    if (caseData.isShadow && !caseData.shadowTenantId) {
        showMessage("Vui lòng nhập Mã đơn vị thử nghiệm (Shadow Tenant ID).", "error");
        return;
    }

    const ref1 = caseData.references[0];
    const ref2 = caseData.references[1];

    if (
        !caseData.applicantName ||
        !caseData.dateOfBirth ||
        !caseData.gender ||
        !caseData.idNumber ||
        !caseData.mobilePhone ||
        !caseData.currentAddress ||
        !caseData.employerName ||
        !Number.isSafeInteger(caseData.declaredMonthlyIncome) ||
        caseData.declaredMonthlyIncome <= 0 ||
        !ref1.fullName || !ref1.relationship || !ref1.phone ||
        !ref2.fullName || !ref2.relationship || !ref2.phone ||
        !caseData.makerId ||
        !caseData.loanProduct ||
        !Number.isSafeInteger(caseData.requestedAmount) ||
        caseData.requestedAmount <= 0 ||
        !Number.isInteger(caseData.requestedTenorMonths) ||
        caseData.requestedTenorMonths <= 0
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
        const extraHeaders = caseData.isShadow
            ? {
                "X-Shadow-Mode": "true",
                "X-Shadow-Tenant-Id": caseData.shadowTenantId
            }
            : {};
        const result = await apiRequest("/dossiers", {
            method: "POST",
            headers: extraHeaders,
            body: JSON.stringify(caseData)
        });

        created = true;

        showMessage("Case created successfully!", "success");

        alert(
            "Case created successfully!\n" +
            "Case ID: " + (result?.id ?? "Not returned")
        );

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

$("isShadowInput")?.addEventListener("change", event => {
    const checked = event.target.checked;
    const group = $("shadowTenantGroup");
    if (group) group.hidden = !checked;
    if (!checked && $("shadowTenantId")) {
        $("shadowTenantId").value = "";
    }
});

init();