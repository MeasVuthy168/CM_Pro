window.API = {

    BASE_URL:
        "https://cm-backend-new.onrender.com",

    // =========================
    // GET TOKEN
    // =========================

    getToken(){

        return (

            localStorage.getItem("token") ||

            sessionStorage.getItem("token")

        );

    },

    // =========================
    // POST
    // =========================

    async post(endpoint, data){

        const token =
            this.getToken();

        const response = await fetch(

            this.BASE_URL + endpoint,

            {
                method:"POST",

                headers:{

                    "Content-Type":
                        "application/json",

                    Authorization:
                        `Bearer ${token}`

                },

                body:
                    JSON.stringify(data)

            }
        );

        return response.json();

    },

    // =========================
    // GET
    // =========================

    async get(endpoint){

        const token =
            this.getToken();

        const response = await fetch(

            this.BASE_URL + endpoint,

            {
                headers:{

                    Authorization:
                        `Bearer ${token}`

                }
            }
        );

        return response.json();

    }

};

// =========================================================
// SERVICE WORKER REGISTER + UPDATE CHECK
// login.js already registers the SW, but only login.html loads
// login.js — an already-authenticated session opens straight into
// app pages and never visits login.html again, so the browser was
// never asked to check for a newer service-worker.js. This file is
// loaded on nearly every page, so registering (idempotent — the
// browser no-ops if the same script/scope is already registered)
// and explicitly calling update() here means every page load has a
// chance to pick up a newer deploy, not just a login.
// =========================================================

if("serviceWorker" in navigator){

    window.addEventListener("load", ()=>{

        navigator.serviceWorker
            .register("/CM_Pro/service-worker.js")
            .then(reg=>{

                reg.update();

            })
            .catch(()=>{});

    });

}

// =========================
// SRI for scripts loaded on demand (security audit M6, 20/12/2026)
// The <script> tags in the HTML already carry integrity=; the libraries a
// page loads only when needed (Excel/PDF export, map, Word report) take
// their hash from here, so a changed CDN file is refused by the browser.
// Each CDN URL below is a fixed version, so its hash never changes.
// =========================
window.CM_SRI = Object.freeze({
    "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js": "sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz",
    "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js": "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw",
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js": "sha384-NElt3Op+9NBMCYaef5HxeJmU4Xeard/Lku8ek6hoPTvYkQPh3zLIrJP7KiRocsxO",
    "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js": "sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H",
    "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js": "sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk",
    "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js": "sha384-4xaIisuLEy2lo2HkB2C4rEf7v8jbTb2kuogX6TkuEt9feTWKBSFSOzsqNNbV+sKh"
});

// Give a <script> element its integrity hash (call before appending it).
window.cmSri = function (el, url) {
    const hash = window.CM_SRI[url];
    if (hash) {
        el.integrity = hash;
        el.crossOrigin = "anonymous";
    }
    return el;
};
