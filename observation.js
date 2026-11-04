/* Observation (observation.html): one form for every observation. L.O.B. (Residential or
   Commercial) and Role (Driver, Helper, Driver Trainee, Helper Trainee) decide what shows:
   - the checklist sections of that role (fieldset data-role="driver" / "helper"; Material Handling
     has none, so every role gets it), with the other role's hidden and left out of the PDF;
   - Equipment Type for Commercial, Training Period for trainees (data-obs-show);
   - Commercial has no helpers, so the helper roles aren't offered there.
   The form's data-title follows along ("Commercial Driver Trainee Observation"), which the PDF and
   its file name use. Replaced the five separate forms on 2026-11-01; their drafts are moved over
   by tabs.js.

   Opened as Trainee Observation (?trainee=1, the menu's Training side, 2026-11-02) only the trainee
   roles are offered; opened as Observation, only Driver and Helper (a trainee role already chosen
   on a draft stays). The Trainee Roster opens it with the trainee filled in (tabs.js openNew).
   Each PDF made is noted in fleetMgrObservationLog (who, role, period, date, file), which
   the roster reads to tick off a trainee's 5 / 15 / 30 / 60 / 90 Day observations. */
(function () {
    "use strict";

    var form = document.getElementById("obs-form");
    if (!form) return;
    var lob = document.getElementById("obs-lob");
    var role = document.getElementById("obs-role");
    var period = document.getElementById("training-period");
    var params = new URLSearchParams(location.search);
    var traineeMode = params.get("trainee") === "1";
    var LOG_KEY = "fleetMgrObservationLog";

    var equipment = document.getElementById("equipment-type");

    // The trainee roles (the Trainee Roster's): each one's line of business, and a commercial one's equipment
    var TRAINEE_ROLES = {
        "rear-driver-trainee": { lob: "residential" },
        "helper-trainee": { lob: "residential" },
        "fel-driver-trainee": { lob: "commercial", equipment: "front-load" },
        "ro-driver-trainee": { lob: "commercial", equipment: "roll-off" }
    };

    // The trainee role that fits: a draft saved before 2026-11-03 had plain "driver-trainee"
    function traineeRole(value) {
        if (TRAINEE_ROLES[value]) return value;
        if (value.indexOf("helper") === 0 && lob.value !== "commercial") return "helper-trainee";
        if (lob.value === "commercial") return equipment.value === "roll-off" ? "ro-driver-trainee" : "fel-driver-trainee";
        return "rear-driver-trainee";
    }

    if (traineeMode) role.value = traineeRole(role.value);

    function text(select) {
        var opt = select.options[select.selectedIndex];
        return opt ? opt.textContent.trim() : "";
    }

    function sync(e) {
        // Trainee Observation: a role sets its line of business (and equipment); a line of business
        // moves the role to one of its own
        if (traineeMode) {
            if (e && e.target === role && TRAINEE_ROLES[role.value]) lob.value = TRAINEE_ROLES[role.value].lob;
            if (!TRAINEE_ROLES[role.value] || TRAINEE_ROLES[role.value].lob !== lob.value) {
                role.value = Object.keys(TRAINEE_ROLES).filter(function (r) { return TRAINEE_ROLES[r].lob === lob.value; })[0];
            }
            var eq = TRAINEE_ROLES[role.value].equipment;
            if (eq && equipment.value !== eq) equipment.value = eq;
        }
        var commercial = lob.value === "commercial";
        // No helpers on Commercial: a helper role becomes the driver one
        Array.prototype.forEach.call(role.options, function (o) {
            var helper = o.value.indexOf("helper") === 0;
            // Trainee Observation offers the trainee roles; Observation the others
            var wrongKind = traineeMode !== /-trainee$/.test(o.value) && o.value !== role.value;
            var wrongLob = traineeMode && TRAINEE_ROLES[o.value] && TRAINEE_ROLES[o.value].lob !== lob.value;
            o.hidden = o.disabled = (commercial && helper) || wrongKind || !!wrongLob;
        });
        if (commercial && role.value.indexOf("helper") === 0) {
            role.value = role.value === "helper-trainee" ? "fel-driver-trainee" : "driver";
            role.dispatchEvent(new Event("change", { bubbles: true }));
        }
        var who = role.value.indexOf("helper") === 0 ? "helper" : "driver";
        var trainee = /-trainee$/.test(role.value);

        form.querySelectorAll("fieldset[data-role]").forEach(function (fs) {
            fs.hidden = fs.getAttribute("data-role") !== who;
        });
        form.querySelectorAll("[data-obs-show]").forEach(function (node) {
            var show = node.getAttribute("data-obs-show");
            node.hidden = !(show === "commercial" ? commercial : show === "trainee" ? trainee : true);
        });
        period.required = trainee;

        // A trainee role names its line of business already: "Commercial FEL Driver Trainee Observation"
        var title = trainee ? text(role) + " Trainee Observation" : text(lob) + " " + text(role) + " Observation";
        form.setAttribute("data-title", title);
        document.title = title + " · Route IQ";
    }

    lob.addEventListener("change", sync);
    role.addEventListener("change", sync);
    sync();

    /* ---------- When each signer signed ----------
       The date and time fill in with now when the form opens (a draft put back keeps its own) and
       again when that person signs, unless they were changed by hand. One line shows them; Edit
       opens the Month / Day / Year and time boxes. */
    function pad2(n) { return (n < 10 ? "0" : "") + n; }

    function nowParts() {
        var d = new Date();
        return { date: d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()), time: pad2(d.getHours()) + ":" + pad2(d.getMinutes()) };
    }

    function showWhen(date, time) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
        var t = /^(\d{2}):(\d{2})/.exec(time || "");
        var parts = [];
        if (m) parts.push(new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }));
        if (t) {
            var h = +t[1];
            parts.push((h % 12 || 12) + ":" + t[2] + " " + (h < 12 ? "AM" : "PM"));
        }
        return parts.join(" · ") || "Not set";
    }

    Array.prototype.forEach.call(document.querySelectorAll("[data-sig-when]"), function (line) {
        var who = line.getAttribute("data-sig-when");
        var date = document.getElementById(who + "-date");
        var time = document.getElementById(who + "-time");
        var boxes = document.querySelectorAll('[data-sig-when-box="' + who + '"]');
        var textEl = line.querySelector(".sig-when-text");
        var edit = line.querySelector(".sig-when-edit");
        var byHand = false, filling = false;

        function refresh() { textEl.textContent = showWhen(date.value, time.value); }

        function fillNow() {
            var n = nowParts();
            filling = true;
            date.value = n.date;
            time.value = n.time;
            [date, time].forEach(function (input) { input.dispatchEvent(new Event("change", { bubbles: true })); });
            filling = false;
            refresh();
        }

        // Changed in the open boxes: kept as entered, not restamped at signing
        [date, time].forEach(function (input) {
            ["input", "change"].forEach(function (type) {
                input.addEventListener(type, function () {
                    if (!filling && edit.getAttribute("aria-expanded") === "true") byHand = true;
                    refresh();
                });
            });
        });

        edit.addEventListener("click", function () {
            var open = edit.getAttribute("aria-expanded") !== "true";
            edit.setAttribute("aria-expanded", String(open));
            edit.textContent = open ? "Done" : "Edit";
            Array.prototype.forEach.call(boxes, function (b) { b.hidden = !open; });
        });

        // Signing stamps the time it was signed
        var next = boxes[boxes.length - 1].nextElementSibling;
        while (next && !next.hasAttribute("data-signature")) next = next.nextElementSibling;
        if (next) {
            next.addEventListener("pointerup", function () { if (!byHand) fillNow(); });
            var clear = next.querySelector(".signature-clear");
            if (clear) clear.addEventListener("click", function () { byHand = false; });
        }

        // A new form (and one cleared after its PDF) starts at now
        if (form) form.addEventListener("reset", function () { setTimeout(function () { byHand = false; fillNow(); }, 0); });
        if (!date.value && !time.value) fillNow();
        else refresh();
    });

    // Each PDF made goes in the observation log (for the Trainee Roster)
    document.addEventListener("pdf-saved", function (e) {
        var val = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ""; };
        var trainee = /-trainee$/.test(role.value);
        var entry = {
            id: "o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: val("emp-name"), lob: lob.value, role: role.value,
            period: trainee ? val("training-period") : "",
            date: val("obs-date"), pdf: (e.detail && e.detail.name) || "", created: Date.now()
        };
        try {
            var log = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
            if (!Array.isArray(log)) log = [];
            log.push(entry);
            localStorage.setItem(LOG_KEY, JSON.stringify(log));
        } catch (err) { /* the PDF is still made and kept in Saved PDFs */ }
    });
})();
