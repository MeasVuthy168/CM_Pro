// ========================================
// Customer Combined Search
// Mirrors the VBA UserForm's RunCombinedSearch — searches
// OS + AccPayroll + WO via /api/customers/search.
//
// Results show as cards (default) or a full table, toggled like the
// Spot Check page and remembered in localStorage ("cst_view").
// Tapping a card/row opens a bottom sheet with the full Customer
// Information (same as the VBA listbox click).
// ========================================

// ========================================
// HELPERS
// ========================================

const t=(key,vars)=>window.CMI18n ? CMI18n.t(key,vars) : key;

// Same toast as the rest of the app (toast.js). There is no global
// showToast(), so the old check always fell through to alert().
function notify(message,type="info"){

    if(typeof CMToast!=="undefined" && CMToast.show){

        CMToast.show({type,title:message,message:"",duration:2500});

    }else{

        alert(message);

    }

}

function escapeHtml(text){

    const div=document.createElement("div");

    div.textContent=text == null ? "" : String(text);

    // textContent->innerHTML escapes & < > but not quotes — needed here
    // since some values go into attributes (href, data-*).
    return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");

}

function ico(name){

    return `<span class="ui-ico ui-ico-${name}" aria-hidden="true"></span>`;

}

// "12500.5" -> "12,500.50"; anything that isn't a number is shown as is.
function formatBalance(value){

    const raw=String(value ?? "").trim();

    if(raw==="") return "-";

    const n=Number(raw.replace(/,/g,""));

    if(!Number.isFinite(n)) return raw;

    return n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});

}

// Badge class per data source (OS / Payroll / WO).
function sourceClass(source){

    const s=String(source || "").toLowerCase();

    if(s==="wo") return "cst-source-wo";

    if(s==="payroll") return "cst-source-payroll";

    return "cst-source-os";

}

function telLink(phone){

    const digits=String(phone || "").replace(/[^\d+]/g,"");

    return digits ? `tel:${digits}` : "";

}

// ========================================
// TOKEN
// ========================================

const customerSearchToken=

    localStorage.getItem("token") ||

    sessionStorage.getItem("token");

// ========================================
// ELEMENTS
// ========================================

const inputKeyword=document.getElementById("inputKeyword");

const btnSearch=document.getElementById("btnSearch");

const btnClearKeyword=document.getElementById("btnClearKeyword");

const resultsBox=document.getElementById("cstResults");

const toolbar=document.getElementById("cstToolbar");

const resultCount=document.getElementById("resultCount");

const stateStart=document.getElementById("cstStateStart");

const stateEmpty=document.getElementById("cstStateEmpty");

const stateError=document.getElementById("cstStateError");

const sheet=document.getElementById("cstSheet");

// ========================================
// STATE
// ========================================

let lastResults=[];

let cstViewMode=localStorage.getItem("cst_view")==="list" ? "list" : "card";

function showState(which){

    stateStart.hidden=which!=="start";

    stateEmpty.hidden=which!=="empty";

    stateError.hidden=which!=="error";

    toolbar.hidden=which!=="results";

    const pcBox=document.getElementById("cstPc");
    if(pcBox) pcBox.hidden=which!=="results" || !document.body.classList.contains("cm-rb-on");

    if(which!=="results") resultsBox.innerHTML="";

}

// ========================================
// SEARCH
// ========================================

async function runCustomerSearch(){

    const keyword=inputKeyword.value.trim();

    if(!keyword){

        notify(t("customers.enterKeyword"),"warning");

        inputKeyword.focus();

        return;

    }

    if(!customerSearchToken){

        notify(t("customers.sessionExpired"),"error");

        return;

    }

    // Close the on-screen keyboard so the results are visible.
    inputKeyword.blur();

    if(typeof showAppLoading==="function"){

        showAppLoading(t("customers.searching"));

    }

    try{

        const response=await fetch(

            `${API.BASE_URL}/api/customers/search?keyword=${encodeURIComponent(keyword)}`,

            {

                headers:{

                    Authorization:`Bearer ${customerSearchToken}`

                }

            }

        );

        if(!response.ok){

            const e=new Error(`HTTP ${response.status}`);
            e.status=response.status;
            throw e;

        }

        const data=await response.json();

        if(!data.ok){

            throw new Error(data.message || "Unable to load data.");

        }

        lastResults=data.items || [];

        if(typeof cstSort!=="undefined"){ cstCur=null; if(window.CRColFilter) CRColFilter.clear(); }

        renderResults();

    }catch(err){

        console.error(err);

        lastResults=[];

        // A rate limit (too many searches in a row) isn't a connection
        // problem — say so, instead of the generic "check your internet"
        // text, which is actively misleading here.
        const textEl=stateError.querySelector(".cst-state-text");
        if(textEl) textEl.textContent = err.status===429 ? t("customers.rateLimited") : t("customers.errorText");

        showState("error");

    }finally{

        if(typeof hideAppLoading==="function"){

            hideAppLoading();

        }

    }

}

// ========================================
// RENDER RESULTS
// ========================================

function renderResults(){

    resultCount.textContent=lastResults.length;

    if(!lastResults.length){

        showState("empty");

        return;

    }

    showState("results");

    // computers: the table and the customer beside it
    if(typeof cstIsPc==="function" && cstIsPc()){
        resultsBox.innerHTML="";
        if(!lastResults.includes(cstCur)){ cstCur=null; closeSheet(); }
        cstPaintGrid();
        return;
    }

    applyViewModeButtons();

    resultsBox.classList.toggle("cst-results-list",cstViewMode==="list");

    resultsBox.innerHTML=cstViewMode==="list"

        ? buildTable(lastResults)

        : lastResults.map(buildCard).join("");

}

function buildCard(item,index){

    const name=item.khName || item.engName || "-";

    const eng=item.khName && item.engName ? item.engName : "";

    const phone=item.telephone ? `

        <a class="cst-card-meta cst-card-phone" href="${escapeHtml(telLink(item.telephone))}" data-stop>

            ${ico("phone")}<span>${escapeHtml(item.telephone)}</span>

        </a>` : "";

    const legal=item.legalId ? `

        <span class="cst-card-meta">${ico("idcard")}<span>${escapeHtml(item.legalId)}</span></span>` : "";

    const dob=item.dob ? `

        <span class="cst-card-meta">${ico("calendar")}<span>${escapeHtml(item.dob)}</span></span>` : "";

    const address=item.address ? `

        <div class="cst-card-address">${ico("pin")}<span>${escapeHtml(item.address)}</span></div>` : "";

    return `

        <button type="button" class="cst-card" data-index="${index}">

            <div class="cst-card-top">

                <span class="cst-source ${sourceClass(item.source)}">${escapeHtml(item.source)}</span>

                <span class="cst-card-cif">CIF ${escapeHtml(item.cif || "-")}</span>

            </div>

            <div class="cst-card-name">${escapeHtml(name)}</div>

            ${eng ? `<div class="cst-card-eng">${escapeHtml(eng)}</div>` : ""}

            <div class="cst-card-balance">

                <span>${escapeHtml(t("customers.colBalance"))}</span>

                <strong>${escapeHtml(formatBalance(item.balance))}</strong>

            </div>

            <div class="cst-card-metas">${phone}${legal}${dob}</div>

            ${address}

        </button>

    `;

}

function buildTable(items){

    const rows=items.map((item,index)=>`

        <tr data-index="${index}">

            <td><span class="cst-source ${sourceClass(item.source)}">${escapeHtml(item.source)}</span></td>

            <td>${escapeHtml(item.cif)}</td>

            <td>${escapeHtml(item.khName)}</td>

            <td>${escapeHtml(item.engName)}</td>

            <td class="cst-num">${escapeHtml(formatBalance(item.balance))}</td>

            <td>${escapeHtml(item.telephone)}</td>

            <td>${escapeHtml(item.dob)}</td>

            <td>${escapeHtml(item.legalId)}</td>

            <td class="cst-td-wrap">${escapeHtml(item.address)}</td>

            <td>${escapeHtml(item.coBorrower)}</td>

        </tr>

    `).join("");

    return `

        <div class="cst-table-wrap">

            <table class="cst-table">

                <thead>

                    <tr>

                        <th>${escapeHtml(t("customers.colSource"))}</th>
                        <th>CIF</th>
                        <th>${escapeHtml(t("customers.khNameLabel"))}</th>
                        <th>${escapeHtml(t("customers.colEnglishName"))}</th>
                        <th class="cst-num">${escapeHtml(t("customers.colBalance"))}</th>
                        <th>${escapeHtml(t("customers.telephoneLabel"))}</th>
                        <th>${escapeHtml(t("customers.dobLabel"))}</th>
                        <th>${escapeHtml(t("customers.legalIdLabel"))}</th>
                        <th>${escapeHtml(t("customers.addressLabel"))}</th>
                        <th>${escapeHtml(t("customers.coBorrowerLabel"))}</th>

                    </tr>

                </thead>

                <tbody>${rows}</tbody>

            </table>

        </div>

    `;

}

// ========================================
// VIEW TOGGLE (card / list) — same pattern as Spot Check
// ========================================

function applyViewModeButtons(){

    document.getElementById("cstViewCardBtn").classList.toggle("active",cstViewMode==="card");

    document.getElementById("cstViewListBtn").classList.toggle("active",cstViewMode==="list");

}

function setViewMode(mode){

    if(mode===cstViewMode) return;

    cstViewMode=mode;

    try{ localStorage.setItem("cst_view",mode); }catch(e){}

    renderResults();

}

document.getElementById("cstViewCardBtn").addEventListener("click",()=>setViewMode("card"));

document.getElementById("cstViewListBtn").addEventListener("click",()=>setViewMode("list"));

// ========================================
// CARD / ROW TAP -> CUSTOMER INFORMATION SHEET
// ========================================

resultsBox.addEventListener("click",(e)=>{

    // The phone link dials directly instead of opening the sheet.
    if(e.target.closest("[data-stop]")) return;

    const el=e.target.closest("[data-index]");

    if(!el) return;

    const item=lastResults[Number(el.dataset.index)];

    if(!item) return;

    resultsBox.querySelectorAll(".is-selected").forEach(n=>n.classList.remove("is-selected"));

    el.classList.add("is-selected");

    openSheet(item);

});

function sheetRow(icon,labelKey,value,extra=""){

    return `

        <div class="cst-sheet-row">

            <span class="cst-sheet-row-ico">${ico(icon)}</span>

            <div class="cst-sheet-row-text">

                <div class="cst-sheet-label">${labelKey ? escapeHtml(t(labelKey)) : "CIF"}</div>

                <div class="cst-sheet-value">${value ? escapeHtml(value) : "-"}</div>

            </div>

            ${extra}

        </div>

    `;

}

function openSheet(item){

    const source=document.getElementById("cstSheetSource");

    source.textContent=item.source || "";

    source.className=`cst-source ${sourceClass(item.source)}`;

    document.getElementById("cstSheetName").textContent=item.khName || item.engName || "-";

    document.getElementById("cstSheetEngName").textContent=item.khName ? (item.engName || "") : "";

    document.getElementById("cstSheetBalance").textContent=formatBalance(item.balance);

    const copyBtn=item.cif ? `

        <button type="button" class="cst-sheet-action" data-copy="${escapeHtml(item.cif)}" aria-label="${escapeHtml(t("customers.copyCifAria"))}">${ico("copy")}</button>` : "";

    const callBtn=item.telephone ? `

        <a class="cst-sheet-action" href="${escapeHtml(telLink(item.telephone))}" aria-label="${escapeHtml(t("customers.telephoneLabel"))}">${ico("phone")}</a>` : "";

    document.getElementById("cstSheetRows").innerHTML=

        sheetRow("idcard","",item.cif,copyBtn)+

        sheetRow("idcard","customers.legalIdLabel",item.legalId)+

        sheetRow("calendar","customers.dobLabel",item.dob)+

        sheetRow("phone","customers.telephoneLabel",item.telephone,callBtn)+

        sheetRow("pin","customers.addressLabel",item.address)+

        sheetRow("users","customers.coBorrowerLabel",item.coBorrower);

    sheet.classList.add("show");

    sheet.setAttribute("aria-hidden","false");

}

function closeSheet(){

    sheet.classList.remove("show");

    sheet.setAttribute("aria-hidden","true");

}

sheet.addEventListener("click",async(e)=>{

    if(e.target.closest("[data-close]")){

        closeSheet();

        return;

    }

    const copy=e.target.closest("[data-copy]");

    if(copy){

        try{

            await navigator.clipboard.writeText(copy.dataset.copy);

            notify(t("customers.copied"),"success");

        }catch(err){

            console.error("Copy failed:",err);

        }

    }

});

document.addEventListener("keydown",(e)=>{

    if(e.key==="Escape" && sheet.classList.contains("show")) closeSheet();

});

// ========================================
// EVENTS
// ========================================

btnSearch.addEventListener("click",runCustomerSearch);

document.getElementById("btnRetrySearch").addEventListener("click",runCustomerSearch);

inputKeyword.addEventListener("keydown",function(e){

    if(e.key==="Enter"){

        runCustomerSearch();

    }

});

inputKeyword.addEventListener("input",function(){

    const empty=this.value.trim()==="";

    btnClearKeyword.hidden=this.value==="";

    if(empty){

        lastResults=[];

        resultCount.textContent="0";

        showState("start");

    }

});

btnClearKeyword.addEventListener("click",()=>{

    inputKeyword.value="";

    inputKeyword.dispatchEvent(new Event("input"));

    inputKeyword.focus();

});

// ========================================
// COMPUTERS (owner 18/12/2026): the search box in the ribbon, the
// results as a table like Excel (xl-grid.js) on the left and the
// customer picked on the right (the sheet, moved beside the table);
// ↑ ↓ in the table walk the customers. A status bar counts the results
// per source. Phones keep the cards / list and the sheet.
// ========================================
function cstIsPc(){ return document.body.classList.contains("cm-rb-on"); }

// [key, type, label key (or the label itself)]
const CST_COLS=[
    ["_no","number","#"],
    ["source","text","customers.colSource"],
    ["cif","text","CIF"],
    ["khName","text","customers.khNameLabel"],
    ["engName","text","customers.colEnglishName"],
    ["balance","number","customers.colBalance"],
    ["telephone","text","customers.telephoneLabel"],
    ["dob","text","customers.dobLabel"],
    ["legalId","text","customers.legalIdLabel"],
    ["address","text","customers.addressLabel"],
    ["coBorrower","text","customers.coBorrowerLabel"]
];
const cstColLabel=c=>{ const k=CST_COLS[c][2]; return k.includes(".") ? t(k) : k; };
const cstBalNum=v=>{ const n=Number(String(v ?? "").replace(/,/g,"")); return Number.isFinite(n) && String(v ?? "").trim()!=="" ? n : null; };
function cstCellText(r,key){
    if(key==="balance"){ const n=cstBalNum(r.balance); return n==null ? String(r.balance ?? "") : n; }
    return String(r[key] ?? "").trim();
}

let cstRows=[];        // { r, i } in the table's order (i = lastResults index)
let cstSort=null;      // { key, dir }
let cstGrid=null;
let cstCur=null;       // the customer on the right

function cstSetSort(key,dir){
    cstSort=key ? { key, dir:dir>0 ? 1 : -1 } : null;
    cstPaintGrid();
}

function cstPaintGrid(){
    cstRows=lastResults.map((r,i)=>({ r, i }));
    if(cstSort){
        const { key, dir }=cstSort;
        const val=r=>{ const v=cstCellText(r,key); return typeof v==="number" ? v : String(v).toLowerCase(); };
        cstRows.sort((a,b)=>{
            const x=val(a.r), y=val(b.r);
            const d=typeof x==="number" && typeof y==="number" ? x-y : String(x).localeCompare(String(y));
            return d*dir || a.i-b.i;
        });
    }
    document.getElementById("crThead").innerHTML=`<tr>${CST_COLS.map(([key,type],c)=>{
        if(key==="_no") return `<th class="cp-no">${escapeHtml(cstColLabel(c))}</th>`;
        const on=cstSort && cstSort.key===key ? (cstSort.dir>0 ? " cp-sort-asc" : " cp-sort-desc") : "";
        // the Khmer name = the "name" column for cr-colfilter.js
        return `<th data-sort-key="${key}" data-sort-type="${type}" class="${(type==="number" ? "md-num" : "")+(key==="khName" ? " md-name-col cr-branch-col" : "")+on}">${escapeHtml(cstColLabel(c))}</th>`;
    }).join("")}</tr>`;
    document.getElementById("crTbody").innerHTML=cstRows.map(({ r },k)=>`<tr data-i="${k}" class="${r===cstCur ? "cst-cur" : ""}">${CST_COLS.map(([key,type])=>{
        if(key==="_no") return `<td class="cp-no lg-rh">${k+1}</td>`;
        if(key==="source") return `<td><span class="cst-source ${sourceClass(r.source)}">${escapeHtml(r.source)}</span></td>`;
        if(key==="balance") return `<td class="md-num">${escapeHtml(formatBalance(r.balance))}</td>`;
        const v=cstCellText(r,key);
        return `<td${key==="khName" ? ' class="md-name-col"' : key==="address" ? ` class="cst-gtxt" title="${escapeHtml(v)}"` : ""}>${escapeHtml(v)}</td>`;
    }).join("")}</tr>`).join("");
    if(cstGrid) cstGrid.reset();
    cstPaintStatus();
    requestAnimationFrame(cstFitGrid);
    // Customer 360 (customers-360.js): the same results, one row per CIF
    if(window.CST360) CST360.render(lastResults);
}

function cstVisible(){
    return [...document.getElementById("crTbody").rows]
        .filter(tr=>tr.dataset.i!=null && !tr.classList.contains("cr-colf-hide") && !tr.classList.contains("lg-rowhide"))
        .map(tr=>cstRows[Number(tr.dataset.i)]?.r).filter(Boolean);
}
function cstPaintStatus(){
    const rows=cstVisible();
    const n=s=>rows.filter(r=>String(r.source || "").toLowerCase()===s).length.toLocaleString();
    document.getElementById("cstStRows").textContent=rows.length.toLocaleString();
    document.getElementById("cstStOs").textContent=n("os");
    document.getElementById("cstStPayroll").textContent=n("payroll");
    document.getElementById("cstStWo").textContent=n("wo");
}

// the customer on the right (a row clicked, or the active cell moved)
function cstPick(r){
    if(!r || (r===cstCur && sheet.classList.contains("show"))) return;
    cstCur=r;
    for(const tr of document.getElementById("crTbody").rows) tr.classList.toggle("cst-cur",cstRows[Number(tr.dataset.i)]?.r===r);
    openSheet(r);
}

// The sheet: beside the table on computers, back at the foot on phones.
const cstSheetHome=document.createComment("cst-sheet-home");
sheet.before(cstSheetHome);
function cstPlaceSheet(pc){
    if(pc) document.getElementById("cstSide").appendChild(sheet);
    else cstSheetHome.after(sheet);
    if(pc && !cstCur) closeSheet();
}

document.getElementById("crThead").addEventListener("click",e=>{
    const th=e.target.closest("th[data-sort-key]");
    if(!th || e.target.closest(".cr-colf-btn") || e.offsetX>th.clientWidth-8) return;   // the right edge = resize
    const key=th.dataset.sortKey;
    cstSetSort(key,cstSort && cstSort.key===key ? -cstSort.dir : (th.dataset.sortType==="number" ? -1 : 1));
});
// the active cell's row = the customer on the right (clicks and ↑ ↓)
let cstActTimer=null;
new MutationObserver(()=>{
    clearTimeout(cstActTimer);
    cstActTimer=setTimeout(()=>{
        if(!cstIsPc()) return;
        cstPaintStatus();
        const td=document.querySelector("#crTbody td.lg-act");
        const tr=td && td.closest("tr[data-i]");
        if(tr) cstPick(cstRows[Number(tr.dataset.i)]?.r);
    },30);
}).observe(document.getElementById("crTbody"),{ subtree:true, attributes:true, attributeFilter:["class"], childList:true });

function cstRowsAoa(list){
    return (list || cstVisible()).map(r=>CST_COLS.slice(1).map(([key])=>cstCellText(r,key)));
}
async function cstExportExcel(list){
    const rows=cstRowsAoa(list);
    if(!rows.length) return notify(t("customers.pc.nothing"),"warning");
    try{
        if(typeof showAppLoading==="function") showAppLoading(t("common.loading"));
        if(!window.XLSX){
            await new Promise((resolve,reject)=>{
                const sc=document.createElement("script");
                sc.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
                sc.onload=resolve; sc.onerror=reject;
                document.head.appendChild(sc);
            });
        }
        const head=CST_COLS.slice(1).map((c,k)=>cstColLabel(k+1));
        // CIF, phone and ID stay text (no 1.2E+9, leading zeros kept)
        const ws=XLSX.utils.aoa_to_sheet([head,...rows.map(r=>r.map((v,c)=>(CST_COLS[c+1][0]==="balance" ? v : String(v))))]);
        ws["!cols"]=CST_COLS.slice(1).map(([key])=>({ wch:key==="address" ? 40 : key==="khName" || key==="engName" ? 24 : 13 }));
        ws["!autofilter"]={ ref:XLSX.utils.encode_range({ s:{ r:0, c:0 }, e:{ r:rows.length, c:head.length-1 } }) };
        const wb=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb,ws,"Customers");
        const kw=inputKeyword.value.trim().replace(/[^\w\u1780-\u17FF]+/g,"_").slice(0,30);
        XLSX.writeFile(wb,`Customers_${kw || "search"}.xlsx`);
    }catch(err){
        console.error("[customers export]",err);
        notify(t("customers.pc.exportFailed"),"error");
    }finally{
        if(typeof hideAppLoading==="function") hideAppLoading();
    }
}
async function cstCopyAll(){
    const rows=cstRowsAoa();
    if(!rows.length) return notify(t("customers.pc.nothing"),"warning");
    const tsv=[CST_COLS.slice(1).map((c,k)=>cstColLabel(k+1)),...rows].map(r=>r.map(v=>String(v).replace(/[\t\n]+/g," ")).join("\t")).join("\n");
    try{
        await navigator.clipboard.writeText(tsv);
        notify(t("customers.pc.copied",{ n:rows.length.toLocaleString() }),"success");
    }catch(err){ console.error("Copy failed:",err); }
}

if(window.XLGrid){
    cstGrid=XLGrid.create({
        statusEl:document.getElementById("cstStatus"),
        table:document.getElementById("cstGrid"),
        body:document.getElementById("crTbody"),
        head:document.getElementById("crThead"),
        colCount:CST_COLS.length,
        colLabel:cstColLabel,
        colKey:c=>(CST_COLS[c][0]==="_no" ? "" : CST_COLS[c][0]),
        colHidden:()=>false,
        canHide:()=>false,
        text:(i,c)=>{ const it=cstRows[i]; const key=CST_COLS[c][0]; return !it ? "" : key==="_no" ? i+1 : cstCellText(it.r,key); },
        rowKey:i=>(cstRows[i] ? `${cstRows[i].r.source}|${cstRows[i].r.cif}|${cstRows[i].i}` : i),
        sort:(key,dir)=>cstSetSort(key,dir),
        hide:()=>{},
        hiddenCount:()=>0,
        showAll:()=>{},
        wrap:document.getElementById("cstGridWrap"),
        onLayout:cstPaintViewBtns,
        exportRows:idx=>cstExportExcel(idx.map(i=>cstRows[i]?.r).filter(Boolean)),
        canDelete:false,
        onChange:()=>{},
        store:{ headings:"cst_grid_headings", widths:"cst_grid_widths", freeze:"cst_grid_freeze" },
        freeze0:{ cols:3, rows:0 },
        bg:"var(--md-card-bg, #fff)", line:"var(--md-border, #e5e7eb)",
        t:(k,v)=>t(k,v), toast:notify
    });
}
if(window.CRColFilter) CRColFilter.init({ sort:(key,type,dir)=>cstSetSort(key,dir), items:()=>null });
function cstPaintViewBtns(st){
    document.getElementById("cstRbHeadings").setAttribute("aria-pressed",String(!!(st ? st.headings : cstGrid && cstGrid.headings)));
    document.getElementById("cstRbUnfreeze").hidden=!(st ? st.frozen : cstGrid && cstGrid.frozen);
}
if(cstGrid){
    cstPaintViewBtns();
    document.getElementById("cstRbHeadings").addEventListener("click",()=>cstGrid.setHeadings(!cstGrid.headings));
    document.getElementById("cstRbResetWidths").addEventListener("click",()=>cstGrid.resetWidths());
    document.getElementById("cstRbFreeze").addEventListener("click",()=>cstGrid.freezeHere());
    document.getElementById("cstRbUnfreeze").addEventListener("click",()=>cstGrid.unfreeze());
}
document.getElementById("cstRbExcel").addEventListener("click",()=>cstExportExcel());
document.getElementById("cstRbCopy").addEventListener("click",cstCopyAll);
document.getElementById("cstRbClearFilters").addEventListener("click",()=>{ if(window.CRColFilter) CRColFilter.clear(); });
document.getElementById("cstRbClearSort").addEventListener("click",()=>cstSetSort(null));

// the table and the customer fill the screen down to the status bar
function cstFitGrid(){
    const w=document.getElementById("cstGridWrap"), side=document.getElementById("cstSide");
    if(!cstIsPc()){ w.style.height=""; side.style.maxHeight=""; return; }
    const st=document.getElementById("cstStatus");
    const stH=st ? Math.round(st.getBoundingClientRect().height) : 0;
    const fit=el=>Math.max(220,window.innerHeight-(el.getBoundingClientRect().top+window.scrollY)-stH-8);
    w.style.height=`${fit(w)}px`;
    side.style.maxHeight=`${fit(side)}px`;
}
window.addEventListener("resize",cstFitGrid);
if(document.fonts && document.fonts.ready) document.fonts.ready.then(cstFitGrid);

const CST_XL={
    cstRbV360:'<rect x="2.5" y="3.5" width="6" height="13" rx="1" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><rect x="10.5" y="3.5" width="7" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><circle cx="14" cy="7.5" r="1.8" fill="var(--rb-xl-blue)"/><path d="M12 11.5h4M12 14h4" stroke="currentColor" opacity=".5"/>',
    cstRbVTable:'<rect x="2.5" y="3.5" width="15" height="13" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 7.5h15M2.5 11.5h15M7.5 3.5v13M12.5 3.5v13" stroke="var(--rb-xl-blue)" opacity=".8"/>',
    cstRbExcel:'<rect x="2.5" y="2.5" width="11" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M5 6.5h6M5 9.5h6M5 12.5h4" stroke="currentColor" opacity=".45"/><rect x="9" y="8" width="9" height="9" rx="1.5" fill="#1E7B45"/><path d="M11.4 10.4l4 4M15.4 10.4l-4 4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
    cstRbCopy:'<rect x="6.5" y="5.5" width="10" height="12" rx="1.5" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M4 14.5V3.5a1 1 0 0 1 1-1h8" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4"/><path d="M9 9h5M9 12h5M9 15h3" stroke="currentColor" opacity=".5"/>',
    cstRbClearFilters:'<path d="M2.5 3.5h12l-4.6 5.6v5.4l-2.8 1.6v-7z" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)" stroke-width="1.3" stroke-linejoin="round"/><path d="M13 12.5l4.5 4.5M17.5 12.5L13 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    cstRbClearSort:'<text x="1.5" y="8.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">A</text><text x="1.5" y="17.5" font-size="7.5" font-weight="700" font-family="Arial,sans-serif" fill="currentColor">Z</text><path d="M10 3v11M7.8 11.8L10 14l2.2-2.2" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.5 12.5l4.5 4.5M18 12.5L13.5 17" stroke="#D93025" stroke-width="1.8" stroke-linecap="round"/>',
    cstRbResetWidths:'<rect x="6.5" y="2.5" width="7" height="15" fill="var(--rb-xl-fill)" stroke="var(--rb-xl-blue)"/><path d="M1.5 10h17M1.5 10l2.5-2.5M1.5 10l2.5 2.5M18.5 10L16 7.5M18.5 10L16 12.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
    cstRbFreeze:'<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 2.5h15v4h-11v11h-4z" fill="var(--rb-xl-fill)"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.6"/><path d="M2.5 11.5h15M11.5 2.5v15" stroke="currentColor" opacity=".45"/>',
    cstRbUnfreeze:'<rect x="2.5" y="2.5" width="15" height="15" rx="1" fill="var(--rb-xl-bg)" stroke="currentColor"/><path d="M2.5 6.5h15M6.5 2.5v15" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-dasharray="2 1.5"/><path d="M13 10.5a3 3 0 1 1-1 4.6M13 10.5v2.3h2.3" fill="none" stroke="var(--rb-xl-blue)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
};
if(window.CMRibbon){
    Object.entries(CST_XL).forEach(([id,svg])=>{
        const b=document.getElementById(id);
        if(b && !b.querySelector(".rb-xl")) b.insertAdjacentHTML("afterbegin",`<span class="rb-xl" aria-hidden="true"><svg viewBox="0 0 20 20" width="20" height="20">${svg}</svg></span>`);
    });
    const $c=id=>document.getElementById(id);
    CMRibbon.create({
        id:"cstRibbon",
        host:document.querySelector(".page-container"),
        storageKey:"cst_ribbon",
        qatKey:"cst_ribbon_qat",
        qatDefaults:["cstRbExcel"],
        qatVersion:"1",
        tabs:[
            { id:"file", key:"ribbon.file", groups:[
                { key:"ribbon.gExport", els:()=>[$c("cstRbExcel"),$c("cstRbCopy")] }
            ] },
            { id:"data", key:"ribbon.data", groups:[
                { key:"ribbon.gSortFilter", els:()=>[$c("cstRbClearFilters"),$c("cstRbClearSort")] }
            ] },
            { id:"view", key:"ribbon.view", groups:[
                { key:"customers.pc360.gView", els:()=>[$c("cstRbV360"),$c("cstRbVTable")] },
                { key:"ribbon.gShow", els:()=>(cstGrid ? [$c("cstRbHeadings")] : []) },
                { key:"grid.gGrid", els:()=>(cstGrid ? [$c("cstRbResetWidths"),$c("cstRbFreeze"),$c("cstRbUnfreeze")] : []) }
            ] }
        ],
        search:()=>document.querySelector(".cst-search-row"),
        tips:{
            cstRbV360:"customers.pc360.view360", cstRbVTable:"customers.pc360.viewTable",
            cstRbExcel:"customers.pc.exportExcel", cstRbCopy:"customers.pc.copyAll",
            cstRbClearFilters:"ribbon.clearFilters", cstRbClearSort:"ribbon.clearSort",
            cstRbHeadings:"grid.headings", cstRbResetWidths:"grid.resetWidths", cstRbFreeze:"grid.freezeShort", cstRbUnfreeze:"grid.unfreezeShort"
        },
        onPlace:pc=>{
            cstPlaceSheet(pc);
            if(lastResults.length) renderResults();
            else document.getElementById("cstPc").hidden=true;
            requestAnimationFrame(cstFitGrid);
        }
    });
}

// ========================================
// PAGE READY
// ========================================

applyViewModeButtons();

// ?q=… — the Home assistant ("search customer 0012345") opens this page
// with the keyword already filled in and searched.
(function(){

    const q=new URLSearchParams(location.search).get("q");

    if(!q) return;

    inputKeyword.value=q;

    btnClearKeyword.hidden=false;

    // Drop it from the address bar so a reload or back-navigation
    // doesn't run the same search again on its own.
    history.replaceState(null,"",location.pathname);

    runCustomerSearch();

})();

console.log("Customer Search Ready.");
