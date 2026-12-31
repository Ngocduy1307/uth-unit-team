import { apiRequest, fetchDossierReviewHistory, reopenDossier, formatApiError } from '../services/api.js';
import { requireRole } from "../services/auth-guard.js?v=20261214c";

const $ = id => document.getElementById(id);

const labels = {
    DRAFT: 'Draft',
    PENDING_APPROVAL: 'Pending Approval',
    REJECTED: 'Returned',
    APPROVED: 'Approved',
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
    Returned: 'View Return',
    'Pending Approval': 'View',
    Approved: 'View',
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

let cases=[], page=1, loading=false, error='', request=0, makerIds=new Set(), reopening=false;
const ownerKey = v => String(v ?? '').trim().toLowerCase();
const isOwnCase = c => makerIds.has(ownerKey(c?.makerId));
const rawStatus = c => String(c?.status ?? '').trim().toUpperCase();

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

async function load(){
    loading=true;
    error='';
    render();
    try{
        const user = await apiRequest('/auth/me');
        // The backend may store the authenticated user ID on create and employee ID on submit.
        makerIds = new Set([user?.id, user?.employeeId].map(ownerKey).filter(Boolean));
        if (!makerIds.size) throw new Error('Maker identity is unavailable. Please sign in again.');
        const data = await apiRequest('/dossiers');
        if(!Array.isArray(data))
            throw new Error('Unexpected API response');
        cases=data.filter(isOwnCase).sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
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

// KAN-350: render only real REJECT records returned by the review-history API.
async function renderReturnHistory(id, token) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = 'Checker Return History';
    const content = document.createElement('div');
    content.textContent = 'Loading return history...';
    section.append(heading, content);
    $('dialogBody').append(section);
    try {
        const events = await fetchDossierReviewHistory(id);
        if (token !== request || !$('caseDialog').open) return;
        if (!Array.isArray(events)) throw new Error('Invalid history response');
        const returned = events.filter(event => String(event?.action ?? '').toUpperCase() === 'REJECT')
            .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
        content.replaceChildren();
        if (!returned.length) {
            content.textContent = 'No Checker return recorded.';
            return;
        }
        for (const event of returned) {
            const row = document.createElement('div');
            row.className = 'request-box';
            const label = document.createElement('strong');
            label.textContent = 'Returned by ' + (event.actorId || '—');
            const time = document.createElement('p');
            const stamp = new Date(event.timestamp ?? '');
            time.textContent = event.timestamp && !Number.isNaN(stamp.getTime())
                ? stamp.toLocaleString('vi-VN') : 'Time unavailable';
            const reason = document.createElement('p');
            reason.style.whiteSpace = 'pre-wrap';
            reason.style.overflowWrap = 'anywhere';
            reason.textContent = 'Reason: ' + (event.note || 'Not provided');
            row.append(label, time, reason);
            content.append(row);
        }
    } catch (e) {
        if (token === request && $('caseDialog').open)
            content.textContent = 'Unable to load return history: ' + formatApiError(e);
    }
}

// KAN-350: Maker can reopen their own returned case, using the stored version.
function renderReopenForm(c, token) {
    if (!isOwnCase(c) || rawStatus(c) !== 'REJECTED') return;
    const version = c.version;
    if (version == null || !Number.isSafeInteger(Number(version)) || Number(version) < 0 || String(version).trim() === '') {
        note('Reopen unavailable: dossier version is missing. Reload the case.');
        return;
    }
    const form = document.createElement('form');
    form.className = 'request-box';
    const title = document.createElement('h3');
    title.textContent = 'Reopen Case';
    const info = document.createElement('p');
    info.textContent = 'Reopening unlocks the case for revision and invalidates previous valid or frozen calculations.';
    const label = document.createElement('label');
    label.htmlFor = 'makerReopenReason';
    label.textContent = 'Reason for reopening (required)';
    const reason = document.createElement('textarea');
    reason.id = 'makerReopenReason';
    reason.required = true;
    reason.maxLength = 500;
    reason.rows = 3;
    reason.style.width = '100%';
    reason.style.boxSizing = 'border-box';
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'primary';
    submit.textContent = 'Confirm Reopen';
    submit.disabled = reopening;
    form.append(title, info, label, reason, feedback, submit);
    $('dialogBody').append(form);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (reopening || form.dataset.conflict === 'true' || token !== request || !$('caseDialog').open) return;
        const value = reason.value.trim();
        if (!value || value.length > 500) {
            feedback.textContent = 'Enter a reason of 1–500 characters.';
            reason.focus();
            return;
        }
        if (!window.confirm('Reopen this returned case? Previous calculations must be refreshed.')) return;
        reopening = true;
        submit.disabled = true;
        reason.disabled = true;
        feedback.textContent = 'Reopening case...';
        try {
            const updated = await reopenDossier(c.id, value, version);
            if (updated?.id !== c.id || rawStatus(updated) !== 'REOPENED')
                throw new Error('Could not verify reopened status. Refresh before retrying.');
            await load();
            if (token === request && $('caseDialog').open) await openCase(updated);
        } catch (e) {
            if (token === request && $('caseDialog').open) {
                feedback.textContent = formatApiError(e, 'Unable to reopen case.');
                form.dataset.conflict = 'true';
                const refresh = button('Reload Case', () => { if (!reopening) openCase(c); }, 'action');
                form.append(refresh);
            }
            await load();
        } finally {
            reopening = false;
            if (token === request && $('caseDialog').open) {
                reason.disabled = false;
                submit.disabled = form.dataset.conflict === 'true';
            }
        }
    });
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
    if (!$('caseDialog').open) $('caseDialog').showModal();
    try{const c=await apiRequest('/dossiers/'+encodeURIComponent(id));
        if(token!==request||!$('caseDialog').open)
            return;
        if(!c||typeof c!=='object'||Array.isArray(c))
            throw new Error('Invalid case details');
        if (c.id !== id || !isOwnCase(c)) throw new Error('Case is not available to this Maker.');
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
            if (rawStatus(c) === 'REJECTED' || rawStatus(c) === 'REOPENED') {
                if (c.checkerComment) note('Checker feedback: ' + c.checkerComment);
            }
            await renderReturnHistory(id, token);
            if (token !== request || !$('caseDialog').open) return;
            if (rawStatus(c) === 'REJECTED') {
                renderReopenForm(c, token);
            } else if (rawStatus(c) === 'REOPENED') {
                note('This case is reopened. Previous valid or frozen calculation results are now stale. Review the inputs and recalculate before submitting again.');
                link('Continue Case','document-review.html',id);
                link('Review & Submit','review-submit.html',id);
            } else if(s==='Needs Supplement'){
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
                else if(['In Progress','Changes Requested'].includes(s)){
                    note('Select the processing step. Current workflow step is not available.');
                    link('Document Review','document-review.html',id);
                    link('Income Analysis','income-analysis.html',id);
                    link('Review & Submit','review-submit.html',id);
                } else if (['PENDING_APPROVAL','APPROVED'].includes(rawStatus(c))) {
                    link('Review & Submit','review-submit.html',id);
                }
            }
            catch(e){
                if(token===request&&$('caseDialog').open)
                    $('dialogBody').textContent='Unable to load case details: '+e.message;
                }
}
async function init() {
    if (!await requireRole("maker")) return;
    $('search').addEventListener('input',()=>{page=1;render();});
    $('status').addEventListener('change',()=>{page=1;render();});
    $('retry').addEventListener('click',load);
    for(const id of ['closeIcon','closeDialog'])
        $(id).addEventListener('click',()=>{if (!reopening) $('caseDialog').close();});
    $('caseDialog').addEventListener('cancel', event => { if (reopening) event.preventDefault(); });
    $('caseDialog').addEventListener('close',()=>request++);
    filters();
    window.lucide?.createIcons();
    $('assessmentFilter').addEventListener('change', () => { page = 1; render(); });
    await load();
}
init();
