/* DQ document photos: a trainee's driver's license (front and back) and medical card, taken on
   DQ Documents (dq-docs.js) for their driver qualification file. Kept in IndexedDB
   (routeiq-dq / photos), one record per trainee and photo: the cropped, flattened picture the PDF
   prints, and the photo as taken with its corners, turn and look, so it can be adjusted again.

   They're personal, so they don't stay: anything older than KEEP_DAYS is removed every time the
   app opens (index.html loads this too), and they're never in backups (only fleetMgr... entries in
   localStorage are). The PDF isn't kept in Saved PDFs either (dq-docs.js sets noStore).

   window.DqStore: get(trainee) -> { front, back, med } · put(record) · remove(trainee, slot) ·
   purge() · KEEP_DAYS · expires(record) -> the time it's removed */
(function () {
    "use strict";

    if (!window.indexedDB) return;

    var DB = "routeiq-dq", STORE = "photos";
    var KEEP_DAYS = 30, DAY = 86400000;

    var dbPromise = null;
    function db() {
        if (!dbPromise) {
            dbPromise = new Promise(function (resolve, reject) {
                var req = indexedDB.open(DB, 1);
                req.onupgradeneeded = function () {
                    var store = req.result.createObjectStore(STORE, { keyPath: "id" });
                    store.createIndex("trainee", "trainee");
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

    // Photos belong to the trainee's name, any case and spacing
    function key(trainee) {
        return String(trainee || "").trim().replace(/\s+/g, " ").toLowerCase();
    }

    function get(trainee) {
        return tx("readonly", function (s) { return s.index("trainee").getAll(key(trainee)); }).then(function (list) {
            var out = {};
            (list || []).forEach(function (r) {
                if (r.captured >= Date.now() - KEEP_DAYS * DAY) out[r.slot] = r;
            });
            return out;
        });
    }

    function put(record) {
        record.trainee = key(record.trainee);
        record.id = record.trainee + "|" + record.slot;
        return tx("readwrite", function (s) { s.put(record); });
    }

    function remove(trainee, slot) {
        return tx("readwrite", function (s) { s.delete(key(trainee) + "|" + slot); });
    }

    // Everything taken more than KEEP_DAYS ago goes
    function purge() {
        var cutoff = Date.now() - KEEP_DAYS * DAY;
        return tx("readwrite", function (s) {
            var req = s.openCursor();
            req.onsuccess = function () {
                var c = req.result;
                if (!c) return;
                if (!(c.value.captured >= cutoff)) c.delete();
                c.continue();
            };
        }).catch(function () { /* nothing to clear */ });
    }

    purge();

    window.DqStore = {
        get: get,
        put: put,
        remove: remove,
        purge: purge,
        KEEP_DAYS: KEEP_DAYS,
        expires: function (record) { return record.captured + KEEP_DAYS * DAY; }
    };
})();
