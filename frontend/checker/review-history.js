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
function caseId(d) { return d.externalCaseId || d.id || EMPTY; }
function actionKey(event) { return String(event.action || "").trim().toUpperCase(); }
// Only explicit event names count as decisions. Unknown actions remain visible,
// never inferred from the current dossier status.
const ACTION_GROUPS = {
    approved: new Set(["APPROVE","APPROVED","DOSSIER_APPROVE","DOSSIER_APPROVED","APPROVE_DOSSIER"]),
    rejected: new Set(["REJECT","REJECTED","DOSSIER_REJECT","DOSSIER_REJECTED","REJECT_DOSSIER"]),
    returned: new Set(["RETURN","RETURNED","CHANGES_REQUESTED","REQUEST_CHANGES","DOSSIER_RETURNED","DOSSIER_CHANGES_REQUESTED","RETURN_FOR_CHANGES"]),
    pending: new Set(["SUBMIT","SUBMITTED","DOSSIER_SUBMIT","DOSSIER_SUBMITTED","SUBMIT_DOSSIER"])
};
function group(event) {
    const key = actionKey(event);
    for (const [name, actions] of Object.entries(ACTION_GROUPS)) if (actions.has(key)) return name;
    return "other";
}
function badge(event) {
    const el = document.createElement("span");
    el.className = "wf-badge " + group(event);
    el.textContent = value(event.action);
    return el;
}
function date(v) {
    if (!v || Number.isNaN(Date.parse(v))) return EMPTY;
    return new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ho_Chi_Minh",dateStyle:"short",timeStyle:"medium"}).format(new Date(v));
}
function dateKey(v) {
    if (!v || Number.isNaN(Date.parse(v))) return "";
    const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(v));
    const part = name => parts.find(p => p.type === name)?.value || "";
    return part("year")+"-"+part("month")+"-"+part("day");
}
function normalize(v) {
    return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();
}
function emptyRow(tbody, span, text) {
    const tr=document.createElement("tr"),td=document.createElement("td");
    td.colSpan=span;td.className="wf-empty";td.textContent=text;
    tr.append(td);tbody.replaceChildren(tr);
}
function appendRow(tbody,cells) {
    const tr=document.createElement("tr");
    for(const cell of cells){
        const td=document.createElement("td");
        if(cell instanceof Node) td.append(cell); else td.textContent=value(cell);
        tr.append(td);
    }
    tbody.append(tr);
}
function caseCell(d) {
    const el=document.createElement("div");
    const first=document.createElement("strong");first.textContent=caseId(d);
    const second=document.createElement("div");second.className="wf-note";second.textContent=value(d.applicantName);
    el.append(first,second);return el;
}
function caseLink(d) {
    const a=document.createElement("a");
    a.href="./case-details.html?"+new URLSearchParams({id:d.id});
    a.textContent="View";
    a.setAttribute("aria-label","View current case "+caseId(d));
    return a;
}
async function loadEvents(){
    const data=await apiRequest("/dossiers");
    if(!Array.isArray(data)||data.some(d=>!d||typeof d.id!=="string"||!d.id)){
        throw new Error("Invalid dossier list response");
    }
    const dossiers=[...new Map(data.map(d=>[d.id,d])).values()];
    const rows=[], failures=[];
    let index=0, finished=0;
    // Bound concurrent requests and include all visible dossiers, including
    // reopened cases whose current status is no longer approved/rejected.
    async function worker(){
        while(index<dossiers.length){
            const d=dossiers[index++];
            try{
                const events=await apiRequest("/dossiers/"+encodeURIComponent(d.id)+"/review-history");
                if(!Array.isArray(events)||events.some(e=>!e||typeof e!=="object"||Array.isArray(e))){
                    throw new Error("Invalid history response");
                }
                for(const event of events) rows.push({d,event});
            }catch(error){
                failures.push(d.id);
                console.warn("Unable to load review history",d.id,error);
            }finally{
                finished++;
                message("Loading review history ("+finished+"/"+dossiers.length+" cases)...");
            }
        }
    }
    await Promise.all(Array.from({length:Math.min(5,dossiers.length)},()=>worker()));
    rows.sort((a,b)=>(Date.parse(b.event.timestamp)||0)-(Date.parse(a.event.timestamp)||0));
    return {rows,failures,total:dossiers.length};
}
let reviewed=[], loaded=false, partial=false, loading=false;
const controls=["searchInput","statusFilter","fromDate","toDate","clearFilters"];
const tbody=$("historyRows");
function updateFilters(){
    const select=$("statusFilter"),previous=select.value;
    const actions=[...new Set(reviewed.map(({event})=>String(event.action??"").trim()))].sort();
    select.replaceChildren(new Option("All events",""));
    for(const action of actions) select.add(new Option(action||"Unspecified action",action?"action:"+action:"missing"));
    if([...select.options].some(option=>option.value===previous)) select.value=previous;
}
function render(){
    if(!loaded)return;
    const q=normalize($("searchInput").value),filter=$("statusFilter").value;
    const from=$("fromDate").value,to=$("toDate").value;
    if(from&&to&&from>to){emptyRow(tbody,7,"Invalid date range.");put("resultCount","Start date must not exceed end date.");return;}
    const results=reviewed.filter(({d,event})=>{
        const searchable=normalize([d.id,caseId(d),d.applicantName,event.actorId,event.actorRole,event.action,event.note].filter(Boolean).join(" "));
        const action=String(event.action??"").trim(),day=dateKey(event.timestamp);
        return (!q||searchable.includes(q))&&(!filter||filter===(action?"action:"+action:"missing"))&&
            (!from||(day&&day>=from))&&(!to||(day&&day<=to));
    });
    tbody.replaceChildren();
    if(!results.length)emptyRow(tbody,7,partial?"No matching events in the loaded histories. Some cases could not be loaded.":"No review events found.");
    else for(const {d,event} of results)appendRow(tbody,[caseCell(d),event.actorId,event.actorRole,date(event.timestamp),badge(event),event.note,caseLink(d)]);
    put("resultCount","Showing "+results.length+" of "+reviewed.length+" loaded events."+(partial?" Partial results.":""));
}
async function load(){
    if(loading)return;
    loading=true;loaded=false;partial=false;reviewed=[];
    controls.forEach(id=>$(id).disabled=true);$("refreshBtn").disabled=true;
    ["totalReviewed","approvedCount","rejectedCount","returnedCount"].forEach(id=>put(id,null));
    put("resultCount","Loading...");message("Loading review history...");emptyRow(tbody,7,"Loading...");
    try{
        const result=await loadEvents();
        if(result.total&&result.failures.length===result.total)throw new Error("No dossier histories could be loaded. Refresh to retry.");
        reviewed=result.rows;partial=result.failures.length>0;
        put("totalReviewed",reviewed.length);
        for(const [name,id] of [["approved","approvedCount"],["rejected","rejectedCount"],["returned","returnedCount"]]){
            put(id,reviewed.filter(({event})=>group(event)===name).length);
        }
        updateFilters();loaded=true;controls.forEach(id=>$(id).disabled=false);
        message(partial?"Partial data: "+result.failures.length+" of "+result.total+" case histories failed to load. Counts cover loaded events only. Refresh to retry.":"",partial?"error":"");
        render();
    }catch(error){
        reviewed=[];emptyRow(tbody,7,"Unable to load review history.");
        put("resultCount","Review history unavailable.");
        message("Unable to load review history: "+error.message,"error");
    }finally{loading=false;$("refreshBtn").disabled=false;}
}
async function init(){
    if(!await ready())return;
    $("refreshBtn").addEventListener("click",load);
    $("searchInput").addEventListener("input",render);
    for(const id of ["statusFilter","fromDate","toDate"])$(id).addEventListener("change",render);
    $("clearFilters").addEventListener("click",()=>{for(const id of ["searchInput","statusFilter","fromDate","toDate"])$(id).value="";render();});
    window.lucide?.createIcons();
    await load();
}
init();
