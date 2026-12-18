// Read-only dossier assignment references. No staff directory or account mutation API assumed.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";
const $ = id => document.getElementById(id);
const unknown = "Unavailable";
const pageSize = 5;
let staff = [], banks = [], currentPage = 1, loaded = false, loading = false;
const roles = [
    {name:"Maker",icon:"file-pen",description:"Prepare dossiers and financial analysis."},
    {name:"Checker",icon:"clipboard-check",description:"Review submitted dossiers and analysis."}
];
// Only role restrictions explicitly shown in the supplied FinancialController.
// Access is still enforced by the backend, including any further checks.
const permissions = [
    ["Read dossier obligations",true,true],
    ["Read affordability snapshots",true,true],
    ["Read latest affordability snapshot",true,true],
    ["Create an obligation",true,false],
    ["Evaluate affordability",true,false]
];
const normalize = v => String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();
function makeReferences(dossiers) {
    const references = new Map(), organizations = new Map(), seen = new Set();
    for (const d of dossiers) {
        if (!d || !d.id || seen.has(String(d.id))) continue;
        seen.add(String(d.id));
        const code = d.bankCode == null ? "" : String(d.bankCode).trim();
        if (code && !organizations.has(code)) organizations.set(code,{code,ids:new Set()});
        for (const [role,raw] of [["Maker",d.makerId],["Checker",d.checkerId]]) {
            if (raw == null || !String(raw).trim()) continue;
            const id = String(raw).trim();
            const key = JSON.stringify([role,id]);
            if (!references.has(key)) references.set(key,{id,role,codes:new Set(),count:0});
            const item = references.get(key);
            item.count++;
            if (code) {
                item.codes.add(code);
                organizations.get(code).ids.add(id);
            }
        }
    }
    return {
        staff:[...references.values()].sort((a,b)=>a.role.localeCompare(b.role)||a.id.localeCompare(b.id)),
        banks:[...organizations.values()].sort((a,b)=>a.code.localeCompare(b.code))
    };
}
function cell(row,value,cls) {
    const td = row.insertCell();
    if(cls) td.className=cls;
    if(value instanceof Node) td.append(value); else td.textContent=String(value??unknown);
}
function empty(id,cols,message) {
    const body=$(id);body.replaceChildren();
    const td=body.insertRow().insertCell();td.colSpan=cols;td.className="um-empty";td.textContent=message;
}
function stats() {
    const count = (role) => new Set(staff.filter(x=>!role||x.role===role).map(x=>x.id)).size;
    $("totalStaff").textContent=loaded?String(count()).padStart(2,"0"):"—";
    $("activeStaff").textContent="—";
    $("totalMakers").textContent=loaded?String(count("Maker")).padStart(2,"0"):"—";
    $("totalCheckers").textContent=loaded?String(count("Checker")).padStart(2,"0"):"—";
}
function roleBadge(role) {
    const el=document.createElement("span");
    el.className="um-badge um-role-"+role.toLowerCase();
    el.textContent=role;
    return el;
}
function showDetails(item) {
    const details=[
        ["Staff reference ID",item.id],["Dossier assignment role",item.role],
        ["Full name",unknown],["Case bank codes",[...item.codes].join(", ")||unknown],
        ["Dossiers referencing this ID in this role",item.count],["Account status","Unknown"],
        ["Branch",unknown]
    ];
    const container=$("userDetails");container.replaceChildren();
    for(const [label,value] of details) {
        const el=document.createElement("div");el.className="um-detail-row";
        const name=document.createElement("span"),content=document.createElement("strong");
        name.textContent=label;content.textContent=String(value);el.append(name,content);container.append(el);
    }
    $("userDialog").showModal();
}
function viewButton(item) {
    const btn=document.createElement("button");btn.type="button";btn.className="um-view-btn";
    btn.setAttribute("aria-label","View staff reference "+item.id);
    const icon=document.createElement("i");icon.dataset.lucide="eye";btn.append(icon,"View");
    btn.addEventListener("click",()=>showDetails(item));
    return btn;
}
function renderUsers() {
    stats();
    if (!loaded) {
        empty("userTableBody",6,loading?"Loading staff references...":"Staff references unavailable.");
        $("resultCount").textContent=loading?"Loading...":"Data unavailable";
        $("pageNumber").textContent="1 / 1";
        $("prevPage").disabled=$("nextPage").disabled=true;
        return;
    }
    const q=normalize($("searchInput").value),role=$("roleFilter").value;
    const list=staff.filter(x=>(role==="All"||x.role===role)&&normalize([x.id,x.role,...x.codes].join(" ")).includes(q));
    const pages=Math.max(1,Math.ceil(list.length/pageSize));currentPage=Math.max(1,Math.min(currentPage,pages));
    const start=(currentPage-1)*pageSize, body=$("userTableBody");body.replaceChildren();
    if(!list.length) empty("userTableBody",6,staff.length?"No matching staff references.":"No staff references recorded on returned dossiers.");
    else for(const item of list.slice(start,start+pageSize)){
        const tr=body.insertRow();cell(tr,item.id);cell(tr,unknown);cell(tr,roleBadge(item.role));cell(tr,[...item.codes].sort().join(", ")||unknown);cell(tr,"Unknown");cell(tr,viewButton(item));
    }
    $("resultCount").textContent=list.length?"Showing "+(start+1)+"-"+Math.min(start+pageSize,list.length)+" of "+list.length+" role references":"Showing 0 role references";
    $("pageNumber").textContent=currentPage+" / "+pages;
    $("prevPage").disabled=currentPage===1;$("nextPage").disabled=currentPage>=pages;
    window.lucide?.createIcons();
}
function renderRoles() {
    const container=$("roleCards");container.replaceChildren();
    for(const role of roles) {
        const card=document.createElement("article");card.className="um-role-card";
        const box=document.createElement("div");box.className="um-role-icon um-role-"+role.name.toLowerCase();
        const icon=document.createElement("i");icon.dataset.lucide=role.icon;box.append(icon);
        const title=document.createElement("h3");title.textContent=role.name;
        const desc=document.createElement("p");desc.textContent=role.description;
        const total=document.createElement("strong");total.textContent=loaded?staff.filter(x=>x.role===role.name).length+" referenced IDs":"Referenced IDs unavailable";
        card.append(box,title,desc,total);container.append(card);
    }
    const body=$("permissionTableBody");body.replaceChildren();
    for(const [name,maker,checker] of permissions){
        const tr=body.insertRow();cell(tr,name);
        for(const allowed of [maker,checker]){
            const el=document.createElement("span");el.textContent=allowed?"Role permitted":"Role not permitted";cell(tr,el,allowed?"um-permission-yes":"um-permission-no");
        }
    }
    window.lucide?.createIcons();
}
function renderOrganizations() {
    if (!loaded) {empty("organizationTableBody",6,loading?"Loading bank references...":"Bank references unavailable.");return;}
    const body=$("organizationTableBody");body.replaceChildren();
    if (!banks.length) {empty("organizationTableBody",6,"No bank codes recorded on returned dossiers.");return;}
    for(const bank of banks) {
        const row=body.insertRow();
        [bank.code,unknown,unknown,unknown,bank.ids.size,"Unknown"].forEach(v=>cell(row,v));
    }
}
function switchTab(tab) {
    const panels={staff:"staffPanel",roles:"rolesPanel",organizations:"organizationsPanel"};
    if(!Object.hasOwn(panels,tab))return;
    for(const [key,id] of Object.entries(panels)) $(id).hidden=key!==tab;
    document.querySelectorAll(".um-tab").forEach(btn=>{
        const active=btn.dataset.tab===tab;
        btn.classList.toggle("active",active);btn.setAttribute("aria-pressed",String(active));
    });
    window.lucide?.createIcons();
}
function message(s) {$("staffMessage").textContent=s;$("staffMessage").hidden=!s;}
async function refreshStaff() {
    if(loading)return;
    loading=true;loaded=false;staff=[];banks=[];currentPage=1;
    $("refreshStaff").disabled=true;$("dataSource").textContent="Loading...";
    message("Staff directory and account management APIs are not available. Loading dossier references only.");
    renderUsers();renderRoles();renderOrganizations();
    try {
        const data=await apiRequest("/dossiers");
        if(!Array.isArray(data))throw new Error("Invalid dossier response");
        const refs=makeReferences(data);staff=refs.staff;banks=refs.banks;loaded=true;
        $("dataSource").textContent="Dossier API";
        message("Read only: these are references on returned dossiers, not a complete account directory. Add Staff is unavailable.");
    } catch(error) {
        console.error("Failed to load staff references",error);
        $("dataSource").textContent="API unavailable";
        message("Unable to load dossier references. Check backend access, then refresh. Staff directory API is unavailable.");
    } finally {
        loading=false;$("refreshStaff").disabled=false;
        renderUsers();renderRoles();renderOrganizations();
    }
}
function bindEvents() {
    document.querySelectorAll(".um-tab").forEach(b=>b.addEventListener("click",()=>switchTab(b.dataset.tab)));
    const update=()=>{currentPage=1;renderUsers();};
    $("searchInput").addEventListener("input",update);
    $("roleFilter").addEventListener("change",update);
    $("resetFilter").addEventListener("click",()=>{$("searchInput").value="";$("roleFilter").value="All";update();});
    $("prevPage").addEventListener("click",()=>{if(currentPage>1){currentPage--;renderUsers();}});
    $("nextPage").addEventListener("click",()=>{currentPage++;renderUsers();});
    $("refreshStaff").addEventListener("click",refreshStaff);
    for(const id of ["closeDialog","doneDialog"])$(id).addEventListener("click",()=>$("userDialog").close());
}
async function initializePage() {
    if(!(await requireRole("admin")))return;
    $("userWorkspace").hidden=false;
    bindEvents();switchTab("staff");
    await Promise.all([
        refreshStaff(),
        apiRequest("/auth/me").then(user=>{$("adminName").textContent=user?.employeeId||"Admin";}).catch(e=>console.warn("Cannot load admin profile",e))
    ]);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initializePage);
else initializePage();
