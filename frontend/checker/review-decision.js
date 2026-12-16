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
let list = [], current = null, revision = 0, busy = false, pendingAction = null;
const dropdown = $("caseSelect");
const refresh = $("refreshBtn");
const comment = $("decisionComment");
const checked = $("confirmReviewed");
const dialog = $("decisionDialog");
const ids = ["caseId","customerName","makerId","assignedChecker","version","caseStatus","submittedAt","reviewedAt","recordedComment","documentCount"];

// Only known workflow states are offered. The backend must authorize and validate any decision.
const actionable = d => Boolean(d && d.version != null && ["PENDING_APPROVAL","PENDING_REVIEW","IN_REVIEW","SUBMITTED"].includes(status(d)));

function buttons() {
    const allow = actionable(current) && !busy;
    checked.disabled = !allow; comment.disabled = !allow;
    $("approveBtn").disabled = !allow || !checked.checked;
    $("rejectBtn").disabled = !allow || !checked.checked || !comment.value.trim();
    dropdown.disabled = busy || !list.length;
    refresh.disabled = busy;
    put("decisionHelp", !current ? "Select a case to view available actions." :
        !actionable(current) ? "No decision action is available for the current status or version." :
        "Review all supporting information. A reason is required for Reject / Return.");
}
function clear() {
    current = null; ids.forEach(id=>put(id, EMPTY));
    $("caseStatus").className = "wf-badge";
    comment.value = ""; checked.checked = false;
    for (const a of document.querySelectorAll("[data-case-page]")) {
        a.removeAttribute("href"); a.setAttribute("aria-disabled","true"); a.tabIndex=-1;
    }
    buttons();
}
function render(d) {
    current = d;
    put("caseId",caseId(d)); put("customerName",d.applicantName); put("makerId",d.makerId);
    put("assignedChecker",d.checkerId); put("version",version(d)); put("caseStatus",statusLabel(d));
    $("caseStatus").className = "wf-badge "+group(d);
    put("submittedAt",date(d.submittedAt)); put("reviewedAt",date(d.reviewedAt)); put("recordedComment",d.checkerComment);
    for (const a of document.querySelectorAll("[data-case-page]")) {
        a.href="./"+a.dataset.casePage+"?"+query(d); a.removeAttribute("aria-disabled"); a.removeAttribute("tabindex");
    }
    buttons();
}
async function loadCase(id, expected = null) {
    const ticket = ++revision;
    clear(); selectContext(null);
    if (!id) { message(list.length ? "Select a case to review." : "No submitted cases available."); return; }
    message("Loading case...");
    try {
        const d = await apiRequest("/dossiers/"+encodeURIComponent(id));
        if (ticket!==revision) return;
        if (!d || d.id!==id || status(d)==="DRAFT") throw new Error("Case is unavailable.");
        if (expected!=null && !sameVersion(expected,d.version)) {
            dropdown.value=""; message("Case version has changed. Select the case again to view its current version.","error"); return;
        }
        render(d); selectContext(d); message("");
        try {
            const docs=await apiRequest("/dossiers/"+encodeURIComponent(id)+"/documents");
            if(ticket===revision && Array.isArray(docs)) put("documentCount", docs.length);
        } catch(err) { console.warn("Document list unavailable",err); }
    } catch(err) {
        if(ticket===revision) message("Unable to load case: "+err.message,"error");
    }
}
async function loadList() {
    const previous = selected();
    ++revision; busy = true; clear(); buttons(); message("Loading cases...");
    try {
        list=(await dossiers()).filter(d=>status(d)!=="DRAFT");
        dropdown.replaceChildren(new Option("Select a case",""));
        for(const d of list) dropdown.add(new Option([caseId(d),d.applicantName,statusLabel(d)].filter(Boolean).join(" · "),d.id));
        busy=false; buttons();
        if(previous.id && list.some(d=>d.id===previous.id)) { dropdown.value=previous.id; await loadCase(previous.id,previous.version); }
        else { selectContext(null); message(list.length?"Select a case to review.":"No submitted cases available."); }
    } catch(err) {
        list=[]; dropdown.replaceChildren(new Option("Select a case","")); selectContext(null);
        message("Unable to load cases: "+err.message,"error");
    } finally { busy=false; buttons(); }
}
function ask(action) {
    if(busy || !actionable(current) || !checked.checked || (action==="reject"&&!comment.value.trim())) return;
    pendingAction={action,id:current.id,version:current.version,comment:comment.value.trim()};
    put("dialogTitle",action==="approve"?"Confirm approval":"Confirm rejection / return");
    put("dialogMessage","Case: "+caseId(current)+" · "+version(current)+"\nThis submits your recorded decision to the backend.");
    dialog.showModal();
}
async function send() {
    const action=pendingAction; pendingAction=null; dialog.close();
    if (!action || !current || current.id!==action.id || busy) return;
    busy=true; ++revision; buttons(); message("Checking current case version...");
    let attempted=false;
    try {
        const latest=await apiRequest("/dossiers/"+encodeURIComponent(action.id));
        if (!latest || latest.id!==action.id || !sameVersion(latest.version,action.version) || status(latest)!==status(current) || !actionable(latest)) {
            clear(); selectContext(null); dropdown.value="";
            message("Case has changed. Select it again and review the latest information.","error"); return;
        }
        message("Submitting decision...");
        attempted=true;
        await apiRequest("/dossiers/"+encodeURIComponent(action.id)+"/"+action.action, {
            method:"POST",body:JSON.stringify({comment:action.comment})
        });
        // Always read authoritative status back; do not invent a local success status.
        const updated=await apiRequest("/dossiers/"+encodeURIComponent(action.id));
        if(!updated || updated.id!==action.id) throw new Error("Could not verify the saved case.");
        comment.value=""; checked.checked=false; render(updated); selectContext(updated);
        const option=[...dropdown.options].find(o=>o.value===updated.id);
        if(option) option.textContent=[caseId(updated),updated.applicantName,statusLabel(updated)].filter(Boolean).join(" · ");
        put("documentCount",EMPTY);
        message("Decision submitted. Current backend status: "+statusLabel(updated)+".","success");
    } catch(err) {
        // A transport error can occur after the server commits. Reload before retrying.
        clear(); selectContext(null); dropdown.value="";
        message((attempted?"Unable to confirm the decision. Refresh and check the saved case before retrying. ":"Decision was not sent. ")+err.message,"error");
    } finally { busy=false; buttons(); }
}
async function init() {
    if(!await ready()) return;
    dropdown.addEventListener("change",()=>loadCase(dropdown.value));
    refresh.addEventListener("click",loadList);
    checked.addEventListener("change",buttons);
    comment.addEventListener("input",buttons);
    $("approveBtn").addEventListener("click",()=>ask("approve"));
    $("rejectBtn").addEventListener("click",()=>ask("reject"));
    $("cancelDecision").addEventListener("click",()=>{pendingAction=null;dialog.close();});
    dialog.addEventListener("cancel",()=>{pendingAction=null;});
    $("submitDecision").addEventListener("click",send);
    await loadList();
}
init();
