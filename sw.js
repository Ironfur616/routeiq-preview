// Service worker for Route IQ.
// Bump CACHE_NAME whenever a precached file changes so old caches get
// cleaned up on the next activate.
// Every app on the same github.io address shares one set of caches. The UI preview copy
// (routeiq-preview/, 2026-12-09) keeps its app files under a "preview-" name, and each copy only
// ever clears its own old versions (see activate), never another app's caches. The three caches
// below are opened by name from the pages too, so they keep one name and are shared.
var PREFIX = self.registration.scope.indexOf("/routeiq-preview/") !== -1 ? "preview-" : "";
var CACHE_NAME = PREFIX + "fleet-mgr-v386";
// Spreadsheets shared to the app wait here until Route Sheets imports them (never cleared on update)
var SHARE_INBOX = "routeiq-share-inbox";
// OpenStreetMap streets downloaded for live route maps (map-live.js): slow to fetch, so kept across updates
var STREETS = "routeiq-streets";
// The card and license readers (vendor/: Tesseract OCR, ZXing barcodes, about 7 MB): fetched the
// first time a scan is used, then kept across updates so they work offline and aren't downloaded again
var READERS = "routeiq-readers";

var PRECACHE_URLS = [
    "./",
    "./index.html",
    "./theme.js",
    "./settings.js",
    "./hub-outbox.js",
    "./hub-sync.js",
    "./hub-observation.js",
    "./hub-forms.js",
    "./kpi-dashboard.html",
    "./kpi-dashboard.js",
    "./observation.html",
    "./observation.js",
    "./crew-out.html",
    "./road-test.html",
    "./road-test.js",
    "./ride-along.html",
    "./ride-along.js",
    "./skills-checklist.html",
    "./skills-checklist.js",
    "./dq-docs.html",
    "./dq-docs.js",
    "./dq-store.js",
    "./post-accident.html",
    "./notes.html",
    "./notes.js",
    "./trainees.html",
    "./trainees.js",
    "./accounts.html",
    "./accounts.js",
    "./agenda.html",
    "./agenda.js",
    "./safety-lane-ck.html",
    "./missed-tracker.html",
    "./missed-tracker.js",
    "./new-customers.html",
    "./new-customers.js",
    "./bulk-pickup.html",
    "./bulk-pickup.js",
    "./rca.html",
    "./rca.js",
    "./route-audit.html",
    "./route-audit.js",
    "./route-audit-pdf.js",
    "./employee-writeup.html",
    "./employee-writeup-pdf.js",
    "./incident-report.html",
    "./incident-report.js",
    "./incident-report-pdf.js",
    "./incident-scan.js",
    "./incident-photos.js",
    "./brand.js",
    "./service-assist.html",
    "./service-assist.js",
    "./route-streets.html",
    "./route-streets.js",
    "./map-lens.html",
    "./map-library.js",
    "./map-live.js",
    "./leaflet.js",
    "./leaflet.css",
    "./house-store.js",
    "./route-lookup.js",
    "./drive-backup.js",
    "./backup.js",
    "./county-pull.js",
    "./styles.css",
    "./nav.js",
    "./tabs.js",
    "./home.js",
    "./whats-new.js",
    "./signature-pad.js",
    "./date-select.js",
    "./my-signature.js",
    "./jspdf.umd.min.js",
    "./xlsx.mini.min.js",
    "./pdf-viewer.js",
    "./pdf-store.js",
    "./saved-pdfs.js",
    "./pdf.min.js",
    "./pdf.worker.min.js",
    "./generate-pdf.js",
    "./pin-lock.js",
    "./sw-register.js",
    "./tracker-dialog.js",
    "./work-days.js",
    "./recycle-calendar.js",
    "./manifest.webmanifest",
    "./assets/routeiq-logo.png",
    "./assets/routeiq-logo-ink.png",
    "./assets/icons/ew-logo-192.png",
    "./assets/icons/icon-192.png",
    "./assets/icons/icon-512.png",
    "./assets/icons/icon-maskable-192.png",
    "./assets/icons/icon-maskable-512.png",
    "./assets/icons/apple-touch-icon.png",
    "./assets/icons/favicon-32.png"
];

self.addEventListener("install", function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function (cache) {
                // cache: "reload" skips the browser's HTTP cache. GitHub Pages sends max-age=600,
                // so without it a new version could precache 10-minute-old copies of the files
                // it was meant to replace, and then keep serving them.
                return cache.addAll(PRECACHE_URLS.map(function (url) {
                    return new Request(url, { cache: "reload" });
                }));
            })
            .then(function () {
                return self.skipWaiting();
            })
    );
});

self.addEventListener("activate", function (event) {
    event.waitUntil(
        caches.keys()
            .then(function (keys) {
                return Promise.all(
                    keys
                        // Only this copy's own old versions: never another app's caches
                        .filter(function (key) {
                            return key.indexOf(PREFIX + "fleet-mgr-") === 0 && key !== CACHE_NAME;
                        })
                        .map(function (key) {
                            return caches.delete(key);
                        })
                );
            })
            .then(function () {
                return self.clients.claim();
            })
    );
});

self.addEventListener("fetch", function (event) {
    var request = event.request;

    // .xlsx files shared to Route IQ (manifest share_target): keep them, then open the app,
    // which sends them to Route Sheets for import
    if (request.method === "POST" && new URL(request.url).pathname.endsWith("/share-import")) {
        event.respondWith(receiveShare(request));
        return;
    }

    if (request.method !== "GET") {
        return;
    }

    // Other sites (Google sign-in and Drive, the county's map data) go straight to the network
    if (new URL(request.url).origin !== self.location.origin) {
        return;
    }

    // The readers (vendor/): cache-first in their own cache. They never change at a path (a new
    // version gets a new file name), so there's nothing to check the network for once they're kept.
    if (new URL(request.url).pathname.indexOf("/vendor/") !== -1) {
        event.respondWith(
            caches.open(READERS).then(function (cache) {
                return cache.match(request, { ignoreSearch: true }).then(function (cached) {
                    if (cached) return cached;
                    return fetch(request).then(function (response) {
                        if (response && response.ok) cache.put(request, response.clone());
                        return response;
                    });
                });
            })
        );
        return;
    }

    // Pages, scripts and styles: network first so field crews always get the latest
    // code when online, falling back to the cached copy offline. "no-cache" makes the
    // browser check with the server (a cheap 304 when nothing changed) instead of
    // reusing its own copy for up to 10 minutes.
    // Published route maps (assets/Maps/*.route.json) count as code: a newly committed one must
    // reach every device, and a missing one is never cached
    var isCode = request.mode === "navigate" ||
        request.destination === "script" || request.destination === "style" ||
        /\.route\.json$/i.test(new URL(request.url).pathname);
    if (isCode && new URL(request.url).origin === self.location.origin) {
        event.respondWith(
            fetch(request.url, { cache: "no-cache", credentials: "same-origin" })
                .then(function (response) {
                    if (response && response.ok) {
                        var copy = response.clone();
                        caches.open(CACHE_NAME).then(function (cache) {
                            cache.put(request, copy);
                        });
                    }
                    return response;
                })
                .catch(function () {
                    return caches.match(request, { ignoreSearch: true }).then(function (cached) {
                        if (cached) return cached;
                        if (request.mode === "navigate") return caches.match("./index.html");
                        return Response.error();
                    });
                })
        );
        return;
    }

    // Everything else (icons, images, fonts): cache-first, filling in and
    // refreshing the cache from the network when a new asset is requested.
    event.respondWith(
        caches.match(request).then(function (cached) {
            if (cached) {
                return cached;
            }
            return fetch(request).then(function (response) {
                if (response && response.status === 200 && response.type === "basic") {
                    var copy = response.clone();
                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(request, copy);
                    });
                }
                return response;
            });
        })
    );
});

function receiveShare(request) {
    // Spreadsheets go to Route Sheets' import; a Route IQ backup (.json) to the restore preview
    var landing = new URL("./index.html?import-shared=1", self.registration.scope).href;
    return request.formData()
        .then(function (data) {
            var files = data.getAll("files").filter(function (f) { return f && f.name; });
            if (files.some(function (f) { return /\.json$/i.test(f.name); })) {
                landing = new URL("./index.html?restore-shared=1", self.registration.scope).href;
            }
            return caches.open(SHARE_INBOX).then(function (cache) {
                return Promise.all(files.map(function (file, i) {
                    var key = new URL("./share-inbox/" + Date.now() + "-" + i, self.registration.scope).href;
                    return cache.put(key, new Response(file, {
                        headers: {
                            "Content-Type": file.type || "application/octet-stream",
                            "X-File-Name": encodeURIComponent(file.name)
                        }
                    }));
                }));
            });
        })
        .catch(function () { /* nothing usable was shared; the app still opens */ })
        .then(function () { return Response.redirect(landing, 303); });
}
