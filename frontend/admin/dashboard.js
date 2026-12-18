// Admin Dashboard — data returned by confirmed backend APIs.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const UNKNOWN = "—";
const groups = [
    { key:"draft", label:"Draft / In Progress", color:"#5478df" },
    { key:"pending", label:"Pending Review", color:"#f3bf80" },
    { key:"review", label:"In Review", color:"#ad8be9" },
    { key:"approved", label:"Approved", color:"#76c7a1" },
    { key:"rejected", label:"Rejected", color:"#e78a98" },
    { key:"returned", label:"Changes Requested / Returned", color:"#efb478" },
    { key:"other", label:"Other Status", color:"#a6aaba" }
];
let loading = false;

function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = value == null || value === "" ? UNKNOWN : String(value);
}
function setMessage(text) { setText("dashboardMessage", text); }
function state(item) { return String(item?.status || "").trim().toUpperCase(); }
function bucket(item) {
    const status = state(item);
    if (["DRAFT","IN_PROGRESS"].includes(status)) return "draft";
    if (["PENDING_APPROVAL","PENDING_REVIEW","SUBMITTED"].includes(status)) return "pending";
    if (status === "IN_REVIEW") return "review";
    if (status === "APPROVED") return "approved";
    if (status === "REJECTED") return "rejected";
    if (["CHANGES_REQUESTED","RETURNED"].includes(status)) return "returned";
    return "other";
}
function date(value) {
    if (!value || Number.isNaN(new Date(value).getTime())) return UNKNOWN;
    return new Intl.DateTimeFormat("en-GB", {
        dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Ho_Chi_Minh"
    }).format(new Date(value));
}
async function loadCurrentUser() {
    try {
        const user = await apiRequest("/auth/me");
        const label = user?.employeeId || "Admin";
        setText("adminName", label);
        setText("welcomeName", label);
    } catch (error) {
        console.error("Cannot load admin profile:", error);
    }
}
function renderCaseOverview(cases) {
    const total = cases.length;
    const counts = Object.fromEntries(groups.map(g=>[g.key,0]));
    cases.forEach(item=>counts[bucket(item)]++);
    setText("totalCases", String(total).padStart(2,"0"));
    setText("chartTotal", total);
    const legend = $("caseLegend");
    legend.replaceChildren();
    let angle = 0;
    const segments = [];
    for (const group of groups) {
        const count = counts[group.key];
        if (total && count) {
            const nextAngle = angle + (count / total) * 360;
            segments.push(group.color + " " + angle + "deg " + nextAngle + "deg");
            angle = nextAngle;
        }
        const row = document.createElement("div");
        row.className = "legend-item";
        const dot = document.createElement("span");
        dot.className = "legend-dot"; dot.style.background = group.color;
        const label = document.createElement("span"); label.textContent = group.label;
        const number = document.createElement("strong"); number.textContent = count;
        row.append(dot,label,number); legend.append(row);
    }
    $("caseDonut").style.background = segments.length
        ? "conic-gradient(" + segments.join(", ") + ")" : "#ececf3";
}
function emptyActivity(message) {
    const tbody = $("activityTableBody");
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5; td.textContent = message; td.style.textAlign = "center";
    tr.append(td); tbody.replaceChildren(tr);
}
function activities(cases) {
    const list = [];
    for (const dossier of cases) {
        const id = dossier.externalCaseId || dossier.id || UNKNOWN;
        // These timestamps are dossier fields, not a complete audit log.
        if (dossier.submittedAt && Number.isFinite(Date.parse(dossier.submittedAt))) {
            list.push({
                user:dossier.makerId || UNKNOWN, role:"Maker",
                activity:"Submission recorded · "+id,
                time:dossier.submittedAt, status:"Recorded"
            });
        }
        if (dossier.reviewedAt && Number.isFinite(Date.parse(dossier.reviewedAt))) {
            list.push({
                user:dossier.checkerId || UNKNOWN, role:"Checker",
                activity:"Review recorded · "+id,
                time:dossier.reviewedAt, status:"Recorded"
            });
        }
    }
    return list.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)).slice(0,5);
}
function renderRecentActivities(cases) {
    const rows = activities(cases);
    const tbody = $("activityTableBody");
    if (!rows.length) { emptyActivity("No recorded case activities."); return; }
    tbody.replaceChildren();
    for (const item of rows) {
        const row = tbody.insertRow();
        row.insertCell().textContent = item.user;
        row.insertCell().textContent = item.role;
        row.insertCell().textContent = item.activity;
        row.insertCell().textContent = date(item.time);
        const status = document.createElement("span");
        status.className = "activity-status"; status.textContent = item.status;
        row.insertCell().append(status);
    }
}
function resetCases(message) {
    setText("totalCases",UNKNOWN);setText("chartTotal",UNKNOWN);
    $("caseDonut").style.background="#ececf3";
    $("caseLegend").textContent=message;
    emptyActivity(message);
}
// Health endpoints are independent of the dossier list.
async function loadSystemHealth() {
    const camundaItem = [...document.querySelectorAll(".system-health-item")]
        .find(item => item.querySelector("strong")?.textContent.trim() === "Workflow Engine");

    const camunda = $("camundaHealth") || camundaItem?.querySelector(".health-status");

    function update(element, text, detail = "") {
        if (!element) return;
        element.textContent = text;
        element.title = detail;
    }

    update($("backendHealth"), "Checking...");
    update(camunda, "Checking...");

    const [backend, workflow] = await Promise.allSettled([
        apiRequest("/health"),
        apiRequest("/health/camunda")
    ]);

    if (backend.status === "fulfilled") {
        const state = String(backend.value?.status || "").toUpperCase();
        update($("backendHealth"), state === "UP" ? "UP" : state === "DOWN" ? "DOWN" : "Unknown");
    } else {
        console.error("Backend health request:", backend.reason);
        update($("backendHealth"), "Unavailable");
    }

    if (workflow.status === "fulfilled") {
        const data = workflow.value;
        const state = data?.connected === true && data?.status === "UP"
            ? "UP" : data?.connected === false && data?.status === "DOWN"
                ? "DOWN" : "Unknown";
        update(camunda, state, data?.connected === true
            ? [
                data.gatewayVersion != null ? "Gateway: " + data.gatewayVersion : "",
                data.clusterSize != null ? "Cluster size: " + data.clusterSize : "",
                data.partitions != null ? "Partitions: " + data.partitions : "",
                data.replicationFactor != null ? "Replication: " + data.replicationFactor : ""
            ].filter(Boolean).join(" | ")
            : "Camunda connection status reported by backend.");
    } else {
        console.error("Camunda health request:", workflow.reason);
        update(camunda, "Unavailable");
    }
}

async function loadDashboard() {
    if (loading) return;
    loading = true;
    $("refreshDashboard").disabled = true;
    setMessage("Loading dashboard...");
    const healthPromise = loadSystemHealth();
    resetCases("Loading...");
    try {
        const cases = await apiRequest("/dossiers");
        if (!Array.isArray(cases)) throw new Error("Unexpected dossier response");
        const valid = cases.filter(item=>item && typeof item.id==="string" && item.id);
        // Invalid rows are not silently counted or shown as empty.
        if (valid.length !== cases.length) throw new Error("Invalid entries in dossier response");
        renderCaseOverview(valid);
        renderRecentActivities(valid);
        setMessage("Loaded "+valid.length+" cases from backend. Staff and workflow statistics unavailable.");
    } catch (error) {
        console.error("Cannot load dashboard:",error);
        resetCases("Case data unavailable.");
        setMessage("Unable to load case data: "+error.message);
    } finally {
        await healthPromise;
        loading = false;
        $("refreshDashboard").disabled = false;
        window.lucide?.createIcons();
    }
}
async function initializeDashboard() {
    try {
        if (!(await requireRole("admin"))) return;
    } catch (error) {
        console.error("Cannot verify admin session",error);
        return;
    }
    $("adminWorkspace").hidden = false;
    $("refreshDashboard").addEventListener("click", loadDashboard);
    // No verified user-list or workflow monitoring endpoints: retain unknown state.
    await Promise.all([loadCurrentUser(),loadDashboard()]);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",initializeDashboard,{once:true});
else initializeDashboard();
