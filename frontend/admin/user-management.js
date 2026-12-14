
// ================= IMPORT =================

import {
    requireRole
} from "../services/auth-guard.js";

import {
    apiRequest
} from "../services/api.js";

// ================= MANAGED ROLES =================

// Admin only manages Maker and Checker accounts.

const MANAGED_ROLES = [
    "Maker",
    "Checker"
];

// ================= DEMO STAFF =================

const staffData = [
    {
        id: "MK001",
        name: "Nguyen Van A",
        role: "Maker",
        branchCode: "HO001",
        branch: "Head Office",
        status: "Active"
    },
    {
        id: "CK001",
        name: "Tran Thi B",
        role: "Checker",
        branchCode: "HO001",
        branch: "Head Office",
        status: "Active"
    },
    {
        id: "MK002",
        name: "Pham Thi D",
        role: "Maker",
        branchCode: "HCM001",
        branch: "HCMC Branch",
        status: "Inactive"
    },
    {
        id: "CK002",
        name: "Hoang Van E",
        role: "Checker",
        branchCode: "HCM001",
        branch: "HCMC Branch",
        status: "Active"
    },
    {
        id: "MK003",
        name: "Vo Thi F",
        role: "Maker",
        branchCode: "HCM001",
        branch: "HCMC Branch",
        status: "Active"
    },
    {
        id: "MK004",
        name: "Le Thi G",
        role: "Maker",
        branchCode: "HO001",
        branch: "Head Office",
        status: "Active"
    },
    {
        id: "CK003",
        name: "Bui Van H",
        role: "Checker",
        branchCode: "HO001",
        branch: "Head Office",
        status: "Inactive"
    },
    {
        id: "MK005",
        name: "Do Thi K",
        role: "Maker",
        branchCode: "HCM001",
        branch: "HCMC Branch",
        status: "Active"
    }
];

// ================= GET MANAGED STAFF =================

// UI restriction only.
// Actual authorization must be enforced by the backend.

function getManagedStaff() {

    return staffData.filter(user =>
        MANAGED_ROLES.includes(user.role)
    );
}

// ================= ROLES =================

const roles = [
    {
        name: "Maker",
        icon: "file-pen",
        description:
            "Create customer cases, upload supporting documents, prepare financial analysis and submit cases for review."
    },
    {
        name: "Checker",
        icon: "clipboard-check",
        description:
            "Independently review documents, financial inputs and affordability analysis, and request corrections when necessary."
    }
];

// ================= PERMISSIONS =================

// Proposed business permissions.

const permissions = [
    {
        name: "Create customer cases",
        maker: true,
        checker: false
    },
    {
        name: "Upload supporting documents",
        maker: true,
        checker: false
    },
    {
        name: "Review and prepare extracted data",
        maker: true,
        checker: false
    },
    {
        name: "Prepare income analysis",
        maker: true,
        checker: false
    },
    {
        name: "Prepare expenses and liabilities",
        maker: true,
        checker: false
    },
    {
        name: "Prepare affordability analysis",
        maker: true,
        checker: false
    },
    {
        name: "Submit cases for review",
        maker: true,
        checker: false
    },
    {
        name: "Review submitted cases",
        maker: false,
        checker: true
    },
    {
        name: "Review supporting documents",
        maker: false,
        checker: true
    },
    {
        name: "Review financial analysis",
        maker: false,
        checker: true
    },
    {
        name: "Review affordability results",
        maker: false,
        checker: true
    },
    {
        name: "Request case corrections",
        maker: false,
        checker: true
    },
    {
        name: "Confirm completed review",
        maker: false,
        checker: true
    }
];

// ================= ORGANIZATIONS =================

const organizations = [
    {
        bankCode: "BANK01",
        bankName: "Demo Bank",
        branchCode: "HO001",
        branchName: "Head Office",
        status: "Active"
    },
    {
        bankCode: "BANK01",
        bankName: "Demo Bank",
        branchCode: "HCM001",
        branchName: "HCMC Branch",
        status: "Active"
    }
];

// ================= STATE =================

let currentPage = 1;

const pageSize = 5;

// ================= DOM ELEMENTS =================

const searchInput =
    document.getElementById("searchInput");

const roleFilter =
    document.getElementById("roleFilter");

const statusFilter =
    document.getElementById("statusFilter");

const tableBody =
    document.getElementById("userTableBody");

const prevPage =
    document.getElementById("prevPage");

const nextPage =
    document.getElementById("nextPage");

const userDialog =
    document.getElementById("userDialog");

const addStaffDialog =
    document.getElementById("addStaffDialog");

const addStaffForm =
    document.getElementById("addStaffForm");

const addStaffError =
    document.getElementById("addStaffError");

const staffMessage =
    document.getElementById("staffMessage");

const panels = {

    staff:
        document.getElementById("staffPanel"),

    roles:
        document.getElementById("rolesPanel"),

    organizations:
        document.getElementById("organizationsPanel")
};

// ================= CURRENT ADMIN =================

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

    const users = getManagedStaff();

    const statistics = {

        totalStaff: users.length,

        activeStaff: users.filter(
            user => user.status === "Active"
        ).length,

        totalMakers: users.filter(
            user => user.role === "Maker"
        ).length,

        totalCheckers: users.filter(
            user => user.role === "Checker"
        ).length
    };

    Object.entries(statistics).forEach(([id, value]) => {

        const element =
            document.getElementById(id);

        if (element) {

            element.textContent =
                String(value).padStart(2, "0");
        }
    });
}

// ================= NORMALIZE TEXT =================

function normalizeText(value) {

    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

// ================= SEARCH & FILTER =================

function getFilteredUsers() {

    const keyword =
        normalizeText(searchInput.value);

    const selectedRole =
        roleFilter.value;

    const selectedStatus =
        statusFilter.value;

    return getManagedStaff().filter(user => {

        const searchableText = normalizeText(
            `${user.id} ${user.name} ${user.branch}`
        );

        const matchesSearch =
            searchableText.includes(keyword);

        const matchesRole =
            selectedRole === "All" ||
            user.role === selectedRole;

        const matchesStatus =
            selectedStatus === "All" ||
            user.status === selectedStatus;

        return matchesSearch &&
               matchesRole &&
               matchesStatus;
    });
}

// ================= CREATE BADGE =================

function createBadge(value, className) {

    const badge =
        document.createElement("span");

    badge.className =
        `um-badge ${className}`;

    badge.textContent = value;

    return badge;
}

// ================= STAFF DETAILS =================

function showUserDetails(user) {

    if (!MANAGED_ROLES.includes(user.role)) {

        return;
    }

    const container =
        document.getElementById("userDetails");

    container.replaceChildren();

    const details = [
        ["Employee ID", user.id],
        ["Full Name", user.name],
        ["Role", user.role],
        ["Branch Code", user.branchCode],
        ["Branch", user.branch],
        ["Status", user.status]
    ];

    details.forEach(([label, value]) => {

        const row =
            document.createElement("div");

        row.className =
            "um-detail-row";

        const name =
            document.createElement("span");

        name.textContent = label;

        const content =
            document.createElement("strong");

        content.textContent = value;

        row.append(name, content);

        container.append(row);
    });

    userDialog.showModal();

    window.lucide?.createIcons();
}

// ================= RENDER STAFF TABLE =================

function renderUsers() {

    const filteredUsers =
        getFilteredUsers();

    const totalPages = Math.max(
        1,
        Math.ceil(
            filteredUsers.length / pageSize
        )
    );

    currentPage = Math.min(
        currentPage,
        totalPages
    );

    const start =
        (currentPage - 1) * pageSize;

    const visibleUsers = filteredUsers.slice(
        start,
        start + pageSize
    );

    tableBody.replaceChildren();

    // Empty state

    if (visibleUsers.length === 0) {

        const row =
            tableBody.insertRow();

        const cell =
            row.insertCell();

        cell.colSpan = 6;

        cell.className = "um-empty";

        cell.textContent =
            "No staff found.";

    } else {

        visibleUsers.forEach(user => {

            const row =
                tableBody.insertRow();

            // Employee ID

            const idCell =
                row.insertCell();

            idCell.className =
                "um-employee-id";

            idCell.textContent =
                user.id;

            // Full Name

            row.insertCell().textContent =
                user.name;

            // Role

            const roleCell =
                row.insertCell();

            roleCell.append(

                createBadge(
                    user.role,
                    `um-role-${user.role.toLowerCase()}`
                )

            );

            // Branch

            row.insertCell().textContent =
                user.branch;

            // Status

            const statusCell =
                row.insertCell();

            statusCell.append(

                createBadge(
                    user.status,
                    `um-status-${user.status.toLowerCase()}`
                )

            );

            // Action

            const actionCell =
                row.insertCell();

            const button =
                document.createElement("button");

            button.type = "button";

            button.className =
                "um-view-btn";

            button.setAttribute(
                "aria-label",
                `View details for ${user.id}`
            );

            const icon =
                document.createElement("i");

            icon.dataset.lucide = "eye";

            button.append(
                icon,
                "View"
            );

            button.addEventListener(
                "click",
                () => showUserDetails(user)
            );

            actionCell.append(button);
        });
    }

    // Result count

    const first =
        filteredUsers.length === 0
            ? 0
            : start + 1;

    const last = Math.min(
        start + pageSize,
        filteredUsers.length
    );

    document.getElementById("resultCount").textContent =
        `Showing ${first}-${last} of ${filteredUsers.length} staff`;

    // Pagination

    document.getElementById("pageNumber").textContent =
        `${currentPage} / ${totalPages}`;

    prevPage.disabled =
        currentPage === 1;

    nextPage.disabled =
        currentPage >= totalPages;

    window.lucide?.createIcons();
}

// ================= RENDER ROLE CARDS =================

function renderRoles() {

    const container =
        document.getElementById("roleCards");

    const users = getManagedStaff();

    container.replaceChildren();

    roles.forEach(role => {

        const card =
            document.createElement("article");

        card.className =
            "um-role-card";

        // Icon

        const iconBox =
            document.createElement("div");

        iconBox.className =
            `um-role-icon um-role-${role.name.toLowerCase()}`;

        const icon =
            document.createElement("i");

        icon.dataset.lucide =
            role.icon;

        iconBox.append(icon);

        // Role name

        const title =
            document.createElement("h3");

        title.textContent =
            role.name;

        // Description

        const description =
            document.createElement("p");

        description.textContent =
            role.description;

        // Assigned staff

        const count = users.filter(
            user => user.role === role.name
        ).length;

        const countLabel =
            document.createElement("strong");

        countLabel.textContent =
            `${count} assigned staff`;

        card.append(
            iconBox,
            title,
            description,
            countLabel
        );

        container.append(card);
    });

    window.lucide?.createIcons();
}

// ================= PERMISSION MATRIX =================

function renderPermissions() {

    const body =
        document.getElementById("permissionTableBody");

    body.replaceChildren();

    permissions.forEach(permission => {

        const row =
            body.insertRow();

        row.insertCell().textContent =
            permission.name;

        ["maker", "checker"].forEach(role => {

            const cell =
                row.insertCell();

            const allowed =
                permission[role];

            const icon =
                document.createElement("i");

            icon.dataset.lucide =
                allowed
                    ? "check"
                    : "minus";

            icon.className =
                allowed
                    ? "um-permission-yes"
                    : "um-permission-no";

            cell.setAttribute(
                "aria-label",
                allowed
                    ? "Allowed"
                    : "Not allowed"
            );

            cell.title =
                allowed
                    ? "Allowed"
                    : "Not allowed";

            cell.append(icon);
        });
    });

    window.lucide?.createIcons();
}

// ================= RENDER ORGANIZATIONS =================

function renderOrganizations() {

    const body =
        document.getElementById("organizationTableBody");

    const users = getManagedStaff();

    body.replaceChildren();

    organizations.forEach(item => {

        const row =
            body.insertRow();

        // Bank Code

        row.insertCell().textContent =
            item.bankCode;

        // Organization

        row.insertCell().textContent =
            item.bankName;

        // Branch Code

        row.insertCell().textContent =
            item.branchCode;

        // Branch Name

        row.insertCell().textContent =
            item.branchName;

        // Staff count

        const staffCount = users.filter(
            user =>
                user.branchCode === item.branchCode
        ).length;

        row.insertCell().textContent =
            staffCount;

        // Status

        const statusCell =
            row.insertCell();

        statusCell.append(

            createBadge(
                item.status,
                `um-status-${item.status.toLowerCase()}`
            )

        );
    });
}

// ================= TAB NAVIGATION =================

function switchTab(tabName) {

    if (!Object.hasOwn(panels, tabName)) {

        return;
    }

    Object.entries(panels).forEach(
        ([name, panel]) => {

            panel.hidden =
                name !== tabName;
        }
    );

    document.querySelectorAll(".um-tab")
        .forEach(button => {

            const active =
                button.dataset.tab === tabName;

            button.classList.toggle(
                "active",
                active
            );

            button.setAttribute(
                "aria-pressed",
                String(active)
            );
        });

    window.lucide?.createIcons();
}

// ================= RESET FILTERS =================

function resetFilters() {

    searchInput.value = "";

    roleFilter.value = "All";

    statusFilter.value = "All";

    currentPage = 1;
}

// ================= BRANCH OPTIONS =================

function renderBranchOptions() {

    const select =
        document.getElementById("newBranch");

    select.replaceChildren();

    const placeholder =
        document.createElement("option");

    placeholder.value = "";

    placeholder.textContent =
        "Select branch";

    select.append(placeholder);

    organizations
        .filter(item => item.status === "Active")
        .forEach(item => {

            const option =
                document.createElement("option");

            option.value =
                item.branchCode;

            option.textContent =
                item.branchName;

            select.append(option);
        });
}

// ================= OPEN ADD STAFF =================

function openAddStaffDialog() {

    renderBranchOptions();

    addStaffForm.reset();

    addStaffError.hidden = true;

    addStaffError.textContent = "";

    staffMessage.hidden = true;

    addStaffDialog.showModal();

    document.getElementById("newEmployeeId").focus();

    window.lucide?.createIcons();
}

// ================= CLOSE ADD STAFF =================

function closeAddStaffDialog() {

    addStaffDialog.close();
}

// ================= SHOW FORM ERROR =================

function showAddStaffError(message) {

    addStaffError.textContent =
        message;

    addStaffError.hidden = false;
}

// ================= HANDLE ADD STAFF =================

function handleAddStaff(event) {

    event.preventDefault();

    const employeeId =
        document.getElementById("newEmployeeId")
            .value.trim().toUpperCase();

    const fullName =
        document.getElementById("newFullName")
            .value.trim();

    const role =
        document.getElementById("newRole").value;

    const branchCode =
        document.getElementById("newBranch").value;

    const status =
        document.getElementById("newStatus").value;

    addStaffError.hidden = true;

    // ================= VALIDATION =================

    // Required fields

    if (!employeeId || !fullName || !role || !branchCode) {

        showAddStaffError(
            "Please complete all required fields."
        );

        return;
    }

    // Employee ID format

    if (!/^[A-Z0-9_-]{2,30}$/.test(employeeId)) {

        showAddStaffError(
            "Employee ID must contain 2-30 letters, numbers, hyphens or underscores."
        );

        return;
    }

    // Full name

    if (fullName.length > 100) {

        showAddStaffError(
            "Full name must not exceed 100 characters."
        );

        return;
    }

    // Only Maker and Checker are allowed

    if (!MANAGED_ROLES.includes(role)) {

        showAddStaffError(
            "Only Maker and Checker accounts are allowed."
        );

        return;
    }

    // Validate status

    if (!["Active", "Inactive"].includes(status)) {

        showAddStaffError(
            "Invalid staff status."
        );

        return;
    }

    // Duplicate employee ID

    const duplicate = staffData.some(user =>

        user.id.toUpperCase() === employeeId

    );

    if (duplicate) {

        showAddStaffError(
            "Employee ID already exists."
        );

        return;
    }

    // Validate branch

    const selectedBranch = organizations.find(item =>

        item.branchCode === branchCode &&
        item.status === "Active"

    );

    if (!selectedBranch) {

        showAddStaffError(
            "Invalid or inactive branch."
        );

        return;
    }

    // ================= NEW STAFF =================

    const newStaff = {

        id: employeeId,

        name: fullName,

        role: role,

        branchCode: selectedBranch.branchCode,

        branch: selectedBranch.branchName,

        status: status
    };

    // Add to demo data only.
    // No backend account is created.

    staffData.unshift(newStaff);

    // Reset filters

    resetFilters();

    // Update all related sections

    renderStatistics();

    renderUsers();

    renderRoles();

    renderOrganizations();

    // Close dialog

    closeAddStaffDialog();

    // Success message

    staffMessage.textContent =
        `${newStaff.id} has been added to the demo staff list.`;

    staffMessage.hidden = false;

    console.log(
        "Demo staff added successfully:",
        newStaff.id
    );
}

// ================= BIND ADD STAFF EVENTS =================

function bindAddStaffEvents() {

    document.getElementById("addStaffBtn")
        .addEventListener(
            "click",
            openAddStaffDialog
        );

    document.getElementById("closeAddStaff")
        .addEventListener(
            "click",
            closeAddStaffDialog
        );

    document.getElementById("cancelAddStaff")
        .addEventListener(
            "click",
            closeAddStaffDialog
        );

    addStaffForm.addEventListener(
        "submit",
        handleAddStaff
    );

    addStaffDialog.addEventListener(
        "close",
        () => {

            addStaffForm.reset();

            addStaffError.hidden = true;

            addStaffError.textContent = "";
        }
    );
}

// ================= BIND EVENTS =================

function bindEvents() {

    // Tab navigation

    document.querySelectorAll(".um-tab")
        .forEach(button => {

            button.addEventListener(
                "click",
                () => switchTab(button.dataset.tab)
            );
        });

    // Search

    searchInput.addEventListener(
        "input",
        () => {

            currentPage = 1;

            renderUsers();
        }
    );

    // Role filter

    roleFilter.addEventListener(
        "change",
        () => {

            currentPage = 1;

            renderUsers();
        }
    );

    // Status filter

    statusFilter.addEventListener(
        "change",
        () => {

            currentPage = 1;

            renderUsers();
        }
    );

    // Reset filters

    document.getElementById("resetFilter")
        .addEventListener("click", () => {

            resetFilters();

            renderUsers();
        });

    // Previous page

    prevPage.addEventListener(
        "click",
        () => {

            if (currentPage > 1) {

                currentPage--;

                renderUsers();
            }
        }
    );

    // Next page

    nextPage.addEventListener(
        "click",
        () => {

            const totalPages = Math.ceil(
                getFilteredUsers().length / pageSize
            );

            if (currentPage < totalPages) {

                currentPage++;

                renderUsers();
            }
        }
    );

    // Close staff details

    document.getElementById("closeDialog")
        .addEventListener("click", () => {

            userDialog.close();
        });

    document.getElementById("doneDialog")
        .addEventListener("click", () => {

            userDialog.close();
        });
}

// ================= INITIALIZE =================

async function initializePage() {

    // Only Admin can access this page.

    const authorized =
        await requireRole("admin");

    if (!authorized) {

        return;
    }

    // Show workspace

    document.getElementById("userWorkspace").hidden =
        false;

    // Render all sections

    renderStatistics();

    renderUsers();

    renderRoles();

    renderPermissions();

    renderOrganizations();

    // Register events

    bindEvents();

    bindAddStaffEvents();

    // Default tab

    switchTab("staff");

    window.lucide?.createIcons();

    // Load logged-in Admin

    await loadCurrentUser();

    console.log(
        "Admin User Management loaded successfully (Demo mode)"
    );
}

document.addEventListener(
    "DOMContentLoaded",
    initializePage
);
