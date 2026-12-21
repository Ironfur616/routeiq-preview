/* Route IQ Hub outbox (hub-live branch): what's waiting to be sent to Route IQ Hub.

   Forms put a record here the moment it's final (an observation when its PDF is made); the shell's
   hub-sync.js sends everything waiting whenever this tablet is signed in to Hub and has signal, and
   takes each one out once Hub has it. Kept in its own IndexedDB database, "routeiq-hub", so it never
   touches Route IQ's own data (the fleetMgr... entries, backups and drafts are left exactly as they are).

     item: { key: "<table>:<source id>", table, row, files, created, tries, error }
     files: [{ kind, name, blob }]: sent to Hub's documents with the record (the observation's PDF)
     The key makes a record queued twice (its PDF made again) replace the waiting copy, not add one.

   window.RouteIQHubOutbox:
     put(table, row, files)   queue a record (row.source_id must be set), with any files -> Promise
     all()             everything waiting, oldest first              -> Promise of items
     remove(key)       take one out (it's in Hub)                    -> Promise
     note(key, error)  remember why one couldn't be sent yet          -> Promise
   Loaded by the shell (index.html) and by each form that sends to Hub. */
(function () {
    "use strict";

    var DB = "routeiq-hub";
    var STORE = "outbox";
    var dbPromise = null;

    function open() {
        if (!dbPromise) {
            dbPromise = new Promise(function (resolve, reject) {
                var req = indexedDB.open(DB, 1);
                req.onupgradeneeded = function () {
                    if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" });
                };
                req.onsuccess = function () {
                    req.result.onversionchange = function () { req.result.close(); dbPromise = null; };
                    resolve(req.result);
                };
                req.onerror = function () { dbPromise = null; reject(req.error); };
            });
        }
        return dbPromise;
    }

    function tx(mode, fn) {
        return open().then(function (db) {
            return new Promise(function (resolve, reject) {
                var t = db.transaction(STORE, mode);
                var result;
                t.oncomplete = function () { resolve(result); };
                t.onerror = function () { reject(t.error); };
                t.onabort = function () { reject(t.error); };
                result = fn(t.objectStore(STORE));
            });
        });
    }

    function put(table, row, files) {
        if (!row || !row.source_id) return Promise.reject(new Error("A Hub record needs a source_id"));
        var item = { key: table + ":" + row.source_id, table: table, row: row, files: files || [], created: Date.now(), tries: 0, error: "" };
        return tx("readwrite", function (s) { s.put(item); }).then(function () {
            // Tell the shell there's something to send (this page may be a form inside it)
            try { if (window.top && window.top.RouteIQHub) window.top.RouteIQHub.sendSoon(); } catch (e) { /* other window */ }
            try { document.dispatchEvent(new CustomEvent("hub-queued", { detail: { key: item.key } })); } catch (e) { /* old browser */ }
        });
    }

    function all() {
        return tx("readonly", function (s) {
            var out = [];
            s.openCursor().onsuccess = function (e) {
                var c = e.target.result;
                if (c) { out.push(c.value); c.continue(); }
            };
            return out;
        }).then(function (items) {
            return items.sort(function (a, b) { return a.created - b.created; });
        });
    }

    function remove(key) {
        return tx("readwrite", function (s) { s.delete(key); });
    }

    function note(key, error) {
        return tx("readwrite", function (s) {
            var req = s.get(key);
            req.onsuccess = function () {
                var item = req.result;
                if (!item) return;
                item.tries = (item.tries || 0) + 1;
                item.error = String(error || "");
                s.put(item);
            };
        });
    }

    window.RouteIQHubOutbox = { put: put, all: all, remove: remove, note: note };
})();
