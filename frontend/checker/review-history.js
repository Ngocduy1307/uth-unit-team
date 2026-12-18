import { apiRequest } from "../services/api.js";
import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";


const $ = id => document.getElementById(id);
const EMPTY = "—";
const value = v => v == null || v === "" ? EMPTY : String(v);
function put(id, v) { $(id).textContent = value(v); }
function message(text, kind = "") {
    const el = $("pageMessage");
    el.hidden = !text;
    el.textContent = text || "";
    el.className = "wf-message" + (kind ? " " + kind : "");
}
async function ready() {
    try {
        if (!(await requireRole("checker"))) return false;
        try {
            const user = await getCurrentUser();
            put("checkerName", user?.employeeId || "Checker");
        } catch (error) { console.warn("Cannot load current user", error); }
        return true;
    } catch (error) {
        message("Unable to verify session. Sign in again.", "error");
        return false;
    }
}
function status(d) { return String(d?.status || "").trim().toUpperCase(); }
function group(d) {
    const s = status(d);
    if (["PENDING_APPROVAL","PENDING_REVIEW","SUBMITTED"].includes(s)) return "pending";
    if (s === "IN_REVIEW") return "review";
    if (s === "APPROVED") return "approved";
    if (s === "REJECTED") return "rejected";
    if (["RETURNED","CHANGES_REQUESTED"].includes(s)) return "returned";
    if (s === "DRAFT") return "draft";
    return "other";
}
function statusLabel(d) {
    const s = status(d);
    return s ? s.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase()) : EMPTY;
}
function badge(d) {
    const el = document.createElement("span");
    el.className = "wf-badge " + group(d);
    el.textContent = statusLabel(d);
    return el;
}
function caseId(d) { return d?.externalCaseId || d?.id || EMPTY; }
function version(d) { return d?.version == null ? EMPTY : "V" + d.version; }
function date(v) {
    if (!v || Number.isNaN(new Date(v).getTime())) return EMPTY;
    return new Intl.DateTimeFormat("en-GB", { timeZone:"Asia/Ho_Chi_Minh", dateStyle:"short", timeStyle:"short" }).format(new Date(v));
}
function dateKey(v) {
    if (!v || Number.isNaN(new Date(v).getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(v));
    const part = name => parts.find(p => p.type === name)?.value || "";
    return part("year")+"-"+part("month")+"-"+part("day");
}
function query(d) {
    const p = new URLSearchParams({id:d.id});
    if (d.version != null) p.set("version", String(d.version));
    return p.toString();
}
function selected() {
    const p = new URLSearchParams(location.search);
    if (p.has("id")) return { id:p.get("id"), version:p.get("version") };
    try { return JSON.parse(sessionStorage.getItem("checkerSelectedCase")) || {}; }
    catch { return {}; }
}
function selectContext(d) {
    try {
        const u = new URL(location.href);
        u.searchParams.delete("id"); u.searchParams.delete("version");
        if (d) {
            u.searchParams.set("id",d.id);
            if (d.version != null) u.searchParams.set("version",String(d.version));
            sessionStorage.setItem("checkerSelectedCase", JSON.stringify({id:d.id,version:d.version == null ? null : String(d.version)}));
        } else sessionStorage.removeItem("checkerSelectedCase");
        history.replaceState(null,"",u);
    } catch (error) { console.warn("Case context not saved",error); }
}
const sameVersion = (a,b) => a != null && b != null && String(a).replace(/^v/i,"") === String(b).replace(/^v/i,"");
async function dossiers() {
    const data = await apiRequest("/dossiers");
    if (!Array.isArray(data)) throw new Error("Invalid dossier list response");
    return data.filter(d => d && typeof d.id === "string" && d.id);
}
function isRecorded(d) {
    return Boolean(d?.reviewedAt) || ["approved","rejected","returned"].includes(group(d));
}
function sortReviewed(list) {
    return [...list].sort((a,b) => (Date.parse(b.reviewedAt)||0)-(Date.parse(a.reviewedAt)||0));
}
function countGroups(list) {
    const out = { pending:0,review:0,approved:0,rejected:0,returned:0,draft:0,other:0 };
    for (const d of list) out[group(d)]++;
    return out;
}
function emptyRow(tbody, span, text) {
    const tr = document.createElement("tr");
    const td = document.createElement("td"); td.colSpan = span; td.className = "wf-empty"; td.textContent = text;
    tr.append(td); tbody.replaceChildren(tr);
}
function appendRow(tbody, cells) {
    const tr = document.createElement("tr");
    for (const cell of cells) {
        const td = document.createElement("td");
        if (cell instanceof Node) td.append(cell); else td.textContent = value(cell);
        tr.append(td);
    }
    tbody.append(tr);
}
function caseCell(d) {
    const el = document.createElement("div");
    const first = document.createElement("strong"); first.textContent = caseId(d);
    const second = document.createElement("div"); second.className = "wf-note"; second.textContent = value(d.applicantName);
    el.append(first,second); return el;
}
function caseLink(d, page="review-decision.html", label="View") {
    const a = document.createElement("a"); a.href = "./"+page+"?"+query(d); a.textContent = label; return a;
}
window.lucide?.createIcons();


// Page-specific logic
let reviewed=[], loaded=false;
const controls=["searchInput","statusFilter","fromDate","toDate","clearFilters"];
const tbody=$("historyRows");
function render() {
    if(!loaded) return;
    const q=$("searchInput").value.trim().toLowerCase(), filter=$("statusFilter").value;
    const from=$("fromDate").value, to=$("toDate").value;
    if(from && to && from>to){emptyRow(tbody,7,"Invalid date range.");put("resultCount","Start date must not exceed end date.");return;}
    const results=reviewed.filter(d=>{
        const text=[d.id,caseId(d),d.applicantName,d.checkerId,d.checkerComment].filter(Boolean).join(" ").toLowerCase();
        const day=dateKey(d.reviewedAt);
        return (!q||text.includes(q)) &&
          (!filter||(filter==="RETURNED"?group(d)==="returned":status(d)===filter)) &&
          (!from||(day&&day>=from)) && (!to||(day&&day<=to));
    });
    tbody.replaceChildren();
    if(!results.length) emptyRow(tbody,7,"No recorded reviews found.");
    else for(const d of results) appendRow(tbody,[caseCell(d),version(d),d.checkerId,date(d.reviewedAt),badge(d),d.checkerComment,caseLink(d,"review-decision.html","View")]);
    put("resultCount","Showing "+results.length+" of "+reviewed.length+" recorded cases.");
}
async function load() {
    loaded=false; controls.forEach(id=>$(id).disabled=true); $("refreshBtn").disabled=true;
    ["totalReviewed","approvedCount","rejectedCount","returnedCount"].forEach(id=>put(id,null));
    put("resultCount",""); message("Loading review history..."); emptyRow(tbody,7,"Loading...");
    try{
        reviewed=sortReviewed((await dossiers()).filter(isRecorded));
        const c=countGroups(reviewed);
        put("totalReviewed",reviewed.length);put("approvedCount",c.approved);put("rejectedCount",c.rejected);put("returnedCount",c.returned);
        loaded=true; controls.forEach(id=>$(id).disabled=false);message("");render();
    }catch(err){
        reviewed=[];emptyRow(tbody,7,"Unable to load recorded reviews.");message("Unable to load review history: "+err.message,"error");
    }finally{$("refreshBtn").disabled=false;}
}
async function init(){
    if(!await ready())return;
    $("refreshBtn").addEventListener("click",load);
    $("searchInput").addEventListener("input",render);
    for(const id of ["statusFilter","fromDate","toDate"])$(id).addEventListener("change",render);
    $("clearFilters").addEventListener("click",()=>{for(const id of ["searchInput","statusFilter","fromDate","toDate"])$(id).value="";render();});
    await load();
}
init();
