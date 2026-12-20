// =========================
// COMPONENT LOADER
// =========================

let loaded=0;

async function loadComponent(id,file){

    try{

        const useCache=id!=="topbar-container";

        const cached=useCache ? sessionStorage.getItem("comp_"+id) : null;

        if(cached){

            document.getElementById(id).innerHTML=cached;

        }else{

            const response=await fetch(file);

            const html=await response.text();

            document.getElementById(id).innerHTML=html;

            if(useCache){

                sessionStorage.setItem("comp_"+id,html);

            }

        }

        if(id==="topbar-container"){

            initTopbar({

                titleKey:"nav.setting",

                showBack:true,

                showLogo:false,

                showProfile:false

            });

        }

        // Set the active nav item right when bottomnav actually
        // finishes loading — avoids racing a blind setTimeout
        // against a possibly-slow network fetch.

        if(id==="bottomnav-container"){

            const items=document.querySelectorAll(".bottom-nav-item");

            items.forEach(item=>item.classList.remove("active"));

            items[1]?.classList.add("active");

        }

    }catch(err){

        console.error(err);

    }finally{

        loaded++;

        if(loaded>=2){

            setTimeout(()=>{

                if(typeof hideGlobalSplash==="function"){

                    hideGlobalSplash();

                }

            },300);

        }

    }

}

// =========================
// OFFLINE DETECT
// =========================

function updateOnlineStatus(){

    const banner=document.getElementById("offlineBanner");

    if(banner){

        banner.style.display=navigator.onLine ? "none" : "block";

    }

}

window.addEventListener("online",updateOnlineStatus);

window.addEventListener("offline",updateOnlineStatus);

updateOnlineStatus();

// =========================
// LOAD COMPONENTS
// =========================

loadComponent("topbar-container","/CM_Pro/components/topbar.html");

loadComponent("bottomnav-container","/CM_Pro/components/bottomnav.html");

// =========================
// PUSH
// =========================

if(window.PushNotification){

    PushNotification.init();

}

// =========================
// FAILSAFE SPLASH
// =========================

window.addEventListener("load",()=>{

    setTimeout(()=>{

        if(typeof hideGlobalSplash==="function"){

            hideGlobalSplash();

        }

    },2500);

});

// =========================
// LOAD USER INFO
// =========================
// FIX: /assets/user-photo/:username requires a JWT (requireJwt on
// the server), but a plain <img src="..."> has no way to send an
// Authorization header — so a fresh (uncached) request always 401s.
// It only ever "worked" when the service worker already had a
// cached 200 response for that exact URL from some earlier
// successful load. Fetching with fetch() + the Authorization header
// + converting the response to a blob URL is the actual fix: this
// still goes through the same service worker (which forwards
// event.request, headers included), so a successful fetch here also
// warms the SW cache for next time, same as before — it just
// actually succeeds now instead of depending on a cache that may
// not exist yet.
//
// The photo still gets a skeleton pulse while loading, and one
// automatic retry (short delay, cache-busted) before falling back
// to the default avatar — a single dropped request on a flaky
// mobile connection shouldn't be treated as permanent failure.

let photoLoadToken=0;
let photoObjectUrl=null;

async function loadProfilePhoto(username){

    const img=document.getElementById("settingPhoto");

    if(!img || !username) return;

    const fallback="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22%3E%3Cpath fill=%22%239AA5B1%22 d=%22M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z%22/%3E%3C/svg%3E";

    const photoUrl=`${API.BASE_URL}/assets/user-photo/${username}`;

    // Each call gets its own token so an in-flight retry from a
    // previous call (e.g. pageshow firing right after load) can't
    // clobber a newer, already-successful load.

    const myToken=++photoLoadToken;

    // Show the on-device copy (config/session.js keeps it fresh)
    // straight away, so the page doesn't paint a placeholder first.
    let cached="";
    try{ cached=localStorage.getItem(`cm_user_photo_${username}`) || ""; }catch{}
    if(cached){
        img.src=cached;
    }else{
        img.classList.add("photo-loading");
    }

    async function attempt(isRetry){

        try{

            const token=

                localStorage.getItem("token") ||
                sessionStorage.getItem("token");

            const url=

                isRetry ?
                    `${photoUrl}?retry=${Date.now()}` :
                    photoUrl;

            const res=await fetch(url,{

                headers: token ?
                    { Authorization:`Bearer ${token}` } :
                    {}

            });

            if(myToken!==photoLoadToken) return;

            if(!res.ok){

                throw new Error(`HTTP ${res.status}`);

            }

            const blob=await res.blob();

            if(myToken!==photoLoadToken) return;

            // revoke the previous object URL (if any) before
            // creating a new one, so these don't leak memory across
            // repeated loads (bfcache restores, retries, etc.)
            if(photoObjectUrl){

                URL.revokeObjectURL(photoObjectUrl);

            }

            photoObjectUrl=URL.createObjectURL(blob);

            img.src=photoObjectUrl;

            img.classList.remove("photo-loading");

        }catch(err){

            if(myToken!==photoLoadToken) return;

            if(!isRetry){

                setTimeout(()=>attempt(true),800);

                return;

            }

            console.error("Profile photo load failed:",err);

            img.classList.remove("photo-loading");

            // Offline / server hiccup: keep the on-device copy if we
            // showed one rather than swapping to the default avatar.
            if(!cached) img.src=fallback;

        }

    }

    attempt(false);

}

async function loadUserProfile(){

    try{

        const user=JSON.parse(localStorage.getItem("loggedInUser") || "{}");

        const fullnameEl=document.getElementById("settingFullname");

        // Starts tagged data-i18n="common.loading" — drop it now that JS
        // owns this element's content, so a later CMI18n.apply() pass
        // (e.g. triggered by topbar/bottomnav loading in) can't stomp
        // this name back to "Loading...".
        fullnameEl.removeAttribute("data-i18n");

        fullnameEl.innerText=

            user.fullname || user.username || "Unknown";

        if(user.username){

            loadProfilePhoto(user.username);

        }

    }catch(err){

        console.error(err);

    }

}

// =========================
// FIX: RELOAD PHOTO ON BACK / BFCACHE RESTORE
// =========================
// Only reacts to a genuine bfcache restore (event.persisted) —
// checking img.complete/naturalWidth here too (as before) caused
// a false positive on *every* normal page load, since pageshow
// fires right after load while the photo request kicked off by
// loadUserProfile() is often still in flight, restarting it
// needlessly.

window.addEventListener("pageshow",function(event){

    if(!event.persisted) return;

    const user=JSON.parse(localStorage.getItem("loggedInUser") || "{}");

    if(user.username){

        loadProfilePhoto(user.username);

    }

});

// =========================
// FIX: RECOVER ON RESUME (hybrid WebView safety net)
// =========================
// Capacitor/Cordova-style WebViews don't always fire pageshow /
// event.persisted reliably on back-navigation the way a normal
// browser tab does. visibilitychange is the more dependable
// signal across environments for "the user is looking at this
// page again" — used here purely as a recovery check, so it only
// reloads the photo if it's actually missing/broken right now.

document.addEventListener("visibilitychange",function(){

    if(document.visibilityState!=="visible") return;

    const img=document.getElementById("settingPhoto");

    if(!img) return;

    const broken=!img.complete || img.naturalWidth===0;

    if(!broken) return;

    const user=JSON.parse(localStorage.getItem("loggedInUser") || "{}");

    if(user.username){

        loadProfilePhoto(user.username);

    }

});

// =========================
// NOTIFICATION SWITCH
// =========================

// Settings → Notification (owner 20/12/2026): an accordion with three
// switches. "All" is this phone's push (as before) plus the person's own
// switch on the server; Reason Arrear / System turn off just those pushes
// (server: /api/notifications/prefs). Off = no push; the list still has them.
async function initNotificationSwitch(){

    const toggle=document.getElementById("notifyToggle");
    const reasonT=document.getElementById("notifyReasonToggle");
    const systemT=document.getElementById("notifySystemToggle");
    const row=document.getElementById("notifyRow");
    const box=document.getElementById("notifyOptions");
    const chevron=document.getElementById("notifyChevron");
    const summary=document.getElementById("notifySummary");

    if(!toggle) return;

    const tr=(k,fb)=>(window.CMI18n&&CMI18n.t)?CMI18n.t(k):fb;
    const token=()=>localStorage.getItem("token")||sessionStorage.getItem("token")||"";
    let prefs={all:true,reasonArrear:true,system:true};

    function paint(){
        const allOn=toggle.checked;
        [reasonT,systemT].forEach(t=>{ t.disabled=!allOn; t.closest(".notify-opt").classList.toggle("is-off",!allOn); });
        if(summary){
            summary.textContent=!allOn ? tr("settings.notify.off","Off")
                : (reasonT.checked&&systemT.checked ? tr("settings.notify.on","On") : tr("settings.notify.some","Partly on"));
        }
    }

    async function save(patch){
        try{
            const res=await fetch(`${API.BASE_URL}/api/notifications/prefs`,{
                method:"POST",
                headers:{"Content-Type":"application/json",Authorization:`Bearer ${token()}`},
                body:JSON.stringify(patch)
            });
            const data=await res.json();
            if(data&&data.ok&&data.prefs) prefs=data.prefs;
        }catch(e){ console.error("notification prefs save",e); }
    }

    row.addEventListener("click",()=>{
        const isOpen=box.classList.toggle("open");
        chevron.classList.toggle("open",isOpen);
    });

    try{
        const res=await fetch(`${API.BASE_URL}/api/notifications/prefs`,{headers:{Authorization:`Bearer ${token()}`}});
        const data=await res.json();
        if(data&&data.ok&&data.prefs) prefs=data.prefs;
    }catch(e){ /* keep the defaults */ }

    let deviceOn=false;
    try{ deviceOn=await PushNotification.isEnabled(); }catch(e){}
    toggle.checked=deviceOn&&prefs.all!==false;
    reasonT.checked=prefs.reasonArrear!==false;
    systemT.checked=prefs.system!==false;
    paint();

    toggle.onchange=async function(){

        if(this.checked){

            localStorage.setItem("notificationEnabled","true");

            const ok=await PushNotification.enable();
            if(ok===false){ this.checked=false; paint(); return; }
            await save({all:true});

        }else{

            await PushNotification.disable();
            await save({all:false});

        }
        paint();

    };

    reasonT.onchange=async function(){ paint(); await save({reasonArrear:this.checked}); };
    systemT.onchange=async function(){ paint(); await save({system:this.checked}); };

    window.addEventListener("cm-language-changed",paint);

}

// =========================
// ACCORDION PICKER (shared by Theme + Language)
// =========================
// A header row (.setting-item, id = toggleId) expands/collapses a
// list of radio rows (id = optionsId) below it — one per entry in
// list. Tapping an option calls set() and re-renders; tapping the
// header toggles .open on both the options box and its "›" arrow
// (rotated 90° while open via CSS).

function initAccordionPicker(toggleId,chevronId,optionsId,list,get,set,withFlag){

    const toggleRow=document.getElementById(toggleId);
    const chevron=document.getElementById(chevronId);
    const optionsBox=document.getElementById(optionsId);

    if(!toggleRow || !chevron || !optionsBox || !list) return;

    function labelFor(item){
        if(item.labelKey && window.CMI18n) return CMI18n.t(item.labelKey);
        return item.label;
    }

    function render(){

        const current=get();

        optionsBox.innerHTML = list.map(item => `
            <div class="acc-option" data-id="${item.id}">
                <span class="acc-option-radio${item.id===current ? " checked" : ""}">
                    <span class="acc-option-radio-dot"></span>
                </span>
                ${withFlag ? (item.flagIcon
                    ? `<img class="acc-option-flag-img" src="${item.flagIcon}" alt="">`
                    : `<span class="acc-option-flag">${item.flag}</span>`) : ""}
                <span class="acc-option-label">${labelFor(item)}</span>
            </div>
        `).join("");

        optionsBox.querySelectorAll(".acc-option").forEach(row => {
            row.addEventListener("click", () => {
                set(row.dataset.id);
                render();
            });
        });

    }

    toggleRow.addEventListener("click", () => {
        const isOpen=optionsBox.classList.toggle("open");
        chevron.classList.toggle("open",isOpen);
    });

    // Theme's own labels (Auto/Light/Dark) are translated too — unlike
    // plain data-i18n DOM text, this JS-generated markup needs its own
    // re-render when the language changes.
    window.addEventListener("cm-language-changed", render);

    render();

}

// window.CMTheme / window.CM_THEME_LIST come from shared/theme.js
// (Auto / Light / Dark — "auto" resolves to the OS preference).
function initThemeSwitch(){

    if(!window.CMTheme || !window.CM_THEME_LIST) return;

    initAccordionPicker(
        "themeToggle","themeChevron","themeOptions",
        CM_THEME_LIST,CMTheme.get,CMTheme.set,false
    );

}

// window.CMLanguage / window.CM_LANGUAGE_LIST come from shared/language.js.
function initLanguageSwitch(){

    if(!window.CMLanguage || !window.CM_LANGUAGE_LIST) return;

    initAccordionPicker(
        "languageToggle","languageChevron","languageOptions",
        CM_LANGUAGE_LIST,CMLanguage.get,CMLanguage.set,true
    );

}

// =========================
// LOGOUT DIALOG
// =========================

function initLogoutDialog(){

    const logoutBtn=document.getElementById("logoutBtn");

    const logoutDialog=document.getElementById("logoutDialog");

    const btnLogoutYes=document.getElementById("btnLogoutYes");

    const btnLogoutNo=document.getElementById("btnLogoutNo");

    if(!logoutBtn || !logoutDialog || !btnLogoutYes || !btnLogoutNo){

        console.error("Logout dialog elements not found.");

        return;

    }

    logoutBtn.addEventListener("click",()=>{

        logoutDialog.classList.add("show");

    });

    btnLogoutNo.addEventListener("click",()=>{

        logoutDialog.classList.remove("show");

    });

    btnLogoutYes.addEventListener("click",()=>{

        localStorage.removeItem("token");

        localStorage.removeItem("loggedInUser");

        sessionStorage.clear();

        // App Lock state (config/session.js) — a logout is a full
        // session end, not just a lock, so this must be cleared too
        // rather than leaving a stale "locked" flag behind for
        // whoever logs in next on this device.
        localStorage.removeItem("cm_lock_active");

        localStorage.removeItem("cm_lock_last_activity");

        window.location.replace("/CM_Pro/login.html");

    });

}

// =========================
// PAGE INIT
// =========================

window.addEventListener("load",()=>{

    loadUserProfile();

    initNotificationSwitch();

    initThemeSwitch();

    initLanguageSwitch();

    initLogoutDialog();

});
