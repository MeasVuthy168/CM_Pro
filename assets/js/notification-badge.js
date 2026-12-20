/* =========================================================
   CM_Pro Notification Badge
========================================================= */

async function fetchUnreadCount(badgeToken){

    const response = await fetch(

        `${API.BASE_URL}/api/notifications/unread-count`,

        {

            headers:{

                Authorization:
                `Bearer ${badgeToken}`

            }

        }

    );

    if(!response.ok){

        throw new Error(
            `HTTP ${response.status}`
        );

    }

    const data =
        await response.json();

    return Number(

        data.unreadCount ||

        data.count ||

        0

    );

}

// One unread-count request serves every caller within a few seconds —
// pages ask on load and again once their bottom bar is in place.
// force (a realtime refresh) always asks the server again.
const BADGE_REUSE_MS = 3000;
let badgeFetch = null; // { at, promise }

async function loadNotificationBadge(force){

    try{

        const badgeToken =

            localStorage.getItem("token") ||

            sessionStorage.getItem("token");

        if(!badgeToken) return;

        if(force || !badgeFetch || Date.now() - badgeFetch.at > BADGE_REUSE_MS){

            badgeFetch = { at: Date.now(), promise: fetchUnreadCount(badgeToken) };

        }

        let count;
        try{
            count = await badgeFetch.promise;
        }catch(err){
            badgeFetch = null;
            throw err;
        }

        // Remembered and painted again whenever the bottom bar is
        // (re)rendered (shared/page-transition.js).
        if(window.cmBadge) cmBadge.set(count);

        const badge =

            document.getElementById(
                "notificationBadge"
            );

        if(!badge) return;

        if(count > 0){

            badge.style.display =
                "flex";

            badge.innerText =

                count > 999
                ? "+999"
                : count;

        }else{

            badge.style.display =
                "none";

        }

    }catch(error){

        console.error(

            "Notification Badge Error:",

            error

        );

    }

}

// =========================================================
// INITIAL
// =========================================================

window.addEventListener(

    "load",

    ()=>{

        // The notifications list page (assets/js/notification.js)
        // already fetches this same unread count as part of its own
        // load, and drives this exact badge element from it directly
        // — an independent fetch here would just be a second request
        // for the same number, at the same moment.
        if(window.__CM_NOTIF_PAGE_ACTIVE) return;

        loadNotificationBadge();

    }

);

// =========================================================
// AUTO REFRESH
// Skipped while backgrounded (nothing to update if no one's looking)
// and on the notifications list page (its own 30s poll already keeps
// this badge current — see the comment above).
// =========================================================

setInterval(

    ()=>{

        if(document.hidden) return;
        if(window.__CM_NOTIF_PAGE_ACTIVE) return;

        loadNotificationBadge();

    },

    30000

);

// =========================================================
// PAGE BECOME ACTIVE
// =========================================================

document.addEventListener(

    "visibilitychange",

    ()=>{

        if(

            document.visibilityState ===

            "visible" &&

            !window.__CM_NOTIF_PAGE_ACTIVE

        ){

            loadNotificationBadge();

        }

    }

);

// =========================================================
// SERVICE WORKER REALTIME (legacy path — kept for safety,
// but the SW no longer sends REFRESH_BADGE this way; see
// BROADCAST CHANNEL section below for the real live path)
// =========================================================

if(

    "serviceWorker" in navigator

){

    navigator.serviceWorker

    .addEventListener(

        "message",

        event=>{

            if(

                event.data?.type ===

                "REFRESH_BADGE"

            ){

                console.log(

                    "Realtime Badge Refresh (SW message)"

                );

                loadNotificationBadge();

            }

        }

    );

}

// =========================================================
// BROADCAST CHANNEL (primary realtime path)
//
// The service worker posts REFRESH_BADGE / NEW_NOTIFICATION
// on this channel for every push it receives — this is what
// actually needs to be listened to for the badge to update
// live. It also lets any other page (e.g. an upload page)
// ping this tab the instant an upload finishes, without
// waiting for the web-push round trip at all.
// =========================================================

if("BroadcastChannel" in window){

    // cmChannel (shared/page-transition.js) closes the channel while
    // the page sits in the back/forward cache, so Back stays instant.
    const cmProChannel =
        cmChannel("cm-pro-notifications", event=>{

            if(

                event.data?.type === "REFRESH_BADGE" ||

                event.data?.type === "NEW_NOTIFICATION"

            ){

                console.log(

                    "Realtime Badge Refresh (BroadcastChannel)"

                );

                loadNotificationBadge(true);

            }

        }

    );

    // Call window.CMProNotify.ping() right after any successful
    // upload (or other action that creates a notification) to
    // refresh the badge instantly in this tab and every other
    // open tab — no need to wait for the push round trip.
    window.CMProNotify = {

        ping(){

            try{

                cmProChannel.postMessage({
                    type:"REFRESH_BADGE"
                });

            }catch(err){

                console.error(
                    "CMProNotify ping failed:",
                    err
                );

            }

        }

    };

}
