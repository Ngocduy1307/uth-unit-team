import { apiRequest, getShadowState, setShadowState } from '../services/api.js';

const $ = id => document.getElementById(id);

const labels = {
    DRAFT: 'Draft',
    NEEDS_SUPPLEMENT:'Needs Supplement', 
    COMPLETED:'Completed', 
    COMPLETE:'Completed', 
    IN_PROGRESS:'In Progress', 
    PENDING_REVIEW:'Pending Review', 
    NOT_UPLOADED:'Not Uploaded', 
    REOPENED:'Reopened', 
    CHANGES_REQUESTED:'Changes Requested'
};

const assessmentLabels = {
    POLICY_MET: { text: 'Đạt chính sách', cls: 'policy-met' },
    POLICY_EXCEPTION: { text: 'Ngoại lệ chính sách', cls: 'policy-exception' },
    INSUFFICIENT_EVIDENCE: { text: 'Thiếu bằng chứng', cls: 'insufficient-evidence' },
    OUT_OF_SCOPE: { text: 'Ngoài phạm vi', cls: 'out-of-scope' },
    NOT_EVALUATED: { text: 'Chưa đánh giá', cls: 'not-evaluated' }
};

const getAssessmentKey = c => {
    const raw = c?.policyStatus || c?.assessmentStatus || c?.evaluationStatus || c?.policyResult || '';
    const key = String(raw).trim().toUpperCase().replace(/[\s-]+/g, '_');
    return assessmentLabels[key] ? key : 'NOT_EVALUATED';
};

const assessmentBadge = c => {
    const info = assessmentLabels[getAssessmentKey(c)];
    const span = document.createElement('span');
    span.className = 'pill ' + info.cls;
    span.textContent = info.text;
    return span;
};

const actions = {
    Draft: 'Continue',
    'Needs Supplement':'View Request',
    Completed:'View Result',
    'In Progress':'Continue',
    'Pending Review':'View',
    'Not Uploaded':'Upload',
    Reopened:'Continue',
    'Changes Requested':'Revise'
};

const status = v => labels[String(v ?? '').trim().toUpperCase().replace(/[\s-]+/g,'_')] || v || 'Unknown';

const money = v => v == null || v === '' ? 'Not available' : Number(v).toLocaleString('vi-VN')+' VND';

const date = v => {if(!v)return '—'; 
    const d=new Date(v);
    return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('vi-VN');
};

let cases=[], page=1, loading=false, error='', request=0;

const pageSize=7;

function button(text,fn,cls=''){
    const b=document.createElement('button');
    b.type='button';
    b.textContent=text;
    b.className=cls;
    b.addEventListener('click',fn);
    return b;
}

function message(text,cls=''){
    const r=$('caseRows').insertRow();
    const c=r.insertCell();
    c.colSpan=6;
    c.className='table-message '+cls;
    c.textContent=text;
}

function filters(){
    const old=$('status').value;
    const values=[...new Set([...Object.values(labels),...cases.map(c=>status(c.status))])];
    $('status').replaceChildren(new Option('All Statuses'),...values.map(v=>new Option(v)));
    if(values.includes(old))$('status').value=old;
}

function syncShadowToolbar() {
    const state = getShadowState();
    const modeSel = $('shadowModeSelect');
    const tenantInput = $('shadowTenantInput');
    const statusText = $('shadowStatusText');
    if (modeSel) modeSel.value = state.shadowMode ? 'true' : 'false';
    if (tenantInput) {
        tenantInput.hidden = !state.shadowMode;
        tenantInput.value = state.shadowTenantId || '';
    }
    if (statusText) {
        statusText.textContent = state.shadowMode
            ? `Đang xem dữ liệu thử nghiệm${state.shadowTenantId ? ': ' + state.shadowTenantId : ''}`
            : 'Đang xem dữ liệu chính thức (Production)';
    }
}

async function load(){
    loading=true;
    error='';
    render();
    try{
        const shadowState = getShadowState();
        const data = await apiRequest(`/dossiers?status=DRAFT&shadow=${shadowState.shadowMode}`);
        if(!Array.isArray(data))
            throw new Error('Unexpected API response');
        cases=data.slice().sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
        filters();
        page=1;
    }
    catch(e){cases=[];error=e.message;}
    finally{
        loading=false;
        render();
    }
}

function formatCaseId(id) {
    if (!id) return "—";
    const str = String(id);
    if (str.length <= 14) return str; 
    return `${str.slice(0, 12)}…`;
}

function render(){
    const rows=$('caseRows');
    rows.replaceChildren();
    $('pages').replaceChildren();
    $('retry').hidden=!error;
    $('summary').textContent='';
    if(loading){
        message('Loading customer cases...');
        return;
    }
    if(error){
        message('Unable to load customer cases: '+error,'error');
        return;
    }
    const q = $('search').value.trim().toLowerCase();
    const selected = $('status').value;
    const selectedAssessment = $('assessmentFilter').value;
    const filtered = cases.filter(c =>
        [c.id, c.applicationId, c.applicantId].join(' ').toLowerCase().includes(q) &&
        (selected === 'All Statuses' || status(c.status) === selected) &&
        (selectedAssessment === 'ALL' || getAssessmentKey(c) === selectedAssessment)
    );
    const count = filtered.length;
    const max = Math.max(1, Math.ceil(count / pageSize));
    page = Math.min(page, max);
    const start = (page - 1) * pageSize;
    for (const c of filtered.slice(start, start + pageSize)) {
        const r = rows.insertRow();

        // Cột Case ID rút gọn + hover xem full ID
        const fullId = c.applicationId || c.id || '';
        const idCell = r.insertCell();
        idCell.textContent = formatCaseId(fullId);
        idCell.title = fullId;

        // 2 cột tiếp theo: Applicant ID, Created Date
        r.insertCell().textContent = c.applicantId ?? '—';
        r.insertCell().textContent = date(c.createdAt);

        const s = status(c.status);
        const pill = document.createElement('span');
        pill.className = 'pill ' + s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        pill.textContent = s;
        r.insertCell().append(pill);
        r.insertCell().append(assessmentBadge(c));
        const b = button(actions[s] || 'View', () => openCase(c), 'action');
        b.disabled = c.id == null;
        r.insertCell().append(b);
    }
    if(!count)
        message('No cases found.');
    $('summary').textContent=`Showing ${count?start+1:0} – ${Math.min(start+pageSize,count)} of ${count} cases`;
    const prev=button('‹',()=>{page--;render();});
    prev.disabled=page===1;
    prev.setAttribute('aria-label','Previous page');
    const current=button(String(page),()=>{},'page-active');
    current.disabled=true;
    current.setAttribute('aria-current','page');
    const next=button('›',()=>{page++;render();});
    next.disabled=page===max;
    next.setAttribute('aria-label','Next page');
    $('pages').append(prev,current,next);
}

function link(text,path,id){
    const a=document.createElement('a');
    a.className='primary';
    a.textContent=text;
    a.href=path+'?caseId='+encodeURIComponent(id);
    $('dialogLinks').append(a);
}

function note(text){
    const p=document.createElement('p');
    p.className='request-box';
    p.textContent=text;
    $('dialogBody').append(p);
}

async function openCase(item){
    const id=item.id;
    if (['Draft', 'Not Uploaded'].includes(status(item.status))) {
        location.href='document-upload.html?caseId='+encodeURIComponent(id);
        return;
    }
    const token=++request;
    $('dialogTitle').textContent='Case Details';
    $('dialogSubtitle').textContent=id;
    $('dialogBody').textContent='Loading case details...';
    $('dialogLinks').replaceChildren();
    $('caseDialog').showModal();
    try{const c=await apiRequest('/dossiers/'+encodeURIComponent(id));
        if(token!==request||!$('caseDialog').open)
            return;
        if(!c||typeof c!=='object'||Array.isArray(c))
            throw new Error('Invalid case details');
        const s=status(c.status);
        $('dialogTitle').textContent=s==='Needs Supplement'?'Supplement Request':s==='Completed'?'Assessment Result':'Case Details';
        $('dialogSubtitle').textContent=id+' · '+s;
        $('dialogBody').replaceChildren();
        const details=document.createElement('div');
        details.className='details';
        for (const [label, value] of [
            ['Applicant ID', c.applicantId],
            ['Application ID', c.applicationId],
            ['Case owner', c.makerId],
            ['Created date', date(c.createdAt)],
            ['Loan product', c.loanProduct],
            ['Loan amount', money(c.requestedAmount)],
            ['Loan term', c.requestedTenorMonths == null ? null : c.requestedTenorMonths + ' months'],
            ['Monthly living expenses', money(c.monthlyDeclaredLivingExpense)],
            ['Status', s],
            ['Đánh giá chính sách', assessmentLabels[getAssessmentKey(c)].text]
        ]) {
                const box=document.createElement('div');
                const small=document.createElement('small');
                small.textContent=label;
                const strong=document.createElement('strong');
                strong.textContent=value??'Not available';
                box.append(small,strong);details.append(box);
            }
            $('dialogBody').append(details);
            if(s==='Needs Supplement'){
                note('Checker request details are not available from this API.');
                link('Upload Documents','document-upload.html',id);
            }
            else if(s==='Completed'){
                try{const result=await apiRequest(
                    '/dossiers/'+encodeURIComponent(id)+'/snapshots/latest');
                    if(token!==request||!$('caseDialog').open)
                        return;
                    if(result==null){
                        note('No assessment result available.');
                        return;
                    }
                    const h=document.createElement('h3');
                    h.textContent='Latest assessment result';
                    const pre=document.createElement('pre');
                    pre.style.whiteSpace='pre-wrap';
                    pre.style.overflowWrap='anywhere';
                    pre.textContent=JSON.stringify(result,null,2);
                    $('dialogBody').append(h,pre);
                }catch(e){
                    if(token===request&&$('caseDialog').open)
                        note('Unable to load assessment result: '+e.message);
                    }
                }
                else if(['In Progress','Reopened','Changes Requested'].includes(s)){
                    note('Select the processing step. Current workflow step is not available.');
                    link('Document Review','document-review.html',id);
                    link('Income Analysis','income-analysis.html',id);
                    link('Review & Submit','review-submit.html',id);
                }
            }
            catch(e){
                if(token===request&&$('caseDialog').open)
                    $('dialogBody').textContent='Unable to load case details: '+e.message;
                }
}
$('search').addEventListener('input',()=>{page=1;render();});
$('status').addEventListener('change',()=>{page=1;render();});
$('retry').addEventListener('click',load);
for(const id of ['closeIcon','closeDialog'])
    $(id).addEventListener('click',()=>{$('caseDialog').close();});
$('caseDialog').addEventListener('close',()=>request++);
filters();
syncShadowToolbar();
$('shadowModeSelect')?.addEventListener('change', () => {
    const enabled = $('shadowModeSelect').value === 'true';
    setShadowState(enabled, $('shadowTenantInput')?.value || '');
    syncShadowToolbar();
    load();
});
$('shadowTenantInput')?.addEventListener('change', () => {
    setShadowState($('shadowModeSelect')?.value === 'true', $('shadowTenantInput').value);
    syncShadowToolbar();
    load();
});
window.lucide?.createIcons();
load();
$('assessmentFilter').addEventListener('change', () => { page = 1; render(); });