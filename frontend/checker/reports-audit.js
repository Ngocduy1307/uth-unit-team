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
function date(v) {
    if (!v || Number.isNaN(Date.parse(v))) return EMPTY;
    return new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",dateStyle:"short",timeStyle:"medium"}).format(new Date(v));
}
async function dossiers() {
    const data = await apiRequest("/dossiers");
    if (!Array.isArray(data)) throw new Error("Invalid dossier list response");
    return data.filter(d => d && typeof d.id === "string" && d.id);
}
function isRecorded(d) {
    return Boolean(d?.reviewedAt) || ["approved","rejected","returned"].includes(group(d));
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
async function loadSummary(){
    report=null;$("refreshBtn").disabled=true;$("exportBtn").disabled=true;
    for(const id of ["totalCases","pendingCount","inReviewCount","approvedCount","rejectedCount","returnedCount","draftCount","otherCount","recordedCount","lastRefreshed"])put(id,null);
    message("Loading report...");$("statusBars").textContent="Loading...";
    try{
        const list=await dossiers(), counts=countGroups(list), reviewed=list.filter(isRecorded);
        const timestamp=new Date().toISOString();
        report={total:list.length,counts,recorded:reviewed.length,timestamp};
        put("totalCases",list.length);put("pendingCount",counts.pending);put("inReviewCount",counts.review);put("approvedCount",counts.approved);
        put("rejectedCount",counts.rejected);put("returnedCount",counts.returned);put("draftCount",counts.draft);put("otherCount",counts.other);put("recordedCount",reviewed.length);put("lastRefreshed",date(timestamp));
        renderBars(counts,list.length);
        message("");$("exportBtn").disabled=false;
    }catch(err){
        report=null;$("statusBars").textContent="Report unavailable.";message("Unable to load report: "+err.message,"error");
    }
}
function exportSummary(){
    if(!report)return;
    const rows=[["Metric","Count"],["Total cases",report.total],...groups.map(([key,label])=>[label,report.counts[key]]),["Recorded review cases",report.recorded]];
    const csv="\uFEFF"+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="checker-report-"+report.timestamp.slice(0,10)+".csv";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// Audit logs are fetched independently of the dossier summary.
const pageSize=20;
const filterIds=["dossierFilter","actorFilter","actionFilter","fromDate","toDate"];
let audit=null,auditLoading=false,filters={},currentPage=0,refreshing=false;
function auditMessage(text,kind=""){
    const el=$("auditMessage");el.textContent=text;el.hidden=!text;
    el.className="wf-message wf-audit-message"+(kind?" "+kind:"");
}
function readFilters(){
    return {
        dossierId:$("dossierFilter").value.trim(),actorId:$("actorFilter").value.trim(),
        action:$("actionFilter").value.trim(),fromDate:$("fromDate").value,toDate:$("toDate").value
    };
}
function auditPath(page){
    const params=new URLSearchParams({page:String(page),size:String(pageSize)});
    for(const [key,v] of Object.entries(filters))if(v)params.set(key,v);
    return "/audit-logs?"+params.toString();
}
function validateAudit(data){
    if(!data||!Array.isArray(data.content)||data.content.some(x=>!x||typeof x!=="object"||Array.isArray(x)))throw Error("Invalid audit log response");
    for(const key of ["page","size","totalElements","totalPages"])
        if(!Number.isSafeInteger(data[key])||data[key]<0)throw Error("Invalid audit pagination");
    if(data.size<1||data.content.length>data.size||typeof data.last!=="boolean")throw Error("Invalid audit pagination");
    return data;
}
function renderAudit(){
    for(const id of [...filterIds,"applyFilter","resetFilter"])$(id).disabled=auditLoading;
    if(!audit||auditLoading){
        emptyRow(tbody,8,auditLoading?"Loading audit logs...":"Audit logs unavailable.");
        put("auditCount",auditLoading?"Loading...":"Data unavailable");
        put("pageNumber",null);$("prevPage").disabled=true;$("nextPage").disabled=true;return;
    }
    tbody.replaceChildren();
    if(!audit.content.length)emptyRow(tbody,8,"No audit logs found for these filters.");
    for(const item of audit.content){
        const button=document.createElement("button");
        button.type="button";button.className="wf-btn";button.textContent="View";
        button.setAttribute("aria-label","View audit event "+value(item.id));
        button.addEventListener("click",()=>showDetails(item));
        appendRow(tbody,[item.dossierId,date(item.createdAt),item.actorId,item.actorRole,item.action,item.entityName,item.fieldName,button]);
    }
    const start=audit.page*audit.size;
    put("auditCount",audit.content.length?"Showing "+(start+1)+"–"+(start+audit.content.length)+" of "+audit.totalElements+" logs":"Showing 0 logs ("+audit.totalElements+" matching)");
    put("pageNumber",(audit.page+1)+" / "+Math.max(1,audit.totalPages));
    $("prevPage").disabled=audit.page===0;$("nextPage").disabled=audit.last||audit.page+1>=audit.totalPages;
}
function showDetails(item){
    put("auditId",item.id);
    const details=[
        ["Dossier ID",item.dossierId],["Action",item.action],["Actor ID",item.actorId],["Role",item.actorRole],
        ["Entity",item.entityName],["Entity ID",item.entityId],["Field",item.fieldName],["Timestamp",date(item.createdAt)],
        ["Old value",item.oldValue,true],["New value",item.newValue,true],["Reason",item.reason,true]
    ];
    const holder=$("auditDetails");holder.replaceChildren();
    for(const [label,v,long] of details){
        const box=document.createElement("div");if(long)box.className="wf-long-detail";
        const dt=document.createElement("dt"),dd=document.createElement("dd");
        dt.textContent=label;dd.textContent=value(v);box.append(dt,dd);holder.append(box);
    }
    if(!$("auditDialog").open)$("auditDialog").showModal();
}
async function loadAudit(page=currentPage){
    if(auditLoading)return;
    auditLoading=true;audit=null;auditMessage("");renderAudit();
    try{
        let response=validateAudit(await apiRequest(auditPath(page)));
        if(response.totalPages>0&&response.page>=response.totalPages)
            response=validateAudit(await apiRequest(auditPath(response.totalPages-1)));
        audit=response;currentPage=response.page;
    }catch(error){
        auditMessage("Unable to load audit logs: "+error.message,"error");
    }finally{auditLoading=false;renderAudit();}
}
function applyFilters(){
    if(auditLoading)return;
    const next=readFilters();
    if(next.fromDate&&next.toDate&&next.fromDate>next.toDate){
        auditMessage("From date must not be later than To date.","error");return;
    }
    filters=next;currentPage=0;return loadAudit(0);
}
async function refreshAll(){
    if(refreshing)return;
    refreshing=true;$("refreshBtn").disabled=true;
    try{await Promise.all([loadSummary(),loadAudit()]);}
    finally{refreshing=false;$("refreshBtn").disabled=false;}
}
async function init(){
    if(!await ready())return;
    $("refreshBtn").addEventListener("click",refreshAll);
    $("exportBtn").addEventListener("click",exportSummary);
    $("auditFilters").addEventListener("submit",event=>{event.preventDefault();applyFilters();});
    $("resetFilter").addEventListener("click",()=>{for(const id of filterIds)$(id).value="";applyFilters();});
    $("prevPage").addEventListener("click",()=>{if(audit?.page>0)loadAudit(audit.page-1);});
    $("nextPage").addEventListener("click",()=>{if(audit&&!audit.last&&audit.page+1<audit.totalPages)loadAudit(audit.page+1);});
    $("closeAudit").addEventListener("click",()=>$("auditDialog").close());
    window.lucide?.createIcons();
    await refreshAll();
}
init();
