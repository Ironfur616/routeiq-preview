/* Route IQ Hub, live (hub-live branch): sign in to Hub and send what Route IQ records to it.

   Route IQ keeps working exactly as before: everything is still saved on this tablet first, and
   nothing here reads back from Hub or changes Route IQ's own data. Forms put finished records in the
   outbox (hub-outbox.js); this sends them to Hub when the tablet is signed in and has signal, and
   keeps them waiting (and safe) when it isn't.

   Settings → Route IQ Hub: sign in with your Hub email and password, pick the yard this tablet works
   in, see what's waiting, Send now, Sign out. The header shows a small Hub status: sent, waiting (n),
   a problem (!), or offline. Tapping it opens Settings.

   The Trainee Roster is sent too, without touching the roster page: this reads fleetMgrTrainees (never
   writes it) whenever the app starts, comes back on screen or the roster is saved, and queues each
   trainee whose card changed since it was last sent. Hub's sync_trainee() then makes the person and
   their training match (0011_sync_trainee.sql). What was last sent is remembered under
   "routeiqHubTraineesSent". A trainee deleted on the tablet stays in Hub.

   The sign-in is kept by Supabase's library under "routeiq-hub-auth" and the yard under
   "routeiqHubYard": not fleetMgr... names, so Route IQ's backups and restores never carry them.
   Loaded only by the shell (index.html), after settings.js and vendor/supabase-*.js. */
(function () {
    "use strict";

    var HUB_URL = "https://unmbhoaiwtjpejclqkoa.supabase.co";
    // The publishable key: safe in a web page (Hub's row-level security decides what a login may do)
    var HUB_KEY = "sb_publishable_tkYYQ1dw6Fh1gWw5idqzYw_4HCTkxWZ";
    var YARD_KEY = "routeiqHubYard";
    var LAST_KEY = "routeiqHubLastSent";
    var EVERY_MS = 60000;
    var ROSTER_KEY = "fleetMgrTrainees";
    var ROSTER_SENT_KEY = "routeiqHubTraineesSent";

    var settingsBody = document.querySelector(".settings-dialog .settings-body");
    var header = document.querySelector(".app-header");
    var outbox = window.RouteIQHubOutbox;
    if (!settingsBody || !header || !outbox) return;

    var client = null;
    try {
        if (window.supabase && window.supabase.createClient) {
            client = window.supabase.createClient(HUB_URL, HUB_KEY, {
                auth: { persistSession: true, autoRefreshToken: true, storageKey: "routeiq-hub-auth", detectSessionInUrl: false }
            });
        }
    } catch (e) { client = null; }

    var state = { session: null, profile: null, yards: [], waiting: 0, sending: false, error: "", lastSent: +localStorage.getItem(LAST_KEY) || 0 };

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
    }

    /* ---------- header status ---------- */

    var pill = document.createElement("button");
    pill.type = "button";
    pill.className = "hub-pill";
    pill.hidden = true;
    var settingsBtn = header.querySelector(".settings-open");
    if (settingsBtn) header.insertBefore(pill, settingsBtn);
    else header.appendChild(pill);
    pill.addEventListener("click", function () {
        if (settingsBtn) settingsBtn.click();
        setTimeout(function () {
            var fold = group.querySelector(".settings-fold");
            if (fold && fold.getAttribute("aria-expanded") !== "true") fold.click();
        }, 0);
    });

    /* ---------- Settings section ---------- */

    var group = document.createElement("fieldset");
    group.className = "settings-group hub-group";
    group.innerHTML =
        "<legend>Route IQ Hub</legend>" +
        '<p class="mt-hint">Sends observations to Route IQ Hub, the office site, as soon as their PDF is made. ' +
            "Everything is still kept on this tablet first, and waits here safely when there's no signal.</p>" +
        '<div class="hub-out">' +
            '<label class="settings-label" for="hub-email">Hub email</label>' +
            '<input type="email" class="settings-input" id="hub-email" autocomplete="username">' +
            '<label class="settings-label" for="hub-password">Hub password</label>' +
            '<input type="password" class="settings-input" id="hub-password" autocomplete="current-password">' +
            '<div class="backup-actions"><button type="button" class="generate-pdf hub-signin">Sign In to Hub</button></div>' +
        "</div>" +
        '<div class="hub-in" hidden>' +
            '<p class="hub-who"></p>' +
            '<label class="settings-label hub-yard-label" for="hub-yard">This tablet\'s yard</label>' +
            '<select class="settings-input" id="hub-yard"></select>' +
            '<p class="mt-hint hub-yard-note"></p>' +
            '<p class="hub-queue" aria-live="polite"></p>' +
            '<div class="backup-actions">' +
                '<button type="button" class="generate-pdf hub-send">Send Now</button>' +
                '<button type="button" class="send-email hub-signout">Sign Out</button>' +
            "</div>" +
        "</div>" +
        '<p class="backup-status hub-status" role="status" aria-live="polite"></p>';
    settingsBody.appendChild(group);

    var el = {
        out: group.querySelector(".hub-out"),
        inn: group.querySelector(".hub-in"),
        email: group.querySelector("#hub-email"),
        password: group.querySelector("#hub-password"),
        signin: group.querySelector(".hub-signin"),
        who: group.querySelector(".hub-who"),
        yard: group.querySelector("#hub-yard"),
        queue: group.querySelector(".hub-queue"),
        yardLabel: group.querySelector(".hub-yard-label"),
        yardNote: group.querySelector(".hub-yard-note"),
        send: group.querySelector(".hub-send"),
        signout: group.querySelector(".hub-signout"),
        status: group.querySelector(".hub-status")
    };

    function say(text, bad) {
        el.status.textContent = text || "";
        el.status.classList.toggle("is-error", !!bad);
    }

    function when(ms) {
        if (!ms) return "never";
        var d = new Date(ms);
        var today = new Date().toDateString() === d.toDateString();
        return (today ? "today" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" })) + " at " +
            d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    }

    function render() {
        var signedIn = !!state.session;
        el.out.hidden = signedIn;
        el.inn.hidden = !signedIn;
        if (signedIn) {
            var p = state.profile;
            el.who.innerHTML = "Signed in as <strong>" + esc((p && p.full_name) || state.session.user.email) + "</strong>" +
                (p ? " (" + esc({ admin: "Admin", supervisor: "Supervisor", office: "Office staff", viewer: "View only" }[p.role] || p.role) + ")" : "");
            el.queue.textContent = state.waiting
                ? state.waiting + (state.waiting === 1 ? " record is" : " records are") + " waiting to send." + (state.error ? " Last try: " + state.error : "")
                : "Nothing waiting. Last sent " + when(state.lastSent) + ".";
            var yardId = localStorage.getItem(YARD_KEY);
            var yard = state.yards.filter(function (y) { return y.id === yardId; })[0];
            group.classList.toggle("needs-yard", !yard);
            el.yardLabel.textContent = yard ? "This tablet's yard" : "Choose this tablet's yard (once)";
            el.yardNote.textContent = yard
                ? "This tablet's yard: " + yard.name + " \u2713 Remembered on this tablet; change it only if the tablet moves."
                : "Records wait on the tablet until a yard is chosen. You only choose it once.";
            el.send.disabled = state.sending || !state.waiting;
            el.send.textContent = state.sending ? "Sending…" : "Send Now";
        }

        // Header: hidden until this tablet has ever been signed in or has something waiting
        pill.hidden = !signedIn && !state.waiting;
        var label, cls;
        if (!navigator.onLine) { label = "Hub · offline" + (state.waiting ? " (" + state.waiting + ")" : ""); cls = "is-off"; }
        else if (!signedIn) { label = "Hub · sign in"; cls = "is-bad"; }
        else if (!localStorage.getItem(YARD_KEY)) { label = "Hub · choose yard"; cls = "is-bad"; }
        else if (state.error && state.waiting) { label = "Hub · " + state.waiting + " not sent"; cls = "is-bad"; }
        else if (state.waiting) { label = "Hub · " + state.waiting + " waiting"; cls = "is-wait"; }
        else { label = "Hub ✓"; cls = "is-ok"; }
        pill.textContent = label;
        pill.className = "hub-pill " + cls;
        pill.title = signedIn ? "Route IQ Hub: last sent " + when(state.lastSent) : "Route IQ Hub: not signed in";
    }

    function countWaiting() {
        return outbox.all().then(function (items) {
            state.waiting = items.length;
            if (!items.length) state.error = "";
            render();
            return items;
        }).catch(function () { return []; });
    }

    /* ---------- Trainee Roster ---------- */

    var HUB_ROLES = ["res-rear-driver", "res-helper", "com-fel-driver", "com-roll-off-driver"];

    // A roster role in Hub's terms, including the two used before 2026-11-03
    function hubRole(role, lob) {
        if (HUB_ROLES.indexOf(role) !== -1) return role;
        if (String(role || "").indexOf("helper") === 0) return "res-helper";
        return lob === "commercial" ? "com-fel-driver" : "res-rear-driver";
    }

    function readJson(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch (e) { return fallback; }
    }

    // What Hub gets for one card (the fields sync_trainee reads)
    function traineePayload(t) {
        var em = t.emergency || {};
        return {
            id: t.id, name: String(t.name || "").trim(), role: hubRole(t.role, t.lob), start: t.start || "",
            status: t.status || "training", signedOff: t.signedOff || "", trainer: t.trainer || "", notes: t.notes || "",
            phone: t.phone || "", email: t.email || "",
            emergency: { name: em.name || "", relation: em.relation || "", phone: em.phone || "", email: em.email || "", address: em.address || "" },
            sizes: { shirt: (t.sizes && t.sizes.shirt) || "" },
            steps: t.steps || {}
        };
    }

    // Queue every trainee whose card differs from what Hub last got (or what's already waiting)
    function queueRoster() {
        var roster = readJson(ROSTER_KEY, []);
        if (!Array.isArray(roster) || !roster.length) return Promise.resolve();
        var sent = readJson(ROSTER_SENT_KEY, {});
        return outbox.all().then(function (items) {
            var waiting = {};
            items.forEach(function (it) { if (it.table === "trainees") waiting[it.row.source_id] = it.row.fp; });
            var chain = Promise.resolve();
            roster.forEach(function (t) {
                if (!t || !t.id || !String(t.name || "").trim()) return;
                var payload = traineePayload(t);
                var fp = JSON.stringify(payload);
                if (sent[t.id] === fp || waiting[t.id] === fp) return;
                chain = chain.then(function () {
                    return outbox.put("trainees", { source_id: t.id, fp: fp, trainee: payload }, []);
                });
            });
            return chain;
        }).catch(function () { /* the outbox couldn't open: try again next time */ });
    }

    function sendTrainee(item, yard) {
        return client.rpc("sync_trainee", { t: item.row.trainee, yard: yard }).then(function (r) {
            if (r.error) throw r.error;
            var sent = readJson(ROSTER_SENT_KEY, {});
            sent[item.row.source_id] = item.row.fp;
            localStorage.setItem(ROSTER_SENT_KEY, JSON.stringify(sent));
        });
    }

    /* ---------- signing in ---------- */

    function loadProfile() {
        if (!client || !state.session) return Promise.resolve();
        var uid = state.session.user.id;
        return Promise.all([
            client.from("profiles").select("full_name, role, active").eq("id", uid).maybeSingle(),
            client.from("yards").select("id, name").eq("active", true).order("name")
        ]).then(function (r) {
            state.profile = r[0].data || null;
            state.yards = r[1].data || [];
            var saved = localStorage.getItem(YARD_KEY);
            if (!state.yards.some(function (y) { return y.id === saved; })) {
                saved = state.yards.length === 1 ? state.yards[0].id : "";
                if (saved) localStorage.setItem(YARD_KEY, saved); else localStorage.removeItem(YARD_KEY);
            }
            el.yard.innerHTML = (saved ? "" : '<option value="">Choose the yard…</option>') +
                state.yards.map(function (y) { return '<option value="' + esc(y.id) + '">' + esc(y.name) + "</option>"; }).join("");
            el.yard.value = saved || "";
            render();
        });
    }

    el.signin.addEventListener("click", function () {
        if (!client) return say("Route IQ Hub couldn't load. Check the signal and reload the app.", true);
        var email = el.email.value.trim();
        if (!email || !el.password.value) return say("Type your Hub email and password.", true);
        el.signin.disabled = true;
        say("Signing in…");
        client.auth.signInWithPassword({ email: email, password: el.password.value }).then(function (r) {
            el.signin.disabled = false;
            el.password.value = "";
            if (r.error) return say(r.error.message === "Invalid login credentials" ? "That email and password don't match a Hub login." : r.error.message, true);
            say("Signed in." + (localStorage.getItem(YARD_KEY) ? "" : " Now choose this tablet's yard."));
            setTimeout(function () { if (!localStorage.getItem(YARD_KEY)) el.yard.focus(); }, 600);
        });
    });

    el.signout.addEventListener("click", function () {
        var msg = state.waiting
            ? "Sign out of Route IQ Hub? The " + state.waiting + " waiting record(s) stay on this tablet and send after someone signs in again."
            : "Sign out of Route IQ Hub?";
        if (!confirm(msg)) return;
        client.auth.signOut().then(function () { say("Signed out."); });
    });

    el.yard.addEventListener("change", function () {
        if (el.yard.value) localStorage.setItem(YARD_KEY, el.yard.value);
        say(el.yard.value ? "Yard saved. Records send to Hub automatically from now on." : "");
        render();
        sendSoon();
    });

    el.send.addEventListener("click", function () { send(true); });

    /* ---------- sending ---------- */

    function plain(error) {
        var m = (error && (error.message || error.details)) || String(error || "");
        if (/row-level security|permission denied/i.test(m)) return "your Hub login can't add records to that yard (ask a Hub admin).";
        if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return "no connection to Hub.";
        if (/JWT|token|session/i.test(m)) return "the Hub sign-in expired; sign in again.";
        return m;
    }

    /* One record: insert it (or find it, if Hub already has it from an earlier try or a backup import),
       then attach its files (the observation's PDF) to Hub's documents. Each file is recorded under
       "pdf:<record source id>", so a retry never attaches the same PDF twice. Resolves when all of it is
       in Hub; rejects with Supabase's error otherwise, and the record stays waiting. */
    function sendOne(item, yard) {
        if (item.table === "trainees") return sendTrainee(item, yard);
        var row = Object.assign({}, item.row);
        if (!row.yard_id) row.yard_id = yard;
        return client.from(item.table).insert(row).select("id, person_id, yard_id").maybeSingle().then(function (r) {
            if (!r.error && r.data) return r.data;
            // Hub kept a fuller copy of this form (0010_resaved_forms.sql): nothing more to send
            if (!r.error) return null;
            if (r.error.code !== "23505") throw r.error;
            // Hub already has this record (an earlier try, a skills phase saved again, a backup import):
            // bring it up to date with what the tablet has now
            var update = Object.assign({}, row);
            delete update.yard_id;
            return client.from(item.table).update(update).eq("source", "route-iq").eq("source_id", row.source_id)
                .select("id, person_id, yard_id").maybeSingle().then(function (f) {
                    if (f.error) throw f.error;
                    if (!f.data) throw new Error("Hub has this record but this login can't see it.");
                    return f.data;
                });
        }).then(function (rec) {
            if (!rec) return;
            var files = item.files || [];
            var chain = Promise.resolve();
            files.forEach(function (file, i) {
                chain = chain.then(function () { return attach(rec, row, file, i); });
            });
            return chain;
        });
    }

    function attach(rec, row, file, i) {
        if (!file || !file.blob) return Promise.resolve();
        var sourceId = "pdf:" + row.source_id + (i ? ":" + i : "");
        return client.from("documents").select("id").eq("source", "route-iq").eq("source_id", sourceId).maybeSingle().then(function (have) {
            if (have.error) throw have.error;
            if (have.data) return; // attached on an earlier try
            var id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : null;
            if (!id) throw new Error("This browser can't make file ids.");
            var type = file.blob.type || "application/pdf";
            var path = rec.yard_id + "/" + (rec.person_id || "none") + "/" + id + (type === "application/pdf" ? ".pdf" : "");
            return client.storage.from("documents").upload(path, file.blob, { contentType: type, upsert: false }).then(function (up) {
                if (up.error) throw up.error;
                return client.from("documents").insert({
                    id: id, yard_id: rec.yard_id, person_id: rec.person_id, kind: file.kind || "other", related_id: rec.id,
                    title: String(file.name || "Route IQ PDF").replace(/\.pdf$/i, ""), document_date: file.date || row.observed_on || null,
                    file_path: path, file_name: file.name || "route-iq.pdf", mime_type: type, size_bytes: file.blob.size,
                    source: "route-iq", source_id: sourceId
                }).then(function (ins) {
                    if (!ins.error || ins.error.code === "23505") return;
                    return client.storage.from("documents").remove([path]).then(function () { throw ins.error; });
                });
            });
        });
    }

    function send(byHand) {
        if (state.sending || !client) return Promise.resolve();
        if (!state.session) { if (byHand) say("Sign in to Hub first.", true); return countWaiting(); }
        var yard = localStorage.getItem(YARD_KEY);
        if (!yard) { if (byHand) say("Choose this tablet's yard first.", true); return countWaiting(); }
        if (!navigator.onLine) { if (byHand) say("No signal. They'll send when there is.", true); return countWaiting(); }

        state.sending = true;
        render();
        var sent = 0, failed = 0, lastError = "";
        return outbox.all().then(function (items) {
            var chain = Promise.resolve(false);
            items.forEach(function (item) {
                chain = chain.then(function (stop) {
                    if (stop) return true;
                    return sendOne(item, yard).then(function () {
                        sent += 1;
                        return outbox.remove(item.key).then(function () { return false; });
                    }, function (err) {
                        failed += 1;
                        lastError = plain(err);
                        // No connection or an expired sign-in stops this round; anything else skips just this record
                        var stopNow = /no connection|expired/.test(lastError);
                        return outbox.note(item.key, lastError).then(function () { return stopNow; });
                    });
                });
            });
            return chain;
        }).then(function () {
            state.sending = false;
            if (sent) {
                state.lastSent = Date.now();
                localStorage.setItem(LAST_KEY, String(state.lastSent));
            }
            state.error = failed ? lastError : "";
            if (byHand) say(failed ? "Sent " + sent + ", couldn't send " + failed + ": " + lastError : sent ? "Sent " + sent + " to Hub." : "Nothing to send.", !!failed);
            return countWaiting();
        }, function (err) {
            state.sending = false;
            state.error = plain(err);
            if (byHand) say("Couldn't send: " + state.error, true);
            return countWaiting();
        });
    }

    var soon = null;
    function sendSoon() {
        clearTimeout(soon);
        soon = setTimeout(function () { queueRoster().then(countWaiting).then(function () { send(false); }); }, 1500);
    }

    window.RouteIQHub = { sendSoon: sendSoon, send: function () { return send(true); } };

    window.addEventListener("online", function () { render(); sendSoon(); });
    // The roster page (a tab inside this shell) saved: localStorage tells the other pages of the app
    window.addEventListener("storage", function (e) { if (e.key === ROSTER_KEY) sendSoon(); });
    window.addEventListener("offline", render);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) sendSoon(); });
    setInterval(function () { if (state.waiting) send(false); }, EVERY_MS);

    if (!client) {
        say("Route IQ Hub couldn't load. Check the signal and reload the app.", true);
        countWaiting();
        return;
    }

    client.auth.onAuthStateChange(function (event, session) {
        state.session = session;
        if (!session) { state.profile = null; render(); return; }
        // Supabase asks that no other Supabase call is awaited inside this callback
        setTimeout(function () { loadProfile().then(function () { sendSoon(); }); }, 0);
    });
    client.auth.getSession().then(function (r) {
        state.session = r.data.session;
        render();
        if (state.session) loadProfile().then(sendSoon);
        else queueRoster().then(countWaiting);
    });
})();
