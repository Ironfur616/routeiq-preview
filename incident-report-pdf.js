/* Incident Report's PDF (incident-report.html), in the same house format as the other reports:
   logo and title header with the green rule, a tinted information panel, navy section bars,
   the signature boxes of the observation reports, and the footer with page numbers. It follows
   the paper vehicle accident report's sections, and prints only what applies (a follow-up the
   form hides isn't printed). generate-pdf.js runs the buttons (Save Form, Send) and Saved PDFs;
   the company line and logo come from brand.js. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];
    var RED = [178, 34, 34];
    var RED_TINT = [254, 226, 226];
    var ROAD = [107, 116, 128];
    var ROAD_DASH = [184, 193, 204];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "Incident Report";
    var NONE = "—";

    /* ---------- Reading the form ---------- */

    function byId(id) {
        return document.getElementById(id);
    }

    // Only what the form shows: a follow-up hidden on the form (No to alcohol) isn't printed
    function shown(node) {
        return !!node && (!window.IncidentReport || window.IncidentReport.shows(node));
    }

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
    }

    function fmtTime(v) {
        var m = /^(\d{2}):(\d{2})/.exec(v || "");
        if (!m) return v || "";
        var h = Number(m[1]);
        return (h % 12 || 12) + ":" + m[2] + " " + (h < 12 ? "AM" : "PM");
    }

    function text(id) {
        var el = byId(id);
        if (!el || !shown(el)) return "";
        if (el.tagName === "SELECT") return el.value ? (el.options[el.selectedIndex] || {}).text || "" : "";
        if (el.type === "date") return fmtDate(el.value.trim());
        if (el.type === "time") return fmtTime(el.value.trim());
        return el.value.trim();
    }

    // The label of the picked radio button in a group, or ""
    function picked(name) {
        var r = document.querySelector('input[name="' + name + '"]:checked');
        return r && shown(r) ? r.parentNode.textContent.trim() : "";
    }

    // The labels of the ticked boxes in a group
    function ticked(name) {
        return Array.prototype.filter.call(document.querySelectorAll('input[name="' + name + '"]'), function (c) {
            return c.checked && shown(c);
        }).map(function (c) { return c.parentNode.textContent.trim(); });
    }

    // "Yes (horn)": an answer with what its follow-up says
    function withDetail(answer, detail) {
        return answer && detail ? answer + " (" + detail + ")" : answer;
    }

    // A Color list's answer: the color, or what was typed for Other
    function colorOf(id) {
        var sel = byId(id);
        if (!sel || !shown(sel) || !sel.value) return "";
        return sel.value === "other" ? text(id + "-other") || "Other" : sel.value;
    }

    function signature(name) {
        var input = document.querySelector('input[name="' + name + '"]');
        return input ? input.value : "";
    }

    /* ---------- Drawing ---------- */

    function build(jsPDF, logo) {
        var doc = new jsPDF({ unit: "pt", format: "letter" });
        var y = M;
        function color(fn, c) { doc[fn](c[0], c[1], c[2]); }

        function ensure(h) {
            if (y + h <= BOTTOM) return;
            doc.addPage();
            y = M;
        }

        function font(style, size, c) {
            doc.setFont("helvetica", style);
            doc.setFontSize(size);
            color("setTextColor", c || INK);
        }

        // A section's navy bar, with room for what follows it so it never ends a page
        function bar(title) {
            ensure(70);
            y += 6;
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 14, "F");
            font("bold", 8, [255, 255, 255]);
            doc.text(title, M + 8, y + 10);
            y += 20;
        }

        // A small heading inside a section
        function sub(title) {
            ensure(50);
            font("bold", 8.5, NAVY);
            doc.text(title, M, y + 9);
            y += 14;
        }

        // Wrapped text, page-breaking as needed
        function para(str, size, style, c) {
            font(style || "normal", size || 8.5, c);
            var lines = doc.splitTextToSize(String(str), CONTENT_W);
            var lh = (size || 8.5) * 1.25;
            lines.forEach(function (line) {
                ensure(lh);
                doc.text(line, M, y + lh - 2);
                y += lh;
            });
        }

        // Label / value pairs across a row (a long value wraps onto up to three lines)
        function pairs(list, perRow, x0, width) {
            perRow = perRow || 3;
            x0 = x0 == null ? M : x0;
            width = width || CONTENT_W;
            var GAP = 16, w = (width - GAP * (perRow - 1)) / perRow;
            for (var i = 0; i < list.length; i += perRow) {
                var row = list.slice(i, i + perRow);
                font("bold", 9);
                var wrapped = row.map(function (f) { return doc.splitTextToSize(f[1] || NONE, w).slice(0, 3); });
                var most = Math.max.apply(null, wrapped.map(function (l) { return l.length; }));
                var h = 14 + most * 10;
                ensure(h);
                row.forEach(function (f, j) {
                    var fx = x0 + j * (w + GAP);
                    font("normal", 6, GRAY);
                    doc.text(f[0].toUpperCase(), fx, y + 7);
                    font("bold", 9, INK);
                    wrapped[j].forEach(function (line, k) { doc.text(line, fx, y + 17 + k * 10); });
                    color("setDrawColor", RULE);
                    doc.setLineWidth(0.5);
                    doc.line(fx, y + h - 1, fx + w, y + h - 1);
                });
                y += h + 3;
            }
        }

        // A label above a wrapped answer, for sentences and paragraphs
        function long(label, value) {
            ensure(26);
            font("normal", 6, GRAY);
            doc.text(label.toUpperCase(), M, y + 7);
            y += 9;
            para(value || NONE, 8.5, "normal", INK);
            y += 5;
        }

        /* ---- Header ---- */
        var brand = window.RouteIQBrand || {};
        if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
        var titleX = logo ? M + 42 : M;
        font("bold", 14, NAVY);
        doc.text(TITLE, titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- General Information: the tinted panel ---- */
        var general = [
            ["Date of Accident", text("ir-date")], ["Time", text("ir-time")], ["Date of Report", text("ir-report-date")],
            ["Driver", text("emp-name")], ["Truck / Unit", text("ir-unit")], ["Route", text("ir-route")],
            ["Vehicle Used For", picked("ir-use")], ["Vehicles Involved", text("ir-veh-count").replace(/ .*/, "")], ["Passengers", text("ir-pass-count")]
        ];
        var location = text("ir-location");
        var panelTop = y;
        var panelH = 16 + Math.ceil(general.length / 3) * 24 + 30;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("GENERAL INFORMATION", M + 10, y + 10);
        y += 14;
        (function () {
            var GAP = 16, ROW_H = 24, w = (CONTENT_W - 20 - GAP * 2) / 3;
            for (var i = 0; i < general.length; i += 3) {
                general.slice(i, i + 3).forEach(function (f, j) {
                    var fx = M + 10 + j * (w + GAP);
                    font("normal", 6, GRAY);
                    doc.text(f[0].toUpperCase(), fx, y + 7);
                    font("bold", 9, INK);
                    doc.text(doc.splitTextToSize(f[1] || NONE, w)[0], fx, y + 17);
                    color("setDrawColor", RULE);
                    doc.setLineWidth(0.5);
                    doc.line(fx, y + 20, fx + w, y + 20);
                });
                y += ROW_H;
            }
            font("normal", 6, GRAY);
            doc.text("LOCATION", M + 10, y + 7);
            font("bold", 9, INK);
            doc.text(doc.splitTextToSize(location || NONE, CONTENT_W - 20)[0], M + 10, y + 17);
        })();
        y = panelTop + panelH + 4;

        /* ---- A. Driver ---- */
        bar("A. DRIVER INFORMATION");
        pairs([["Driver Name", text("emp-name")], ["Driver's License Number", text("ir-dl")], ["License Expiration", text("ir-dl-exp")],
            ["Home Phone", text("ir-home-phone")], ["Cell Phone", text("ir-cell-phone")]]);

        /* ---- B. Vehicle ---- */
        bar("B. VEHICLE INVOLVED (VEHICLE 1)");
        pairs([["Make / Model", text("ir-make")], ["Year", text("ir-year")], ["Color", colorOf("ir-color")],
            ["License Plate", text("ir-plate")], ["Mileage", text("ir-mileage")], ["VIN", text("ir-vin")]]);
        drawDamage();
        sub("Vehicle 1 insurance information");
        pairs([
            ["Insurance Company", text("ir-ins-company")], ["Policy Number", text("ir-ins-policy")], ["Named Insured", text("ir-ins-insured")],
            ["Effective Date", text("ir-ins-effective")], ["Expiration Date", text("ir-ins-expires")], ["NAIC Number", text("ir-ins-naic")],
            ["Agent / Agency", text("ir-ins-agent")], ["Agent Phone", text("ir-ins-agent-phone")], ["Claims Phone", text("ir-ins-claims")]
        ]);

        // The truck from above, front to the right, with the damaged areas shaded
        function drawDamage() {
            var areas = {};
            Array.prototype.forEach.call(document.querySelectorAll('input[name="ir-damage"]:checked'), function (c) { areas[c.value] = true; });
            var H = 70;
            ensure(H + 20);
            font("normal", 6, GRAY);
            doc.text("DAMAGE", M, y + 7);
            var x0 = M + 60, top = y + 16, bodyW = 120, cabW = 40, h = 44;
            function zone(on, x, zy, w, zh) {
                if (!on) return;
                color("setFillColor", RED_TINT);
                doc.rect(x, zy, w, zh, "F");
            }
            // Each area stays inside the outline: the body's and the cab's own edges
            var cabX = x0 + bodyW + 2, cabTop = top + 4, cabH = h - 8;
            zone(areas.rear, x0, top, 14, h);
            zone(areas.front, cabX + cabW - 2 - 12, cabTop, 12, cabH);
            zone(areas.driver, x0, top, bodyW, 9);
            zone(areas.driver, cabX, cabTop, cabW - 2, 9);
            zone(areas.passenger, x0, top + h - 9, bodyW, 9);
            zone(areas.passenger, cabX, cabTop + cabH - 9, cabW - 2, 9);
            color("setDrawColor", NAVY);
            doc.setLineWidth(1);
            doc.rect(x0, top, bodyW, h, "S");
            doc.roundedRect(x0 + bodyW + 2, top + 4, cabW - 2, h - 8, 4, 4, "S");
            font("bold", 6, GRAY);
            doc.text("REAR", x0 - 4, top + h / 2 + 2, { align: "right" });
            doc.text("FRONT", x0 + bodyW + cabW + 4, top + h / 2 + 2);
            doc.text("DRIVER SIDE", x0 + (bodyW + cabW) / 2, top - 3, { align: "center" });
            doc.text("PASSENGER SIDE", x0 + (bodyW + cabW) / 2, top + h + 8, { align: "center" });
            var list = ticked("ir-damage");
            var lx = x0 + bodyW + cabW + 50;
            font("normal", 6, GRAY);
            doc.text("AREAS", lx, top + 4);
            font("bold", 9, list.length ? INK : GRAY);
            doc.text(doc.splitTextToSize(list.length ? list.join(", ") : "None marked", M + CONTENT_W - lx), lx, top + 15);
            y += H + 8;
        }

        /* ---- C. Passengers ---- */
        var passengers = Number(byId("ir-pass-count").value) || 0;
        // The heading goes with the first passenger (and D's with the first vehicle)
        if (passengers) ensure(115);
        bar("C. PASSENGERS");
        if (!passengers) para("No passengers.", 8.5, "italic", GRAY);
        for (var p = 1; p <= passengers; p++) {
            var pp = "ir-p" + p + "-";
            ensure(90);
            sub("Passenger " + p);
            pairs([["Name", text(pp + "name")], ["Address", text(pp + "address")],
                ["Home Phone", text(pp + "home")], ["Cell Phone", text(pp + "cell")]], 2);
        }

        /* ---- D. Other vehicles ---- */
        var vehicles = Number(byId("ir-veh-count").value) || 1;
        if (vehicles > 1) ensure(245);
        bar("D. OTHER VEHICLES AND DRIVERS");
        if (vehicles < 2) para("No other vehicles were involved.", 8.5, "italic", GRAY);
        for (var v = 2; v <= vehicles; v++) {
            var vp = "ir-v" + v + "-";
            // A vehicle's details stay together on one page
            ensure(220);
            sub("Vehicle " + v);
            pairs([
                ["License Plate", text(vp + "plate")], ["State of Plate", text(vp + "state")], ["Plate Expiration", text(vp + "plate-exp")],
                ["Year and Make", text(vp + "yearmake")], ["Model (Body Type)", text(vp + "model")], ["Color", colorOf(vp + "color")],
                ["Insurance Company", text(vp + "ins")], ["Policy Number", text(vp + "policy")], ["Agent's Name and Address", text(vp + "agent")],
                ["Driver's Name", text(vp + "driver")], ["Driver's License Number", text(vp + "dl")], ["License Expiration", text(vp + "dl-exp")],
                ["Driver's Address", text(vp + "address")], ["Day Phone", text(vp + "day")], ["Evening Phone", text(vp + "eve")],
                ["Email", text(vp + "email")]
            ]);
            var owner = text(vp + "owner");
            if (owner || text(vp + "owner-address")) {
                pairs([["Owner (if not the driver)", owner], ["Owner's Address", text(vp + "owner-address")],
                    ["Owner's Phone", [text(vp + "owner-day"), text(vp + "owner-eve")].filter(Boolean).join(" / ")]]);
            }
        }

        /* ---- E. The accident ---- */
        bar("E. THE ACCIDENT");
        pairs([
            ["Light Conditions", picked("ir-light")], ["Weather", text("ir-weather")], ["Road Surface", text("ir-surface")],
            ["Road Condition", text("ir-road-cond")], ["Traffic Signals Present", text("ir-signals")], ["Posted Speed Limit", text("ir-limit") ? text("ir-limit") + " mph" : ""],
            ["Your Direction of Travel", text("ir-dir")], ["On What Road", text("ir-road")], ["Side of Road", text("ir-side")],
            ["Your Speed", text("ir-speed") ? text("ir-speed") + " mph" : ""], ["Warning Signal Given", withDetail(picked("ir-warn"), text("ir-warn-kind"))], ["Lights On", text("ir-lights")]
        ]);
        var alcohol = picked("ir-alcohol");
        if (alcohol === "Yes") alcohol = "Yes: " + [text("ir-alcohol-much"), text("ir-alcohol-when")].filter(Boolean).join(", ");
        var safety = [["Alcohol Consumed", alcohol], ["Your Seatbelt", picked("ir-belt")]];
        if (passengers) safety.push(["Passenger Seatbelt", picked("ir-pass-belt")]);
        pairs(safety);

        if (vehicles > 1) {
            sub("The other vehicle");
            pairs([
                ["Its Direction of Travel", text("ir-o-dir")], ["On What Road", text("ir-o-road")], ["Side of Road", text("ir-o-side")],
                ["Approximate Speed", text("ir-o-speed") ? text("ir-o-speed") + " mph" : ""], ["Driver Appeared to Be Drinking", withDetail(picked("ir-o-drink"), text("ir-o-drink-details"))], ["Driver's Seatbelt", picked("ir-o-belt")],
                ["Warning Signal Given", withDetail(picked("ir-o-warn"), text("ir-o-warn-kind"))], ["Headlights On", picked("ir-o-lights")]
            ]);
        }

        var property = ticked("ir-prop").map(function (p) { return p === "Other" && text("ir-prop-other") ? "Other: " + text("ir-prop-other") : p; });
        sub("Property damaged: " + (property.length ? property.join(", ") : "None"));
        if (property.length) {
            pairs([["Owner's Name", text("ir-prop-owner")], ["Address", text("ir-prop-address")],
                ["Phone", [text("ir-prop-day"), text("ir-prop-cell")].filter(Boolean).join(" / ")]]);
        }

        sub("Police");
        var police = [["Reported to Police", picked("ir-reported")], ["Police Attended the Scene", picked("ir-attended")]];
        if (picked("ir-reported") === "Yes" || picked("ir-attended") === "Yes") {
            police = police.concat([["Law Enforcement Agency", text("ir-agency")],
                ["Officer's Name", text("ir-officer")], ["Police Phone", text("ir-police-phone")], ["Police File Number", text("ir-police-file")],
                ["Anyone Charged", picked("ir-charged")]]);
            if (picked("ir-charged") === "Yes") police = police.concat([["Person Charged", text("ir-charged-name")], ["Nature of Charge", text("ir-charge")]]);
        }
        pairs(police);

        /* ---- F. Injuries and damage ---- */
        bar("F. INJURIES AND DAMAGE");
        long("Nature of damage to vehicles", text("ir-veh-damage"));
        long("Nature of injuries to drivers or passengers", text("ir-injuries"));
        long("Nature of damage to property", text("ir-prop-damage"));

        /* ---- G. How it happened ---- */
        bar("G. HOW IT HAPPENED");
        long("Driver's detailed description of how the accident, loss or mechanical damage occurred", text("ir-description"));

        /* ---- H. Diagram: the street template with the drawing over it ---- */
        var drawing = signature("ir-diagram");
        var template = window.IncidentReport ? window.IncidentReport.template() : [];
        // The bar goes with the drawing, never left at the foot of a page without it
        if (drawing || template.length) ensure(CONTENT_W / 2 + 50);
        bar("H. DIAGRAM");
        if (!drawing && !template.length) {
            para("No diagram drawn.", 8.5, "italic", GRAY);
        } else {
            var dw = CONTENT_W, dh = dw / 2;
            ensure(dh + 20);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            doc.rect(M, y, dw, dh, "S");
            template.forEach(function (line) {
                color("setDrawColor", line.dash ? ROAD_DASH : ROAD);
                doc.setLineWidth(line.dash ? 0.8 : 1.4);
                doc.setLineDashPattern(line.dash ? [5, 5] : [], 0);
                for (var i = 1; i < line.pts.length; i++) {
                    doc.line(M + line.pts[i - 1][0] * dw / 200, y + line.pts[i - 1][1] * dh / 100,
                        M + line.pts[i][0] * dw / 200, y + line.pts[i][1] * dh / 100);
                }
            });
            doc.setLineDashPattern([], 0);
            if (drawing) doc.addImage(drawing, "PNG", M, y, dw, dh, undefined, "FAST");
            y += dh + 4;
            para("1 = your vehicle  ·  2 = the other vehicle  ·  3 = any others", 7, "normal", GRAY);
        }

        /* ---- I. Other information ---- */
        bar("I. OTHER INFORMATION");
        long("Other information the driver feels is important", text("ir-other-info"));

        /* ---- J. Scene photos: two across, each with its number, time and caption ---- */
        var photos = window.IncidentPhotos ? window.IncidentPhotos.list() : [];
        var cellW = (CONTENT_W - 14) / 2, cellH = cellW * 0.75, capH = 24;
        if (photos.length) ensure(cellH + capH + 30);
        bar("J. SCENE PHOTOS");
        if (!photos.length) para("No photos.", 8.5, "italic", GRAY);
        for (var ph = 0; ph < photos.length; ph += 2) {
            ensure(cellH + capH + 6);
            photos.slice(ph, ph + 2).forEach(function (p, j) {
                var x = M + j * (cellW + 14);
                color("setFillColor", TINT);
                doc.rect(x, y, cellW, cellH, "F");
                // Fit inside the cell, keeping the photo's shape
                var scale = Math.min(cellW / p.w, cellH / p.h), iw = p.w * scale, ih = p.h * scale;
                doc.addImage(p.dataUrl, "JPEG", x + (cellW - iw) / 2, y + (cellH - ih) / 2, iw, ih, undefined, "FAST");
                font("bold", 7.5, NAVY);
                var when = new Date(p.taken).toLocaleString([], { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
                doc.text("Photo " + (ph + j + 1) + "  ·  " + when, x, y + cellH + 10);
                if (p.caption) {
                    font("normal", 7.5, INK);
                    doc.text(doc.splitTextToSize(p.caption, cellW)[0], x, y + cellH + 19);
                }
            });
            y += cellH + capH + 6;
        }

        /* ---- K. Statements and signatures: each statement above its signer's line, as on
           Employee Write-Up (the drawn signature on a long line, the date on a short one, the
           title and printed name below). The heading stays with the first. */
        ensure(190);
        bar("K. STATEMENTS AND SIGNATURES");
        var SIG_H = 40, sigW = CONTENT_W - 150, dateX = M + sigW + 24, dateW = CONTENT_W - sigW - 24;
        function signer(heading, statement, extra, title, sigName, name, date) {
            ensure(110);
            font("bold", 8, NAVY);
            doc.text(heading, M, y + 9);
            y += 12;
            para(statement, 8.5, "normal", INK);
            if (extra) {
                font("bold", 8.5, INK);
                doc.text(extra, M, y + 10);
                y += 13;
            }
            var lineY = y + SIG_H;
            var data = signature(sigName);
            if (data) {
                var pr = doc.getImageProperties(data);
                var scale = Math.min((sigW - 10) / pr.width, (SIG_H - 4) / pr.height);
                doc.addImage(data, "PNG", M + 4, lineY - 4 - pr.height * scale, pr.width * scale, pr.height * scale, undefined, "FAST");
            }
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.line(M, lineY, M + sigW, lineY);
            doc.line(dateX, lineY, dateX + dateW, lineY);
            if (date) {
                font("bold", 9, INK);
                doc.text(date, dateX + 2, lineY - 4);
            }
            font("bold", 6.5, NAVY);
            doc.text(title.toUpperCase(), M, lineY + 9);
            doc.text("DATE", dateX, lineY + 9);
            var nameX = M + doc.getTextWidth(title.toUpperCase()) + 30;
            if (name) {
                font("normal", 7.5, INK);
                doc.text(name, nameX, lineY + 9);
            }
            y = lineY + 26;
        }
        signer("Driver's Statement",
            "As the driver of the vehicle described in this report, I acknowledge that all information provided is true and accurate to the best of my knowledge.",
            "", "Signature of Driver", "ir-sig-driver", text("emp-name"), text("ir-sig-driver-date"));
        signer("Scope of Employment Statement",
            "As the supervisor of this position, I affirm that the driver named above was operating the vehicle within their authorized scope of employment at the time of the accident.",
            "Within scope of employment: " + (picked("ir-scope") || NONE), "Signature of Supervisor", "ir-sig-sup", text("ir-supervisor"), text("ir-sig-sup-date"));

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("emp-name"), text("ir-date")].filter(Boolean).join("  ·  ");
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

    window.IncidentReportPdf = {
        build: build,
        logo: (window.RouteIQBrand || {}).logo,
        // "Incident Report - Jane Doe - 2026-10-27.pdf"
        fileName: function () {
            return [TITLE, text("emp-name"), byId("ir-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        // Who the report is about, for the email
        subject: function () {
            return text("emp-name");
        },
        // The date and driver are needed; both signatures are required on the paper form, so a
        // report without one asks first (the supervisor may sign later, on paper)
        check: function () {
            var form = byId("ir-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var missing = [];
            if (!signature("ir-sig-driver")) missing.push("the driver");
            // Left blank on purpose (signed by hand on the printed copy): not asked about
            var blank = window.RouteIQSignature && window.RouteIQSignature.leftBlank();
            if (!signature("ir-sig-sup") && !blank) missing.push("the supervisor");
            if (missing.length) {
                return confirm("This report isn't signed by " + missing.join(" or ") + " yet. Both signatures are required. Make the PDF anyway?");
            }
            return true;
        }
    };
})();
