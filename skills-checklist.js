/* Skills Checklist (skills-checklist.html): the training program's skills checklist,
   one sheet that follows a trainee through Equipment (Phase 2), Driving (Phase 4), Solo Evaluation
   (Phase 5) and Recertification / Remedial Training (as many as a driver needs), and its PDF in the house format
   (logo and title header with the green rule, a tinted information panel, navy section bars,
   the footer with page numbers).

   Rating: 1 Unsafe / Not Demonstrated, 2 Needs Coaching, 3 Meets Standard, 4 Exceeds
   Standards; left blank when not rated. (C) marks a critical item: a 1 on one means immediate
   correction and a note in the training log, so it opens the item's comment and a
   Corrected On date.

   The form rates the phase picked. Each PDF made saves that phase to fleetMgrSkillsChecklist (one
   record per trainee: header details and each phase's ratings, comments, corrected dates, result
   and signatures), so the next phase's form shows the earlier ratings beside each item and its PDF
   prints every evaluation side by side, one column each, category averages per
   phase, critical items rated 1, the results and each phase's signatures.

   Standards shown (advisory; the mentor picks the result): Driving flags a category averaging
   under 2.5, Solo Evaluation and each Recertification flag items under 3 (Meets Standard). Trainees come from the Trainee Roster
   (start date, mentor and role fill in). generate-pdf.js runs Generate PDF and Saved PDFs. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];
    var PHASE_TINT = [232, 241, 248];
    var RISK_TINT = [253, 237, 235];
    var RISK = [178, 34, 34];
    var WARN = [138, 75, 0];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "Skills Checklist";
    var NONE = "—";
    var STORE_KEY = "fleetMgrSkillsChecklist";
    var TRAINEES_KEY = "fleetMgrTrainees";
    // The evaluations, stored by key: "2", "4", "5" (the program's phase numbers) and "recert-1",
    // "recert-2", ... (a driver can go through recertification / remedial training more than once)
    var BASE = ["2", "4", "5"];
    var NAMES = { "2": "Equipment", "4": "Driving", "5": "Solo Evaluation" };
    var SHORT = { "2": "Equipment", "4": "Driving", "5": "Solo" };
    var COL_HEAD = { "2": "EQUIP.", "4": "DRIVING", "5": "SOLO" };
    var SUM_HEAD = { "2": "EQUIPMENT", "4": "DRIVING", "5": "SOLO EVAL." };
    // Pre / Post Training (optional): a key ends ":pre" or ":post", so each is saved on its own
    var STAGES = { pre: "Pre-Training", post: "Post-Training" };
    var MAX_COLS = 6; // rating columns the PDF has room for
    var PHASE4_MIN = 2.5; // Driving: each category's average
    var PHASE5_MIN = 3;   // Solo Evaluation and Recertification: each item (meets standard)

    // The program's skills checklist, word for word; the last item under B and under E were added to the program's list.
    // [text, critical]
    var SECTIONS = [
        { key: "A", title: "Safety & Compliance", items: [
            ["Wears required PPE at all times", true],
            ["Uses 3-point contact entering and exiting the cab", true],
            ["Follows backing procedures (G.O.A.L., spotter, or backing camera)", true],
            ["Complies with HOS and logs correctly"],
            ["Follows cell phone and distracted driving policy", true],
            ["Reports incidents, damage, and near-misses immediately", true]
        ] },
        { key: "B", title: "Vehicle Inspection", items: [
            ["Completes a full pre-trip inspection", true],
            ["Identifies out-of-service defects", true],
            ["Completes the post-trip inspection and DVIR accurately"],
            ["Reports defects to the shop according to procedure"],
            ["Uses the ELD/DVIR app correctly"]
        ] },
        { key: "C", title: "Vehicle Operation", items: [
            ["Maintains a safe following distance and speed"],
            ["Makes turns safely, allowing for the truck’s length and clearance"],
            ["Positions the truck correctly at stops"],
            ["Uses mirrors and checks blind spots consistently"],
            ["Handles adverse conditions such as weather, narrow streets, and low clearance"]
        ] },
        { key: "D", title: "Equipment Operation", items: [
            ["Operates the hydraulics/arms/forks safely", true],
            ["Aligns and services containers without causing damage"],
            ["Checks for overhead hazards (wires, branches) before lifting", true],
            ["Follows lockout/tagout procedures", true],
            ["Stays within load and weight limits"]
        ] },
        { key: "E", title: "Route Operations", items: [
            ["Follows the route sequence"],
            ["Completes all assigned stops"],
            ["Documents service exceptions (blocked, overloaded, contaminated, not out)"],
            ["Communicates effectively with dispatch"],
            ["Finishes the route within a reasonable time"],
            ["Uses the onboard tablet/routing system"]
        ] },
        { key: "F", title: "Customer Service & Professionalism", items: [
            ["Returns containers to their proper location"],
            ["Leaves the stop clean (no spilled debris)"],
            ["Interacts professionally with customers and the public"],
            ["Follows the uniform and appearance standards"]
        ] }
    ];
    var RATINGS = [["1", "Unsafe / Not Demonstrated"], ["2", "Needs Coaching"], ["3", "Meets Standard"], ["4", "Exceeds Standards"]];
    var RESULTS = { pass: "Pass", extend: "Extend", remove: "Remove" };
    var RESULT_SHORT = { pass: "Pass", extend: "Extend", remove: "Remove" };
    var TRUCK_BY_ROLE = { "res-rear-driver": "rear", "com-fel-driver": "front", "com-roll-off-driver": "rolloff" };

    // A key: the evaluation ("2", "4", "5", "recert-N"), then ":pre" or ":post" when one is picked
    function baseOf(k) {
        return String(k || "").split(":")[0];
    }

    function stageOf(k) {
        return String(k || "").split(":")[1] || "";
    }

    function recertNo(k) {
        var m = /^recert-(\d+)$/.exec(baseOf(k));
        return m ? +m[1] : 0;
    }

    function isKey(k) {
        var s = stageOf(k);
        return (BASE.indexOf(baseOf(k)) >= 0 || recertNo(k) > 0) && (!s || !!STAGES[s]);
    }

    // Equipment, Driving, Solo, then recertifications by number; Pre before Post
    function byOrder(a, b) {
        function order(k) {
            var i = BASE.indexOf(baseOf(k));
            return (i >= 0 ? i : BASE.length + recertNo(k)) * 3 + ["", "pre", "post"].indexOf(stageOf(k));
        }
        return order(a) - order(b);
    }

    function phaseName(p) {
        var b = baseOf(p);
        var n = NAMES[b] || (recertNo(p) ? "Recertification / Remedial Training #" + recertNo(p) : "");
        return n && STAGES[stageOf(p)] ? n + " (" + STAGES[stageOf(p)] + ")" : n;
    }

    function shortName(p) {
        var s = stageOf(p);
        return (SHORT[baseOf(p)] || "Recert. #" + recertNo(p)) + (s ? (s === "pre" ? " Pre" : " Post") : "");
    }

    // Column headings on the PDF: [evaluation, PRE / POST]
    function colHead(p) {
        return [COL_HEAD[baseOf(p)] || "REC. #" + recertNo(p), stageOf(p).toUpperCase()];
    }

    function sumHead(p) {
        return [SUM_HEAD[baseOf(p)] || "RECERT. #" + recertNo(p), (STAGES[stageOf(p)] || "").toUpperCase()];
    }

    function isDriving(p) {
        return baseOf(p) === "4";
    }

    function isSolo(p) {
        return baseOf(p) === "5";
    }

    // Solo Evaluation and every Recertification: each item 3 (Meets Standard) or higher
    function needsThree(p) {
        return isSolo(p) || recertNo(p) > 0;
    }

    function signed(v) {
        var r = Math.round(v * 10) / 10;
        return (r > 0 ? "+" : r < 0 ? "\u2212" : "\u00b1") + Math.abs(r).toFixed(1);
    }

    function itemKey(sec, i) {
        return sec.key + (i + 1);
    }

    function byId(id) {
        return document.getElementById(id);
    }

    function el(tag, cls, txt) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    function round1(n) {
        return Math.round(n * 10) / 10;
    }

    function fmtAvg(v) {
        return v == null ? NONE : v.toFixed(1);
    }

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
    }

    function sameName(a, b) {
        return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
    }

    /* ---------- The skills on the form ---------- */

    var sectionsEl = byId("sk-sections");
    SECTIONS.forEach(function (sec) {
        var fs = el("fieldset");
        fs.setAttribute("data-section", sec.key);
        fs.appendChild(el("legend", null, sec.key + ". " + sec.title.toUpperCase()));
        var list = el("div", "practices");
        var head = el("div", "practice practice-head sk-row");
        head.setAttribute("aria-hidden", "true");
        RATINGS.forEach(function (r) {
            var span = el("span", null, r[0]);
            span.setAttribute("data-label", r[1]);
            head.appendChild(span);
        });
        list.appendChild(head);
        sec.items.forEach(function (item, i) {
            var key = itemKey(sec, i);
            var row = el("div", "practice sk-row");
            row.setAttribute("data-item", key);
            var txt = el("span", "practice-text", item[0]);
            if (item[1]) {
                var badge = el("span", "sk-crit", "C");
                badge.setAttribute("title", "Critical item");
                badge.setAttribute("aria-label", "Critical item");
                txt.appendChild(badge);
            }
            txt.appendChild(el("span", "sk-earlier"));
            row.appendChild(txt);
            RATINGS.forEach(function (r) {
                var lab = el("label", "check");
                var input = el("input");
                input.type = "radio";
                input.name = "sk-r-" + key;
                input.value = r[0];
                input.setAttribute("aria-label", item[0] + ": " + r[0] + " " + r[1]);
                lab.appendChild(input);
                row.appendChild(lab);
            });
            // Comment (always there, opened on a tap) and, for a critical item rated 1, when it was corrected
            var extra = el("div", "sk-extra");
            var btn = el("button", "sk-note-btn", "Add comment");
            btn.type = "button";
            extra.appendChild(btn);
            var cWrap = el("div", "sk-comment");
            cWrap.hidden = true;
            var cLab = el("label", null, "Comment");
            cLab.setAttribute("for", "sk-c-" + key);
            var cIn = el("input");
            cIn.type = "text";
            cIn.id = "sk-c-" + key;
            cIn.name = "sk-c-" + key;
            cIn.autocomplete = "off";
            cWrap.appendChild(cLab);
            cWrap.appendChild(cIn);
            extra.appendChild(cWrap);
            if (item[1]) {
                var xWrap = el("div", "sk-fix");
                xWrap.hidden = true;
                xWrap.appendChild(el("p", "sk-fix-note", "Critical item rated 1: correct it now and note it in the training log."));
                var xLab = el("label", null, "Corrected On");
                xLab.setAttribute("for", "sk-x-" + key);
                var xIn = el("input");
                xIn.type = "date";
                xIn.id = "sk-x-" + key;
                xIn.name = "sk-x-" + key;
                xWrap.appendChild(xLab);
                xWrap.appendChild(xIn);
                extra.appendChild(xWrap);
            }
            row.appendChild(extra);
            list.appendChild(row);
        });
        fs.appendChild(list);
        fs.appendChild(el("p", "ra-avg"));
        sectionsEl.appendChild(fs);
    });

    // Tapping a rating that's already picked clears it
    sectionsEl.addEventListener("pointerdown", function (e) {
        var cell = e.target.closest && e.target.closest(".check");
        var input = cell && cell.querySelector("input[type=radio]");
        if (input) input.dataset.was = input.checked ? "1" : "";
    });
    sectionsEl.addEventListener("click", function (e) {
        var btn = e.target.closest && e.target.closest(".sk-note-btn");
        if (btn) {
            var wrap = btn.parentNode.querySelector(".sk-comment");
            wrap.hidden = false;
            btn.hidden = true;
            wrap.querySelector("input").focus();
            return;
        }
        var input = e.target.matches && e.target.matches("input[type=radio]") ? e.target : null;
        if (input && input.dataset.was === "1") {
            input.checked = false;
            input.dataset.was = "";
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }
    });

    /* ---------- Reading the form ---------- */

    // The evaluation's key; Recertification is the one picked under Which Recertification
    function phase() {
        var r = document.querySelector('input[name="sk-phase"]:checked');
        if (!r) return "";
        var base = r.value === "recert" ? byId("sk-recert").value : r.value;
        var st = document.querySelector('input[name="sk-stage"]:checked');
        return base && st ? base + ":" + st.value : base;
    }

    function value(name) {
        var e = document.querySelector('[name="' + name + '"]');
        return e ? e.value.trim() : "";
    }

    function rating(key) {
        var r = document.querySelector('input[name="sk-r-' + key + '"]:checked');
        return r ? r.value : "";
    }

    function result() {
        var r = document.querySelector('input[name="sk-result"]:checked');
        return r ? r.value : "";
    }

    function text(id) {
        var e = byId(id);
        if (!e) return "";
        if (e.type === "date") return fmtDate(e.value.trim());
        if (e.tagName === "SELECT") return e.value ? e.options[e.selectedIndex].text : "";
        return e.value.trim();
    }

    // The truck type as printed: Other is the type typed in
    function truckText() {
        return byId("sk-truck").value === "other" ? value("sk-truck-other") || "Other" : text("sk-truck");
    }

    function initialsOf(name) {
        return String(name || "").trim().split(/\s+/).filter(Boolean).map(function (w) { return w[0].toUpperCase(); }).join("").slice(0, 4);
    }

    // The phase on the form, in the same shape a saved phase has
    function formPhase() {
        var ratings = {}, comments = {}, corrected = {};
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var k = itemKey(sec, i);
                if (rating(k)) ratings[k] = rating(k);
                if (value("sk-c-" + k)) comments[k] = value("sk-c-" + k);
                if (item[1] && value("sk-x-" + k)) corrected[k] = value("sk-x-" + k);
            });
        });
        var p = phase();
        var sigs = {
            trainer: { name: value("sk-trainer"), date: "", img: "" }, // signed by hand on the printed copy
            trainee: { name: value("sk-name"), date: value("sk-trainee-date"), img: value("sk-sig-trainee") },
            dtm: { name: value("sk-dtm"), date: value("sk-dtm-date"), img: value("sk-sig-dtm") }
        };
        if (isSolo(p)) sigs.rm = { name: value("sk-rm"), date: value("sk-rm-date"), img: value("sk-sig-rm") };
        return {
            phase: p, start: value("sk-start"), end: value("sk-end"),
            trainer: value("sk-trainer"), initials: value("sk-initials") || initialsOf(value("sk-trainer")),
            ratings: ratings, comments: comments, corrected: corrected, result: result(), sigs: sigs
        };
    }

    /* ---------- Phase math (the form's phase or a saved one) ---------- */

    function catAvg(data, sec) {
        var sum = 0, n = 0;
        sec.items.forEach(function (item, i) {
            var v = +((data.ratings || {})[itemKey(sec, i)] || 0);
            if (v) { sum += v; n++; }
        });
        return n ? round1(sum / n) : null;
    }

    function overallAvg(data) {
        var sum = 0, n = 0;
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var v = +((data.ratings || {})[itemKey(sec, i)] || 0);
                if (v) { sum += v; n++; }
            });
        });
        return n ? round1(sum / n) : null;
    }

    // Critical items rated 1: [{ key, text, corrected }]
    function criticalOnes(data) {
        var out = [];
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var k = itemKey(sec, i);
                if (item[1] && (data.ratings || {})[k] === "1") out.push({ key: k, text: item[0], corrected: (data.corrected || {})[k] || "" });
            });
        });
        return out;
    }

    function belowStandard(data) {
        var out = [];
        if (isDriving(data.phase)) {
            SECTIONS.forEach(function (sec) {
                var a = catAvg(data, sec);
                if (a != null && a < PHASE4_MIN) out.push(sec.key + ". " + sec.title + " (" + a.toFixed(1) + ")");
            });
        } else if (needsThree(data.phase)) {
            SECTIONS.forEach(function (sec) {
                sec.items.forEach(function (item, i) {
                    var v = +((data.ratings || {})[itemKey(sec, i)] || 0);
                    if (v && v < PHASE5_MIN) out.push(itemKey(sec, i) + " " + item[0]);
                });
            });
        }
        return out;
    }

    function unrated() {
        var n = 0;
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) { if (!rating(itemKey(sec, i))) n++; });
        });
        return n;
    }

    /* ---------- Saved checklists ---------- */

    function loadAll() {
        try {
            var all = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
            if (!Array.isArray(all)) return [];
            // A recertification saved before there could be more than one becomes #1
            all.forEach(function (r) {
                if (!r || !r.phases || !r.phases.recert) return;
                if (!r.phases["recert-1"]) {
                    r.phases["recert-1"] = r.phases.recert;
                    r.phases["recert-1"].phase = "recert-1";
                }
                delete r.phases.recert;
            });
            return all;
        } catch (e) {
            return [];
        }
    }

    function record() {
        var name = value("sk-name");
        return name ? loadAll().filter(function (r) { return sameName(r.name, name); })[0] || null : null;
    }

    // The trainee's saved phases other than the one on the form, in phase order
    function otherPhases() {
        var rec = record(), p = phase();
        return rec ? Object.keys(rec.phases || {}).filter(function (x) { return x !== p && isKey(x); }).sort(byOrder)
            .map(function (x) { return rec.phases[x]; }) : [];
    }

    // Every phase to print: the saved ones and the form's, in phase order
    function allPhases() {
        var cur = formPhase();
        var list = otherPhases();
        if (cur.phase) list.push(cur);
        return list.sort(function (a, b) { return byOrder(a.phase, b.phase); });
    }

    /* ---------- Keeping the form up to date ---------- */

    var rmFields = ["sk-rm-name-field", "sk-rm-date-field", "sk-rm-sig-field"];

    function refresh() {
        var cur = formPhase(), others = otherPhases();
        // Each item: earlier ratings, its comment box, the critical correction
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var k = itemKey(sec, i);
                var row = sectionsEl.querySelector('[data-item="' + k + '"]');
                var earlier = others.filter(function (d) { return d.ratings && d.ratings[k]; })
                    .map(function (d) { return shortName(d.phase) + ": " + d.ratings[k]; });
                row.querySelector(".sk-earlier").textContent = earlier.join("  ·  ");
                var unsafe = item[1] && cur.ratings[k] === "1";
                row.classList.toggle("sk-unsafe", !!unsafe);
                var cWrap = row.querySelector(".sk-comment"), btn = row.querySelector(".sk-note-btn");
                if (cur.comments[k] || unsafe) cWrap.hidden = false;
                btn.hidden = !cWrap.hidden;
                var fix = row.querySelector(".sk-fix");
                if (fix) fix.hidden = !unsafe;
            });
        });
        // Category averages
        var avgList = byId("sk-avg-list");
        avgList.textContent = "";
        SECTIONS.forEach(function (sec) {
            var a = catAvg(cur, sec);
            var low = isDriving(cur.phase) && a != null && a < PHASE4_MIN;
            avgList.appendChild(el("li", low ? "sk-low" : null, sec.key + ". " + sec.title + ": " + (a == null ? "not rated yet" : a.toFixed(1) + " of 4")));
            sectionsEl.querySelector('[data-section="' + sec.key + '"] .ra-avg').textContent =
                "Category average: " + (a == null ? "not rated yet" : a.toFixed(1) + " of 4") + (low ? " (under the Driving Standard of 2.5)" : "");
        });
        var o = overallAvg(cur);
        // A Post-Training evaluation shows how far it has come since its Pre-Training
        var pre = stageOf(cur.phase) === "post" ? others.filter(function (d) { return d.phase === baseOf(cur.phase) + ":pre"; })[0] : null;
        var po = pre ? overallAvg(pre) : null;
        byId("sk-overall").textContent = "Overall: " + (o == null ? "not rated yet" : o.toFixed(1) + " of 4") +
            (po != null ? " (Pre-Training " + po.toFixed(1) + (o != null ? ", " + signed(o - po) : "") + ")" : "");
        var below = belowStandard(cur), std = byId("sk-standard");
        std.hidden = !below.length;
        std.textContent = !below.length ? "" : isDriving(cur.phase)
            ? "Under the Driving Standard (2.5+ average): " + below.join("; ")
            : "Under 3 (Meets Standard) at " + phaseName(cur.phase) + ": " + below.join("; ");
        // Critical items rated 1
        var crit = criticalOnes(cur);
        byId("sk-critical").textContent = !crit.length ? "No" : "Yes: " + crit.map(function (c) {
            return c.text + (c.corrected ? " (corrected " + fmtDate(c.corrected) + ")" : " (not corrected yet)");
        }).join("; ");
        // The Route Manager signs at the Solo Evaluation readiness check only
        var wasHidden = byId("sk-rm-sig-field").hidden;
        rmFields.forEach(function (id) { byId(id).hidden = !isSolo(cur.phase); });
        // Truck Type Other: the box to name it, required while it shows
        var other = byId("sk-truck").value === "other";
        byId("sk-truck-other-field").hidden = !other;
        byId("sk-truck-other").required = other;
        byId("sk-recert-field").hidden = !recertNo(cur.phase);
        if (wasHidden && isSolo(cur.phase)) window.dispatchEvent(new Event("resize")); // sizes the pad now it shows
        showHistory(others);
    }

    function showHistory(others) {
        var box = byId("sk-history"), list = byId("sk-history-list");
        list.textContent = "";
        box.hidden = !others.length;
        others.forEach(function (d) {
            list.appendChild(el("li", null, phaseName(d.phase) + (d.start ? " (" + fmtDate(d.start) + ")" : "") + ": " +
                fmtAvg(overallAvg(d)) + " of 4" + (d.result ? ", " + RESULT_SHORT[d.result] : "") +
                (criticalOnes(d).length ? ", critical item rated 1" : "")));
        });
    }

    byId("sk-form").addEventListener("change", refresh);
    byId("sk-form").addEventListener("input", function (e) {
        if (e.target.name && e.target.name.indexOf("sk-c-") === 0) return; // typing a comment changes nothing else
        refresh();
    });

    function setField(id, v) {
        var e = byId(id);
        if (!e || e.value || !v) return;
        e.value = v;
        e.dispatchEvent(new Event("input", { bubbles: true }));
    }

    // Which Recertification: a new one (the next number) or one already done, newest first
    function fillRecerts(keep) {
        var sel = byId("sk-recert"), rec = record();
        if (keep) sel.dataset.chosen = keep;
        var was = sel.dataset.chosen || ""; // only one picked (or a draft's) stays; otherwise a new one
        var done = [];
        if (rec) Object.keys(rec.phases || {}).forEach(function (k) { if (recertNo(k) && done.indexOf(baseOf(k)) < 0) done.push(baseOf(k)); });
        done.sort(byOrder);
        var next = "recert-" + (done.length ? recertNo(done[done.length - 1]) + 1 : 1);
        sel.textContent = "";
        [next].concat(done.slice().reverse()).forEach(function (k) {
            var o = document.createElement("option");
            var data = rec && (rec.phases[k] || rec.phases[k + ":pre"] || rec.phases[k + ":post"]);
            o.value = k;
            o.textContent = k === next ? "New: #" + recertNo(k) : "#" + recertNo(k) + (data && data.start ? " (" + fmtDate(data.start) + ")" : "");
            sel.appendChild(o);
        });
        sel.value = [next].concat(done).indexOf(was) >= 0 ? was : next;
    }

    // A saved phase put on the form (opening a phase that was already done), only onto empty ratings
    function loadPhase(p) {
        var rec = record();
        var data = rec && rec.phases && rec.phases[p];
        if (!data || Object.keys(formPhase().ratings).length) return;
        Object.keys(data.ratings || {}).forEach(function (k) {
            var r = document.querySelector('input[name="sk-r-' + k + '"][value="' + data.ratings[k] + '"]');
            if (r) r.checked = true;
        });
        Object.keys(data.comments || {}).forEach(function (k) { setField("sk-c-" + k, data.comments[k]); });
        Object.keys(data.corrected || {}).forEach(function (k) { setField("sk-x-" + k, data.corrected[k]); });
        setField("sk-start", data.start);
        setField("sk-end", data.end);
        if (data.result && !result()) {
            var res = document.querySelector('input[name="sk-result"][value="' + data.result + '"]');
            if (res) res.checked = true;
        }
    }

    /* ---------- Trainees ---------- */

    var trainees = [];
    try { trainees = JSON.parse(localStorage.getItem(TRAINEES_KEY) || "[]") || []; } catch (e) { trainees = []; }
    var listEl = byId("sk-trainees");
    trainees.filter(function (t) { return t && t.name && t.status !== "released"; }).forEach(function (t) {
        var o = document.createElement("option");
        o.value = t.name;
        listEl.appendChild(o);
    });

    byId("sk-name").addEventListener("change", function () {
        var name = this.value;
        var rec = record();
        var t = trainees.filter(function (x) { return x && sameName(x.name, name); })[0];
        // What the checklist already has, else the roster
        if (rec) {
            setField("sk-emp-id", rec.employeeId);
            setField("sk-hire", rec.hireDate);
            setField("sk-trainer", rec.trainer);
            setField("sk-route", rec.route);
            if (!byId("sk-truck").value && rec.truck) byId("sk-truck").value = rec.truck;
            if (rec.truck === "other") setField("sk-truck-other", rec.truckOther);
        }
        if (t) {
            setField("sk-hire", t.start);
            setField("sk-trainer", t.trainer);
            if (!byId("sk-truck").value && TRUCK_BY_ROLE[t.role]) byId("sk-truck").value = TRUCK_BY_ROLE[t.role];
        }
        fillRecerts();
        // The next phase not done yet (Recertification is only picked by hand)
        if (!phase()) {
            var next = BASE.filter(function (p) { return !(rec && rec.phases && (rec.phases[p] || rec.phases[p + ":post"])); })[0];
            var r = next && document.querySelector('input[name="sk-phase"][value="' + next + '"]');
            if (r) r.checked = true;
        }
        if (phase()) loadPhase(phase());
        refresh();
    });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="sk-phase"]'), function (r) {
        r.addEventListener("change", function () { if (r.checked) loadPhase(phase()); });
    });
    byId("sk-recert").addEventListener("change", function () {
        this.dataset.chosen = this.value;
        loadPhase(phase());
    });

    // Pre / Post Training: picking one opens that saved evaluation; tapping the picked one clears it
    var stageGroup = document.querySelector(".sk-stage");
    stageGroup.addEventListener("pointerdown", function (e) {
        var input = e.target.closest && e.target.closest(".role-option") && e.target.closest(".role-option").querySelector("input");
        if (input) input.dataset.was = input.checked ? "1" : "";
    });
    stageGroup.addEventListener("click", function (e) {
        var input = e.target.matches && e.target.matches("input[type=radio]") ? e.target : null;
        if (input && input.dataset.was === "1") {
            input.checked = false;
            input.dataset.was = "";
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="sk-stage"]'), function (r) {
        r.addEventListener("change", function () { loadPhase(phase()); });
    });

    // Initials follow the mentor's name until they're typed in
    var initialsTouched = false;
    byId("sk-initials").addEventListener("input", function (e) { if (e.isTrusted) initialsTouched = true; });
    byId("sk-trainer").addEventListener("input", function () {
        if (initialsTouched) return;
        byId("sk-initials").value = initialsOf(this.value);
    });

    // A new form is dated today (a draft put back keeps its own dates); signing dates each signer
    var d = new Date();
    var today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ["sk-start"].forEach(function (id) {
        if (!byId(id).value) byId(id).value = today;
    });
    [["sk-sig-trainee", "sk-trainee-date"], ["sk-sig-dtm", "sk-dtm-date"], ["sk-sig-rm", "sk-rm-date"]].forEach(function (p) {
        var sig = document.querySelector('input[name="' + p[0] + '"]');
        sig.addEventListener("change", function () {
            if (sig.value && !byId(p[1]).value) byId(p[1]).value = today;
        });
    });

    fillRecerts();
    refresh();

    /* ---------- Saving the phase when its PDF is made ---------- */

    document.addEventListener("pdf-saved", function (e) {
        var cur = formPhase();
        if (!cur.phase) return;
        cur.pdf = (e.detail && e.detail.name) || "";
        cur.saved = Date.now();
        var name = value("sk-name");
        var all = loadAll();
        var rec = all.filter(function (r) { return sameName(r.name, name); })[0];
        if (!rec) {
            rec = { id: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), phases: {} };
            all.push(rec);
        }
        rec.name = name;
        rec.employeeId = value("sk-emp-id");
        rec.hireDate = value("sk-hire");
        rec.trainer = value("sk-trainer");
        rec.truck = byId("sk-truck").value;
        rec.truckOther = rec.truck === "other" ? value("sk-truck-other") : "";
        rec.route = value("sk-route");
        rec.phases = rec.phases || {};
        rec.phases[cur.phase] = cur;
        rec.updated = Date.now();
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(all));
        } catch (err) {
            // Storage full: keep the ratings, without this phase's drawn signatures (the PDF has them)
            try {
                Object.keys(cur.sigs).forEach(function (k) { cur.sigs[k].img = ""; });
                localStorage.setItem(STORE_KEY, JSON.stringify(all));
            } catch (err2) { /* the PDF is still made and kept in Saved PDFs */ }
        }
        if (recertNo(cur.phase)) fillRecerts(baseOf(cur.phase));
    });

    /* ---------- Drawing ---------- */

    function build(jsPDF, logo) {
        var doc = new jsPDF({ unit: "pt", format: "letter" });
        var y = M;
        var brand = window.RouteIQBrand || {};
        var cur = formPhase();
        var phases = allPhases();
        // Columns: Equipment, Driving, Solo, then the latest recertifications (the one on the form always)
        // Columns: every evaluation saved (Pre and Post side by side), plus empty Equipment / Driving /
        // Solo columns for the ones not done yet. Past six, the empty ones go, then the oldest (the
        // evaluation on the form and its Pre / Post partner always stay).
        var allList = phases.slice();
        var have = phases.map(function (d) { return d.phase; });
        var KEYS = have.concat(BASE.filter(function (b) { return !have.some(function (k) { return baseOf(k) === b; }); })).sort(byOrder);
        if (KEYS.length > MAX_COLS) KEYS = have.slice();
        if (KEYS.length > MAX_COLS) {
            var must = KEYS.filter(function (k) { return baseOf(k) === baseOf(cur.phase); });
            var rest = KEYS.filter(function (k) { return must.indexOf(k) < 0; });
            KEYS = rest.slice(-(MAX_COLS - must.length)).concat(must).sort(byOrder);
        }
        var leftOut = have.filter(function (k) { return KEYS.indexOf(k) < 0; });
        phases = phases.filter(function (d) { return KEYS.indexOf(d.phase) >= 0; });
        function color(fn, c) { doc[fn](c[0], c[1], c[2]); }

        function font(style, size, c) {
            doc.setFont("helvetica", style);
            doc.setFontSize(size);
            color("setTextColor", c || INK);
        }

        function ensure(h) {
            if (y + h <= BOTTOM) return false;
            doc.addPage();
            y = M;
            return true;
        }

        function bar(title, right) {
            ensure(60);
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 13, "F");
            font("bold", 8, [255, 255, 255]);
            doc.text(title, M + 7, y + 9.5);
            if (right) doc.text(right, M + CONTENT_W - 7, y + 9.5, { align: "right" });
            y += 13;
        }

        function ratingColor(v) {
            return v === "1" ? RISK : v === "2" ? WARN : v === "4" ? GREEN : INK;
        }

        function phaseData(p) {
            return phases.filter(function (x) { return x.phase === p; })[0] || null;
        }

        function box(x, by, on) {
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(x, by, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(x + 2, by + 4.5, x + 4, by + 7);
                doc.line(x + 4, by + 7, x + 7.5, by + 1.5);
            }
        }

        /* ---- Header ---- */
        if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
        var titleX = logo ? M + 42 : M;
        font("bold", 14, NAVY);
        doc.text(TITLE, titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        font("bold", 16, NAVY);
        doc.text(cur.phase ? phaseName(cur.phase) : NONE, PAGE_W - M, y + 18, { align: "right" });
        font("normal", 6.5, GRAY);
        doc.text("EVALUATION", PAGE_W - M, y + 29, { align: "right" });
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- The tinted panel, four to a row (a wide value takes two) ---- */
        var dates = [fmtDate(cur.start), fmtDate(cur.end)].filter(Boolean).join(" – ");
        var ROWS = [
            [["Trainee", text("sk-name"), 2], ["Employee ID", text("sk-emp-id"), 1, "(State + DL Number)"], ["Hire Date", text("sk-hire")]],
            [["Assigned Mentor", text("sk-trainer"), 2], ["Truck Type", truckText()], ["Route", text("sk-route")]],
            [["Evaluation", phaseName(cur.phase), 2], ["Evaluation Date(s)", dates], ["Mentor Initials", cur.initials]]
        ];
        var GAP = 14, unit = (CONTENT_W - 20 - GAP * 3) / 4, ROW_H = 22;
        var panelH = 14 + ROWS.length * ROW_H;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("TRAINEE AND EVALUATION", M + 10, y + 10);
        var fy = y + 16;
        ROWS.forEach(function (row) {
            var fx = M + 10;
            row.forEach(function (c) {
                var w = unit * (c[2] || 1) + GAP * ((c[2] || 1) - 1);
                font("normal", 6, GRAY);
                doc.text(c[0].toUpperCase(), fx, fy + 6);
                // A note beside the name, smaller (Employee ID's State + DL Number)
                if (c[3]) {
                    var lw = doc.getTextWidth(c[0].toUpperCase());
                    font("normal", 5, GRAY);
                    doc.text(c[3], fx + lw + 3, fy + 6);
                }
                font("bold", 9, INK);
                doc.text(doc.splitTextToSize(c[1] || NONE, w)[0], fx, fy + 16);
                color("setDrawColor", RULE);
                doc.setLineWidth(0.5);
                doc.line(fx, fy + 19, fx + w, fy + 19);
                fx += w + GAP;
            });
            fy += ROW_H;
        });
        y += panelH + 8;

        /* ---- The rating key, one line ---- */
        var kx = M;
        RATINGS.forEach(function (r) {
            font("bold", 7, NAVY);
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.roundedRect(kx, y, 12, 11, 2, 2, "S");
            doc.text(r[0], kx + 6, y + 8, { align: "center" });
            font("normal", 7, INK);
            doc.text(r[1], kx + 16, y + 8);
            kx += 16 + doc.getTextWidth(r[1]) + 10;
        });
        font("bold", 7, RISK);
        doc.text("(C)", kx, y + 8);
        font("normal", 7, INK);
        doc.text("Critical item", kx + doc.getTextWidth("(C)") + 3, y + 8);
        y += 14;
        font("italic", 6.5, GRAY);
        doc.text("A 1 on a critical item means immediate correction and a note in the training log.", M, y + 6);
        y += 12;

        /* ---- The skills table: Skill, (C), one column per evaluation, Mentor initials, Comments ---- */
        var COLS = { skill: 196, crit: 18, phase: 34, init: 30 };
        COLS.comment = CONTENT_W - COLS.skill - COLS.crit - COLS.phase * KEYS.length - COLS.init;
        var X = { skill: M, crit: M + COLS.skill };
        X.p = KEYS.map(function (p, i) { return X.crit + COLS.crit + i * COLS.phase; });
        X.init = X.p[KEYS.length - 1] + COLS.phase;
        X.comment = X.init + COLS.init;
        var BAR_H = 16;

        function tableBar(title) {
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, BAR_H, "F");
            font("bold", 7.5, [255, 255, 255]);
            doc.text(title, X.skill + 5, y + 10.5);
            font("bold", 6.5, [255, 255, 255]);
            doc.text("(C)", X.crit + COLS.crit / 2, y + 10.5, { align: "center" });
            KEYS.forEach(function (p, i) {
                var h = colHead(p), cx = X.p[i] + COLS.phase / 2;
                if (h[1]) {
                    doc.setFontSize(5.8);
                    doc.text(h[0], cx, y + 7, { align: "center" });
                    doc.text(h[1], cx, y + 13.5, { align: "center" });
                    doc.setFontSize(6.5);
                } else {
                    doc.text(h[0], cx, y + 10.5, { align: "center" });
                }
            });
            doc.text("INIT.", X.init + COLS.init / 2, y + 10.5, { align: "center" });
            doc.text("COMMENTS", X.comment + 4, y + 10.5);
            y += BAR_H;
        }

        SECTIONS.forEach(function (sec) {
            var title = sec.key + ". " + sec.title.toUpperCase();
            ensure(BAR_H + 30);
            tableBar(title);
            sec.items.forEach(function (item, i) {
                var k = itemKey(sec, i);
                var unsafe = item[1] && phases.some(function (d) { return d.ratings[k] === "1"; });
                font("normal", 8);
                var lines = doc.splitTextToSize(item[0], COLS.skill - 8);
                // Comments: each phase's, and when a critical 1 was corrected
                var notes = [];
                phases.forEach(function (d) {
                    var c = d.comments[k] || "";
                    if (d.corrected[k]) c = (c ? c + " " : "") + "(Corrected " + fmtDate(d.corrected[k]) + ")";
                    if (c) notes.push((phases.length > 1 ? shortName(d.phase) + ": " : "") + c);
                });
                font("normal", 7);
                var cLines = notes.length ? doc.splitTextToSize(notes.join("\n"), COLS.comment - 8) : [];
                var initials = phases.filter(function (d) { return d.ratings[k] && d.initials; })
                    .map(function (d) { return d.initials; })
                    .filter(function (v, n, a) { return a.indexOf(v) === n; }).join("/");
                var h = Math.max(15, lines.length * 9 + 6, cLines.length * 8 + 6);
                if (y + h > BOTTOM) {
                    doc.addPage();
                    y = M;
                    tableBar(title + " (CONTINUED)");
                }
                if (unsafe) {
                    color("setFillColor", RISK_TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                } else if (i % 2 === 1) {
                    color("setFillColor", TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                }
                // The phase being evaluated is shaded
                var pi = KEYS.indexOf(cur.phase);
                if (pi >= 0 && !unsafe) {
                    color("setFillColor", PHASE_TINT);
                    doc.rect(X.p[pi], y, COLS.phase, h, "F");
                }
                font("normal", 8);
                doc.text(lines, X.skill + 5, y + (h - lines.length * 9) / 2 + 7, { lineHeightFactor: 1.1 });
                if (item[1]) {
                    font("bold", 7.5, RISK);
                    doc.text("C", X.crit + COLS.crit / 2, y + h / 2 + 2.5, { align: "center" });
                }
                KEYS.forEach(function (p, n) {
                    var dd = phaseData(p);
                    var v = dd ? dd.ratings[k] || "" : "";
                    if (!v) return;
                    font("bold", 9, ratingColor(v));
                    doc.text(v, X.p[n] + COLS.phase / 2, y + h / 2 + 3, { align: "center" });
                });
                if (initials) {
                    font("normal", 7, INK);
                    doc.text(doc.splitTextToSize(initials, COLS.init - 4)[0], X.init + COLS.init / 2, y + h / 2 + 2.5, { align: "center" });
                }
                if (cLines.length) {
                    font("normal", 7, INK);
                    doc.text(cLines, X.comment + 4, y + (h - cLines.length * 8) / 2 + 6, { lineHeightFactor: 1.1 });
                }
                // Column rules and the row's bottom rule
                color("setDrawColor", RULE);
                doc.setLineWidth(0.3);
                [X.crit].concat(X.p, [X.init, X.comment]).forEach(function (x) { doc.line(x, y, x, y + h); });
                doc.line(M, y + h, M + CONTENT_W, y + h);
                y += h;
            });
            y += 4;
        });

        /* ---- Phase summary: category averages, critical items rated 1, result ---- */
        y += 4;
        ensure(150);
        bar("Evaluation Summary");
        var sumW = Math.min(76, Math.floor((CONTENT_W - 180) / KEYS.length));
        var sumCols = [CONTENT_W - KEYS.length * sumW].concat(KEYS.map(function () { return sumW; }));
        function sumRow(values, head, bold) {
            var twoLine = head && values.some(function (v) { return Array.isArray(v) && v[1]; });
            var h = twoLine ? 19 : 13;
            if (head) {
                color("setFillColor", TINT);
                doc.rect(M, y, CONTENT_W, h, "F");
            }
            var x = M;
            values.forEach(function (v, i) {
                var str = v, c = head ? NAVY : INK;
                if (!head && i > 0) {
                    str = fmtAvg(v);
                    c = v == null ? GRAY : isDriving(KEYS[i - 1]) && v < PHASE4_MIN ? RISK : INK;
                }
                font(head || bold ? "bold" : "normal", head ? 6.5 : 8, c);
                if (Array.isArray(str)) {
                    doc.text(str[0], x + sumCols[i] / 2, y + (str[1] ? 8 : 9), { align: "center" });
                    if (str[1]) doc.text(str[1], x + sumCols[i] / 2, y + 15, { align: "center" });
                } else if (i === 0) doc.text(String(str), x + 5, y + (twoLine ? 12 : 9));
                else doc.text(String(str), x + sumCols[i] / 2, y + 9, { align: "center" });
                x += sumCols[i];
            });
            color("setDrawColor", RULE);
            doc.setLineWidth(0.3);
            doc.line(M, y + h, M + CONTENT_W, y + h);
            y += h;
        }
        sumRow(["CATEGORY AVERAGE (OF 4)"].concat(KEYS.map(sumHead)), true);
        SECTIONS.forEach(function (sec) {
            sumRow([sec.key + ". " + sec.title].concat(KEYS.map(function (p) {
                var dd = phaseData(p);
                return dd ? catAvg(dd, sec) : null;
            })));
        });
        sumRow(["Overall"].concat(KEYS.map(function (p) {
            var dd = phaseData(p);
            return dd ? overallAvg(dd) : null;
        })), false, true);
        font("italic", 6.5, GRAY);
        doc.text("Driving Standard: a 2.5+ average in each category (under it shows in red). Solo Evaluation and Recertification: each item rated 3 (Meets Standard) or higher.", M, y + 9);
        y += 16;
        if (leftOut.length) {
            font("italic", 6.5, GRAY);
            doc.text("Not shown here (no room): " + leftOut.map(shortName).join(", ") + ". They are on their own PDFs in Saved PDFs.", M, y + 1);
            y += 10;
        }

        // Each phase: critical items rated 1 (Y/N and when corrected) and the result
        phases.forEach(function (dd) {
            var crit = criticalOnes(dd);
            var below = belowStandard(dd);
            var critLines = crit.map(function (c) { return c.key + " " + c.text + ": " + (c.corrected ? "corrected " + fmtDate(c.corrected) : "not corrected yet"); });
            font("normal", 8);
            var wrapped = [];
            critLines.forEach(function (l) { wrapped = wrapped.concat(doc.splitTextToSize(l, CONTENT_W - 20)); });
            var belowLines = below.length ? doc.splitTextToSize((isDriving(dd.phase) ? "Under 2.5: " : "Under 3: ") + below.join("; "), CONTENT_W - 20) : [];
            // A Post-Training evaluation with its Pre-Training: the change in each category and overall
            var pre = stageOf(dd.phase) === "post" ? allList.filter(function (x) { return x.phase === baseOf(dd.phase) + ":pre"; })[0] : null;
            var progLines = [], progUp = true;
            if (pre) {
                var oa = overallAvg(pre), ob = overallAvg(dd);
                var parts = SECTIONS.map(function (sec) {
                    var a = catAvg(pre, sec), b2 = catAvg(dd, sec);
                    return a == null || b2 == null ? null : sec.key + " " + signed(b2 - a);
                }).filter(Boolean);
                progUp = oa == null || ob == null || ob >= oa;
                progLines = doc.splitTextToSize("Change since Pre-Training: overall " + (oa == null || ob == null ? NONE : signed(ob - oa)) +
                    (parts.length ? " (" + parts.join(", ") + ")" : ""), CONTENT_W - 20);
            }
            ensure(46 + (wrapped.length + belowLines.length + progLines.length) * 10);
            font("bold", 8.5, NAVY);
            doc.text(phaseName(dd.phase), M, y + 9);
            y += 13;
            font("normal", 8, INK);
            doc.text("Critical items rated 1:", M + 10, y + 9);
            var cx = M + 10 + doc.getTextWidth("Critical items rated 1:") + 8;
            box(cx, y + 2, crit.length > 0);
            font(crit.length ? "bold" : "normal", 8, crit.length ? RISK : INK);
            doc.text("Y", cx + 13, y + 9);
            box(cx + 26, y + 2, crit.length === 0);
            font(!crit.length ? "bold" : "normal", 8, INK);
            doc.text("N", cx + 39, y + 9);
            y += 13;
            wrapped.forEach(function (l) {
                font("normal", 8, RISK);
                doc.text(l, M + 10, y + 8);
                y += 10;
            });
            belowLines.forEach(function (l) {
                font("normal", 8, WARN);
                doc.text(l, M + 10, y + 8);
                y += 10;
            });
            progLines.forEach(function (l) {
                font("bold", 8, progUp ? GREEN : RISK);
                doc.text(l, M + 10, y + 8);
                y += 10;
            });
            font("normal", 8, INK);
            doc.text("Result:", M + 10, y + 9);
            var rx = M + 10 + doc.getTextWidth("Result:") + 8;
            Object.keys(RESULTS).forEach(function (k) {
                var on = dd.result === k;
                box(rx, y + 2, on);
                font(on ? "bold" : "normal", 8, on ? INK : GRAY);
                doc.text(RESULTS[k], rx + 13, y + 9);
                rx += 13 + doc.getTextWidth(RESULTS[k]) + 16;
            });
            y += 16;
            color("setDrawColor", RULE);
            doc.setLineWidth(0.3);
            doc.line(M, y - 3, M + CONTENT_W, y - 3);
        });

        /* ---- Signatures: each phase, two to a row ---- */
        var halfW = (CONTENT_W - 24) / 2, boxH = 34;
        function signLine(x, label, sig) {
            var lineW = halfW - 80, dateX = x + lineW + 10, dateW = halfW - lineW - 10;
            if (sig && sig.img) {
                try {
                    var pr = doc.getImageProperties(sig.img);
                    var scale = Math.min((lineW - 8) / pr.width, (boxH - 4) / pr.height);
                    doc.addImage(sig.img, "PNG", x + 4, y + boxH - 3 - pr.height * scale, pr.width * scale, pr.height * scale, undefined, "FAST");
                } catch (e) { /* an unreadable saved signature leaves the line to sign by hand */ }
            }
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.line(x, y + boxH, x + lineW, y + boxH);
            doc.line(dateX, y + boxH, dateX + dateW, y + boxH);
            if (sig && sig.date && sig.img) {
                font("bold", 8.5, INK);
                doc.text(fmtDate(sig.date), dateX + 2, y + boxH - 4);
            }
            font("bold", 6, NAVY);
            doc.text(label.toUpperCase(), x, y + boxH + 8);
            doc.text("DATE", dateX, y + boxH + 8);
            if (sig && sig.name) {
                font("normal", 7, INK);
                doc.text(doc.splitTextToSize(sig.name, lineW - doc.getTextWidth(label.toUpperCase()) - 10)[0], x + doc.getTextWidth(label.toUpperCase()) + 8, y + boxH + 8);
            }
        }
        phases.forEach(function (dd) {
            var s = dd.sigs || {};
            var pairs = [[["Mentor", s.trainer], ["Trainee", s.trainee]], [["Driver Trainer Manager", s.dtm], isSolo(dd.phase) ? ["Route Manager", s.rm] : null]];
            y += 4;
            ensure(13 + pairs.length * (boxH + 16) + 4);
            bar(phaseName(dd.phase) + " Signatures", isSolo(dd.phase) ? "Route Manager signs at the readiness check" : "");
            y += 4;
            pairs.forEach(function (pair) {
                signLine(M, pair[0][0], pair[0][1]);
                if (pair[1]) signLine(M + halfW + 24, pair[1][0], pair[1][1]);
                y += boxH + 16;
            });
        });

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("sk-name"), phaseName(cur.phase), fmtDate(cur.start)].filter(Boolean).join("  ·  ");
        for (var pg = 1; pg <= pages; pg++) {
            doc.setPage(pg);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(M, PAGE_H - 28, PAGE_W - M, PAGE_H - 28);
            font("normal", 6.5, GRAY);
            doc.text(footer, M, PAGE_H - 17);
            doc.text("Page " + pg + " of " + pages, PAGE_W - M, PAGE_H - 17, { align: "right" });
        }
        return doc;
    }

    /* ---------- What generate-pdf.js asks for ---------- */

    window.SkillsChecklistPdf = {
        build: build,
        // What hub-forms.js reads to send this evaluation to Route IQ Hub (hub-live branch)
        hub: { sections: SECTIONS, storeKey: STORE_KEY },
        logo: (window.RouteIQBrand || {}).logo,
        // "Skills Checklist - Jane Doe - Driving - 2026-11-16.pdf"
        fileName: function () {
            var p = phase();
            return [TITLE, text("sk-name"), phaseName(p).replace(" / ", " - "), byId("sk-start").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        subject: function () {
            return text("sk-name");
        },
        // The required fields; unrated items, uncorrected critical items, and no result ask first (the mentor signs the printed copy)
        check: function () {
            var form = byId("sk-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var n = unrated();
            if (n && !confirm(n + " item" + (n === 1 ? " isn't" : "s aren't") + " rated for " + phaseName(phase()) + " yet. Make the PDF anyway?")) return false;
            var open = criticalOnes(formPhase()).filter(function (c) { return !c.corrected; });
            if (open.length && !confirm(open.length + " critical item" + (open.length === 1 ? " is" : "s are") + " rated 1 without a Corrected On date. Make the PDF anyway?")) return false;
            if (!result() && !confirm("No result is picked (Pass / Extend / Remove). Make the PDF anyway?")) return false;
            return true;
        }
    };
})();
