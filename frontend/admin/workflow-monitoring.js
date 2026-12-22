import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const EMPTY = "—";
const pageSize = 5;
const EVENT_LIMIT = 50;
const base = "/admin/workflows";
const panels = {instances:"instancesPanel", incidents:"incidentsPanel", events:"eventsPanel"};
const specs = {
    instances: {total:"totalInstances", body:"instanceTableBody", cols:6, count:"instanceResultCount", source:"instancesSource"},
    incidents: {total:"totalIncidents", body:"incidentTableBody", cols:7, count:"incidentResultCount", source:"incidentsSource"},
    events: {total:"totalEvents", body:"eventTableBody", cols:6, count:"eventResultCount", source:"eventsSource"}
};
const data = {instances:null, incidents:null, events:null};
const errors = {instances:"", incidents:"", events:""};
let currentPage = 1, loading = false;
const STATUS_CLASSES = {
    APPROVED:"wm-status-completed", REJECTED:"wm-status-incident", PENDING_APPROVAL:"wm-status-waiting",
    PENDING_REVIEW:"wm-status-waiting", SUBMITTED:"wm-status-waiting", IN_REVIEW:"wm-status-active",
    CRITICAL:"wm-status-incident", HIGH:"wm-status-incident", ERROR:"wm-status-incident",
    MEDIUM:"wm-status-waiting", WARNING:"wm-status-waiting", LOW:"wm-status-active"
};
const icons = () => window.lucide?.createIcons();
const display = value => value == null || value === "" ? EMPTY : String(value);
const normalize = v => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();
const upper = v => String(v ?? "").toUpperCase();
const label = v => v ? String(v).replaceAll("_"," ").toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()) : "Unknown";
const array = name => data[name]?.[name] ?? [];
const state = item => upper(item.dossierStatus);
function put(id, value) { $(id).textContent = display(value); }
function date(v) {
    if (!v || Number.isNaN(Date.parse(v))) return EMPTY;
    return new Intl.DateTimeFormat("en-GB", {dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(v));
}
function key(item) {
    const k = item.workflowInstanceKey;
    if (typeof k === "string" && /^[1-9]\d*$/.test(k)) return k;
    if (typeof k === "number" && Number.isSafeInteger(k) && k > 0) return String(k);
    if (typeof k === "number" && !Number.isSafeInteger(k)) return "Key requires string format";
    return EMPTY;
}
const caseId = item => item.applicationId || item.dossierId || EMPTY;
function badge(v) {
    const el = document.createElement("span");
    el.className = "wm-badge " + (STATUS_CLASSES[upper(v)] || "wm-status-unknown");
    el.textContent = label(v); return el;
}
function empty(id, cols, text) {
    const body = $(id); body.replaceChildren();
    const cell = body.insertRow().insertCell(); cell.colSpan = cols; cell.className = "wm-empty"; cell.textContent = text;
}
function row(id, values, descriptionColumn = -1) {
    const tr = $(id).insertRow();
    values.forEach((value,i) => {
        const td=tr.insertCell();
        if (value instanceof Node) td.append(value); else td.textContent=display(value);
        if (i===0 && id==="instanceTableBody") td.className="wm-id";
        if (i===descriptionColumn) td.classList.add("wm-description-cell");
    });
}
function viewButton(title, handler) {
    const b = document.createElement("button"); b.type="button"; b.className="wm-view-btn";
    b.setAttribute("aria-label", title);
    const icon=document.createElement("i"); icon.dataset.lucide="eye"; b.append(icon,"View");
    b.addEventListener("click",handler); return b;
}
function total(name) {
    const n = data[name]?.[specs[name].total];
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
const countDisplay = n => n == null ? EMPTY : String(n).padStart(2,"0");
function stats() {
    const list = array("instances");
    put("totalInstances",countDisplay(total("instances")));
    // These cards are dossier status counts, not live Camunda execution states.
    const completeList = data.instances && total("instances") === list.length;
    put("activeInstances",countDisplay(completeList ? list.filter(i=>state(i)==="PENDING_APPROVAL").length : null));
    put("completedInstances",countDisplay(completeList ? list.filter(i=>state(i)==="APPROVED").length : null));
    put("openIncidents",countDisplay(total("incidents")));
    put("incidentTabCount",total("incidents"));
    const available=Object.values(data).filter(Boolean);
    const connections=available.map(x=>x.camundaConnected).filter(x=>typeof x==="boolean");
    const el=$("workflowConnection");
    if (!available.length) {
        el.textContent=loading?"Loading...":"Monitoring unavailable"; el.dataset.state="unavailable";
    } else if (connections.length !== available.length || new Set(connections).size!==1) {
        el.textContent="Camunda status mixed / unknown"; el.dataset.state="unavailable";
    } else {
        el.textContent=connections[0]?"Camunda connected":"Camunda disconnected";
        el.dataset.state=connections[0]?"connected":"unavailable";
    }
}
function sourceText(name) {
    const el=$(specs[name].source), payload=data[name];
    el.dataset.error=String(Boolean(errors[name]));
    if (!payload) {
        el.textContent=errors[name] ? "Unable to load: " + errors[name] : "Loading...";
        return;
    }
    const connection = payload.camundaConnected === true ? "connected" : payload.camundaConnected === false ? "disconnected" : "unknown";
    el.textContent = "Source: " + display(payload.source) + " — Camunda: " + connection + (name==="events" ? " — latest " + EVENT_LIMIT + " requested" : "");
}
function options(id, values, allLabel) {
    const el=$(id), prev=el.value;
    el.replaceChildren(new Option(allLabel,"All"), ...[...new Set(values.map(v=>String(v??"").trim()).filter(Boolean))].sort().map(v=>new Option(label(v),v)));
    if ([...el.options].some(x=>x.value===prev)) el.value=prev; else el.value="All";
}
function unavailable(name) {
    const spec=specs[name];
    sourceText(name);
    if (data[name]) return false;
    empty(spec.body,spec.cols,errors[name] ? "Data unavailable. Use Refresh to retry." : "Loading...");
    put(spec.count,errors[name] ? "Data unavailable" : "Loading...");
    return true;
}
function filtered() {
    const q=normalize($("instanceSearch").value), filter=$("instanceStatusFilter").value;
    return array("instances").filter(i=>normalize([key(i),caseId(i),i.dossierId,i.applicantName,i.currentTask,i.makerId,i.checkerId].join(" ")).includes(q)
        && (filter==="All" || !filter || state(i)===filter))
        .sort((a,b)=>(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0));
}
function renderInstances() {
    if (unavailable("instances")) { $("prevPage").disabled=$("nextPage").disabled=true; put("pageNumber",EMPTY); return; }
    const list=filtered(), pages=Math.max(1,Math.ceil(list.length/pageSize));
    currentPage=Math.max(1,Math.min(currentPage,pages));
    const start=(currentPage-1)*pageSize;
    $("instanceTableBody").replaceChildren();
    if (!list.length) empty("instanceTableBody",6,"No matching workflow records.");
    for (const item of list.slice(start,start+pageSize)) {
        row("instanceTableBody",[key(item),caseId(item),item.currentTask,date(item.submittedAt),badge(state(item)),viewButton("View workflow "+caseId(item),()=>showInstance(item))],2);
    }
    put("instanceResultCount",list.length ? "Showing "+(start+1)+"–"+Math.min(start+pageSize,list.length)+" of "+list.length+" matching records" : "Showing 0 records");
    put("pageNumber",currentPage+" / "+pages);
    $("prevPage").disabled=currentPage===1; $("nextPage").disabled=currentPage>=pages;
    icons();
}
function renderIncidents() {
    if (unavailable("incidents")) return;
    const q=normalize($("incidentSearch").value), severity=$("incidentStatusFilter").value;
    const list=array("incidents").filter(i=>normalize([key(i),caseId(i),i.dossierId,i.incidentType,i.message,i.severity].join(" ")).includes(q)
        && (!severity || severity==="All" || upper(i.severity)===severity))
        .sort((a,b)=>(Date.parse(b.detectedAt)||0)-(Date.parse(a.detectedAt)||0));
    $("incidentTableBody").replaceChildren();
    if (!list.length) empty("incidentTableBody",7,"No matching reported incidents.");
    for (const item of list) row("incidentTableBody",[
        key(item),caseId(item),item.message,label(item.incidentType),date(item.detectedAt),badge(item.severity),
        viewButton("View incident for "+caseId(item),()=>showIncident(item))
    ],2);
    put("incidentResultCount","Showing "+list.length+" matching incidents");
    icons();
}
function eventDescription(item) {
    const parts=[];
    if (item.oldValue != null || item.newValue != null) parts.push("Before: "+display(item.oldValue)+" → After: "+display(item.newValue));
    if (item.reason) parts.push("Reason: "+item.reason);
    return parts.join(" · ") || EMPTY;
}
function renderEvents() {
    if (unavailable("events")) return;
    const q=normalize($("eventSearch").value), type=$("eventTypeFilter").value;
    const list=array("events").filter(i=>normalize([i.id,i.dossierId,i.actorId,i.actorRole,i.action,i.oldValue,i.newValue,i.reason].join(" ")).includes(q)
        && (!type || type==="All" || String(i.action??"").trim()===type))
        .sort((a,b)=>(Date.parse(b.timestamp)||0)-(Date.parse(a.timestamp)||0));
    $("eventTableBody").replaceChildren();
    if (!list.length) empty("eventTableBody",6,"No matching audit events.");
    for (const item of list) row("eventTableBody",[date(item.timestamp),item.actorId,item.dossierId,label(item.action),item.actorRole,eventDescription(item)],5);
    put("eventResultCount","Showing "+list.length+" of "+array("events").length+" returned events");
}
function details(title,subtitle,status,fields,note) {
    put("dialogTitle",title); put("dialogSubtitle",subtitle);
    $("dialogStatus").replaceChildren(document.createTextNode(status[0]+": "),badge(status[1]));
    const container=$("dialogDetails"); container.replaceChildren();
    for (const [name,value] of fields) {
        const item=document.createElement("div"); item.className="wm-detail-item";
        const span=document.createElement("span"); span.textContent=name;
        const strong=document.createElement("strong"); strong.textContent=display(value);
        item.append(span,strong); container.append(item);
    }
    const icon=document.createElement("i"); icon.dataset.lucide="info";
    const text=document.createElement("span"); text.textContent=note;
    $("dialogDescription").replaceChildren(icon,text);
    $("workflowDialog").showModal(); icons();
}
function showInstance(i) {
    details("Workflow Details",key(i),["Dossier status",i.dossierStatus],[
        ["Instance key",key(i)],["Dossier ID",i.dossierId],["Application ID",i.applicationId],
        ["Customer",i.applicantName],["Current task",i.currentTask],["Maker",i.makerId],["Checker",i.checkerId],
        ["Submitted at",date(i.submittedAt)],["Reviewed at",date(i.reviewedAt)],["Updated at",date(i.updatedAt)]
    ],"Source: "+display(data.instances.source)+". Current task is reported by the monitoring API; dossier status is not an independent Camunda execution state.");
}
function showIncident(i) {
    details("Incident Details",caseId(i),["Severity",i.severity],[
        ["Instance key",key(i)],["Dossier ID",i.dossierId],["Application ID",i.applicationId],
        ["Incident type",i.incidentType],["Message",i.message],["Detected at",date(i.detectedAt)]
    ],"Source: "+display(data.incidents.source)+". No resolution status or execution commands are provided by this API.");
}
function tab(name) {
    if (!Object.hasOwn(panels,name)) return;
    for (const [n,id] of Object.entries(panels)) $(id).hidden=n!==name;
    document.querySelectorAll(".wm-tab").forEach(b=>{const active=b.dataset.tab===name;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));});
    icons();
}
function controls() {
    for (const [name,ids] of Object.entries({
        instances:["instanceSearch","instanceStatusFilter","resetInstances"],
        incidents:["incidentSearch","incidentStatusFilter"],
        events:["eventSearch","eventTypeFilter"]
    })) for (const id of ids) $(id).disabled=loading||!data[name];
    $("refreshWorkflow").disabled=loading;
}
function renderAll() { stats(); renderInstances(); renderIncidents(); renderEvents(); controls(); }
async function loadOne(name, suffix="") {
    try {
        const result=await apiRequest(base+"/"+name+suffix);
        if (!result || !Array.isArray(result[name]) || result[name].some(i=>!i||typeof i!=="object")) throw new Error("Unexpected workflow response");
        data[name]=result;
        if(name==="instances") options("instanceStatusFilter",result.instances.map(state),"All Statuses");
        if(name==="incidents") options("incidentStatusFilter",result.incidents.map(i=>upper(i.severity)),"All Severities");
        if(name==="events") options("eventTypeFilter",result.events.map(i=>i.action),"All Events");
    } catch(error) { data[name]=null; errors[name]=error.message||"Request failed"; }
}
async function load() {
    if(loading) return;
    loading=true; currentPage=1;
    for(const name of Object.keys(specs)){data[name]=null;errors[name]="";}
    renderAll();
    try { await Promise.all([loadOne("instances"),loadOne("incidents"),loadOne("events","?limit="+EVENT_LIMIT)]); }
    finally { loading=false; renderAll(); }
}
function bind() {
    document.querySelectorAll(".wm-tab").forEach(b=>b.addEventListener("click",()=>tab(b.dataset.tab)));
    for(const id of ["instanceSearch","instanceStatusFilter"]) $(id).addEventListener(id==="instanceSearch"?"input":"change",()=>{currentPage=1;renderInstances();});
    $("resetInstances").addEventListener("click",()=>{$("instanceSearch").value="";$("instanceStatusFilter").value="All";currentPage=1;renderInstances();});
    $("prevPage").addEventListener("click",()=>{currentPage--;renderInstances();});
    $("nextPage").addEventListener("click",()=>{currentPage++;renderInstances();});
    $("eventSearch").addEventListener("input",renderEvents); $("eventTypeFilter").addEventListener("change",renderEvents);
    $("incidentSearch").addEventListener("input",renderIncidents); $("incidentStatusFilter").addEventListener("change",renderIncidents);
    for(const id of ["closeDialog","doneDialog"]) $(id).addEventListener("click",()=>$("workflowDialog").close());
    $("refreshWorkflow").addEventListener("click",load);
}
async function init() {
    if(!(await requireRole("admin"))) return;
    $("workflowWorkspace").hidden=false; bind(); tab("instances");
    await Promise.all([apiRequest("/auth/me").then(user=>put("adminName",user?.employeeId||"Admin")).catch(()=>{}),load()]);
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init,{once:true}); else init();
