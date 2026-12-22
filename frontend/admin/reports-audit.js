import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const unavailable = "—";
const pageSize = 5;
const zone = "Asia/Ho_Chi_Minh";
const filterIds = ["dossierFilter","actorFilter","actionFilter","fromDate","toDate"];
let result = null, currentPage = 0, loading = false, error = "";
let filters = {};

const display = value => value == null || value === "" ? unavailable : String(value);
const countDisplay = n => n == null ? unavailable : String(n).padStart(2,"0");
function validDate(value) {
    return typeof value === "string" && value !== "" && Number.isFinite(Date.parse(value));
}
function formatDate(value) {
    return validDate(value) ? new Intl.DateTimeFormat("en-GB", {dateStyle:"medium", timeStyle:"short", timeZone:zone}).format(new Date(value)) : unavailable;
}
function dateKey(value) {
    const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:zone})
        .formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return parts.year+"-"+parts.month+"-"+parts.day;
}
function showMessage(message) {
    $("filterMessage").textContent=message; $("filterMessage").hidden=!message;
}
function readFilters() {
    return {
        dossierId:$("dossierFilter").value.trim(),
        actorId:$("actorFilter").value.trim(),
        action:$("actionFilter").value.trim(),
        fromDate:$("fromDate").value,
        toDate:$("toDate").value
    };
}
function endpoint(page) {
    const params=new URLSearchParams({page:String(page),size:String(pageSize)});
    for(const [key,value] of Object.entries(filters)) if(value) params.set(key,value);
    return "/audit-logs?"+params.toString();
}
function validate(data) {
    if(!data||!Array.isArray(data.content)||data.content.some(x=>!x||typeof x!=="object"))throw Error("Unexpected audit log response");
    for(const key of ["page","size","totalElements","totalPages"])
        if(!Number.isSafeInteger(data[key])||data[key]<0)throw Error("Invalid "+key+" in audit result");
    if(data.size<1||data.content.length>data.size||typeof data.last!=="boolean")throw Error("Invalid audit pagination");
    return data;
}
function renderStatistics() {
    $("totalActivities").textContent=countDisplay(result?.totalElements);
    $("successfulActivities").textContent=countDisplay(result?.content.length);
    $("failedActivities").textContent=countDisplay(result?new Set(result.content.map(x=>String(x.actorId??"").trim()).filter(Boolean)).size:null);
}
function emptyTable(message) {
    const body=$("auditTableBody");body.replaceChildren();
    const cell=body.insertRow().insertCell();cell.colSpan=8;cell.className="ra-empty";cell.textContent=message;
}
function addCell(row,value,className) {
    const td=row.insertCell();
    if(className)td.className=className;
    if(value instanceof Node)td.append(value);else td.textContent=display(value);
}
function roleBadge(role) {
    const key=String(role??"").toUpperCase();
    const el=document.createElement("span");
    el.className="ra-role "+(["MAKER","CHECKER","ADMIN"].includes(key)?"ra-role-"+key.toLowerCase():"ra-role-unknown");
    el.textContent=display(role);return el;
}
function viewButton(item) {
    const b=document.createElement("button");b.type="button";b.className="ra-view-btn";
    b.setAttribute("aria-label","View audit log "+display(item.id));
    const icon=document.createElement("i");icon.dataset.lucide="eye";b.append(icon,"View");
    b.addEventListener("click",()=>showDetails(item));return b;
}
function renderLogs() {
    renderStatistics();
    for(const id of [...filterIds,"applyFilter","resetFilter","refreshReport"])$(id).disabled=loading;
    if(!result||loading) {
        emptyTable(loading?"Loading audit logs...":"Audit logs unavailable.");
        $("resultCount").textContent=loading?"Loading...":"Data unavailable";
        $("pageNumber").textContent=unavailable;
        for(const id of ["prevPage","nextPage","exportCsv"])$(id).disabled=true;
        return;
    }
    const rows=result.content,body=$("auditTableBody");body.replaceChildren();
    if(!rows.length)emptyTable("No audit logs on this page match the selected filters.");
    for(const item of rows) {
        const row=body.insertRow();
        addCell(row,item.dossierId,"ra-log-id");
        addCell(row,formatDate(item.createdAt));
        addCell(row,item.actorId);
        addCell(row,roleBadge(item.actorRole));
        addCell(row,item.action);
        addCell(row,item.entityName);
        addCell(row,item.fieldName);
        addCell(row,viewButton(item));
    }
    const start=result.page*result.size;
    $("resultCount").textContent=rows.length?`Showing ${start+1}–${start+rows.length} of ${result.totalElements} logs`:`Showing 0 logs on this page (${result.totalElements} matching)`;
    $("pageNumber").textContent=(result.page+1)+" / "+Math.max(1,result.totalPages);
    $("prevPage").disabled=result.page===0;
    $("nextPage").disabled=result.last||result.page+1>=result.totalPages;
    $("exportCsv").disabled=!rows.length;
    window.lucide?.createIcons();
}
function showDetails(item) {
    $("dialogLogId").textContent=display(item.id);
    $("dialogStatus").textContent="Action: "+display(item.action);
    const details=[
        ["Dossier ID",item.dossierId],["Entity",item.entityName],["Entity ID",item.entityId],
        ["Field",item.fieldName],["Actor ID",item.actorId],["Actor role",item.actorRole],
        ["Timestamp",formatDate(item.createdAt)],["Action",item.action],
        ["Old value",item.oldValue],["New value",item.newValue]
    ];
    const container=$("dialogDetails");container.replaceChildren();
    for(const [key,value] of details) {
        const box=document.createElement("div");box.className="ra-detail-item"+(["Old value","New value"].includes(key)?" ra-long-value":"");
        const title=document.createElement("span"),content=document.createElement("strong");
        title.textContent=key;content.textContent=display(value);box.append(title,content);container.append(box);
    }
    $("dialogDescription").textContent=display(item.reason);
    $("auditDialog").showModal();
}
function escapeCsv(value) {
    let s=String(value??"");
    if(/^\s*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
}
function summaryRows() {
    const counts=new Map();
    for(const item of result?.content??[]) {
        const name=item.action||"Unknown";
        counts.set(name,(counts.get(name)||0)+1);
    }
    // Summary only: no individual actor IDs, dossier IDs or old/new values exported.
    return [["Action","Count on current page"],...counts.entries(),["Total on page",result?.content.length??0]];
}
function exportSummary() {
    if(!result||loading||!result.content.length)return;
    const csv="\uFEFF"+summaryRows().map(row=>row.map(escapeCsv).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
    const a=document.createElement("a");a.href=url;a.download="audit-page-"+(result.page+1)+"-summary-"+dateKey(new Date())+".csv";
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function refreshReport(page=currentPage) {
    if(loading)return;
    loading=true;result=null;error="";
    $("dataSource").textContent="Loading...";$("dataSource").dataset.live="false";
    showMessage("");renderLogs();
    try {
        let response=validate(await apiRequest(endpoint(page)));
        if(response.totalPages>0&&response.page>=response.totalPages)
            response=validate(await apiRequest(endpoint(response.totalPages-1)));
        result=response;currentPage=response.page;
        $("dataSource").textContent="Audit API";$("dataSource").dataset.live="true";
    } catch(e) {
        error=e.message||"Request failed";
        $("dataSource").textContent="API unavailable";
        showMessage("Unable to load audit logs: "+error);
    } finally {
        loading=false;renderLogs();
    }
}
function applyFilters() {
    if(loading)return;
    const next=readFilters();
    if(next.fromDate&&next.toDate&&next.fromDate>next.toDate) {
        showMessage("From date must not be later than To date.");return;
    }
    filters=next;currentPage=0;return refreshReport(0);
}
function bindEvents() {
    $("applyFilter").addEventListener("click",applyFilters);
    for(const id of filterIds)$(id).addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();applyFilters();}});
    $("resetFilter").addEventListener("click",()=>{
        for(const id of filterIds)$(id).value="";
        applyFilters();
    });
    $("prevPage").addEventListener("click",()=>{if(!loading&&result?.page>0)refreshReport(result.page-1);});
    $("nextPage").addEventListener("click",()=>{if(!loading&&result&&!result.last&&result.page+1<result.totalPages)refreshReport(result.page+1);});
    $("exportCsv").addEventListener("click",exportSummary);
    $("refreshReport").addEventListener("click",()=>refreshReport());
    for(const id of ["closeDialog","doneDialog"])$(id).addEventListener("click",()=>$("auditDialog").close());
}
async function initializePage() {
    if(!(await requireRole("admin")))return;
    $("auditWorkspace").hidden=false;bindEvents();window.lucide?.createIcons();
    await Promise.all([refreshReport(0),apiRequest("/auth/me").then(user=>{
        $("adminName").textContent=user?.employeeId||"Admin";
    }).catch(()=>{})]);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initializePage,{once:true});else initializePage();
