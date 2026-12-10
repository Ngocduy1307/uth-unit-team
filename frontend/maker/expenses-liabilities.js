(() => {
  const $ = id => document.getElementById(id);

  const key = 'finsight-expenses-v1';

  const cases = [
    ['CASE-003','Le Van C'],
    ['CASE-005','Nguyen Van A'],
    ['CASE-004','Tran Thi B'],
    ['CASE-002','Pham Minh D']];

  const categories = ['Housing','Food','Transport','Utilities','Others'];

  const money = n => n.toLocaleString('en-US') + ' VND';

  const defaults = () => ({expenses: categories.map((name,i)=>(
    {name,amount:[3000000,2000000,1000000,1000000,1000000][i]})), 
    debts:[{name:'Personal Loan',amount:2000000,status:'Verified'},
    {name:'Credit Card',amount:1000000,status:'Needs Review'}]});

  const records = Object.fromEntries(cases.map(([id])=>[id,defaults()]));
    try { 
      const stored = JSON.parse(
        localStorage.getItem(key)||'{}'
      ); 
      for(
        const [id] of cases
      )
      {const r=stored[id];
        if(r && Array.isArray(r.expenses)
          &&Array.isArray(r.debts)
          &&r.expenses.length===5
          &&r.debts.length===2
          &&[...r.expenses,...r.debts].every(x=>typeof x.name==='string'&&Number.isSafeInteger(x.amount)
          &&x.amount>=0)
          &&r.debts.every(x=>['Verified','Needs Review'].includes(x.status)))
          records[id]=r;
        } 
      } 
      catch(e) { 
        $('notice').textContent='Saved draft could not be loaded.'; 
      }
    for(
      const [id,name] of cases) $('caseSelect').add(new Option(`${id} · ${name}`,id)
    );

  const requested = new URLSearchParams(location.search).get('caseId');
  
  if(cases.some(([id])=>id===requested)) 
    $('caseSelect').value=requested;

  const current=()=>records[$('caseSelect').value];

  let editing=null;

  function totals(){
    const r=current();
    const expenses=r.expenses.reduce((a,x)=>a+x.amount,0);
    const debts=r.debts.reduce((a,x)=>a+x.amount,0);
    $('expenseCard').textContent=$('expenseTotal').textContent=money(expenses);
    $('debtCard').textContent=$('debtTotal').textContent=money(debts);
    $('outflowCard').textContent=money(expenses+debts);
    $('warning').textContent=r.debts.some(x=>x.status==='Needs Review')?'⚠ Verify unreviewed debt payments and check for duplicate debts.':'';
  }

  function amountInput(item,changed){
    const input=document.createElement('input');
    input.type='text';
    input.inputMode='numeric';
    input.setAttribute('aria-label',item.name+' monthly amount in VND');
    input.value=item.amount.toLocaleString('en-US');
    input.addEventListener(
      'input',()=>{const digits=input.value.replace(/[^0-9]/g,'').slice(0,12);
        const amount=Number(digits)||0;
        if(amount!==item.amount)
          {item.amount=amount;
            changed?.();
            $('notice').textContent='';
          }
          input.value=amount.toLocaleString('en-US');
          totals();
        }
      );
      return input;
  }

  function render(){
    const r=current();
    $('expenses').replaceChildren();
    $('debts').replaceChildren();
    for(const item of r.expenses){
      const row=$('expenses').insertRow();
      row.insertCell().textContent=item.name;
      row.insertCell().append(amountInput(item));
    }
    for(const item of r.debts){
      const row=$('debts').insertRow();
      row.insertCell().textContent=item.name;
      const badge=document.createElement('button');
      badge.type='button';
      const update=()=>{
        badge.textContent=item.status;
        badge.className='badge '+item.status.toLowerCase().replaceAll(' ','-');
      };
      row.insertCell().append(amountInput(item,()=>{item.status='Needs Review';
        update();}));
        update();
        badge.addEventListener('click',()=>{editing=item;
          $('reviewName').textContent=item.name+' · '+money(item.amount);
          $('reviewStatus').value=item.status;
          $('review').showModal();
        });
        row.insertCell().append(badge);
      }
      totals();
  }

  function save(){
    try{
      localStorage.setItem(key,JSON.stringify(records));
      $('notice').textContent='Draft saved on this browser.';
      return true;
    }
    catch(e){
      $('notice').textContent='Unable to save draft. Check browser storage settings.';
      return false;
    }
  }

  $('caseSelect').addEventListener('change',()=>{$('notice').textContent='';
    render();
  });
  $('save').addEventListener('click',save);
  $('cancel').addEventListener('click',()=>$('review').close());
  $('reviewForm').addEventListener('submit',e=>{e.preventDefault();
    if(editing)editing.status=$('reviewStatus').value;
    $('review').close();$('notice').textContent='';
    render();
  });
  $('continue').addEventListener('click',()=>{
    if(current().debts.some(x=>x.status==='Needs Review')&&!confirm('Some liabilities still need review. Continue with this draft?'))
      return;
    if(save())
      location.href='./affordability-analysis.html?caseId='+encodeURIComponent($('caseSelect').value);
    });
    render();
    window.lucide?.createIcons();
})();
