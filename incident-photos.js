/* Incident Report: photos of the scene, kept with the report and printed in its PDF.

   Take Photo opens the camera; Add Photos picks from the gallery (several at once). Each photo is
   shrunk to PHOTO_PX on its long side as a JPEG (a few hundred KB) and kept in IndexedDB
   (routeiq-incident / photos), since a tab's draft lives in localStorage, which can't hold
   pictures. The report's own id (ir-report-id, saved with the draft) ties them together, so a
   draft put back gets its photos back. A caption can be typed under each one.

   Photos whose report has no draft left (it was saved or closed) are cleared after KEEP_DAYS,
   leaving time to send it again. The PDF reads them through window.IncidentPhotos.list(). */
(function () {
    "use strict";

    var form = document.getElementById("ir-form");
    if (!form || !window.indexedDB) return;

    var DB = "routeiq-incident", STORE = "photos";
    var PHOTO_PX = 1600, QUALITY = 0.78, MAX_PHOTOS = 30, KEEP_DAYS = 7;
    var idInput = document.getElementById("ir-report-id");
    var countInput = document.getElementById("ir-photo-count");
    var listEl = document.getElementById("ir-photos");
    var noteEl = document.getElementById("ir-photos-note");
    var shown = []; // { id, dataUrl, w, h, caption, taken } in the order taken

    /* ---------- Storage ---------- */

    var dbPromise = null;
    function db() {
        if (!dbPromise) {
            dbPromise = new Promise(function (resolve, reject) {
                var req = indexedDB.open(DB, 1);
                req.onupgradeneeded = function () {
                    var store = req.result.createObjectStore(STORE, { keyPath: "id" });
                    store.createIndex("report", "report");
                };
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { reject(req.error); };
            });
        }
        return dbPromise;
    }

    function tx(mode, fn) {
        return db().then(function (d) {
            return new Promise(function (resolve, reject) {
                var t = d.transaction(STORE, mode), out = fn(t.objectStore(STORE));
                t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
                t.onerror = function () { reject(t.error); };
            });
        });
    }

    function photosOf(report) {
        return tx("readonly", function (s) { return s.index("report").getAll(report); }).then(function (list) {
            return (list || []).sort(function (a, b) { return a.taken - b.taken || a.added - b.added; });
        });
    }

    /* ---------- The report's id ---------- */

    function newId() {
        return "ir-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    }

    if (!idInput.value) idInput.value = newId();

    // Tells the tab its draft changed, so the id (and the count) are saved with it
    function touch() {
        countInput.value = String(shown.length);
        countInput.dispatchEvent(new Event("input", { bubbles: true }));
    }

    /* ---------- Showing them ---------- */

    function readAsDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(r.result); };
            r.onerror = function () { reject(r.error); };
            r.readAsDataURL(blob);
        });
    }

    function timeText(ms) {
        return new Date(ms).toLocaleString([], { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
    }

    var loadToken = 0;
    function load() {
        var token = ++loadToken, report = idInput.value;
        return photosOf(report).then(function (list) {
            return Promise.all(list.map(function (p) {
                return readAsDataUrl(p.blob).then(function (url) {
                    return { id: p.id, dataUrl: url, w: p.w, h: p.h, caption: p.caption || "", taken: p.taken };
                });
            }));
        }).then(function (items) {
            if (token !== loadToken) return;
            shown = items;
            render();
        }).catch(function (err) { console.error(err); });
    }

    function render() {
        listEl.textContent = "";
        shown.forEach(function (p, i) {
            var card = document.createElement("figure");
            card.className = "ir-photo";
            var img = document.createElement("img");
            img.src = p.dataUrl;
            img.alt = "Photo " + (i + 1) + (p.caption ? ": " + p.caption : "");
            var cap = document.createElement("figcaption");
            var meta = document.createElement("span");
            meta.className = "ir-photo-meta";
            meta.textContent = "Photo " + (i + 1) + " · " + timeText(p.taken);
            var input = document.createElement("input");
            input.type = "text";
            input.className = "ir-photo-caption";
            input.placeholder = "Caption (what it shows)";
            input.value = p.caption;
            input.setAttribute("aria-label", "Caption for photo " + (i + 1));
            // Kept with the photo, not in the tab's draft
            input.setAttribute("data-no-draft", "");
            input.addEventListener("change", function () {
                p.caption = input.value.trim();
                tx("readwrite", function (s) {
                    var get = s.get(p.id);
                    get.onsuccess = function () {
                        if (get.result) { get.result.caption = p.caption; s.put(get.result); }
                    };
                }).then(touch);
            });
            var remove = document.createElement("button");
            remove.type = "button";
            remove.className = "ir-photo-remove";
            remove.textContent = "Remove";
            remove.addEventListener("click", function () {
                if (!confirm("Remove photo " + (i + 1) + " from this report?")) return;
                tx("readwrite", function (s) { s.delete(p.id); }).then(function () {
                    shown.splice(shown.indexOf(p), 1);
                    render();
                    touch();
                });
            });
            cap.appendChild(meta);
            cap.appendChild(input);
            cap.appendChild(remove);
            card.appendChild(img);
            card.appendChild(cap);
            listEl.appendChild(card);
        });
        noteEl.textContent = shown.length ? shown.length + " photo" + (shown.length === 1 ? "" : "s") + " with this report." : "No photos yet.";
    }

    /* ---------- Adding them ---------- */

    function shrink(file) {
        var load = window.createImageBitmap ? createImageBitmap(file, { imageOrientation: "from-image" }) :
            new Promise(function (resolve, reject) {
                var img = new Image();
                img.onload = function () { resolve(img); };
                img.onerror = reject;
                img.src = URL.createObjectURL(file);
            });
        return load.then(function (bmp) {
            var scale = Math.min(1, PHOTO_PX / Math.max(bmp.width, bmp.height));
            var c = document.createElement("canvas");
            c.width = Math.round(bmp.width * scale);
            c.height = Math.round(bmp.height * scale);
            c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
            return new Promise(function (resolve) {
                c.toBlob(function (blob) { resolve({ blob: blob, w: c.width, h: c.height }); }, "image/jpeg", QUALITY);
            });
        });
    }

    function add(files) {
        var room = MAX_PHOTOS - shown.length;
        if (room <= 0) { alert("A report can hold " + MAX_PHOTOS + " photos."); return; }
        files = Array.prototype.slice.call(files, 0, room);
        noteEl.textContent = "Adding " + files.length + " photo" + (files.length === 1 ? "" : "s") + "…";
        var report = idInput.value;
        files.reduce(function (chain, file, k) {
            return chain.then(function () {
                return shrink(file).then(function (img) {
                    var rec = {
                        id: report + ":" + Date.now().toString(36) + k, report: report, blob: img.blob, w: img.w, h: img.h,
                        // A gallery photo keeps when it was taken; one from the camera is now
                        taken: file.lastModified || Date.now(), added: Date.now(), caption: ""
                    };
                    return tx("readwrite", function (s) { s.put(rec); });
                });
            });
        }, Promise.resolve()).then(load).then(touch).catch(function (err) {
            console.error(err);
            noteEl.textContent = "A photo couldn't be added (the tablet may be out of space).";
        });
    }

    ["ir-photo-camera", "ir-photo-gallery"].forEach(function (id) {
        var input = document.getElementById(id);
        input.addEventListener("change", function () {
            if (input.files && input.files.length) add(input.files);
            input.value = "";
        });
    });
    document.getElementById("ir-photo-take").addEventListener("click", function () { document.getElementById("ir-photo-camera").click(); });
    document.getElementById("ir-photo-pick").addEventListener("click", function () { document.getElementById("ir-photo-gallery").click(); });

    // A draft put back brings its own report id: show that report's photos
    idInput.addEventListener("change", load);
    idInput.addEventListener("input", load);
    load();

    /* ---------- Clearing old ones ---------- */

    // Report ids still in a draft (this tablet's tabs keep theirs in localStorage)
    function liveReports() {
        var live = {};
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (key.indexOf("fleetMgrDraft:") !== 0) continue;
                var d = JSON.parse(localStorage.getItem(key) || "{}");
                if (d.values && d.values["ir-report-id"]) live[d.values["ir-report-id"]] = true;
            }
        } catch (e) { /* storage unavailable: keep everything */ return null; }
        return live;
    }

    setTimeout(function () {
        var live = liveReports();
        if (!live) return;
        live[idInput.value] = true;
        var cutoff = Date.now() - KEEP_DAYS * 86400000;
        tx("readwrite", function (s) {
            var req = s.openCursor();
            req.onsuccess = function () {
                var c = req.result;
                if (!c) return;
                if (!live[c.value.report] && c.value.added < cutoff) c.delete();
                c.continue();
            };
        }).catch(function () {});
    }, 3000);

    window.IncidentPhotos = {
        list: function () { return shown.slice(); }
    };
})();
