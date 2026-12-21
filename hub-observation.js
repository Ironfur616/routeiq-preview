/* Observation → Route IQ Hub (hub-live branch).

   When an observation's PDF is made, the whole observation, with every checklist answer, goes in
   the Hub outbox (hub-outbox.js); the shell (hub-sync.js) sends it when there's signal. Nothing about
   the form, its PDF or the observation log changes: this only reads the form.

   The PDF goes with it (attached to the observation in Hub). With the Save-only form (no Send,
   hub-live branch) the tab closes once the observation and its PDF are safely in the outbox.

   It uses the id the observation log gives this PDF (observation.js logs it first; this listener
   is added after it), so a later backup import into Hub recognizes the same observation instead of
   adding it twice. Only the sections showing for the chosen role are read, as the PDF does.
   Loaded by observation.html after observation.js. */
(function () {
    "use strict";

    var form = document.getElementById("obs-form");
    if (!form || !window.RouteIQHubOutbox) return;

    var LOG_KEY = "fleetMgrObservationLog";
    var ANSWERS = { "safe": true, "at-risk": true, "not-observed": true };

    function val(id) {
        var el = document.getElementById(id);
        return el ? String(el.value || "").trim() : "";
    }

    // A date and time from the form as a moment (local time), or null
    function moment(dateId, timeId) {
        var d = val(dateId), t = val(timeId);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
        var at = new Date(d + "T" + (/^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : "12:00"));
        return isNaN(at) ? null : at.toISOString();
    }

    // The log entry observation.js just wrote for this PDF (newest with this file name)
    function logEntry(pdfName) {
        try {
            var log = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
            if (!Array.isArray(log)) return null;
            for (var i = log.length - 1; i >= 0; i--) if (log[i] && log[i].pdf === pdfName) return log[i];
        } catch (e) { /* unreadable log: fall back below */ }
        return null;
    }

    function answers() {
        var out = {};
        form.querySelectorAll("fieldset").forEach(function (fs) {
            if (fs.hidden) return;
            fs.querySelectorAll('input[type="checkbox"]:checked').forEach(function (box) {
                if (box.name && ANSWERS[box.value]) out[box.name] = box.value;
            });
        });
        return out;
    }

    document.addEventListener("pdf-saved", function (e) {
        var pdfName = (e.detail && e.detail.name) || "";
        var entry = logEntry(pdfName);
        var role = val("obs-role");
        var trainee = /-trainee$/.test(role);
        var lob = val("obs-lob") === "commercial" ? "commercial" : "residential";
        var a = answers();
        var counts = { "safe": 0, "at-risk": 0, "not-observed": 0 };
        Object.keys(a).forEach(function (k) { counts[a[k]] += 1; });
        var period = trainee ? val("training-period") : "";

        var row = {
            employee_name: val("emp-name").replace(/\s+/g, " "),
            lob: lob,
            role: role,
            equipment: lob === "commercial" ? (val("equipment-type") || null) : null,
            training_period: period === "10 Day" ? "15 Day" : (period || null),
            observed_on: val("obs-date"),
            observed_at: /^\d{2}:\d{2}/.test(val("obs-time")) ? val("obs-time").slice(0, 5) : null,
            location: val("obs-location") || null,
            unit: val("unit") || null,
            answers: a,
            answers_recorded: true,
            safe_count: counts["safe"],
            at_risk_count: counts["at-risk"],
            not_observed_count: counts["not-observed"],
            comments: val("comments"),
            observer_name: val("observer-name") || null,
            observer_signed_at: moment("observer-date", "observer-time"),
            employee_signed_at: moment("employee-date", "employee-time"),
            pdf_name: pdfName || null,
            form_version: 2,
            source: "route-iq",
            source_id: entry ? entry.id : "o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        };
        var detail = e.detail || {};
        var files = detail.blob ? [{ kind: "observation", name: pdfName, blob: detail.blob }] : [];

        // Save-only: close this tab once everything is stored (closing earlier could lose it)
        function closeTab() {
            if (!detail.saveOnly) return;
            try { if (window.top !== window && window.top.RouteIQTabs && window.top.RouteIQTabs.closeFrame) window.top.RouteIQTabs.closeFrame(window); }
            catch (err) { /* opened on its own, not in the app: stays open */ }
        }

        if (!row.employee_name || !row.observed_on) return closeTab(); // the PDF needs both; nothing to send without them
        window.RouteIQHubOutbox.put("observations", row, files)
            .catch(function () { /* stays only on the tablet, as before */ })
            .then(closeTab);
    });
})();
