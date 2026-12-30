// Admin Case Monitoring — read-only backend dossier list and detail.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";

const $ = id => document.getElementById(id);
const pageSize = 5;
const UNKNOWN = "—";
let cases = [], currentPage = 1, loading = false, loaded = false, detailRequest = 0;
let refreshButton;

const STATUS = {
    DRAFT: ["Draft", "cm-status-draft"],
    IN_PROGRESS: ["In Progress", "cm-status-progress"],
    PENDING_APPROVAL: ["Pending Approval", "cm-status-pending"],
    PENDING_REVIEW: ["Pending Review", "cm-status-pending"],
    SUBMITTED: ["Submitted", "cm-status-pending"],
    IN_REVIEW: ["In Review", "cm-status-review"],
    CHANGES_REQUESTED: ["Changes Requested", "cm-status-returned"],
    RETURNED: ["Returned", "cm-status-returned"],
    APPROVED: ["Approved", "cm-status-completed"],
    REJECTED: ["Rejected", "cm-status-returned"],
    REVIEWED_COMPLETE: ["Reviewed Complete", "cm-status-completed"],
    COMPLETED: ["Completed", "cm-status-completed"]
};
const PENDING = new Set(["PENDING_APPROVAL","PENDING_REVIEW","SUBMITTED"]);
const PROGRESS = new Set(["IN_PROGRESS","IN_REVIEW","CHANGES_REQUESTED","RETURNED"]);
const COMPLETE = new Set(["APPROVED","REJECTED","REVIEWED_COMPLETE","COMPLETED"]);

function setText(id,v) {
    const el=$(id); if(el)el.textContent=v==null||v===""?UNKNOWN:String(v);
}
function state(d){return String(d?.status||"").trim().toUpperCase();}
function statusLabel(d){return STATUS[state(d)]?.[0] || (d.status ? String(d.status) : "Unknown");}
function caseId(d){return d.externalCaseId || d.id || UNKNOWN;}
function shortCaseId(d) {
    const raw = caseId(d);
    if (raw === UNKNOWN) return UNKNOWN;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
        return raw.slice(0, 8) + "…" + raw.slice(-4);
    }
    return raw;
}
function version(d){return d.version==null?UNKNOWN:"V"+d.version;}
function formatDate(v){
    if(!v||Number.isNaN(Date.parse(v)))return UNKNOWN;
    return new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(v));
}
function formatMoney(v){
    if(v==null||v===""||!Number.isFinite(Number(v)))return UNKNOWN;
    return new Intl.NumberFormat("en-US").format(Number(v))+" VND";
}
function normalize(v){
    return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();
}
function emptyRow(text) {
    const body = $("caseTableBody");
    body.replaceChildren();
    const td = body.insertRow().insertCell();
    td.colSpan = 7;
    td.className = "cm-empty";
    td.textContent = text;
}
function renderStatistics(){
    for(const [id,count] of Object.entries({
        totalCases:cases.length,
        progressCases:cases.filter(d=>PROGRESS.has(state(d))).length,
        pendingCases:cases.filter(d=>PENDING.has(state(d))).length,
        completedCases:cases.filter(d=>COMPLETE.has(state(d))).length
    }))setText(id,loaded?String(count).padStart(2,"0"):UNKNOWN);
    $("progressCases").parentElement.title="Includes In Progress, In Review and returned cases. Draft and pending cases are counted separately.";
    $("completedCases").parentElement.title="Includes approved, rejected and other explicitly completed statuses. Not a count of approvals only.";
}
function replaceOptions(el,options){
    const previous=el.value;
    const first=el.options[0];
    const label=first?.textContent || "All";
    el.replaceChildren(new Option(label,"All"));
    for(const [value,text] of options)el.add(new Option(text,value));
    if([...el.options].some(o=>o.value===previous))el.value=previous;
}
function renderFilterOptions(){
    // Do not retain static/demo options. Include actual backend status labels.
    const statuses=[...new Set(cases.map(state))].sort().map(s=>[s||"__UNKNOWN__",STATUS[s]?.[0]||s||"Unknown"]);
    const makers=[...new Set(cases.map(d=>d.makerId).filter(Boolean))].sort().map(id=>[id,id]);
    const checkers=[...new Set(cases.map(d=>d.checkerId).filter(Boolean))].sort().map(id=>[id,id]);
    if(cases.some(d=>!d.checkerId))checkers.push(["__UNASSIGNED__","Unassigned"]);
    replaceOptions($("statusFilter"),statuses);
    replaceOptions($("makerFilter"),makers);
    replaceOptions($("checkerFilter"),checkers);
}
function getFilteredCases(){
    const q=normalize($("searchInput").value);
    const status=$("statusFilter").value,maker=$("makerFilter").value,checker=$("checkerFilter").value;
    return cases.filter(d=>{
        const text=normalize([d.id,caseId(d),d.makerId,d.checkerId,d.bankCode].join(" "));
        return text.includes(q)&&
            (!status||status==="All"||(state(d)||"__UNKNOWN__")===status)&&
            (!maker||maker==="All"||d.makerId===maker)&&
            (!checker||checker==="All"||(checker==="__UNASSIGNED__"?!d.checkerId:d.checkerId===checker));
    }).sort((a,b)=>(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0));
}
function createStatusBadge(d){
    const el=document.createElement("span");
    el.className="cm-badge "+(STATUS[state(d)]?.[1]||"cm-status-draft");
    el.textContent=statusLabel(d);
    return el;
}
function createVersionBadge(d){
    const el=document.createElement("span");el.className="cm-version";el.textContent=version(d);return el;
}
function renderCases(){
    if(!loaded)return;
    const list=getFilteredCases();
    const totalPages=Math.max(1,Math.ceil(list.length/pageSize));
    currentPage=Math.max(1,Math.min(currentPage,totalPages));
    const start=(currentPage-1)*pageSize;
    const body=$("caseTableBody");body.replaceChildren();
    if(!list.length)emptyRow(cases.length?"No cases match your search.":"No cases available.");
    else for (const d of list.slice(start, start + pageSize)) {
        const row = body.insertRow();
        const id = row.insertCell();
        id.className = "cm-case-id";
        id.textContent = shortCaseId(d);
        id.title = caseId(d);
        row.insertCell().textContent = d.makerId || "Unassigned";
        row.insertCell().textContent = d.checkerId || "Unassigned";
        row.insertCell().append(createVersionBadge(d));
        row.insertCell().textContent = formatDate(d.updatedAt);
        row.insertCell().append(createStatusBadge(d));
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cm-view-btn";
        button.setAttribute("aria-label", "View details for " + caseId(d));
        const icon = document.createElement("i");
        icon.dataset.lucide = "eye";
        button.append(icon, "View");
        button.addEventListener("click", () => showCaseDetails(d));
        row.insertCell().append(button);
    }
    setText("resultCount",list.length?"Showing "+(start+1)+"-"+Math.min(start+pageSize,list.length)+" of "+list.length+" cases":"Showing 0 of 0 cases");
    setText("pageNumber",currentPage+" / "+totalPages);
    $("prevPage").disabled=currentPage===1;
    $("nextPage").disabled=currentPage>=totalPages;
    window.lucide?.createIcons();
}
function renderDetailGrid(containerId, details){
    const container=$(containerId);container.replaceChildren();
    for(const [label,value] of details){
        const item=document.createElement("div");item.className="cm-detail-item";
        const title=document.createElement("span");title.textContent=label;
        const data=document.createElement("strong");data.textContent=value==null||value===""?UNKNOWN:String(value);
        item.append(title,data);container.append(item);
    }
}
function renderReviewProgress(d){
    const container=$("reviewProgress");container.replaceChildren();
    // Only actual recorded timestamps; not a Camunda trail or invented stages.
    const events=[
        ["Case Created",d.createdAt],
        ["Submitted for Review",d.submittedAt],
        ["Review Recorded",d.reviewedAt]
    ];
    for(const [name,time] of events){
        const present=Boolean(time&&!Number.isNaN(Date.parse(time)));
        const row=document.createElement("div");row.className="cm-review-step";
        const iconBox=document.createElement("div");iconBox.className="cm-step-icon cm-step-"+(present?"complete":"waiting");
        const icon=document.createElement("i");icon.dataset.lucide=present?"check":"circle";iconBox.append(icon);
        const info=document.createElement("div");info.className="cm-step-info";
        const title=document.createElement("strong");title.textContent=name;
        const desc=document.createElement("span");desc.textContent=present?formatDate(time):"No timestamp available";
        info.append(title,desc);row.append(iconBox,info);container.append(row);
    }
    const note=document.createElement("p");note.textContent="Milestones based on recorded dossier timestamps. Review events are shown separately below. These milestones are not a Camunda execution history.";container.append(note);
}
function renderDetails(d){
    setText("dialogCaseId",caseId(d));
    $("detailStatus").replaceChildren(document.createTextNode("Current Status: "),createStatusBadge(d));
    renderDetailGrid("caseInformation",[
        ["Case ID",caseId(d)],["Customer Name",d.applicantName],["Bank Code",d.bankCode],
        ["Loan Product",d.loanProduct],["Requested Amount",formatMoney(d.requestedAmount)],
        ["Requested Tenor",d.requestedTenorMonths==null?UNKNOWN:d.requestedTenorMonths+" months"],
        ["Version",version(d)],["Created Date",formatDate(d.createdAt)],["Last Updated",formatDate(d.updatedAt)]
    ]);
    renderDetailGrid("assignedStaff",[
        ["Assigned Maker",d.makerId||"Unassigned"],["Assigned Checker",d.checkerId||"Unassigned"]
    ]);
    renderReviewProgress(d);
    window.lucide?.createIcons();
}
function formatHistoryTime(value){
    if(!value||Number.isNaN(Date.parse(value)))return UNKNOWN;
    return new Intl.DateTimeFormat("vi-VN",{
        day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",
        second:"2-digit",hour12:false,timeZone:"Asia/Ho_Chi_Minh"
    }).format(new Date(value));
}
function historyMessage(message, isError=false){
    const container=$("reviewHistory");
    const p=document.createElement("p");
    p.className="cm-history-message"+(isError?" cm-history-error":"");
    p.textContent=message;
    container.replaceChildren(p);
}
function renderHistory(events){
    if(!Array.isArray(events)||events.some(event=>!event||typeof event!=="object"||Array.isArray(event))){
        throw new Error("Unexpected review history response");
    }
    if(!events.length){historyMessage("No review history recorded.");return;}
    const container=$("reviewHistory");
    const sorted=[...events].sort((a,b)=>(Date.parse(b.timestamp)||0)-(Date.parse(a.timestamp)||0));
    container.replaceChildren();
    for(const event of sorted){
        const row=document.createElement("article");
        row.className="cm-history-item";
        const top=document.createElement("div");
        top.className="cm-history-heading";
        const action=document.createElement("strong");
        action.textContent=event.action||UNKNOWN;
        const time=document.createElement("span");
        time.textContent=formatHistoryTime(event.timestamp);
        top.append(action,time);
        const actor=document.createElement("div");
        actor.className="cm-history-actor";
        actor.textContent="Actor: "+(event.actorId||UNKNOWN)+" · Role: "+(event.actorRole||UNKNOWN);
        const note=document.createElement("div");
        note.className="cm-history-note";
        note.textContent="Note: "+(event.note||UNKNOWN);
        row.append(top,actor,note);
        container.append(row);
    }
}
async function showCaseDetails(item){
    const ticket=++detailRequest;
    const dialog=$("caseDialog");
    const isCurrent=()=>ticket===detailRequest&&dialog.open;
    setText("dialogCaseId",caseId(item));
    $("detailStatus").textContent="Loading current details...";
    $("caseInformation").replaceChildren();$("assignedStaff").replaceChildren();$("reviewProgress").replaceChildren();
    historyMessage("Loading review history...");
    if(!dialog.open)dialog.showModal();
    const path="/dossiers/"+encodeURIComponent(item.id);
    // Load independently so a failed history request does not hide dossier details.
    const loadDetail=async()=>{
        try{
            const d=await apiRequest(path);
            if(!isCurrent())return;
            if(!d||d.id!==item.id)throw new Error("Unexpected dossier response");
            renderDetails(d);
        }catch(error){
            if(isCurrent())$("detailStatus").textContent="Unable to load details: "+error.message;
        }
    };
    const loadHistory=async()=>{
        try{
            const events=await apiRequest(path+"/review-history");
            if(isCurrent())renderHistory(events);
        }catch(error){
            if(isCurrent())historyMessage("Unable to load review history: "+error.message,true);
        }
    };
    await Promise.all([loadDetail(),loadHistory()]);
}
function resetFilters(){
    $("searchInput").value="";
    for(const id of ["statusFilter","makerFilter","checkerFilter"])$(id).value="All";
    currentPage=1;renderCases();
}
function controls(disabled){
    for(const id of ["searchInput","statusFilter","makerFilter","checkerFilter","resetFilter"])$(id).disabled=disabled;
    if(refreshButton)refreshButton.disabled=loading;
}
async function loadCases(){
    if(loading)return;
    loading=true;loaded=false;cases=[];currentPage=1;controls(true);
    renderStatistics();emptyRow("Loading cases...");setText("resultCount","Loading cases...");setText("pageNumber",UNKNOWN);
    $("prevPage").disabled=true;$("nextPage").disabled=true;
    try{
        const data=await apiRequest("/dossiers");
        if(!Array.isArray(data)||data.some(d=>!d||typeof d.id!=="string"||!d.id))throw new Error("Unexpected dossier list response");
        cases=data;loaded=true;renderFilterOptions();renderStatistics();renderCases();
    }catch(error){
        console.error("Cannot load case list:",error);
        emptyRow("Unable to load cases: "+error.message);
        setText("resultCount","Case data unavailable. Use Refresh to retry.");
    }finally{loading=false;controls(!loaded);}
}
async function loadCurrentUser(){
    try{
        const user=await apiRequest("/auth/me");
        setText("adminName",user?.employeeId||"Admin");
    }catch(error){console.warn("Cannot load Admin profile",error);}
}
function bind(){
    $("searchInput").addEventListener("input",()=>{currentPage=1;renderCases();});
    for(const id of ["statusFilter","makerFilter","checkerFilter"])$(id).addEventListener("change",()=>{currentPage=1;renderCases();});
    $("resetFilter").addEventListener("click",resetFilters);
    $("prevPage").addEventListener("click",()=>{if(currentPage>1)currentPage--;renderCases();});
    $("nextPage").addEventListener("click",()=>{if(currentPage<Math.ceil(getFilteredCases().length/pageSize))currentPage++;renderCases();});
    for(const id of ["closeDialog","doneDialog"])$(id).addEventListener("click",()=>$("caseDialog").close());
    $("caseDialog").addEventListener("close",()=>{detailRequest++;});
    refreshButton=$("refreshBtn")||$("refreshButton")||$("refreshCases");
    if(!refreshButton){
        refreshButton=document.createElement("button");refreshButton.id="refreshCases";refreshButton.type="button";refreshButton.className="cm-view-btn";
        refreshButton.textContent="Refresh";$("resetFilter").after(refreshButton);
    }
    refreshButton.addEventListener("click",loadCases);
    $("resultCount").setAttribute("aria-live","polite");

}
async function initializePage(){
    try{
        if(!await requireRole("admin"))return;
    }catch(error){console.error("Cannot verify admin session",error);return;}
    $("caseWorkspace").hidden=false;
    bind();
    await Promise.all([loadCurrentUser(),loadCases()]);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initializePage,{once:true});
else initializePage();
