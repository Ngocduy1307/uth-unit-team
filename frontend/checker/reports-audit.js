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
const groups = [
    ["pending","Pending Review"],["review","In Review"],["approved","Approved"],
    ["rejected","Rejected"],["returned","Returned / Changes Requested"],["draft","Draft"],["other","Other / Unknown"]
];
let report=null;
const tbody=$("auditRows");
function renderBars(counts,total){
    const holder=$("statusBars");holder.replaceChildren();
    for(const [key,label] of groups){
        const item=document.createElement("div");
        const line=document.createElement("div");line.className="wf-bar-line";
        const title=document.createElement("span");title.textContent=label;
        const count=document.createElement("strong");count.textContent=counts[key];
        line.append(title,count);
        const track=document.createElement("div");track.className="wf-track";
        const bar=document.createElement("div");bar.style.width=(total?counts[key]/total*100:0)+"%";
        track.append(bar);track.setAttribute("aria-hidden","true");item.append(line,track);holder.append(item);
    }
}
async function load(){
    report=null;$("refreshBtn").disabled=true;$("exportBtn").disabled=true;
    for(const id of ["totalCases","pendingCount","inReviewCount","approvedCount","rejectedCount","returnedCount","draftCount","otherCount","recordedCount","lastRefreshed"])put(id,null);
    message("Loading report...");$("statusBars").textContent="Loading...";emptyRow(tbody,5,"Loading...");
    try{
        const list=await dossiers(), counts=countGroups(list), reviewed=sortReviewed(list.filter(isRecorded));
        const timestamp=new Date().toISOString();
        report={total:list.length,counts,recorded:reviewed.length,timestamp};
        put("totalCases",list.length);put("pendingCount",counts.pending);put("inReviewCount",counts.review);put("approvedCount",counts.approved);
        put("rejectedCount",counts.rejected);put("returnedCount",counts.returned);put("draftCount",counts.draft);put("otherCount",counts.other);put("recordedCount",reviewed.length);put("lastRefreshed",date(timestamp));
        renderBars(counts,list.length);tbody.replaceChildren();
        if(!reviewed.length)emptyRow(tbody,5,"No recorded review information.");
        else for(const d of reviewed.slice(0,10))appendRow(tbody,[caseId(d),d.checkerId,date(d.reviewedAt),badge(d),caseLink(d,"review-decision.html","View")]);
        message("");$("exportBtn").disabled=false;
    }catch(err){
        report=null;$("statusBars").textContent="Report unavailable.";emptyRow(tbody,5,"Unable to load review information.");message("Unable to load report: "+err.message,"error");
    }finally{$("refreshBtn").disabled=false;}
}
function exportSummary(){
    if(!report)return;
    const rows=[["Metric","Count"],["Total cases",report.total],...groups.map(([key,label])=>[label,report.counts[key]]),["Recorded review cases",report.recorded]];
    const csv="\uFEFF"+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="checker-report-"+report.timestamp.slice(0,10)+".csv";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function init(){if(!await ready())return;$("refreshBtn").addEventListener("click",load);$("exportBtn").addEventListener("click",exportSummary);await load();}
init();
