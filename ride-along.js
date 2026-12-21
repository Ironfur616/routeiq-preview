/* Ride-Along Training (ride-along.html): a day in the truck with a driver trainee, scored, and its
   PDF in the house format (logo and title header with the green rule, a tinted information panel,
   navy section bars, the footer with page numbers).

   One form per day. Each item is scored 1-5 (1 not yet ... 5 on their own) or N/O (not observed);
   a section's score is the average of what was scored, and the day's overall score the average of
   every item. The Route and Collection section adds the items for the truck type picked (Rear
   Load, Front Load, Roll-Off, Side Load); the others' rows are hidden and left out.

   Progress: each PDF made is logged in fleetMgrRideAlongLog (trainee, day, date, section scores,
   overall, readiness), replacing an earlier PDF of the same trainee and day. Picking the trainee
   shows their earlier days on the form and sets the next day number; the PDF prints a progress
   table of every day so far. Trainees come from the Trainee Roster (role sets the truck type).
   generate-pdf.js runs the Generate PDF button and Saved PDFs; brand.js gives the company line
   and logo. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];
    var RISK_TINT = [253, 237, 235];
    var RISK = [178, 34, 34];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "Ride-Along Training";
    var NONE = "—";
    var LOG_KEY = "fleetMgrRideAlongLog";
    var TRAINEES_KEY = "fleetMgrTrainees";

    // The scored sections; an item with a truck only shows for that truck type
    var SECTIONS = [
        { key: "inspect", short: "Inspection", title: "Pre-Trip and Post-Trip Inspection", items: [
            ["Walk-around inspection done fully and in order"],
            ["Checks brakes, steering, lights, tires, wheels and mirrors"],
            ["Checks the body and hydraulics (packer, arm, hoist) for leaks and damage"],
            ["Tests body controls and safety interlocks"],
            ["Fills out the inspection report and reports defects"],
            ["Post-trip inspection and report at the end of the day"]
        ] },
        { key: "driving", short: "Driving", title: "Driving and Vehicle Control", items: [
            ["Seat, mirrors and seat belt set before moving"],
            ["Smooth starts, shifting and stops"],
            ["Keeps a safe following distance"],
            ["Speed right for the conditions and the posted limit"],
            ["Lane position and lane changes"],
            ["Turns: right lane, no wide swings, mirrors through the turn"],
            ["Intersections and railroad crossings"],
            ["Scans ahead and checks mirrors often"],
            ["No phone use or other distractions"]
        ] },
        { key: "backing", short: "Backing", title: "Backing and Positioning", items: [
            ["Avoids backing where it can be avoided"],
            ["Gets out and looks before backing"],
            ["Uses a spotter or helper when one is available"],
            ["Backs slowly, using both mirrors"],
            ["Positions the truck safely at stops (curb, clearance, overhead lines)"],
            ["Sets the parking brake before leaving the cab"]
        ] },
        { key: "route", short: "Route", title: "Route and Collection Work", items: [
            ["Follows the route sheet or tablet in order"],
            ["Keeps a steady pace without rushing"],
            ["Services every stop or reports why not (blocked, not out, overloaded)"],
            ["Checks overhead, behind and around before operating the body"],
            ["Watches the load and packs as needed"],
            ["Leaves the stop clean: lids closed, carts and containers put back"],
            ["Uses the cart tipper safely and keeps clear of the hopper", "rear"],
            ["Knows where the helper is at all times and communicates clearly", "rear"],
            ["Lines up and engages the container forks squarely", "front"],
            ["Lifts and dumps smoothly, checks overhead clearance", "front"],
            ["Sets the container back in place, closes lids and gates", "front"],
            ["Positions to load and set cans: checks overhead and ground", "rolloff"],
            ["Hoists and secures the can (hooks, locks, chains)", "rolloff"],
            ["Tarps the load", "rolloff"],
            ["Sets the can where the customer wants it, without damage", "rolloff"],
            ["Lines the arm up with each cart", "side"],
            ["Operates the arm smoothly, carts set back upright", "side"]
        ] },
        { key: "safety", short: "Safety", title: "Safety and Customer Service", items: [
            ["Wears PPE: vest, gloves, safety glasses, boots"],
            ["Three points of contact getting in and out"],
            ["Keeps people clear of the truck and body while operating"],
            ["Reports incidents, damage and near misses right away"],
            ["Courteous with customers and the public"],
            ["Handles customer questions and complaints properly"],
            ["Uses the tablet: marks stops, notes and photos"]
        ] }
    ];
    var SCORES = [["1", "1", "Not yet"], ["2", "2", "Needs a lot of help"], ["3", "3", "Needs some help"],
        ["4", "4", "With reminders"], ["5", "5", "On their own"], ["no", "N/O", "Not observed"]];
    // Ready to run on their own: a clerical check, separate from the sign-off and its Day 3 rule
    var READY = { "not-yet": "Not yet", close: "Close: more ride-alongs", ready: "Ready" };
    // The trainer's sign-off, from Day 3 of ride-alongs
    var SIGNOFF_MIN_DAY = 3;
    var SIGNOFF = {
        mentor: "I think this trainee is ready to go with a mentor to complete their training period.",
        solo: "I think this trainee is ready to solo."
    };
    var SIGNOFF_SHORT = { mentor: "Signed off: with a mentor", solo: "Signed off: solo" };
    var TRUCK_BY_ROLE = { "res-rear-driver": "rear", "com-fel-driver": "front", "com-roll-off-driver": "rolloff" };

    function byId(id) {
        return document.getElementById(id);
    }

    function el(tag, cls, txt) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    /* ---------- The scored sections on the form ---------- */

    var sectionsEl = byId("ra-sections");
    SECTIONS.forEach(function (sec, n) {
        var fs = el("fieldset");
        fs.setAttribute("data-section", sec.key);
        fs.appendChild(el("legend", null, (n + 1) + ". " + sec.title.toUpperCase()));
        var list = el("div", "practices");
        var head = el("div", "practice practice-head ra-row");
        head.setAttribute("aria-hidden", "true");
        SCORES.forEach(function (s) {
            var span = el("span", null, s[1]);
            span.setAttribute("data-label", s[2]);
            head.appendChild(span);
        });
        list.appendChild(head);
        sec.items.forEach(function (item, i) {
            var row = el("div", "practice ra-row");
            if (item[1]) row.setAttribute("data-truck", item[1]);
            row.appendChild(el("span", "practice-text", item[0]));
            SCORES.forEach(function (s) {
                var lab = el("label", "check");
                var input = el("input");
                input.type = "radio";
                input.name = "ra-" + sec.key + "-" + (i + 1);
                input.value = s[0];
                input.setAttribute("aria-label", item[0] + ": " + s[1] + " " + s[2]);
                lab.appendChild(input);
                row.appendChild(lab);
            });
            list.appendChild(row);
        });
        fs.appendChild(list);
        fs.appendChild(el("p", "ra-avg"));
        sectionsEl.appendChild(fs);
    });

    // Tapping a score that's already picked clears it
    sectionsEl.addEventListener("pointerdown", function (e) {
        var cell = e.target.closest && e.target.closest(".check");
        var input = cell && cell.querySelector("input[type=radio]");
        if (input) input.dataset.was = input.checked ? "1" : "";
    });
    sectionsEl.addEventListener("click", function (e) {
        var input = e.target.matches && e.target.matches("input[type=radio]") ? e.target : null;
        if (input && input.dataset.was === "1") {
            input.checked = false;
            input.dataset.was = "";
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }
    });

    function truck() {
        return byId("ra-truck").value;
    }

    // The rows that count: every row without a truck, and the picked truck's
    function shown(item) {
        return !item[1] || item[1] === truck();
    }

    function score(sec, i) {
        var r = document.querySelector('input[name="ra-' + sec.key + "-" + (i + 1) + '"]:checked');
        return r ? r.value : "";
    }

    function round1(n) {
        return Math.round(n * 10) / 10;
    }

    // A section's average of the items scored 1-5 (null when none are)
    function sectionAvg(sec) {
        var sum = 0, n = 0;
        sec.items.forEach(function (item, i) {
            var s = shown(item) ? +score(sec, i) : 0;
            if (s) { sum += s; n++; }
        });
        return n ? round1(sum / n) : null;
    }

    function overallAvg() {
        var sum = 0, n = 0;
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) {
                var s = shown(item) ? +score(sec, i) : 0;
                if (s) { sum += s; n++; }
            });
        });
        return n ? round1(sum / n) : null;
    }

    function unscored() {
        var n = 0;
        SECTIONS.forEach(function (sec) {
            sec.items.forEach(function (item, i) { if (shown(item) && !score(sec, i)) n++; });
        });
        return n;
    }

    function fmtAvg(v) {
        return v == null ? NONE : v.toFixed(1);
    }

    function refresh() {
        var t = truck();
        Array.prototype.forEach.call(sectionsEl.querySelectorAll("[data-truck]"), function (row) {
            row.hidden = row.getAttribute("data-truck") !== t;
        });
        SECTIONS.forEach(function (sec) {
            var avg = sectionAvg(sec);
            sectionsEl.querySelector('[data-section="' + sec.key + '"] .ra-avg').textContent = "Section score: " + (avg == null ? "not scored yet" : avg.toFixed(1) + " of 5");
        });
        var o = overallAvg();
        byId("ra-overall").textContent = "Overall: " + (o == null ? "not scored yet" : o.toFixed(1) + " of 5");
    }
    byId("ra-form").addEventListener("change", refresh);
    refresh();

    /* ---------- Trainees and their earlier days ---------- */

    function loadLog() {
        try {
            var log = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
            return Array.isArray(log) ? log : [];
        } catch (e) {
            return [];
        }
    }

    function sameName(a, b) {
        return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
    }

    // The trainee's logged days, by day number, without the day this form is for
    function earlierDays() {
        var name = byId("ra-name").value, day = +byId("ra-day").value;
        return loadLog().filter(function (e) { return name.trim() && sameName(e.name, name) && +e.day !== day; })
            .sort(function (a, b) { return (+a.day - +b.day) || String(a.date).localeCompare(String(b.date)); });
    }

    var trainees = [];
    try { trainees = JSON.parse(localStorage.getItem(TRAINEES_KEY) || "[]") || []; } catch (e) { trainees = []; }
    var listEl = byId("ra-trainees");
    trainees.filter(function (t) { return t && t.name && t.status !== "released"; }).forEach(function (t) {
        var o = document.createElement("option");
        o.value = t.name;
        listEl.appendChild(o);
    });

    function showProgress() {
        var days = earlierDays();
        var box = byId("ra-progress"), list = byId("ra-progress-list");
        list.textContent = "";
        box.hidden = !days.length;
        days.forEach(function (e) {
            list.appendChild(el("li", null, "Day " + e.day + " (" + fmtDate(e.date) + "): " + fmtAvg(e.overall) + " of 5" + (e.ready ? ", ready on their own: " + (READY[e.ready] || e.ready) : "") + (e.signoff ? ", " + SIGNOFF_SHORT[e.signoff] : "")));
        });
    }

    byId("ra-name").addEventListener("change", function () {
        var name = this.value;
        var t = trainees.filter(function (x) { return x && sameName(x.name, name); })[0];
        if (t && TRUCK_BY_ROLE[t.role]) {
            if (!byId("ra-role").value) byId("ra-role").value = t.role;
            if (!truck()) byId("ra-truck").value = TRUCK_BY_ROLE[t.role];
        }
        // The next day after the ones logged
        if (!byId("ra-day").value) {
            var max = 0;
            loadLog().forEach(function (e) { if (sameName(e.name, name)) max = Math.max(max, +e.day || 0); });
            byId("ra-day").value = max + 1;
        }
        refresh();
        showProgress();
    });
    byId("ra-day").addEventListener("input", showProgress);
    showProgress();

    // A new form is dated today (a draft put back keeps its own dates); the trainee signing dates it
    var d = new Date();
    var today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ["ra-date", "ra-sig-date"].forEach(function (id) {
        if (!byId(id).value) byId(id).value = today;
    });
    var traineeSig = document.querySelector('input[name="ra-sig-trainee"]');
    traineeSig.addEventListener("change", function () {
        if (traineeSig.value && !byId("ra-trainee-date").value) byId("ra-trainee-date").value = today;
    });

    /* ---------- The trainer's sign-off: not before Day 3 ---------- */

    var signoffBox = byId("ra-signoff");
    var signoffKinds = document.querySelectorAll('input[name="ra-signoff-kind"]');

    function dayNumber() {
        return +byId("ra-day").value || 0;
    }

    function tooEarly() {
        alert("Sign-off isn't available yet. A trainee can be signed off from Day " + SIGNOFF_MIN_DAY +
            " of ride-alongs" + (dayNumber() ? "; this is Day " + dayNumber() + "." : ". Enter the ride-along day first."));
    }

    function syncSignoff() {
        Array.prototype.forEach.call(signoffKinds, function (r) {
            r.disabled = !signoffBox.checked;
            r.required = signoffBox.checked;
            if (!signoffBox.checked) r.checked = false;
        });
    }

    // Ticking the box before Day 3 is stopped, with the reason
    signoffBox.addEventListener("click", function (e) {
        if (signoffBox.checked && dayNumber() < SIGNOFF_MIN_DAY) {
            e.preventDefault();
            tooEarly();
        }
    });
    signoffBox.addEventListener("change", syncSignoff);
    // A day changed to before Day 3 takes the sign-off off again
    byId("ra-day").addEventListener("change", function () {
        if (signoffBox.checked && dayNumber() < SIGNOFF_MIN_DAY) {
            signoffBox.checked = false;
            syncSignoff();
            tooEarly();
        }
    });
    syncSignoff();

    /* ---------- Reading the form ---------- */

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
    }

    function fmtTime(v) {
        var m = /^(\d{2}):(\d{2})/.exec(v || "");
        if (!m) return "";
        var h = +m[1];
        return (h % 12 || 12) + ":" + m[2] + " " + (h < 12 ? "AM" : "PM");
    }

    function text(id) {
        var e = byId(id);
        if (!e) return "";
        if (e.type === "date") return fmtDate(e.value.trim());
        if (e.type === "time") return fmtTime(e.value.trim());
        if (e.tagName === "SELECT") return e.value ? e.options[e.selectedIndex].text : "";
        return e.value.trim();
    }

    function ready() {
        var r = document.querySelector('input[name="ra-ready"]:checked');
        return r ? r.value : "";
    }

    // "mentor", "solo", or "" when not signed off
    function signoff() {
        if (!byId("ra-signoff").checked) return "";
        var r = document.querySelector('input[name="ra-signoff-kind"]:checked');
        return r ? r.value : "";
    }

    function signature(name) {
        var input = document.querySelector('input[name="' + name + '"]');
        return input ? input.value : "";
    }

    // This day as the log keeps it
    function entry(pdf) {
        var scores = {};
        SECTIONS.forEach(function (sec) { scores[sec.key] = sectionAvg(sec); });
        return {
            id: "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: byId("ra-name").value.trim(), role: byId("ra-role").value, truck: truck(),
            day: +byId("ra-day").value || 0, date: byId("ra-date").value,
            scores: scores, overall: overallAvg(), ready: ready(), signoff: signoff(), pdf: pdf || "", created: Date.now()
        };
    }

    // Each PDF made logs the day, in place of an earlier PDF of the same trainee and day
    document.addEventListener("pdf-saved", function (e) {
        var day = entry((e.detail && e.detail.name) || "");
        try {
            var log = loadLog().filter(function (x) { return !(sameName(x.name, day.name) && +x.day === day.day); });
            log.push(day);
            localStorage.setItem(LOG_KEY, JSON.stringify(log));
        } catch (err) { /* the PDF is still made and kept in Saved PDFs */ }
    });

    /* ---------- Drawing ---------- */

    function build(jsPDF, logo) {
        var doc = new jsPDF({ unit: "pt", format: "letter" });
        var y = M;
        var brand = window.RouteIQBrand || {};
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

        // A 1-5 score in its color: low red, high green
        function scoreColor(v) {
            return v == null ? GRAY : v < 3 ? RISK : v >= 4 ? GREEN : INK;
        }

        /* ---- Header ---- */
        if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
        var titleX = logo ? M + 42 : M;
        font("bold", 14, NAVY);
        doc.text("Ride-Along Training", titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        // The day's overall score, top right
        var overall = overallAvg();
        font("bold", 20, scoreColor(overall));
        doc.text(overall == null ? NONE : overall.toFixed(1), PAGE_W - M, y + 20, { align: "right" });
        font("normal", 6.5, GRAY);
        doc.text("OVERALL OF 5", PAGE_W - M, y + 29, { align: "right" });
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- The tinted panel, four to a row (a wide value takes two) ---- */
        var ROWS = [
            [["Trainee", text("ra-name"), 2], ["Ride-Along Day", byId("ra-day").value ? "Day " + byId("ra-day").value : ""], ["Date", text("ra-date")]],
            [["Role", text("ra-role"), 2], ["Truck Type", text("ra-truck")], ["Unit #", text("ra-unit")]],
            [["Route", text("ra-route")], ["Time", [text("ra-time"), text("ra-end-time")].filter(Boolean).join(" – ")], ["Trainer", text("ra-trainer"), 2]]
        ];
        var GAP = 14, unit = (CONTENT_W - 20 - GAP * 3) / 4, ROW_H = 22;
        var panelH = 14 + ROWS.length * ROW_H;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("TRAINEE AND RIDE-ALONG", M + 10, y + 10);
        var fy = y + 16;
        ROWS.forEach(function (row) {
            var fx = M + 10;
            row.forEach(function (c) {
                var w = unit * (c[2] || 1) + GAP * ((c[2] || 1) - 1);
                font("normal", 6, GRAY);
                doc.text(c[0].toUpperCase(), fx, fy + 6);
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

        /* ---- The scoring key ---- */
        var kx = M;
        SCORES.forEach(function (s) {
            font("bold", 7, NAVY);
            var badgeW = s[1].length > 1 ? 18 : 12;
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.roundedRect(kx, y, badgeW, 11, 2, 2, "S");
            doc.text(s[1], kx + badgeW / 2, y + 8, { align: "center" });
            font("normal", 7, INK);
            doc.text(s[2], kx + badgeW + 4, y + 8);
            kx += badgeW + 4 + doc.getTextWidth(s[2]) + 12;
        });
        y += 14;

        /* ---- Each section: a bar with the score columns and its average, then its rows ---- */
        var BOX = 9, STEP = 17, TEXT_X = M + SCORES.length * STEP + 8, BAR_H = 13;
        function secBar(title, avg) {
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, BAR_H, "F");
            font("bold", 7, [255, 255, 255]);
            SCORES.forEach(function (s, i) { doc.text(s[1], M + i * STEP + STEP / 2, y + 9.5, { align: "center" }); });
            doc.setFontSize(8);
            doc.text(title, TEXT_X, y + 9.5);
            if (avg !== undefined) doc.text("Score " + fmtAvg(avg), M + CONTENT_W - 7, y + 9.5, { align: "right" });
            y += BAR_H;
        }
        function mark(x, by, on, low) {
            color("setDrawColor", on && low ? RISK : NAVY);
            doc.setLineWidth(0.8);
            doc.rect(x, by, BOX, BOX, "S");
            if (on) {
                color("setDrawColor", low ? RISK : GREEN);
                doc.setLineWidth(1.2);
                doc.line(x + 1.5, by + 1.5, x + BOX - 1.5, by + BOX - 1.5);
                doc.line(x + BOX - 1.5, by + 1.5, x + 1.5, by + BOX - 1.5);
            }
        }
        SECTIONS.forEach(function (sec, n) {
            var title = (n + 1) + ". " + sec.title;
            var avg = sectionAvg(sec);
            ensure(BAR_H + 30);
            secBar(title, avg);
            var stripe = 0;
            sec.items.forEach(function (item, i) {
                if (!shown(item)) return;
                var s = score(sec, i), low = s === "1" || s === "2";
                font(low ? "bold" : "normal", 8.5);
                var lines = doc.splitTextToSize(item[0], CONTENT_W - (TEXT_X - M) - 6);
                var h = Math.max(14, lines.length * 9 + 4);
                if (y + h > BOTTOM) {
                    doc.addPage();
                    y = M;
                    secBar(title + " (continued)");
                }
                if (low) {
                    color("setFillColor", RISK_TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                } else if (stripe % 2 === 1) {
                    color("setFillColor", TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                }
                stripe++;
                var by = y + (h - BOX) / 2;
                SCORES.forEach(function (sc, k) { mark(M + k * STEP + (STEP - BOX) / 2, by, s === sc[0], low); });
                font(low ? "bold" : "normal", 8.5);
                doc.text(lines, TEXT_X, y + (h - lines.length * 9) / 2 + 7, { lineHeightFactor: 1.1 });
                color("setDrawColor", RULE);
                doc.setLineWidth(0.3);
                doc.line(M, y + h, M + CONTENT_W, y + h);
                y += h;
            });
            y += 2;
        });

        /* ---- Progress: every logged day of this trainee and today ---- */
        var thisDay = entry("");
        thisDay.current = true;
        var days = earlierDays().concat([thisDay]).sort(function (a, b) { return +a.day - +b.day; });
        y += 4;
        ensure(40 + days.length * 13);
        bar("Progress");
        var cols = [["Day", 34], ["Date", 62]].concat(SECTIONS.map(function (s) { return [s.short, 0]; })).concat([["Overall", 0]]);
        var fixed = 34 + 62, flexW = (CONTENT_W - fixed) / (SECTIONS.length + 1);
        cols.forEach(function (c) { if (!c[1]) c[1] = flexW; });
        function tableRow(values, head, current, colorize) {
            var h = 13;
            if (head) {
                color("setFillColor", TINT);
                doc.rect(M, y, CONTENT_W, h, "F");
            }
            var x = M;
            values.forEach(function (v, i) {
                var isScore = colorize && i >= 2;
                font(head || current ? "bold" : "normal", head ? 6.5 : 8, head ? NAVY : isScore ? scoreColor(v) : INK);
                var str = isScore ? fmtAvg(v) : String(v);
                if (i < 2) doc.text(str, x + 4, y + 9);
                else doc.text(str, x + cols[i][1] / 2, y + 9, { align: "center" });
                x += cols[i][1];
            });
            color("setDrawColor", RULE);
            doc.setLineWidth(0.3);
            doc.line(M, y + h, M + CONTENT_W, y + h);
            y += h;
        }
        tableRow(cols.map(function (c) { return c[0].toUpperCase(); }), true);
        days.forEach(function (e) {
            var current = !!e.current;
            tableRow(["Day " + (e.day || "?"), fmtDate(e.date)].concat(SECTIONS.map(function (s) { return e.scores ? e.scores[s.key] : null; })).concat([e.overall]), false, current, true);
        });
        y += 6;

        /* ---- The day's notes ---- */
        function notes(title, value) {
            bar(title);
            if (value) {
                font("normal", 8.5);
                doc.splitTextToSize(value, CONTENT_W - 18).forEach(function (line) {
                    if (ensure(11)) bar(title + " (continued)");
                    font("normal", 8.5);
                    doc.text(line, M + 9, y + 10);
                    y += 11;
                });
                y += 6;
            } else {
                color("setDrawColor", RULE);
                doc.setLineWidth(0.6);
                for (var li = 0; li < 2; li++) {
                    ensure(20);
                    y += 20;
                    doc.line(M, y, M + CONTENT_W, y);
                }
                y += 6;
            }
            y += 2;
        }
        notes("Strengths", text("ra-strengths"));
        notes("Areas to Work On", text("ra-improve"));
        notes("Plan for the Next Ride-Along", text("ra-plan"));

        /* ---- Ready to run on their own (clerical) ---- */
        ensure(40);
        bar("Ready to Run on Their Own?");
        y += 6;
        var rx = M, rd = ready();
        Object.keys(READY).forEach(function (k) {
            var on = rd === k;
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(rx, y, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(rx + 2, y + 4.5, rx + 4, y + 7);
                doc.line(rx + 4, y + 7, rx + 7.5, y + 1.5);
            }
            font(on ? "bold" : "normal", 9, on ? INK : GRAY);
            doc.text(READY[k], rx + 14, y + 7.5);
            rx += 14 + doc.getTextWidth(READY[k]) + 22;
        });
        y += 18;

        /* ---- The trainer's sign-off and the signatures ---- */
        ensure(190);
        bar("Trainer Sign-Off and Signatures");
        y += 6;
        var so = signoff();
        Object.keys(SIGNOFF).forEach(function (k) {
            var on = so === k;
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(M, y, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(M + 2, y + 4.5, M + 4, y + 7);
                doc.line(M + 4, y + 7, M + 7.5, y + 1.5);
            }
            font(on ? "bold" : "normal", 9, on ? INK : GRAY);
            doc.text(SIGNOFF[k], M + 14, y + 7.5);
            y += 15;
        });
        if (!so) {
            font("italic", 7.5, GRAY);
            doc.text("Not signed off on this ride-along.", M, y + 6);
            y += 10;
        }
        y += 4;

        var sigW = CONTENT_W - 150, dateX = M + sigW + 24, dateW = CONTENT_W - sigW - 24, boxH = 40;
        function signLine(label, name, date, data) {
            ensure(boxH + 22);
            if (data) {
                var pr = doc.getImageProperties(data);
                var scale = Math.min((sigW - 10) / pr.width, (boxH - 4) / pr.height);
                doc.addImage(data, "PNG", M + 4, y + boxH - 4 - pr.height * scale, pr.width * scale, pr.height * scale, undefined, "FAST");
            }
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.line(M, y + boxH, M + sigW, y + boxH);
            doc.line(dateX, y + boxH, dateX + dateW, y + boxH);
            if (date) {
                font("bold", 9, INK);
                doc.text(date, dateX + 2, y + boxH - 4);
            }
            font("bold", 6.5, NAVY);
            doc.text(label.toUpperCase(), M, y + boxH + 9);
            doc.text("DATE", dateX, y + boxH + 9);
            if (name) {
                font("normal", 7.5, INK);
                doc.text(name, M + doc.getTextWidth(label.toUpperCase()) + 30, y + boxH + 9);
            }
            y += boxH + 18;
        }
        signLine("Trainer Signature", text("ra-trainer"), text("ra-sig-date"), signature("ra-sig-trainer"));
        y += 4;
        var tSig = signature("ra-sig-trainee");
        signLine("Trainee Signature", text("ra-name"), tSig ? text("ra-trainee-date") : "", tSig);

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("ra-name"), byId("ra-day").value ? "Day " + byId("ra-day").value : "", text("ra-date")].filter(Boolean).join("  ·  ");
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

    window.RideAlongPdf = {
        build: build,
        // What hub-forms.js reads to send this ride-along to Route IQ Hub (hub-live branch)
        hub: { sections: SECTIONS, shown: shown, score: score, entry: entry },
        logo: (window.RouteIQBrand || {}).logo,
        // "Ride-Along Training - Jane Doe - Day 2 - 2026-11-07.pdf"
        fileName: function () {
            var day = byId("ra-day").value;
            return [TITLE, text("ra-name"), day ? "Day " + day : "", byId("ra-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        subject: function () {
            return text("ra-name");
        },
        // The required fields; unscored items and a missing trainer signature ask first
        check: function () {
            var form = byId("ra-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var n = unscored();
            if (n && !confirm(n + " item" + (n === 1 ? " isn't" : "s aren't") + " scored yet (mark N/O for anything you didn't see). Make the PDF anyway?")) return false;
            var blank = window.RouteIQSignature && window.RouteIQSignature.leftBlank();
            if (!signature("ra-sig-trainer") && !blank) {
                return confirm("The trainer hasn't signed this ride-along yet. Make the PDF anyway?");
            }
            return true;
        }
    };
})();
