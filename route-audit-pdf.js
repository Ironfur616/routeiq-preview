/* Route Audit's PDF (route-audit.html), in the same house format as the other reports: logo and
   title header with the green rule, a tinted information panel, navy section bars, and the footer
   with page numbers, ending with the OM / GM signature line. generate-pdf.js runs the buttons
   (Save Form, Send) and Saved PDFs; this file only lays the report out, from the form's fields
   and the figures route-audit.js works out (window.RouteAudit). The company line and logo come
   from brand.js. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var SKY = [86, 157, 214];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];
    var ORANGE = [234, 88, 12];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "Route Audit";
    var NONE = "—";

    /* ---------- Reading the form ---------- */

    function byId(id) {
        return document.getElementById(id);
    }

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
    }

    function text(id) {
        var el = byId(id);
        if (!el) return "";
        if (el.tagName === "SELECT") return el.value ? (el.options[el.selectedIndex] || {}).text || "" : "";
        if (el.type === "date") return fmtDate(el.value.trim());
        return el.value.trim();
    }

    // The label of the picked radio button in a group, or ""
    function picked(name) {
        var r = document.querySelector('input[name="' + name + '"]:checked');
        return r ? r.parentNode.textContent.trim() : "";
    }

    function or(v) {
        return v || NONE;
    }

    // Entries of a Yes / No section (route-audit.js slots "ra-<code>-<k>-..."): those with anything in them
    function entries(code, read) {
        var out = [];
        // Entries print only under a Yes (they're hidden on the form otherwise)
        if (picked("ra-" + code + "-any") !== "Yes") return out;
        for (var k = 1; k <= 5; k++) {
            var p = "ra-" + code + "-" + k + "-";
            var slot = byId(p + "date");
            if (!slot) break;
            var box = slot.closest(".ra-aii-entry");
            var used = Array.prototype.some.call(box.querySelectorAll("input, textarea, select"), function (f) {
                return f.type === "radio" ? f.checked : !!f.value;
            });
            if (used) out.push(read(p));
        }
        return out;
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

        // A section's navy bar
        // A bar with room for what follows it, so it never ends a page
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
            ensure(80);
            font("bold", 8.5, NAVY);
            doc.text(title, M, y + 9);
            y += 14;
        }

        // Wrapped text, page-breaking as needed
        function para(str, size, style, c, indent) {
            var x = M + (indent || 0), w = CONTENT_W - (indent || 0);
            font(style || "normal", size || 8.5, c);
            var lines = doc.splitTextToSize(String(str), w);
            var lh = (size || 8.5) * 1.25;
            lines.forEach(function (line) {
                ensure(lh);
                doc.text(line, x, y + lh - 2);
                y += lh;
            });
        }

        // Label / value pairs, up to three across, like the information panel
        function pairs(list, perRow) {
            perRow = perRow || 3;
            var GAP = 16, ROW_H = 24;
            for (var i = 0; i < list.length; i += perRow) {
                var row = list.slice(i, i + perRow);
                var w = (CONTENT_W - GAP * (perRow - 1)) / perRow;
                // A long value (a sentence) gets a row of its own, wrapped
                ensure(ROW_H);
                row.forEach(function (f, j) {
                    var fx = M + j * (w + GAP);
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
        }

        // A label above a wrapped answer, for sentences
        function long(label, value) {
            ensure(24);
            font("normal", 6, GRAY);
            doc.text(label.toUpperCase(), M, y + 7);
            y += 9;
            para(value || NONE, 8.5, "normal", INK);
            y += 4;
        }

        // Boxed items with a colored left edge: title, gray meta, then lines
        function items(list, edge) {
            list.forEach(function (it) {
                font("normal", 8.5);
                var lines = [];
                (it.lines || []).forEach(function (l) { lines = lines.concat(doc.splitTextToSize(l, CONTENT_W - 18)); });
                var h = 14 + (it.meta ? 10 : 0) + lines.length * 10.5 + (it.after ? 10 : 0) + 4;
                ensure(h + 4);
                color("setDrawColor", RULE);
                doc.setLineWidth(0.6);
                doc.rect(M, y, CONTENT_W, h, "S");
                color("setFillColor", edge || ORANGE);
                doc.rect(M, y, 3, h, "F");
                var ty = y + 11;
                font("bold", 8.5, INK);
                doc.text(doc.splitTextToSize(it.title, CONTENT_W - 18)[0], M + 9, ty);
                if (it.meta) { ty += 10; font("normal", 7, GRAY); doc.text(it.meta, M + 9, ty); }
                font("normal", 8.5, INK);
                lines.forEach(function (l) { ty += 10.5; doc.text(l, M + 9, ty); });
                if (it.after) { ty += 10; font("normal", 7, GRAY); doc.text(it.after, M + 9, ty); }
                y += h + 5;
            });
        }

        // Counts side by side in outlined boxes
        function stats(list) {
            var GAP = 10, w = (CONTENT_W - GAP * (list.length - 1)) / list.length, h = 34;
            ensure(h + 6);
            list.forEach(function (s, i) {
                var x = M + i * (w + GAP);
                color("setDrawColor", RULE);
                doc.setLineWidth(0.6);
                doc.roundedRect(x, y, w, h, 3, 3, "S");
                font("bold", 15, NAVY);
                doc.text(String(s[0]), x + w / 2, y + 17, { align: "center" });
                font("normal", 7, INK);
                doc.text(s[1], x + w / 2, y + 28, { align: "center" });
            });
            y += h + 8;
        }

        function columns(list) {
            var h = 70, GAP = 14, w = (CONTENT_W - GAP * (list.length - 1)) / list.length;
            var max = Math.max.apply(null, list.map(function (c) { return c.value; }).concat([1]));
            ensure(h + 26);
            list.forEach(function (c, i) {
                var x = M + i * (w + GAP), bh = Math.max(1, h * c.value / max);
                color("setFillColor", SKY);
                doc.rect(x, y + 10 + h - bh, w, bh, "F");
                font("bold", 8, INK);
                doc.text(String(c.value), x + w / 2, y + 7 + h - bh, { align: "center" });
                font("normal", 7, INK);
                doc.text(c.name, x + w / 2, y + h + 20, { align: "center" });
            });
            color("setDrawColor", RULE);
            doc.line(M, y + 10 + h, M + CONTENT_W, y + 10 + h);
            y += h + 28;
        }

        function bars(list) {
            var max = Math.max.apply(null, list.map(function (b) { return b.value; }).concat([1]));
            var LABEL_W = 190, TRACK = CONTENT_W - LABEL_W - 30;
            list.forEach(function (b) {
                ensure(14);
                font("normal", 8, INK);
                doc.text(doc.splitTextToSize(b.name, LABEL_W - 6)[0], M, y + 8);
                color("setFillColor", SKY);
                doc.rect(M + LABEL_W, y + 1, Math.max(2, TRACK * b.value / max), 9, "F");
                font("bold", 8, INK);
                doc.text(String(b.value), M + LABEL_W + Math.max(2, TRACK * b.value / max) + 5, y + 8.5);
                y += 13;
            });
            y += 4;
        }

        function table(head, rows) {
            var FIRST = 230, w = (CONTENT_W - FIRST) / (head.length - 1);
            ensure(16 + rows.length * 15);
            font("bold", 7, NAVY);
            head.forEach(function (h, i) {
                if (i) doc.text(h, M + FIRST + (i - 1) * w + w / 2, y + 9, { align: "center" });
            });
            y += 13;
            rows.forEach(function (r) {
                font("normal", 8.5, INK);
                doc.text(r[0], M, y + 9);
                font("bold", 8.5, INK);
                r.slice(1).forEach(function (v, i) { doc.text(String(v), M + FIRST + i * w + w / 2, y + 9, { align: "center" }); });
                color("setDrawColor", RULE);
                doc.setLineWidth(0.5);
                doc.line(M, y + 13, M + CONTENT_W, y + 13);
                y += 15;
            });
            y += 6;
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
            ["Date", text("ra-date")], ["Route", text("ra-route")], ["Area", text("ra-area")],
            ["Type of Collection", text("ra-collection")], ["Driver", text("ra-driver")], ["Helper", text("ra-helper")],
            ["Route Manager", text("ra-manager")], ["Route Driven", picked("ra-driven")], ["Audit Timing", picked("ra-timing")],
            ["Route Audited", picked("ra-coverage")], ["Driver on Tablet", picked("ra-tablet")], ["Route Sequenced Properly", picked("ra-sequenced")]
        ];
        var panelTop = y;
        var partialWhy = picked("ra-coverage") === "Partial" ? text("ra-partial-why") : "";
        var panelH = 16 + Math.ceil(general.length / 3) * 24 + (partialWhy ? 30 : 0);
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("GENERAL INFORMATION", M + 10, y + 10);
        y += 14;
        var saveM = M;
        // The panel's fields sit inset like the observation forms'
        (function () {
            var GAP = 16, ROW_H = 24, w = (CONTENT_W - 20 - GAP * 2) / 3;
            for (var i = 0; i < general.length; i += 3) {
                general.slice(i, i + 3).forEach(function (f, j) {
                    var fx = saveM + 10 + j * (w + GAP);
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
            if (partialWhy) {
                font("normal", 6, GRAY);
                doc.text("IF PARTIAL, WHY", saveM + 10, y + 7);
                font("bold", 8.5, INK);
                doc.text(doc.splitTextToSize(partialWhy, CONTENT_W - 20)[0], saveM + 10, y + 17);
                y += 30;
            }
        })();
        y = panelTop + panelH + 4;

        /* ---- Recap of Service Issues ---- */
        bar("RECAP OF SERVICE ISSUES");
        var recap = window.RouteAudit && window.RouteAudit.recap();
        if (!recap) {
            para("No route entered.", 8.5, "italic", GRAY);
        } else {
            para("Route " + recap.route + ", counting back from " + fmtDate(recap.anchor) + ". From Service Requests and the RCA tracker.", 7.5, "normal", GRAY);
            y += 4;
            table(["", "Last 30 days", "Last 60 days", "Last 90 days"], recap.table.map(function (r) { return [r.label].concat(r.counts); }));
            sub("Missed collections, last 30 days");
            stats([[recap.missed.msw, "MSW missed"], [recap.missed.rcy, "RCY missed"]]);
            sub("Service issues (all)");
            columns(recap.windows);
            sub("Reasons for service issues, last 90 days");
            if (recap.reasons.length) bars(recap.reasons);
            else para("No service issues in the last 90 days.", 8.5, "italic", GRAY);
            if (recap.legacy) para("Requests saved with the older \"Trash / RCY\" wording count for both MSW and RCY.", 7, "italic", GRAY);
            sub("Open RCA investigations on this route: " + (recap.open.length ? "Yes" : "No"));
            items(recap.open);
            sub("Closed RCA investigations on this route" + (recap.closed.length ? "" : ": None"));
            items(recap.closed);
        }

        /* ---- Mapping Issues ---- */
        bar("MAPPING ISSUES");
        // What a question opens prints only when it's open (No to the map, Yes to new customers)
        var mapNo = picked("ra-map-accurate") === "No", newYes = picked("ra-new-customers") === "Yes";
        pairs([["Route Map Accurate", picked("ra-map-accurate")], ["New Customers Added", picked("ra-new-customers")],
            ["How Many", newYes ? text("ra-newcust-count") : ""]]);
        if (mapNo) long("What's wrong with the map", text("ra-map-wrong"));
        if (newYes) long("Impact on route", text("ra-newcust-impact"));

        /* ---- Scheduled Bulk Pickups ---- */
        bar("SCHEDULED BULK PICKUPS");
        var bulk = window.RouteAudit && window.RouteAudit.bulk();
        if (!bulk) {
            para("No route entered.", 8.5, "italic", GRAY);
        } else {
            stats([[bulk.upcoming.length, "Upcoming"], [bulk.done[0], "Done, last 30 days"], [bulk.done[1], "Done, last 60 days"], [bulk.done[2], "Done, last 90 days"]]);
            sub("Upcoming bulk pickups" + (bulk.upcoming.length ? "" : ": None"));
            items(bulk.upcoming, GREEN);
            sub("Bulk service failures, last 30 days: " + (bulk.failures.length ? "Yes (" + bulk.failures.length + ")" : "No"));
            items(bulk.failures);
        }

        /* ---- Accident / Incident / Injury ---- */
        bar("ACCIDENT / INCIDENT / INJURY");
        para("Looking back: " + text("ra-aii-period"), 7.5, "normal", GRAY);
        y += 2;
        [["acc", "Accidents"], ["inc", "Incidents"], ["inj", "Injuries"]].forEach(function (t) {
            var list = entries(t[0], function (p) {
                return { title: or(text(p + "date")) + " · " + (picked(p + "who") || "Who not recorded"),
                    lines: [text(p + "what") ? "What happened: " + text(p + "what") : "",
                        "Preventable: " + or(picked(p + "prev")),
                        text(p + "follow") ? "Follow-up: " + text(p + "follow") : ""].filter(Boolean) };
            });
            sub(t[1] + ": " + or(picked("ra-" + t[0] + "-any")));
            items(list, [178, 34, 34]);
        });

        /* ---- Breakdown Report ---- */
        bar("BREAKDOWN REPORT");
        var breakdowns = entries("brk", function (p) {
            var type = text(p + "type") === "Other" ? "Other: " + or(text(p + "type-other")) : or(text(p + "type"));
            return { title: or(text(p + "date")) + " · " + type, meta: text(p + "unit") ? "Truck / unit " + text(p + "unit") : "",
                lines: ["Resolution: " + or(text(p + "resolution"))] };
        });
        sub("Any breakdowns on this route: " + or(picked("ra-brk-any")));
        items(breakdowns, [178, 34, 34]);

        /* ---- Recognition ---- */
        bar("RECOGNITION");
        var thanks = entries("rec", function (p) {
            return { title: or(text(p + "date")) + " · " + or(text(p + "customer")), meta: picked(p + "crew") ? "Recognized: " + picked(p + "crew") : "",
                lines: text(p + "said") ? ["“" + text(p + "said") + "”"] : [] };
        });
        sub("Any customer recognition on this route: " + or(picked("ra-rec-any")));
        items(thanks, GREEN);

        /* ---- Future Service Concerns ---- */
        bar("FUTURE SERVICE CONCERNS");
        var concerns = Array.prototype.filter.call(document.querySelectorAll(".ra-concern input[type=checkbox]"), function (c) { return c.checked; })
            .map(function (c) {
                var note = byId(c.id + "-note");
                return { title: c.parentNode.textContent.trim(), lines: note && note.value.trim() ? [note.value.trim()] : [] };
            });
        if (concerns.length) items(concerns);
        else para("No concerns noted.", 8.5, "italic", GRAY);
        y += 2;
        pairs([["Overall Risk to Service", picked("ra-risk")], ["Due Date", text("ra-actions-due")]], 2);
        long("Recommended actions", text("ra-actions"));

        /* ---- OM / GM review line, signed by hand ---- */
        if (y + 24 > PAGE_H - 40) { doc.addPage(); y = M; }
        var lineY = Math.max(y + 18, BOTTOM - 10);
        if (lineY > PAGE_H - 40) lineY = y + 18;
        // The same lines as every form's signatures: a long one to sign, a short one for the date
        var omW = CONTENT_W - 150, dateX = M + omW + 24;
        font("bold", 6.5, NAVY);
        doc.text("OM / GM SIGNATURE", M, lineY + 9);
        doc.text("DATE", dateX, lineY + 9);
        color("setDrawColor", NAVY);
        doc.setLineWidth(0.8);
        doc.line(M, lineY, M + omW, lineY);
        doc.line(dateX, lineY, M + CONTENT_W, lineY);

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("ra-route") ? "Route " + text("ra-route") : "", text("ra-date")].filter(Boolean).join("  ·  ");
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

    window.RouteAuditPdf = {
        build: build,
        logo: (window.RouteIQBrand || {}).logo,
        // "Route Audit - M-1-2 - 2026-10-26.pdf"
        fileName: function () {
            return [TITLE, text("ra-route"), byId("ra-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        // Who or what the report is about, for the email
        subject: function () {
            return text("ra-route") ? "Route " + text("ra-route") : "";
        },
        // A route is needed for the figures; questions that open more (Partial, map not accurate,
        // new customers) need their answers
        check: function () {
            var route = byId("ra-route");
            if (!route.value.trim()) {
                alert("Enter the route first. The recap and bulk pickups are worked out for it.");
                route.focus();
                return false;
            }
            var form = byId("ra-form");
            return form.reportValidity ? form.reportValidity() : true;
        }
    };
})();
