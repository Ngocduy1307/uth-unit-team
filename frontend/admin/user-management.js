import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const unknown = "Unavailable";
const pageSize = 5;
const endpoint = "/admin/users";
const roles = [
    { key: "MAKER", name: "Maker", icon: "file-pen", description: "Prepare dossiers and supporting analysis." },
    { key: "CHECKER", name: "Checker", icon: "clipboard-check", description: "Review submitted dossiers and analysis." },
    { key: "ADMIN", name: "Admin", icon: "shield-check", description: "Manage staff accounts and system operations." }
];
const permissions = [
    ["Read dossier obligations", true, true, true],
    ["Read affordability snapshots", true, true, true],
    ["Read latest affordability snapshot", true, true, true],
    ["Create an obligation", true, false, true],
    ["Evaluate affordability", true, false, true],
    ["Manage staff accounts", false, false, true]
];
let staff = [], banks = [], currentPage = 1, loaded = false, loading = false;
let orgStatus = "loading", editing = null, saving = false, currentUser = null;

const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().trim();
const roleKey = item => String(item.role ?? "").toUpperCase();
const roleName = key => roles.find(r => r.key === key)?.name || key || unknown;
const statusName = item => item.isActive === true ? "Active" : item.isActive === false ? "Inactive" : "Unknown";
const path = item => endpoint + "/" + encodeURIComponent(item.id);
const isSelf = item => Boolean(currentUser && ((currentUser.id && currentUser.id === item.id) || (currentUser.employeeId && currentUser.employeeId === item.employeeId)));
const icons = () => window.lucide?.createIcons();
function cell(row, value, cls) {
    const td = row.insertCell();
    if (cls) td.className = cls;
    if (value instanceof Node) td.append(value);
    else td.textContent = String(value ?? unknown);
}
function empty(id, cols, message) {
    const body = $(id);
    body.replaceChildren();
    const td = body.insertRow().insertCell();
    td.colSpan = cols; td.className = "um-empty"; td.textContent = message;
}
function stats() {
    for (const [id, count] of [
        ["totalStaff", staff.length],
        ["activeStaff", staff.filter(x => x.isActive === true).length],
        ["totalMakers", staff.filter(x => roleKey(x) === "MAKER").length],
        ["totalCheckers", staff.filter(x => roleKey(x) === "CHECKER").length]
    ]) $(id).textContent = loaded ? String(count).padStart(2, "0") : "—";
}
function badge(text, cls) {
    const el = document.createElement("span");
    el.className = "um-badge " + cls; el.textContent = text;
    return el;
}
function date(value) {
    if (!value) return unknown;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? unknown : parsed.toLocaleString("vi-VN");
}
function showDetails(item) {
    const container = $("userDetails");
    container.replaceChildren();
    for (const [label, value] of [
        ["Employee ID", item.employeeId], ["Full name", item.fullName],
        ["Email", item.email], ["Role", roleName(roleKey(item))],
        ["Account status", statusName(item)], ["Created at", date(item.createdAt)],
        ["Updated at", date(item.updatedAt)]
    ]) {
        const row = document.createElement("div");
        row.className = "um-detail-row";
        const name = document.createElement("span"), content = document.createElement("strong");
        name.textContent = label; content.textContent = String(value || unknown);
        row.append(name, content); container.append(row);
    }
    $("userDialog").showModal();
}
function action(label, iconName, handler, disabled = false, cls = "") {
    const button = document.createElement("button");
    button.type = "button"; button.className = "um-view-btn " + cls;
    const icon = document.createElement("i"); icon.dataset.lucide = iconName;
    button.append(icon, label); button.disabled = disabled;
    button.addEventListener("click", handler);
    return button;
}
function renderUsers() {
    stats();
    $("addStaffBtn").disabled = !loaded || loading || saving;
    $("refreshStaff").disabled = loading || saving;
    if (!loaded) {
        empty("userTableBody", 6, loading ? "Loading staff accounts..." : "Staff accounts unavailable.");
        $("resultCount").textContent = loading ? "Loading..." : "Data unavailable";
        $("pageNumber").textContent = "1 / 1";
        $("prevPage").disabled = $("nextPage").disabled = true;
        return;
    }
    const q = normalize($("searchInput").value);
    const role = $("roleFilter").value, status = $("statusFilter").value;
    const list = staff.filter(item =>
        (role === "All" || roleKey(item) === role) &&
        (status === "All" || (status === "active" ? item.isActive === true : item.isActive === false)) &&
        normalize([item.employeeId, item.fullName, item.email, roleName(roleKey(item))].join(" ")).includes(q)
    );
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    currentPage = Math.max(1, Math.min(currentPage, pages));
    const start = (currentPage - 1) * pageSize, body = $("userTableBody");
    body.replaceChildren();
    if (!list.length) empty("userTableBody", 6, staff.length ? "No matching staff accounts." : "No staff accounts found.");
    for (const item of list.slice(start, start + pageSize)) {
        const tr = body.insertRow();
        cell(tr, item.employeeId || unknown, "um-employee-id");
        cell(tr, item.fullName || unknown);
        cell(tr, badge(roleName(roleKey(item)), "um-role-" + roleKey(item).toLowerCase()));
        cell(tr, item.email || "—");
        cell(tr, badge(statusName(item), "um-status-" + statusName(item).toLowerCase()));
        const actions = document.createElement("div");
        actions.className = "um-actions";
        actions.append(action("View", "eye", () => showDetails(item)));
        actions.append(action("Edit", "pencil", () => openEditor(item), saving || !item.id));
        const active = item.isActive === true;
        actions.append(action(active ? "Lock" : "Unlock", active ? "lock" : "lock-open", () => changeStatus(item),
            saving || !item.id || typeof item.isActive !== "boolean" || !currentUser || isSelf(item), active ? "um-lock" : "um-unlock"));
        cell(tr, actions);
    }
    $("resultCount").textContent = list.length ? `Showing ${start + 1}–${Math.min(start + pageSize, list.length)} of ${list.length} accounts` : "Showing 0 accounts";
    $("pageNumber").textContent = currentPage + " / " + pages;
    $("prevPage").disabled = currentPage === 1;
    $("nextPage").disabled = currentPage >= pages;
    icons();
}
function renderRoles() {
    const container = $("roleCards");
    container.replaceChildren();
    for (const role of roles) {
        const card = document.createElement("article");
        card.className = "um-role-card";
        const box = document.createElement("div");
        box.className = "um-role-icon um-role-" + role.key.toLowerCase();
        const icon = document.createElement("i"); icon.dataset.lucide = role.icon; box.append(icon);
        const title = document.createElement("h3"); title.textContent = role.name;
        const desc = document.createElement("p"); desc.textContent = role.description;
        const count = document.createElement("strong");
        count.textContent = loaded ? staff.filter(x => roleKey(x) === role.key).length + " accounts" : "Account count unavailable";
        card.append(box, title, desc, count); container.append(card);
    }
    const body = $("permissionTableBody"); body.replaceChildren();
    for (const [name, ...allowed] of permissions) {
        const tr = body.insertRow(); cell(tr, name);
        for (const permit of allowed) cell(tr, permit ? "Role permitted" : "Role not permitted", permit ? "um-permission-yes" : "um-permission-no");
    }
    icons();
}
async function refreshOrganizations() {
    orgStatus = "loading"; renderOrganizations();
    try {
        const data = await apiRequest("/dossiers");
        if (!Array.isArray(data)) throw new Error("Invalid dossier response");
        const map = new Map();
        for (const item of data) {
            const code = String(item.bankCode ?? "").trim();
            if (!code) continue;
            if (!map.has(code)) map.set(code, new Set());
            for (const id of [item.makerId, item.checkerId]) if (id != null && String(id).trim()) map.get(code).add(String(id).trim());
        }
        banks = [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
        orgStatus = "loaded";
    } catch (error) {
        orgStatus = "error";
    }
    renderOrganizations();
}
function renderOrganizations() {
    if (orgStatus !== "loaded") return empty("organizationTableBody", 6, orgStatus === "loading" ? "Loading bank references..." : "Bank references unavailable.");
    const body = $("organizationTableBody"); body.replaceChildren();
    if (!banks.length) return empty("organizationTableBody", 6, "No bank codes recorded on returned dossiers.");
    for (const [code, ids] of banks) {
        const row = body.insertRow();
        [code, unknown, unknown, unknown, ids.size, "Unknown"].forEach(v => cell(row, v));
    }
}
function switchTab(tab) {
    const panels = {staff: "staffPanel", roles: "rolesPanel", organizations: "organizationsPanel"};
    if (!Object.hasOwn(panels, tab)) return;
    for (const [key, id] of Object.entries(panels)) $(id).hidden = key !== tab;
    document.querySelectorAll(".um-tab").forEach(btn => {
        const active = btn.dataset.tab === tab;
        btn.classList.toggle("active", active); btn.setAttribute("aria-pressed", String(active));
    });
    icons();
}
function message(text, error = false) {
    const el = $("staffMessage");
    el.textContent = text; el.hidden = !text; el.classList.toggle("um-message-error", error);
}
async function refreshStaff(success = "") {
    if (loading) return;
    loading = true; loaded = false; staff = []; currentPage = 1;
    $("dataSource").textContent = "Loading...";
    $("dataSource").dataset.live = "false";
    message(""); renderUsers(); renderRoles();
    try {
        const data = await apiRequest(endpoint);
        if (!Array.isArray(data) || data.some(x => !x || typeof x !== "object" || !x.id)) throw new Error("Invalid staff list response");
        staff = data.slice().sort((a,b) => String(a.employeeId ?? "").localeCompare(String(b.employeeId ?? "")));
        loaded = true;
        $("dataSource").textContent = "Staff API";
        $("dataSource").dataset.live = "true";
        message(success);
    } catch (error) {
        $("dataSource").textContent = "API unavailable";
        message((success ? success + " " : "") + "Unable to refresh staff: " + error.message, true);
    } finally {
        loading = false; renderUsers(); renderRoles();
    }
}
function editorError(text) {
    $("staffFormError").hidden = !text; $("staffFormError").textContent = text;
}
function setEditorBusy(busy) {
    for (const id of ["saveStaff", "cancelEditor", "cancelEditorTop", "deleteStaff", "staffEmployeeId", "staffFullName", "staffEmail", "staffRole", "staffPassword", "staffActive"]) {
        const el = $(id);
        if (el) el.disabled = busy;
    }
    $("staffRole").disabled = busy || Boolean(editing && (!currentUser || isSelf(editing) || roleKey(editing) === "ADMIN"));
    $("staffEmployeeId").readOnly = Boolean(editing);
}
function openEditor(item = null) {
    if (saving || !loaded) return;
    editing = item;
    $("staffForm").reset();
    $("staffEditorTitle").textContent = item ? "Edit Staff" : "Add Staff";
    $("staffEmployeeId").value = item?.employeeId ?? "";
    $("staffFullName").value = item?.fullName ?? "";
    $("staffEmail").value = item?.email ?? "";

    const key = item ? roleKey(item) : "MAKER";
    const isAdminAccount = Boolean(item && key === "ADMIN");

    // Khi mở Edit tài khoản Admin, giữ đúng giá trị hiển thị mà không cho đổi
    const roleSelect = $("staffRole");
    const existingAdminOption = roleSelect.querySelector('option[value="ADMIN"]');
    if (isAdminAccount && !existingAdminOption) {
        const opt = document.createElement("option");
        opt.value = "ADMIN";
        opt.textContent = "Admin";
        roleSelect.append(opt);
    } else if (!isAdminAccount && existingAdminOption) {
        existingAdminOption.remove();
    }
    roleSelect.value = key;

    const canDelete = Boolean(item && !isAdminAccount && !isSelf(item));
    $("deleteStaff").hidden = !canDelete;

    $("staffPassword").required = !item;
    $("passwordHint").textContent = item ? "Leave blank to keep the existing password." : "At least 6 characters.";
    $("initialStatusGroup").hidden = Boolean(item);
    $("staffActive").value = "true";
    editorError("");
    setEditorBusy(false);
    icons();
    $("staffEditor").showModal();
}
async function saveStaff(event) {
    event.preventDefault();
    if (saving || !loaded) return;
    const employeeId = $("staffEmployeeId").value.trim();
    const fullName = $("staffFullName").value.trim();
    const password = $("staffPassword").value;
    const role = $("staffRole").value;
    const email = $("staffEmail").value.trim();
    if (!employeeId || !fullName || (!editing && !roles.some(r=>r.key===role)) || (!editing && password.length < 6) || (password && password.length < 6)) {
        editorError("Enter all required fields and a password of at least 6 characters."); return;
    }
    const item = editing;
    const payload = {fullName, email};
    if (!item || (currentUser && !isSelf(item) && role && role !== roleKey(item))) payload.role = role;
    if (password) payload.password = password;
    if (!item) {
        payload.employeeId = employeeId;
        payload.isActive = $("staffActive").value === "true";
    }
    saving = true; setEditorBusy(true); editorError(""); renderUsers();
    try {
        await apiRequest(item ? path(item) : endpoint, { method: item ? "PUT" : "POST", body: JSON.stringify(payload) });
        $("staffPassword").value = "";
        $("staffEditor").close();
        await refreshStaff(item ? "Staff account updated." : "Staff account created.");
    } catch (error) {
        editorError(error.message || "Unable to save account.");
    } finally {
        saving = false; setEditorBusy(false); renderUsers();
    }
}
async function changeStatus(item) {
    if (saving || !loaded || !currentUser || isSelf(item) || typeof item.isActive !== "boolean") return;
    const next = !item.isActive;
    if (!window.confirm(`${next ? "Unlock" : "Lock"} account ${item.employeeId}?`)) return;
    saving = true; renderUsers(); message("");
    try {
        await apiRequest(path(item) + "/status", {method: "PATCH", body: JSON.stringify({isActive: next})});
        await refreshStaff(next ? "Staff account unlocked." : "Staff account locked.");
    } catch (error) {
        message(error.message || "Unable to update account status.", true);
    } finally {
        saving = false; renderUsers();
    }
}
async function deleteStaff() {
    if (saving || !loaded || !editing || roleKey(editing) === "ADMIN" || isSelf(editing)) return;
    const item = editing;
    if (!window.confirm(`Are you sure you want to delete account "${item.employeeId}"? This action cannot be undone.`)) return;

    saving = true;
    setEditorBusy(true);
    editorError("");
    renderUsers();
    try {
        await apiRequest(path(item), { method: "DELETE" });
        $("staffEditor").close();
        await refreshStaff("Staff account deleted.");
    } catch (error) {
        editorError(error.message || "Unable to delete account.");
    } finally {
        saving = false;
        setEditorBusy(false);
        renderUsers();
    }
}
function bindEvents() {
    document.querySelectorAll(".um-tab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    const update = () => { currentPage = 1; renderUsers(); };
    $("searchInput").addEventListener("input", update);
    for (const id of ["roleFilter","statusFilter"]) $(id).addEventListener("change", update);
    $("resetFilter").addEventListener("click", () => {
        $("searchInput").value = ""; $("roleFilter").value = $("statusFilter").value = "All"; update();
    });
    $("prevPage").addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderUsers(); } });
    $("nextPage").addEventListener("click", () => { currentPage++; renderUsers(); });
    $("refreshStaff").addEventListener("click", () => { refreshStaff(); refreshOrganizations(); });
    $("addStaffBtn").addEventListener("click", () => openEditor());
    for (const id of ["closeDialog","doneDialog"]) $(id).addEventListener("click", () => $("userDialog").close());
    for (const id of ["cancelEditor","cancelEditorTop"]) $(id).addEventListener("click", () => { if (!saving) $("staffEditor").close(); });
    $("staffEditor").addEventListener("cancel", event => { if (saving) event.preventDefault(); });
    $("staffEditor").addEventListener("close", () => { $("staffPassword").value = ""; });
    $("staffForm").addEventListener("submit", saveStaff);
    $("deleteStaff").addEventListener("click", deleteStaff);
}
async function initializePage() {
    if (!(await requireRole("admin"))) return;
    $("userWorkspace").hidden = false;
    bindEvents(); switchTab("staff");
    await Promise.all([
        refreshStaff(), refreshOrganizations(),
        apiRequest("/auth/me").then(user => {
            currentUser = user?.id || user?.employeeId ? user : null;
            $("adminName").textContent = user?.employeeId || "Admin";
            renderUsers();
        }).catch(() => { currentUser = null; })
    ]);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializePage);
else initializePage();
