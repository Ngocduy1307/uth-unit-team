const cases = [
 {id:'CASE-025',name:'Le Van C',status:'Needs Supplement',income:18000000,loan:100000000,term:24},
 {id:'CASE-024',name:'Nguyen Van A',status:'Complete',income:25000000,loan:150000000,term:36},
 {id:'CASE-023',name:'Tran Thi B',status:'In Progress',income:15000000,loan:80000000,term:24},
 {id:'CASE-022',name:'Pham Thi D',status:'Pending',income:20000000,loan:120000000,term:36}
];
const rows=document.querySelector('#caseRows');
const search=document.querySelector('#search');
const statusFilter=document.querySelector('#status');
const dialog=document.querySelector('#caseDialog');
const uploadLink=document.querySelector('#uploadLink');
const money=n=>n.toLocaleString('vi-VN')+' VND';
function renderCases(){
 const keyword=search.value.trim().toLowerCase();
 const filtered=cases.filter(c=>(c.id+' '+c.name).toLowerCase().includes(keyword)&&(statusFilter.value==='All Statuses'||c.status===statusFilter.value));
 rows.replaceChildren();
 for(const c of filtered){
  const tr=document.createElement('tr');
  for(const value of [c.id,c.name]){const td=document.createElement('td');td.textContent=value;tr.append(td);}
  const statusCell=document.createElement('td');const pill=document.createElement('span');pill.className='pill '+c.status.toLowerCase().replaceAll(' ','-');pill.textContent=c.status;statusCell.append(pill);tr.append(statusCell);
  const actionCell=document.createElement('td');const button=document.createElement('button');button.className='action'+(c.status==='Needs Supplement'?' request':'');button.textContent=c.status==='Needs Supplement'?'View request':'View';button.addEventListener('click',()=>openCase(c));actionCell.append(button);tr.append(actionCell);rows.append(tr);
 }
 if(!filtered.length){const tr=rows.insertRow();const td=tr.insertCell();td.colSpan=4;td.textContent='No cases found.';}
}
function openCase(c){
 const needs=c.status==='Needs Supplement';
 document.querySelector('#dialogTitle').textContent=needs?'Supplement Request':'Case Details';
 document.querySelector('#dialogSubtitle').textContent=c.id+' · '+c.status;
 const body=document.querySelector('#dialogBody');body.replaceChildren();
 const details=document.createElement('div');details.className='details';
 for(const [label,value] of [['Customer',c.name],['Case owner','Maker01'],['Monthly income',money(c.income)],['Loan amount',money(c.loan)],['Loan term',c.term+' months'],['Status',c.status]]){const item=document.createElement('div');const caption=document.createElement('small');caption.textContent=label;const text=document.createElement('strong');text.textContent=value;item.append(caption,text);details.append(item);}
 body.append(details);
 if(needs){const request=document.createElement('section');request.className='request-box';const heading=document.createElement('strong');heading.textContent="Checker's request";const p=document.createElement('p');p.textContent='Please provide the latest 3 months of bank statements and updated proof of income.';request.append(heading,p);body.append(request);}
 uploadLink.hidden=!needs;uploadLink.href='document-upload.html?caseId='+encodeURIComponent(c.id);
 dialog.showModal();
}
search.addEventListener('input',renderCases);statusFilter.addEventListener('change',renderCases);
for(const id of ['closeIcon','closeDialog'])document.querySelector('#'+id).addEventListener('click',()=>dialog.close());
renderCases();
