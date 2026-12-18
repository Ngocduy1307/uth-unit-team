// Admin Reports & Audit — recorded dossier milestones, not security audit events.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const pageSize = 5;
const zone = "Asia/Ho_Chi_Minh";
const unavailable = "—";
let milestones = [], currentPage = 1, loaded = false, loading = false, loadError = "";

function validDate(value) {
    return typeof value === "string" && value !== "" && Number.isFinite(Date.parse(value));
}
function formatDate(value) {
    return validDate(value) ? new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium", timeStyle: "short", timeZone: zone
    }).format(new Date(value)) : unavailable;
}
function dateKey(value) {
    if (!validDate(value)) return "";
    const fields = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        year:"numeric", month:"2-digit", day:"2-digit", timeZone:zone
    }).formatToParts(new Date(value)).map(p => [p.type,p.value]));
    return fields.year + "-" + fields.month + "-" + fields.day;
}
function label(value) {
    return value ? String(value).toLowerCase().replaceAll("_"," ").replace(/\b\w/g, c => c.toUpperCase()) : "Unknown";
}
function normalize(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();
}
function buildMilestones(dossiers) {
    const seen = new Set(), items = [];
    for (const d of dossiers) {
        if (!d || !d.id || seen.has(String(d.id))) continue;
        seen.add(String(d.id));
        const definitions = [
            ["createdAt","Case Created","Case Management","Maker",d.makerId],
            ["submittedAt","Case Submitted","Case Management","Maker",d.makerId],
            ["reviewedAt","Review Recorded","Review","Checker",d.checkerId]
        ];
        for (const [field, activity, category, assignedRole, staff] of definitions) {
            if (!validDate(d[field])) continue;
            items.push({
                id: d.externalCaseId || d.id,
                dossierId: d.id,
                source: field,
                timestamp: d[field],
                staff: staff || unavailable,
                role: staff ? assignedRole : "Unknown",
                activity,
                category,
                status: String(d.status || "UNKNOWN").toUpperCase(),
                version: d.version ?? unavailable
            });
        }
    }
    return items.sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}
function showMessage(message) {
    $("filterMessage").textContent = message;
    $("filterMessage").hidden = !message;
}
function filtered() {
    const from = $("fromDate").value, to = $("toDate").value;
    if (from && to && from > to) {
        showMessage("From date must not be later than To date.");
        return [];
    }
    showMessage("");
    const q = normalize($("searchInput").value), role = $("roleFilter").value;
    const category = $("categoryFilter").value, status = $("statusFilter").value;
    return milestones.filter(item => {
        const date = dateKey(item.timestamp);
        return normalize([item.id,item.dossierId,item.staff,item.role,item.activity,item.category,label(item.status)].join(" ")).includes(q)
            && (role === "All" || item.role === role)
            && (category === "All" || item.category === category)
            && (status === "All" || item.status === status)
            && (!from || date >= from) && (!to || date <= to);
    });
}
function renderStatistics() {
    const counts = {
        totalActivities: milestones.length,
        successfulActivities: milestones.filter(x => x.source === "submittedAt").length,
        failedActivities: milestones.filter(x => x.source === "reviewedAt").length
    };
    for (const [id,n] of Object.entries(counts)) $(id).textContent = loaded ? String(n).padStart(2,"0") : unavailable;
}
function emptyTable(message) {
    const body = $("auditTableBody");
    body.replaceChildren();
    const cell = body.insertRow().insertCell();
    cell.colSpan = 8;
    cell.className = "ra-empty";
    cell.textContent = message;
}
function addCell(row, value, className) {
    const td = row.insertCell();
    if (className) td.className = className;
    if (value instanceof Node) td.append(value);
    else td.textContent = String(value ?? unavailable);
}
function roleBadge(role) {
    const el = document.createElement("span");
    el.className = "ra-role " + (role === "Maker" ? "ra-role-maker" : role === "Checker" ? "ra-role-checker" : "ra-role-unknown");
    el.textContent = role;
    return el;
}
function viewButton(item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ra-view-btn";
    button.setAttribute("aria-label","View milestone for " + item.id);
    const icon = document.createElement("i");
    icon.dataset.lucide = "eye";
    button.append(icon,"View");
    button.addEventListener("click", () => showDetails(item));
    return button;
}
function renderLogs() {
    renderStatistics();
    if (!loaded || loading) {
        emptyTable(loading ? "Loading dossier reports..." : "Dossier report unavailable.");
        showMessage(loadError);
        $("resultCount").textContent = loading ? "Loading..." : "Data unavailable";
        $("pageNumber").textContent = "1 / 1";
        for (const id of ["prevPage","nextPage","exportCsv"]) $(id).disabled = true;
        return;
    }
    const list = filtered(), totalPages = Math.max(1, Math.ceil(list.length/pageSize));
    currentPage = Math.max(1,Math.min(currentPage,totalPages));
    const start = (currentPage-1)*pageSize;
    const body = $("auditTableBody");
    body.replaceChildren();
    if (!list.length) emptyTable("No recorded milestones match your filters.");
    else for (const item of list.slice(start,start+pageSize)) {
        const row = body.insertRow();
        addCell(row,item.id,"ra-log-id");
        addCell(row,formatDate(item.timestamp));
        addCell(row,item.staff);
        addCell(row,roleBadge(item.role));
        addCell(row,item.activity);
        addCell(row,item.category);
        addCell(row,label(item.status));
        addCell(row,viewButton(item));
    }
    $("resultCount").textContent = list.length
        ? "Showing " + (start+1) + "-" + Math.min(start+pageSize,list.length) + " of " + list.length + " milestones"
        : "Showing 0 milestones";
    $("pageNumber").textContent = currentPage + " / " + totalPages;
    $("prevPage").disabled = currentPage === 1;
    $("nextPage").disabled = currentPage >= totalPages;
    $("exportCsv").disabled = !list.length;
    window.lucide?.createIcons();
}
function showDetails(item) {
    $("dialogLogId").textContent = String(item.id);
    $("dialogStatus").textContent = "Current case status: " + label(item.status);
    const details = [
        ["Case ID",item.id], ["Dossier ID",item.dossierId],
        ["Timestamp",formatDate(item.timestamp)], ["Assigned staff",item.staff],
        ["Associated role",item.role], ["Milestone",item.activity],
        ["Current dossier version",item.version], ["Source field",item.source]
    ];
    const container = $("dialogDetails");
    container.replaceChildren();
    for (const [key,value] of details) {
        const box = document.createElement("div");
        box.className = "ra-detail-item";
        const title = document.createElement("span"), content = document.createElement("strong");
        title.textContent = key; content.textContent = String(value);
        box.append(title,content); container.append(box);
    }
    $("dialogDescription").textContent = "The dossier contains a recorded " + item.source + " timestamp. This does not identify the historical actor or establish audit-log completeness.";
    $("auditDialog").showModal();
}
function escapeCsv(value) {
    let s = String(value ?? "");
    if (/^\s*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"','""') + '"';
}
function exportSummary() {
    if (!loaded || loading) return;
    const list = filtered();
    if (!list.length) return;
    const counts = new Map();
    for (const item of list) counts.set(item.activity,(counts.get(item.activity)||0)+1);
    // Aggregate only. Do not export customer, staff or dossier identifiers.
    const rows = [["Milestone","Count"],...counts.entries(),["Total recorded milestones",list.length]];
    const csv = "\uFEFF" + rows.map(row => row.map(escapeCsv).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
    const a = document.createElement("a");
    a.href = url; a.download = "dossier-milestone-summary-" + dateKey(new Date().toISOString()) + ".csv";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
}
async function refreshReport() {
    if (loading) return;
    loading = true; loaded = false; loadError = ""; milestones = []; currentPage = 1;
    $("dataSource").textContent = "Loading...";
    $("refreshReport").disabled = true;
    renderLogs();
    try {
        const data = await apiRequest("/dossiers");
        if (!Array.isArray(data)) throw new Error("Invalid dossier response");
        milestones = buildMilestones(data);
        const status = $("statusFilter");
        const previous = status.value;
        status.replaceChildren(new Option("All Current Statuses","All"), ...[...new Set(milestones.map(x=>x.status))].sort().map(s=>new Option(label(s),s)));
        if ([...status.options].some(o=>o.value===previous)) status.value=previous;
        loaded = true;
        $("dataSource").textContent = "Dossier API";
    } catch (error) {
        console.error("Cannot load dossier reports:",error);
        loadError = "Unable to load dossier reports. Check the backend connection and access permissions, then refresh.";
        $("dataSource").textContent = "API unavailable";
    } finally {
        loading = false;
        $("refreshReport").disabled = false;
        renderLogs();
    }
}
function bindEvents() {
    const update = () => { currentPage=1; renderLogs(); };
    $("searchInput").addEventListener("input",update);
    for (const id of ["roleFilter","categoryFilter","statusFilter","fromDate","toDate"]) $(id).addEventListener("change",update);
    $("resetFilter").addEventListener("click",()=>{
        for (const id of ["searchInput","fromDate","toDate"]) $(id).value="";
        for (const id of ["roleFilter","categoryFilter","statusFilter"]) $(id).value="All";
        update();
    });
    $("prevPage").addEventListener("click",()=>{ if(currentPage>1){currentPage--;renderLogs();} });
    $("nextPage").addEventListener("click",()=>{currentPage++;renderLogs();});
    $("exportCsv").addEventListener("click",exportSummary);
    $("refreshReport").addEventListener("click",refreshReport);
    for (const id of ["closeDialog","doneDialog"]) $(id).addEventListener("click",()=>$("auditDialog").close());
}
async function initializePage() {
    if (!(await requireRole("admin"))) return;
    $("auditWorkspace").hidden = false;
    bindEvents();
    window.lucide?.createIcons();
    await Promise.all([
        refreshReport(),
        apiRequest("/auth/me").then(user=> {
            $("adminName").textContent = user?.employeeId || "Admin";
        }).catch(error=>console.warn("Cannot load admin profile:",error))
    ]);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",initializePage);
else initializePage();
