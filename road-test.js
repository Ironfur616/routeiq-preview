/* Driver Road Test (road-test.html): the road test of 49 CFR 391.31, made a form, and its PDF in the
   house format (logo and title header with the green rule, a tinted information panel, navy
   section bars, the footer with page numbers).

   391.31(c) lists the operations a driver must be tested on, in the kind of truck they'll drive;
   each is a section here, broken into the things the examiner watches for, rated S / U / N/A
   (391.31(d): the examiner rates each one and signs). Coupling and uncoupling only applies with
   combination units, so it starts marked "doesn't apply". A passed test also prints the
   Certification of Road Test (391.31(e)), in the wording of 391.31(f), on its own page.

   The Social Security number on the certificate is written in by hand: it's never kept on the
   tablet. The examiner's name, title and organization come from Settings → My Signature
   (my-signature.js) when saved there; otherwise they're typed in. generate-pdf.js runs the Generate PDF button and Saved PDFs; the
   company line and logo come from brand.js. */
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
    var TITLE = "Driver Road Test";
    var NONE = "—";
    var TRAINEES_KEY = "fleetMgrTrainees";

    // The operations of 49 CFR 391.31(c)(1)-(8), each with what the examiner rates
    var OPERATIONS = [
        { key: "pretrip", title: "Pre-Trip Inspection (49 CFR 392.7)", items: [
            "Service brakes, including trailer brake connections",
            "Parking (hand) brake",
            "Steering mechanism",
            "Lights and reflectors",
            "Tires",
            "Horn",
            "Windshield wipers",
            "Mirrors",
            "Coupling devices",
            "Wheels and rims",
            "Emergency equipment (fire extinguisher, triangles)",
            "Body and hydraulics (packer, arms, hoist): leaks, controls, safety interlocks",
            "Completes the vehicle inspection report"
        ] },
        { key: "coupling", title: "Coupling and Uncoupling (combination units)", optional: true, items: [
            "Inspects the fifth wheel or pintle hook and the kingpin or eye",
            "Lines up and backs under or up to the trailer under control",
            "Checks the coupling (tug test and a look)",
            "Connects air and electrical lines, secures safety chains",
            "Raises the landing gear, checks clearance",
            "Uncouples safely: chocks, sets brakes, lowers the landing gear, disconnects lines"
        ] },
        { key: "start", title: "Placing the Vehicle in Operation", items: [
            "Adjusts the seat and mirrors, fastens the seat belt",
            "Checks gauges and warning lights after starting",
            "Builds air pressure and tests the brakes before moving",
            "Checks around the truck, then releases the parking brake",
            "Pulls away smoothly, without rolling back"
        ] },
        { key: "controls", title: "Use of Controls and Emergency Equipment", items: [
            "Knows and uses the controls: lights, wipers, defroster, horn, flashers",
            "Reads and responds to gauges and warning lights",
            "Uses the transmission properly: right gear, smooth shifts",
            "Knows where the fire extinguisher, triangles and first aid kit are and how to use them",
            "Uses body controls and PTO only when stopped and safe"
        ] },
        { key: "traffic", title: "Operating in Traffic and Passing", items: [
            "Keeps a safe following distance",
            "Speed right for the conditions and the posted limit",
            "Keeps lane position",
            "Checks mirrors often and scans ahead",
            "Signals and checks before changing lanes or merging",
            "Passes safely: clear space, signals, returns with room",
            "Obeys signs and signals, yields the right of way",
            "Intersections: checks traffic, covers the brake",
            "Railroad crossings handled as required",
            "Watches for pedestrians, cyclists and hazards",
            "No phone use or other distractions"
        ] },
        { key: "turning", title: "Turning", items: [
            "Gets into the right lane early and signals",
            "Slows before the turn and doesn't shift in it",
            "Checks mirrors through the turn",
            "Clears curbs, poles and other vehicles without swinging into other lanes",
            "Finishes the turn in the proper lane"
        ] },
        { key: "braking", title: "Braking and Slowing by Means Other Than Braking", items: [
            "Brakes smoothly and early",
            "Uses the engine or exhaust brake or downshifts to control speed",
            "Controls speed on grades",
            "Stops behind stop lines, with room to the vehicle ahead",
            "Doesn't ride the brakes"
        ] },
        { key: "backing", title: "Backing and Parking", items: [
            "Gets out and looks before backing",
            "Uses a spotter when one is available or required",
            "Uses both mirrors; backup alarm or horn sounded",
            "Backs slowly and under control, corrects early",
            "Avoids backing where it can be avoided",
            "Parks safely and legally: parking brake set, wheels chocked where required",
            "Uses four-way flashers when stopped on the road"
        ] }
    ];
    var RATINGS = [["s", "S", "Satisfactory"], ["u", "U", "Unsatisfactory"], ["na", "N/A", "Not Applicable"]];

    function byId(id) {
        return document.getElementById(id);
    }

    function el(tag, cls, txt) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    /* ---------- The rated sections on the form ---------- */

    var opsEl = byId("rt-operations");
    OPERATIONS.forEach(function (op, n) {
        var fs = el("fieldset");
        fs.setAttribute("data-op", op.key);
        fs.appendChild(el("legend", null, (n + 1) + ". " + op.title.toUpperCase()));
        if (op.optional) {
            var opt = el("div", "role-options rt-skip");
            var lab = el("label", "role-option");
            var box = el("input");
            box.type = "checkbox";
            box.name = "rt-" + op.key + "-skip";
            box.value = "yes";
            box.checked = true;
            box.setAttribute("data-restore-change", "");
            lab.appendChild(box);
            lab.appendChild(document.createTextNode(" Doesn't apply: no combination units on this test"));
            opt.appendChild(lab);
            fs.appendChild(opt);
        }
        var list = el("div", "practices");
        var head = el("div", "practice practice-head");
        head.setAttribute("aria-hidden", "true");
        RATINGS.forEach(function (r) {
            var s = el("span", null, r[1]);
            s.setAttribute("data-label", r[2]);
            head.appendChild(s);
        });
        list.appendChild(head);
        op.items.forEach(function (item, i) {
            var row = el("div", "practice");
            RATINGS.forEach(function (r) {
                var lab = el("label", "check");
                var input = el("input");
                input.type = "radio";
                input.name = "rt-" + op.key + "-" + (i + 1);
                input.value = r[0];
                input.setAttribute("aria-label", item + ": " + r[2]);
                lab.appendChild(input);
                row.appendChild(lab);
            });
            row.appendChild(el("span", "practice-text", item));
            list.appendChild(row);
        });
        fs.appendChild(list);
        opsEl.appendChild(fs);
    });

    // Tapping a rating that's already picked clears it
    opsEl.addEventListener("pointerdown", function (e) {
        var input = e.target.closest && e.target.closest(".check") && e.target.closest(".check").querySelector("input[type=radio]");
        if (input) input.dataset.was = input.checked ? "1" : "";
    });
    opsEl.addEventListener("click", function (e) {
        var input = e.target.matches && e.target.matches("input[type=radio]") ? e.target : null;
        if (input && input.dataset.was === "1") {
            input.checked = false;
            input.dataset.was = "";
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }
    });

    // "Doesn't apply" hides that section's ratings (and prints it as N/A)
    function skipped(op) {
        var box = document.querySelector('input[name="rt-' + op.key + '-skip"]');
        return !!(box && box.checked);
    }
    function syncSkips() {
        OPERATIONS.forEach(function (op) {
            if (!op.optional) return;
            document.querySelector('[data-op="' + op.key + '"] .practices').hidden = skipped(op);
        });
    }
    opsEl.addEventListener("change", function (e) {
        if (/-skip$/.test(e.target.name || "")) syncSkips();
    });
    syncSkips();

    function rating(op, i) {
        var r = document.querySelector('input[name="rt-' + op.key + "-" + (i + 1) + '"]:checked');
        return r ? r.value : "";
    }

    /* ---------- Drivers from the Trainee Roster ---------- */

    var trainees = [];
    try { trainees = JSON.parse(localStorage.getItem(TRAINEES_KEY) || "[]") || []; } catch (e) { trainees = []; }
    var listEl = byId("rt-trainees");
    trainees.filter(function (t) { return t && t.name && t.status !== "released"; }).forEach(function (t) {
        var o = document.createElement("option");
        o.value = t.name;
        listEl.appendChild(o);
    });
    // A trainee picked fills in the truck type and transmission their role and restriction give
    var POWER_BY_ROLE = { "res-rear-driver": "Rear Load", "com-fel-driver": "Front Load", "com-roll-off-driver": "Roll-Off" };
    byId("rt-name").addEventListener("change", function () {
        var name = this.value.trim().toLowerCase();
        var t = trainees.filter(function (x) { return x && x.name && x.name.trim().toLowerCase() === name; })[0];
        if (!t) return;
        if (!byId("rt-power").value && POWER_BY_ROLE[t.role]) byId("rt-power").value = POWER_BY_ROLE[t.role];
        if (!byId("rt-trans").value && t.transmission === "auto") byId("rt-trans").value = "Automatic";
    });

    byId("rt-state").addEventListener("input", function () {
        var v = this.value.toUpperCase().replace(/[^A-Z]/g, "");
        if (v !== this.value) this.value = v;
    });

    /* ---------- The examiner's organization, from Settings → My Signature ----------
       (the name and title are filled in with the signature by my-signature.js) */
    var mine = window.RouteIQSignature && window.RouteIQSignature.load();
    if (mine && mine.org && !byId("rt-org").value.trim()) byId("rt-org").value = mine.org;

    // A new test is dated today (a draft put back keeps its own dates)
    var d = new Date();
    var today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ["rt-date", "rt-sig-date"].forEach(function (id) {
        if (!byId(id).value) byId(id).value = today;
    });

    /* ---------- Reading the form ---------- */

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
    }

    function longDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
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

    function result() {
        var r = document.querySelector('input[name="rt-result"]:checked');
        return r ? r.value : "";
    }

    function signature(name) {
        var input = document.querySelector('input[name="' + (name || "rt-sig-examiner") + '"]');
        return input ? input.value : "";
    }

    // The driver signing dates it today, if it isn't dated yet
    var driverSig = document.querySelector('input[name="rt-sig-driver"]');
    driverSig.addEventListener("change", function () {
        if (driverSig.value && !byId("rt-driver-date").value) byId("rt-driver-date").value = today;
    });

    function unrated() {
        var n = 0;
        OPERATIONS.forEach(function (op) {
            if (op.optional && skipped(op)) return;
            op.items.forEach(function (item, i) { if (!rating(op, i)) n++; });
        });
        return n;
    }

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

        function header(title, sub) {
            if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
            var titleX = logo ? M + 42 : M;
            font("bold", 14, NAVY);
            doc.text(title, titleX, y + 16);
            if (brand.company) {
                font("normal", 7, GRAY);
                doc.text(brand.company, titleX, y + 27);
            }
            if (sub) {
                font("normal", 7, GRAY);
                doc.text(sub, PAGE_W - M, y + 27, { align: "right" });
            }
            y += 38;
            color("setFillColor", GREEN);
            doc.rect(M, y, CONTENT_W, 2, "F");
            y += 8;
        }

        // A checked or empty box, as on the paper form
        function tick(x, by, on) {
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(x, by, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(x + 2, by + 4.5, x + 4, by + 7);
                doc.line(x + 4, by + 7, x + 7.5, by + 1.5);
            }
        }

        function bar(title) {
            ensure(60);
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 13, "F");
            font("bold", 8, [255, 255, 255]);
            doc.text(title, M + 7, y + 9.5);
            y += 13;
        }

        // The drawn signature over a long line, the date on a short one, the label under both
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

        var sig = signature();
        var passed = result() === "pass";

        /* ===== Page 1: the road test form (391.31(d)) ===== */
        header("Driver Road Test", "49 CFR 391.31");

        // The tinted panel, four to a row (a wide value takes two)
        var ROWS = [
            [["Driver", text("rt-name"), 2], ["Employee ID", text("rt-emp-id")], ["Date of Test", text("rt-date")]],
            [["License No.", text("rt-license")], ["State", text("rt-state")], ["License Class", text("rt-class")], ["Expires", text("rt-lic-exp")]],
            [["Type of Power Unit", text("rt-power")], ["Type of Trailer(s)", text("rt-trailer") || "None"], ["Transmission", text("rt-trans")], ["Unit #", text("rt-unit")]],
            [["Time", [text("rt-time"), text("rt-end-time")].filter(Boolean).join(" – ")], ["Miles Driven", text("rt-miles") ? "Approx. " + text("rt-miles") : ""], ["Route / Area Driven", text("rt-location"), 2]]
        ];
        var GAP = 14, unit = (CONTENT_W - 20 - GAP * 3) / 4, ROW_H = 22;
        var panelH = 14 + ROWS.length * ROW_H;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("DRIVER AND TEST INFORMATION", M + 10, y + 10);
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

        // The key, with how many of each
        var totals = { s: 0, u: 0, na: 0 };
        OPERATIONS.forEach(function (op) {
            if (op.optional && skipped(op)) return;
            op.items.forEach(function (item, i) { var r = rating(op, i); if (r) totals[r]++; });
        });
        var kx = M;
        RATINGS.forEach(function (r) {
            font("bold", 7, NAVY);
            var badgeW = r[1].length > 1 ? 18 : 12;
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.roundedRect(kx, y, badgeW, 11, 2, 2, "S");
            doc.text(r[1], kx + badgeW / 2, y + 8, { align: "center" });
            font("normal", 7, INK);
            var label = r[2] + "  ";
            doc.text(label, kx + badgeW + 4, y + 8);
            var lw = doc.getTextWidth(label);
            font("bold", 7, INK);
            doc.text(String(totals[r[0]]), kx + badgeW + 4 + lw, y + 8);
            kx += badgeW + 4 + lw + doc.getTextWidth(String(totals[r[0]])) + 14;
        });
        y += 14;

        // Each operation: a navy bar with the S / U / N/A columns, then its rows
        var BOX = 9, STEP = 21, TEXT_X = M + 3 * STEP + 7, BAR_H = 13;
        function opBar(title) {
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, BAR_H, "F");
            font("bold", 7, [255, 255, 255]);
            RATINGS.forEach(function (r, i) { doc.text(r[1], M + i * STEP + STEP / 2, y + 9.5, { align: "center" }); });
            doc.setFontSize(8);
            doc.text(title, TEXT_X, y + 9.5);
            y += BAR_H;
        }
        function mark(x, by, on, risk) {
            color("setDrawColor", on && risk ? RISK : NAVY);
            doc.setLineWidth(0.8);
            doc.rect(x, by, BOX, BOX, "S");
            if (on) {
                color("setDrawColor", risk ? RISK : GREEN);
                doc.setLineWidth(1.2);
                doc.line(x + 1.5, by + 1.5, x + BOX - 1.5, by + BOX - 1.5);
                doc.line(x + BOX - 1.5, by + 1.5, x + 1.5, by + BOX - 1.5);
            }
        }
        OPERATIONS.forEach(function (op, n) {
            var title = (n + 1) + ". " + op.title;
            ensure(BAR_H + 30);
            opBar(title);
            if (op.optional && skipped(op)) {
                font("bold", 8, GRAY);
                doc.text("N/A: no combination units on this test", TEXT_X, y + 10.5);
                color("setDrawColor", RULE);
                doc.setLineWidth(0.4);
                doc.line(M, y + 15, M + CONTENT_W, y + 15);
                y += 18;
                return;
            }
            op.items.forEach(function (item, i) {
                var r = rating(op, i);
                font(r === "u" ? "bold" : "normal", 8.5);
                var lines = doc.splitTextToSize(item, CONTENT_W - (TEXT_X - M) - 6);
                var h = Math.max(14, lines.length * 9 + 4);
                if (y + h > BOTTOM) {
                    doc.addPage();
                    y = M;
                    opBar(title + " (continued)");
                }
                if (r === "u") {
                    color("setFillColor", RISK_TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                } else if (i % 2 === 1) {
                    color("setFillColor", TINT);
                    doc.rect(M, y, CONTENT_W, h, "F");
                }
                var by = y + (h - BOX) / 2;
                mark(M + (STEP - BOX) / 2, by, r === "s", false);
                mark(M + STEP + (STEP - BOX) / 2, by, r === "u", true);
                mark(M + STEP * 2 + (STEP - BOX) / 2, by, r === "na", false);
                font(r === "u" ? "bold" : "normal", 8.5);
                doc.text(lines, TEXT_X, y + (h - lines.length * 9) / 2 + 7, { lineHeightFactor: 1.1 });
                color("setDrawColor", RULE);
                doc.setLineWidth(0.3);
                doc.line(M, y + h, M + CONTENT_W, y + h);
                y += h;
            });
            y += 2;
        });

        // Comments, or lines to write on
        y += 4;
        bar("Comments / Areas for Improvement");
        var comments = text("rt-comments");
        if (comments) {
            font("normal", 8.5);
            doc.splitTextToSize(comments, CONTENT_W - 18).forEach(function (line) {
                if (ensure(11)) bar("Comments (continued)");
                font("normal", 8.5);
                doc.text(line, M + 9, y + 10);
                y += 11;
            });
            y += 6;
        } else {
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            for (var li = 0; li < 3; li++) {
                ensure(20);
                y += 20;
                doc.line(M, y, M + CONTENT_W, y);
            }
            y += 6;
        }

        // Result and the examiner's signature (391.31(d))
        ensure(150);
        y += 4;
        bar("Result and Signatures");
        y += 6;
        var rx = M;
        [["pass", "Passed"], ["fail", "Did not pass"]].forEach(function (o) {
            var on = result() === o[0];
            tick(rx, y, on);
            font(on ? "bold" : "normal", 9, on ? INK : GRAY);
            doc.text(o[1], rx + 14, y + 7.5);
            rx += 14 + doc.getTextWidth(o[1]) + 26;
        });
        font("italic", 7.5, GRAY);
        doc.text(passed ? "Certification of Road Test attached." : result() === "fail" ? "No certificate issued (49 CFR 391.31(e))." : "", rx, y + 7.5);
        y += 16;
        signLine("Examiner Signature", [text("rt-examiner"), text("rt-ex-title")].filter(Boolean).join(", "), text("rt-sig-date"), sig);
        y += 4;
        // The driver's, signed on the tablet or left as a line to sign by hand: on a passed test they
        // received a copy, on a failed one they reviewed the results
        var dSig = signature("rt-sig-driver"), dDate = dSig ? text("rt-driver-date") : "";
        signLine(passed || !result() ? "Driver Signature (copy received)" : "Driver Signature (results reviewed)", text("rt-name"), dDate, dSig);

        /* ===== Page 2: the Certification of Road Test (391.31(e), (f)) ===== */
        if (passed) {
            doc.addPage();
            y = M;
            header("Certification of Road Test", "49 CFR 391.31(e)");
            y += 10;

            // A label with its answer on a ruled line, one or two to a row
            function blank(items) {
                var gap = 18, x = M;
                var total = items.reduce(function (s, it) { return s + (it[2] || 1); }, 0);
                var w1 = (CONTENT_W - gap * (items.length - 1)) / total;
                items.forEach(function (it) {
                    var w = w1 * (it[2] || 1) + 0;
                    font("normal", 7, GRAY);
                    doc.text(it[0].toUpperCase(), x, y + 8);
                    font("bold", 11, INK);
                    if (it[1]) doc.text(doc.splitTextToSize(it[1], w - 4)[0], x + 2, y + 24);
                    color("setDrawColor", NAVY);
                    doc.setLineWidth(0.6);
                    doc.line(x, y + 28, x + w, y + 28);
                    x += w + gap;
                });
                y += 38;
            }
            blank([["Driver's Name", text("rt-name")]]);
            blank([["Social Security No.", ""], ["Employee ID", text("rt-emp-id")]]);
            blank([["Operator's or Chauffeur's License No.", text("rt-license"), 3], ["State", text("rt-state"), 1]]);
            blank([["Type of Power Unit", text("rt-power")], ["Type of Trailer(s)", text("rt-trailer") || "None"]]);
            blank([["If Passenger Carrier, Type of Bus", "N/A"]]);

            y += 8;
            var miles = text("rt-miles") || "_____";
            var on = longDate(byId("rt-date").value) || "______________";
            [
                "This is to certify that the above-named driver was given a road test under my supervision on " + on +
                    ", consisting of approximately " + miles + " miles of driving.",
                "It is my considered opinion that this driver possesses sufficient driving skill to operate safely the type of commercial motor vehicle listed above."
            ].forEach(function (p) {
                font("normal", 10.5, INK);
                doc.splitTextToSize(p, CONTENT_W).forEach(function (line) {
                    doc.text(line, M, y + 12);
                    y += 15;
                });
                y += 8;
            });

            y += 10;
            signLine("Signature of Examiner", text("rt-examiner"), text("rt-sig-date"), sig);
            blank([["Title", text("rt-ex-title")]]);
            font("normal", 7, GRAY);
            doc.text("ORGANIZATION AND ADDRESS OF EXAMINER", M, y + 8);
            y += 12;
            font("bold", 11, INK);
            var orgLines = doc.splitTextToSize(text("rt-org") || " ", CONTENT_W - 4);
            orgLines.forEach(function (line) {
                doc.text(line, M + 2, y + 12);
                y += 15;
            });
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.6);
            doc.line(M, y + 4, M + CONTENT_W, y + 4);
            y += 22;

            signLine("Driver Signature (copy received)", text("rt-name"), dDate, dSig);
            font("italic", 7.5, GRAY);
            doc.splitTextToSize("A copy of this certificate is given to the driver. The signed road test form and this certificate (the original or a copy) are kept in the driver qualification file. 49 CFR 391.31(g), 391.51(b)(3).", CONTENT_W).forEach(function (line) {
                doc.text(line, M, y + 8);
                y += 10;
            });
        }

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("rt-name"), text("rt-date")].filter(Boolean).join("  ·  ");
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

    window.RoadTestPdf = {
        build: build,
        logo: (window.RouteIQBrand || {}).logo,
        // "Driver Road Test - Jane Doe - 2026-11-07.pdf"
        fileName: function () {
            return [TITLE, text("rt-name"), byId("rt-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        subject: function () {
            return text("rt-name");
        },
        // The required fields and a result; unrated items and a missing signature ask first
        check: function () {
            var form = byId("rt-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var n = unrated();
            if (n && !confirm(n + " item" + (n === 1 ? " isn't" : "s aren't") + " rated yet. FMCSA asks for each operation to be rated. Make the PDF anyway?")) return false;
            var blank = window.RouteIQSignature && window.RouteIQSignature.leftBlank();
            if (!signature() && !blank) {
                return confirm("The examiner hasn't signed this road test yet. Make the PDF anyway?");
            }
            return true;
        }
    };
})();
