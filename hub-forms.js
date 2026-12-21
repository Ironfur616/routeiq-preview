/* Ride-Along, Skills Checklist, Road Test and Employee Infraction → Route IQ Hub (hub-live branch).

   Like hub-observation.js for the Observation: when the form's Save makes its PDF, the form (every
   rating) and the PDF go in the Hub outbox (hub-outbox.js), and the tab closes once both are stored on
   the tablet. The shell (hub-sync.js) sends them when there's signal. Nothing about the forms, their
   PDFs or their logs changes: this only reads them, after each form's own pdf-saved handler has run.

   Saving the same form again replaces its copy in Hub (Hub matches it; see 0010_resaved_forms.sql).
   Road tests leave out the driver's license details: DQ information isn't kept in Hub.
   Loaded by each of those pages after its own script. */
(function () {
    "use strict";

    var outbox = window.RouteIQHubOutbox;
    if (!outbox) return;

    function byId(id) { return document.getElementById(id); }
    function val(id) { var el = byId(id); return el ? String(el.value || "").trim() : ""; }
    function name(id) { return val(id).replace(/\s+/g, " "); }
    function checked(n) { var r = document.querySelector('input[name="' + n + '"]:checked'); return r ? r.value : ""; }
    function newId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function list(key) {
        try { var v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
    }
    function sameName(a, b) { return String(a || "").trim().replace(/\s+/g, " ").toLowerCase() === String(b || "").trim().replace(/\s+/g, " ").toLowerCase(); }
    function joinNotes(parts) {
        return parts.filter(function (p) { return p[1]; }).map(function (p) { return p[0] + ": " + p[1]; }).join("\n\n");
    }

    /* ---------- each form as a Hub record: { table, row } or null ---------- */

    function rideAlong(pdfName) {
        var hub = window.RideAlongPdf && window.RideAlongPdf.hub;
        if (!hub) return null;
        // ride-along.js has just logged this day (replacing an earlier PDF of the same trainee and day)
        var log = list("fleetMgrRideAlongLog");
        var entry = null;
        for (var i = log.length - 1; i >= 0; i--) if (log[i] && log[i].pdf === pdfName) { entry = log[i]; break; }
        if (!entry) entry = hub.entry(pdfName);
        var items = [];
        hub.sections.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                if (!hub.shown(item)) return;
                var s = hub.score(sec, i);
                items.push({ section: sec.key, key: sec.key + "-" + (i + 1), label: item[0], score: /^[1-5]$/.test(s) ? +s : null });
            });
        });
        return {
            table: "ride_alongs",
            row: {
                employee_name: name("ra-name"),
                role: val("ra-role") || null,
                truck: val("ra-truck") || null,
                day_number: +val("ra-day") || null,
                ride_date: val("ra-date"),
                items: items,
                section_scores: entry.scores || {},
                overall: typeof entry.overall === "number" ? entry.overall : null,
                readiness: /^(not-yet|close|ready)$/.test(entry.ready || "") ? entry.ready : null,
                signoff: entry.signoff || null,
                comments: joinNotes([["Strengths", val("ra-strengths")], ["Areas to work on", val("ra-improve")], ["Plan for the next ride-along", val("ra-plan")]]),
                trainer_name: name("ra-trainer") || null,
                pdf_name: pdfName || null,
                source: "route-iq",
                source_id: entry.id || newId("r")
            },
            date: val("ra-date")
        };
    }

    function skills(pdfName) {
        var hub = window.SkillsChecklistPdf && window.SkillsChecklistPdf.hub;
        if (!hub) return null;
        // skills-checklist.js has just saved this phase under the trainee's record
        var rec = list(hub.storeKey).filter(function (r) { return r && sameName(r.name, name("sk-name")); })[0];
        if (!rec || !rec.phases) return null;
        var key = null, phase = null;
        Object.keys(rec.phases).forEach(function (k) {
            var p = rec.phases[k];
            if (p && p.pdf === pdfName && (!phase || (p.saved || 0) > (phase.saved || 0))) { key = k; phase = p; }
        });
        if (!phase) return null;
        var items = [];
        hub.sections.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var k = sec.key + (i + 1);
                var r = +(phase.ratings || {})[k];
                var it = { category: sec.title, key: k, label: item[0], critical: !!item[1], rating: r >= 1 && r <= 4 ? r : null };
                if ((phase.comments || {})[k]) it.comment = phase.comments[k];
                if ((phase.corrected || {})[k]) it.corrected_on = phase.corrected[k];
                items.push(it);
            });
        });
        var rated = items.filter(function (it) { return it.rating != null; });
        return {
            table: "skills_evaluations",
            row: {
                employee_name: name("sk-name"),
                phase: key,
                evaluated_on: phase.end || phase.start || null,
                items: items,
                average: rated.length ? Math.round(rated.reduce(function (n, it) { return n + it.rating; }, 0) / rated.length * 100) / 100 : null,
                critical_ones: items.filter(function (it) { return it.critical && it.rating === 1; }).length,
                result: /^(pass|extend|remove)$/.test(phase.result || "") ? phase.result : null,
                evaluator_name: phase.trainer || rec.trainer || null,
                comments: "",
                source: "route-iq",
                // One id per trainee and phase, as the backup import uses: saving the phase again updates it
                source_id: rec.id + ":" + key
            },
            date: phase.end || phase.start || ""
        };
    }

    function roadTest(pdfName) {
        var hub = window.RoadTestPdf && window.RoadTestPdf.hub;
        if (!hub) return null;
        var items = [];
        hub.operations.forEach(function (op) {
            var skip = hub.skipped(op);
            op.items.forEach(function (label, i) {
                var r = skip ? "na" : hub.rating(op, i);
                items.push({ section: op.title, key: op.key + "-" + (i + 1), label: label, rating: r ? r.toUpperCase() : null });
            });
        });
        var result = hub.result();
        return {
            table: "road_tests",
            row: {
                employee_name: name("rt-name"),
                test_date: val("rt-date"),
                vehicle: [val("rt-power"), val("rt-unit") ? "Unit " + val("rt-unit") : ""].filter(Boolean).join(", ") || null,
                items: items,
                unsatisfactory: items.filter(function (it) { return it.rating === "U"; }).length,
                result: /^(pass|fail)$/.test(result) ? result : null,
                examiner_name: name("rt-examiner") || null,
                comments: val("rt-comments"),
                pdf_name: pdfName || null,
                source: "route-iq",
                source_id: newId("t")
            },
            date: val("rt-date")
        };
    }

    function infraction(pdfName) {
        var type = checked("wu-type");
        return {
            table: "infractions",
            row: {
                employee_name: name("emp-name"),
                infraction_date: val("wu-date"),
                route: val("wu-route") || null,
                infraction: val("wu-infraction"),
                warning_type: /^(verbal|written|final)$/.test(type) ? type : null,
                description: val("wu-description"),
                expectations: val("wu-action"),
                employee_comments: val("wu-comments"),
                manager_name: name("wu-manager") || null,
                manager_signed_on: val("wu-sig-date") || null,
                pdf_name: pdfName || null,
                source: "route-iq",
                source_id: newId("w")
            },
            date: val("wu-date")
        };
    }

    var FORMS = {
        "ra-form": { build: rideAlong, kind: "ride-along", need: ["employee_name", "ride_date"] },
        "sk-form": { build: skills, kind: "skills", need: ["employee_name", "phase"] },
        "rt-form": { build: roadTest, kind: "road-test", need: ["employee_name", "test_date"] },
        "wu-form": { build: infraction, kind: "infraction", need: ["employee_name", "infraction_date", "infraction"] }
    };
    var formId = Object.keys(FORMS).filter(function (id) { return byId(id); })[0];
    if (!formId) return;
    var form = FORMS[formId];

    document.addEventListener("pdf-saved", function (e) {
        var detail = e.detail || {};
        var pdfName = detail.name || "";

        function closeTab() {
            if (!detail.saveOnly) return;
            try { if (window.top !== window && window.top.RouteIQTabs && window.top.RouteIQTabs.closeFrame) window.top.RouteIQTabs.closeFrame(window); }
            catch (err) { /* opened on its own, not in the app: stays open */ }
        }

        var rec = null;
        try { rec = form.build(pdfName); } catch (err) { rec = null; }
        if (!rec || form.need.some(function (k) { return !rec.row[k]; })) return closeTab();
        var files = detail.blob ? [{ kind: form.kind, name: pdfName, blob: detail.blob, date: rec.date }] : [];
        outbox.put(rec.table, rec.row, files)
            .catch(function () { /* stays only on the tablet, as before */ })
            .then(closeTab);
    });
})();
