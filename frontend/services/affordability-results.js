import { calculationIssues, warningPanel } from "./financial-warnings.js?v=kan404";
// KAN-207: read-only presentation of stored Backend results.
// No policy evaluation, scenario simulation or new official results.
const SCENARIOS = [
    { key:"baseline", label:"Baseline", names:["BASELINE","BASE"] },
    { key:"stress1", label:"Stress 1 — Income reduction", names:["STRESS_1","STRESS1"] },
    { key:"stress2", label:"Stress 2 — Combined stress", names:["STRESS_2","STRESS2"] }
];
const DASH = "—";
const UNDEFINED = "Unknown (không xác định)";
const finite = value => {
    if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};
const vnd = new Intl.NumberFormat("vi-VN", { maximumFractionDigits:0, minimumFractionDigits:0 });
const percentage = new Intl.NumberFormat("vi-VN", { style:"percent", maximumFractionDigits:2 });
export function formatVnd(value) {
    const n = finite(value);
    return n === null ? "Unknown" : vnd.format(Math.abs(n)<0.5 ? 0 : n) + " VND";
}
function formatPercent(value) {
    const n = finite(value);
    return n === null ? "Unknown" : percentage.format(n);
}
export function monthKey(value) {
    if (typeof value === "string" && /^\d{4}-\d{2}$/.test(value)) return value;
    if (value && Number.isInteger(value.year) && Number.isInteger(value.monthValue)) return String(value.year)+"-"+String(value.monthValue).padStart(2,"0");
    return null;
}
function monthLabel(value) {
    const month=monthKey(value);
    return month ? month.slice(5)+"/"+month.slice(0,4) : DASH;
}
function monthsOf(value) { return Array.isArray(value) ? value.map(monthKey).filter(Boolean) : []; }
function monthList(value) { return value.length ? value.map(monthLabel).join(", ") : DASH; }
export function storedScenario(snapshot, source, key) {
    const names = SCENARIOS.find(s=>s.key===key)?.names || [];
    if(source==="v2") {
        const map=snapshot?.calculationResult?.scenarios;
        return names.map(n=>map?.[n]).find(Boolean)||null;
    }
    if(source==="calculations") return (Array.isArray(snapshot?.scenarios)?snapshot.scenarios:[]).find(s=>names.includes(String(s?.scenarioType||"").toUpperCase()))||null;
    return null;
}
function ratioParts(value) {
    const n=finite(value?.numerator),d=finite(value?.denominator);
    return n!==null&&d!==null&&d>0 ? {n,d} : null;
}
export function monthlyDisplay(record) {
    const income=finite(record?.adjustedIncome);
    const undefinedQ = record?.ratioUndefined === true || (income!==null && income<=0);
    const parts=ratioParts(record?.exactRatio);
    const invalid = !undefinedQ && !parts;
    const exactR=finite(record?.exactResidual), displayedR=finite(record?.displayResidualVnd);
    const negative = exactR!==null ? exactR<0 : displayedR!==null && displayedR<0;
    return {
        cells:[monthLabel(record?.month),formatVnd(record?.adjustedIncome),formatVnd(record?.effectiveExpense),
            formatVnd(record?.existingDebtService),formatVnd(record?.proposedLoanPayment),
            formatVnd(record?.displayResidualVnd ?? record?.exactResidual),
            undefinedQ ? UNDEFINED : parts ? formatPercent(parts.n/parts.d) : "Unknown"],
        undefinedQ, negative, invalid, month:monthKey(record?.month)
    };
}
export function summaryFor(snapshot, source, key) {
    if (!snapshot) return { r:"Unknown",q:"Unknown",minMonths:[],maxMonths:[],undefinedMonths:[],negative:false,undefinedQ:false,monthly:[] };
    const s=storedScenario(snapshot,source,key);
    if(source==="v2") {
        const parts=ratioParts(s?.maxRatio);
        const undefinedMonths=monthsOf(s?.undefinedRatioMonths);
        const exact=finite(s?.minResidual);
        return {
            r:formatVnd(s?.displayMinResidualVnd??s?.minResidual),
            q:parts?formatPercent(parts.n/parts.d):undefinedMonths.length?UNDEFINED:"Unknown",
            minMonths:monthsOf(s?.minResidualMonths),maxMonths:monthsOf(s?.maxRatioMonths),undefinedMonths,
            negative:exact!==null?exact<0:(finite(s?.displayMinResidualVnd)??0)<0,
            undefinedQ:!parts&&undefinedMonths.length>0,
            monthly:Array.isArray(s?.monthlyResults)?s.monthlyResults:[],
        };
    }
    if(source==="calculations") {
        const i=finite(s?.adjustedIncome),r=finite(s?.residualRt);
        return { r:formatVnd(s?.residualRt),q:i===null?"Unknown":i<=0?UNDEFINED:formatPercent(s?.dtiQt),minMonths:[],maxMonths:[],undefinedMonths:[],negative:r!==null&&r<0,undefinedQ:i!==null&&i<=0,monthly:[] };
    }
    const r=finite(snapshot?.[key+"Residual"]);
    // Legacy response only gives nominal figures, not adjusted monthly income.
    // Only assert undefined for baseline if its income is nonpositive.
    const i=finite(snapshot?.eligibleNetIncome),undefinedQ=key==="baseline"&&i!==null&&i<=0;
    return {r:formatVnd(r),q:undefinedQ?UNDEFINED:formatPercent(snapshot?.[key+"Dti"]),minMonths:[],maxMonths:[],undefinedMonths:[],negative:r!==null&&r<0,undefinedQ,monthly:[] };
}
function elem(tag,text,cls) {
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
}
function table(headers) {
    const wrap=elem("div",null,"kan207-table-wrap"),t=elem("table");
    const head=t.createTHead().insertRow();
    for(const label of headers)head.append(elem("th",label));
    const body=t.createTBody();wrap.append(t);return {wrap,body};
}
function emptyRow(body,count,message) {
    const cell=body.insertRow().insertCell();cell.colSpan=count;cell.textContent=message;cell.className="kan207-empty";
}
function addCells(body,values) {
    const row=body.insertRow();
    return {row,cells:values.map(v=>{const td=row.insertCell();td.textContent=v;return td;})};
}
function sourceTitle(source) { return source==="v2"?"Versioned analysis (V2)":source==="calculations"?"Calculations (KAN-209)":"Legacy snapshots"; }
export function renderScenarioWorkspace(root,snapshot,source,selected="baseline") {
    if(!root)return;
    root.replaceChildren();
    const title=elem("h3","Scenario Comparison");
    const version=source==="snapshots"?snapshot?.snapshotVersion:snapshot?.analysisVersion;
    root.append(title,elem("p",snapshot?sourceTitle(source)+" · V"+(version??DASH)+(snapshot.stale===true?" · Stale":""):"No stored result selected.","kan207-note"));
    const v2=source==="v2";
    if(snapshot && !v2)root.append(elem("p","This source returns scenario-level results only. Full-period extrema and monthly details are not supplied.","kan207-warning"));
    const summary=table(["Scenario",v2?"Lowest R (VND)":"Stored R (VND)",v2?"Highest defined Q":"Stored Q","Lowest R month(s)","Highest Q month(s)","Undefined Q month(s)"]);
    const summaries=SCENARIOS.map(spec=>({spec,data:summaryFor(snapshot,source,spec.key)}));
    const issues=calculationIssues(snapshot,source);
    if(snapshot && summaries.some(({data})=>data.r==="Unknown"||data.q==="Unknown"||data.undefinedQ||data.undefinedMonths.length)) issues.push({level:"Unknown",text:"One or more scenario residuals or ratios are missing or undefined. No zero value has been inferred."});
    const panel=warningPanel(issues);if(panel)root.append(panel);
    const comparisonButtons = [];
    for(const {spec,data} of summaries){
        const {row,cells}=addCells(summary.body,[spec.label,data.r,data.q,monthList(data.minMonths),monthList(data.maxMonths),monthList(data.undefinedMonths)]);
        const link=elem("button",spec.label,"kan405-scenario-link");
        link.type="button";link.addEventListener("click",()=>show(spec.key));
        cells[0].replaceChildren(link);comparisonButtons.push({key:spec.key,link,row});
        if(v2&&data.r!=="Unknown")cells[1].classList.add("kan207-extreme");
        if(v2&&data.q!=="Unknown"&&!data.undefinedQ)cells[2].classList.add("kan207-extreme");
        if(data.negative)cells[1].classList.add("kan207-negative");
        if(data.undefinedQ||data.undefinedMonths.length||data.q==="Unknown")cells[2].classList.add("kan207-alert");
        if(data.r==="Unknown")cells[1].classList.add("kan207-alert");
    }
    root.append(elem("p","Select a scenario name to inspect its monthly results.","kan207-note"),summary.wrap);
    const footerNote=elem("p","Lowest R and highest defined Q can occur in different months. Values are stored Backend results; no missing months are generated.","kan207-note");
    root.append(footerNote,elem("h3","Monthly Analysis"));
    const tabbar=elem("div",null,"kan207-tabs"), monthPanel=elem("div");
    tabbar.setAttribute("role","group");tabbar.setAttribute("aria-label","Select scenario for monthly results");
    const buttons=[];
    function show(key) {
        selected=key;
        comparisonButtons.forEach(({key:k,link,row})=>{link.setAttribute("aria-pressed",String(k===key));row.classList.toggle("kan405-selected",k===key);});
        buttons.forEach(b=>{const active=b.dataset.scenario===key;b.setAttribute("aria-pressed",String(active));b.classList.toggle("active",active);});
        monthPanel.replaceChildren();
        const data=summaries.find(s=>s.spec.key===key)?.data;
        const monthly=table(["Month","Income (Iₜ)","Expenses (Eₜ)","Existing debt (Dₜ)","Payment (Pₜ)","Residual (Rₜ)","Ratio (Qₜ)"]);
        if(!data?.monthly.length){
            emptyRow(monthly.body,7,snapshot?"Monthly breakdown unavailable from this result.":"No monthly analysis available.");
            monthPanel.append(monthly.wrap);return;
        }
        let negativeCount=0,undefinedCount=0,invalidCount=0;
        const monthRows=[];
        for(const m of data.monthly){
            const p=monthlyDisplay(m),{row,cells}=addCells(monthly.body,p.cells);
            if(p.month&&data.minMonths.includes(p.month)) {cells[5].classList.add("kan207-extreme");row.classList.add("kan207-worst");}
            if(p.month&&data.maxMonths.includes(p.month)&&!p.undefinedQ)cells[6].classList.add("kan207-extreme");
            if(p.negative){negativeCount++;cells[5].classList.add("kan207-negative");}
            if(p.undefinedQ){undefinedCount++;cells[6].classList.add("kan207-alert");}
            if(p.invalid)invalidCount++;
            monthRows.push({row,problem:p.negative||p.undefinedQ||p.invalid||p.cells.includes("Unknown"),extreme:data.minMonths.includes(p.month)||data.maxMonths.includes(p.month)});
        }
        const filterBar=elem("div",null,"kan405-month-filter");
        const label=elem("label","Show months: ");
        const select=elem("select");
        select.setAttribute("aria-label","Filter monthly scenario results");
        [["all","All months"],["issues","Negative / unknown values"],["extrema","Lowest R / highest Q"]].forEach(([v,l])=>select.add(new Option(l,v)));
        label.append(select);
        const count=elem("span",null,"");count.setAttribute("role","status");
        const apply=()=>{let n=0;monthRows.forEach(({row,problem,extreme})=>{const visible=select.value==="all"||(select.value==="issues"?problem:extreme);row.hidden=!visible;if(visible)n++;});count.textContent=n+" of "+monthRows.length+" months"+(n?"":" · No matching months");};
        select.addEventListener("change",apply);filterBar.append(label,count);apply();
        monthly.wrap.classList.add("kan405-table");
        monthPanel.append(filterBar);
        monthPanel.append(elem("p",data.monthly.length+" stored month(s) · Lowest R: "+monthList(data.minMonths)+" · Highest Q: "+monthList(data.maxMonths),"kan207-note"),monthly.wrap);
        const issues=[];
        if(negativeCount)issues.push(negativeCount+" month(s) with negative residual.");
        if(undefinedCount)issues.push(undefinedCount+" month(s) with Q = Unknown (không xác định) (Iₜ ≤ 0 or Backend flag).");
        if(invalidCount)issues.push(invalidCount+" month(s) have no valid ratio returned.");
        if(data.monthly.length>36)issues.push("Backend returned more than 36 months; all returned rows are available.");
        if(issues.length)monthPanel.append(elem("p",issues.join(" "),"kan207-warning"));
    }
    for(const spec of SCENARIOS) {
        const b=elem("button",spec.label);b.type="button";b.dataset.scenario=spec.key;
        b.addEventListener("click",()=>show(spec.key));buttons.push(b);tabbar.append(b);
    }
    root.append(tabbar,monthPanel);show(selected);
}
