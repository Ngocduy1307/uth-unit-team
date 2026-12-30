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
function setMessage(text, state = "") {
    setText("dashboardMessage", text);
    $("dashboardMessage").dataset.state = state;
}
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
    td.colSpan = 4;
    td.textContent = message;
    td.style.textAlign = "center";
    tr.append(td);
    tbody.replaceChildren(tr);
}
const roleGroups = [
    { key:"MAKER", label:"Maker", color:"#5478df" },
    { key:"CHECKER", label:"Checker", color:"#ad8be9" },
    { key:"ADMIN", label:"Admin", color:"#76c7a1" },
    { key:"OTHER", label:"Other / Unknown", color:"#a6aaba" }
];
function renderUsers(users) {
    const counts = Object.fromEntries(roleGroups.map(g=>[g.key,0]));
    for (const user of users) {
        const role=String(user.role??"").toUpperCase();
        counts[Object.hasOwn(counts,role)?role:"OTHER"]++;
    }
    setText("totalUsers",String(users.length).padStart(2,"0"));
    const allKnown=users.every(u=>typeof u.isActive==="boolean");
    setText("usersDetail",allKnown?users.filter(u=>u.isActive===true).length+" active accounts":"Account status incomplete");
    const root=$("userDistribution");root.replaceChildren();
    for(const group of roleGroups) {
        if(group.key==="OTHER"&&!counts.OTHER)continue;
        const row=document.createElement("div");
        const label=document.createElement("div");label.className="user-bar-label";
        const name=document.createElement("span");name.textContent=group.label;
        const number=document.createElement("strong");number.textContent=counts[group.key];
        label.append(name,number);
        const track=document.createElement("div");track.className="user-bar-track";
        const fill=document.createElement("div");fill.className="user-bar-fill";
        fill.style.width=(users.length?counts[group.key]/users.length*100:0)+"%";
        fill.style.background=group.color;
        track.append(fill);row.append(label,track);root.append(row);
    }
}
function renderRecentActivities(response) {
    const rows = response.events
        .slice()
        .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
        .slice(0, 5);
    const tbody = $("activityTableBody");
    if (!rows.length) {
        emptyActivity("No returned workflow audit events.");
    } else {
        tbody.replaceChildren();
        for (const item of rows) {
            const row = tbody.insertRow();
            const values = [
                { val: item.actorId, className: "" },
                { val: item.action, className: "" },
                { val: date(item.timestamp), className: "" },
                { val: item.dossierId, className: "col-dossier-id" }
            ];
            for (const { val, className } of values) {
                const cell = row.insertCell();
                if (className) cell.className = className;
                cell.textContent = val == null || val === "" ? UNKNOWN : String(val);
            }
        }
    }
    setText(
        "activitySource",
        "Source: " + (response.source || UNKNOWN) + " — Latest 5 of the " + response.events.length + " returned workflow events."
    );
}
function resetCases(message) {
    setText("totalCases",UNKNOWN);setText("chartTotal",UNKNOWN);
    $("caseDonut").style.background="#ececf3";
    $("caseLegend").textContent=message;
}
function countOf(response,field) {
    const value=response?.[field];
    if(!Number.isSafeInteger(value)||value<0)throw new Error("Invalid "+field+" response");
    return String(value).padStart(2,"0");
}
function workflowSource(response) {
    const connection=response.camundaConnected===true?"connected":response.camundaConnected===false?"disconnected":"unknown";
    return "Source: "+(response.source||UNKNOWN)+" · Camunda "+connection;
}
function validateArray(data,name) {
    if(!Array.isArray(data)||data.some(item=>!item||typeof item!=="object"))throw new Error("Invalid "+name+" response");
    return data;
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
        element.dataset.state = text === "UP" ? "up" : text === "DOWN" ? "down" : "";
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
    if(loading)return;
    loading=true;
    $("refreshDashboard").disabled=true;
    setMessage("Loading dashboard...");
    resetCases("Loading...");
    for(const id of ["totalUsers","activeWorkflows","workflowIncidents"])setText(id,UNKNOWN);
    for(const id of ["usersDetail","workflowsDetail","incidentsDetail"])setText(id,"Loading...");
    setText("userDistribution","Loading staff...");
    emptyActivity("Loading workflow events...");
    setText("activitySource","Loading...");
    const errors=[];
    async function loadPart(name,request,render,onError) {
        try { render(await request()); }
        catch(error) {
            errors.push(name);
            onError();
            console.warn("Cannot load "+name,error);
        }
    }
    try {
        await Promise.all([
            loadSystemHealth(),
            loadPart("cases",()=>apiRequest("/dossiers"),cases=>{
                const list=validateArray(cases,"dossier list");
                if(list.some(item=>typeof item.id!=="string"||!item.id))throw new Error("Invalid dossier ID");
                renderCaseOverview(list);
            },()=>resetCases("Case data unavailable.")),
            loadPart("staff",()=>apiRequest("/admin/users"),users=>{
                renderUsers(validateArray(users,"staff list"));
            },()=>{
                setText("totalUsers",UNKNOWN);setText("usersDetail","Staff API unavailable");setText("userDistribution","Staff data unavailable.");
            }),
            loadPart("workflows",()=>apiRequest("/admin/workflows/instances"),response=>{
                validateArray(response?.instances,"instances");
                setText("activeWorkflows",countOf(response,"totalInstances"));
                setText("workflowsDetail",workflowSource(response));
            },()=>{
                setText("activeWorkflows",UNKNOWN);setText("workflowsDetail","Workflow API unavailable");
            }),
            loadPart("incidents",()=>apiRequest("/admin/workflows/incidents"),response=>{
                validateArray(response?.incidents,"incidents");
                setText("workflowIncidents",countOf(response,"totalIncidents"));
                setText("incidentsDetail",workflowSource(response));
            },()=>{
                setText("workflowIncidents",UNKNOWN);setText("incidentsDetail","Incident API unavailable");
            }),
            loadPart("workflow events",()=>apiRequest("/admin/workflows/events?limit=50"),response=>{
                validateArray(response?.events,"events");renderRecentActivities(response);
            },()=>{
                emptyActivity("Workflow events unavailable.");setText("activitySource","Use Refresh to retry.");
            })
        ]);
        if(errors.length)setMessage("Some data is unavailable: "+errors.join(", ")+". Use Refresh to retry.","error");
        else setMessage("Dashboard data refreshed from backend.","success");
    } finally {
        loading=false;
        $("refreshDashboard").disabled=false;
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
    await Promise.all([loadCurrentUser(),loadDashboard()]);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",initializeDashboard,{once:true});
else initializeDashboard();
