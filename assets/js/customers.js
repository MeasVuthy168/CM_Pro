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
    if(pcBox) pcBox.hidden=which!=="results" || !document.body.classList.contains("cst-pc-on");

    const pcActs=document.getElementById("cstPcActs");
    if(pcActs) pcActs.hidden=which!=="results";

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

    // computers: Customer 360 (customers-360.js)
    if(typeof cstIsPc==="function" && cstIsPc()){
        resultsBox.innerHTML="";
        if(window.CST360) CST360.render(lastResults);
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

    // Contract LD (OS / WO only; Payroll has none)
    const ld=item.ld ? `

        <span class="cst-card-meta cst-card-ld">${ico("clipboard")}<span>${escapeHtml(item.ld)}</span></span>` : "";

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

            <div class="cst-card-metas">${ld}${phone}${legal}${dob}</div>

            ${address}

        </button>

    `;

}

function buildTable(items){

    const rows=items.map((item,index)=>`

        <tr data-index="${index}">

            <td><span class="cst-source ${sourceClass(item.source)}">${escapeHtml(item.source)}</span></td>

            <td>${escapeHtml(item.cif)}</td>

            <td>${escapeHtml(item.ld || "-")}</td>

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
                        <th>${escapeHtml(t("customers.pc360.contractLd"))}</th>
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

        (item.ld ? sheetRow("clipboard","customers.pc360.contractLd",item.ld) : "")+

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
// COMPUTERS (owner 18/12/2026): no ribbon, no table, no status bar —
// one search row (Excel / Copy on its right) and Customer 360 below
// (customers-360.js: the customers found on the left, the one picked
// on the right). Phones keep the cards / list and the sheet.
// ========================================
const CST_PC_Q="(hover:hover) and (pointer:fine) and (min-width:1024px)";
const cstPcMq=window.matchMedia ? matchMedia(CST_PC_Q) : { matches:false };
function cstIsPc(){ return document.body.classList.contains("cst-pc-on"); }
function cstApplyPc(){
    const on=!!cstPcMq.matches;
    if(on===cstIsPc() && document.body.dataset.cstPcInit) return;
    document.body.dataset.cstPcInit="1";
    document.body.classList.toggle("cst-pc-on",on);
    if(on) closeSheet();
    if(lastResults.length) renderResults();
    else document.getElementById("cstPc").hidden=true;
}
cstApplyPc();
if(cstPcMq.addEventListener) cstPcMq.addEventListener("change",cstApplyPc);

// Excel / Copy: every result, these columns
const CST_COLS=[
    ["source","customers.colSource"],
    ["cif","CIF"],
    ["ld","customers.pc360.contractLd"],
    ["khName","customers.khNameLabel"],
    ["engName","customers.colEnglishName"],
    ["balance","customers.colBalance"],
    ["telephone","customers.telephoneLabel"],
    ["dob","customers.dobLabel"],
    ["legalId","customers.legalIdLabel"],
    ["address","customers.addressLabel"],
    ["coBorrower","customers.coBorrowerLabel"]
];
const cstColLabel=c=>{ const k=CST_COLS[c][1]; return k.includes(".") ? t(k) : k; };
const cstBalNum=v=>{ const n=Number(String(v ?? "").replace(/,/g,"")); return Number.isFinite(n) && String(v ?? "").trim()!=="" ? n : null; };
function cstCellText(r,key){
    if(key==="balance"){ const n=cstBalNum(r.balance); return n==null ? String(r.balance ?? "") : n; }
    return String(r[key] ?? "").trim();
}
function cstRowsAoa(){
    return lastResults.map(r=>CST_COLS.map(([key])=>cstCellText(r,key)));
}
async function cstExportExcel(){
    const rows=cstRowsAoa();
    if(!rows.length) return notify(t("customers.pc.nothing"),"warning");
    try{
        if(typeof showAppLoading==="function") showAppLoading(t("common.loading"));
        if(!window.XLSX){
            await new Promise((resolve,reject)=>{
                const sc=document.createElement("script");
                sc.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
                if (window.cmSri) cmSri(sc, sc.src);
                sc.onload=resolve; sc.onerror=reject;
                document.head.appendChild(sc);
            });
        }
        const head=CST_COLS.map((c,k)=>cstColLabel(k));
        // CIF, phone and ID stay text (no 1.2E+9, leading zeros kept)
        const ws=XLSX.utils.aoa_to_sheet([head,...rows.map(r=>r.map((v,c)=>(CST_COLS[c][0]==="balance" ? v : String(v))))]);
        ws["!cols"]=CST_COLS.map(([key])=>({ wch:key==="address" ? 40 : key==="khName" || key==="engName" ? 24 : 13 }));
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
    const tsv=[CST_COLS.map((c,k)=>cstColLabel(k)),...rows].map(r=>r.map(v=>String(v).replace(/[\t\n]+/g," ")).join("\t")).join("\n");
    try{
        await navigator.clipboard.writeText(tsv);
        notify(t("customers.pc.copied",{ n:rows.length.toLocaleString() }),"success");
    }catch(err){ console.error("Copy failed:",err); }
}
document.getElementById("cstPcExcel").addEventListener("click",cstExportExcel);
document.getElementById("cstPcCopy").addEventListener("click",cstCopyAll);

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
