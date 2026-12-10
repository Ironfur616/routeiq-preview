/* Employee Infraction's PDF (employee-writeup.html), in the same house format as the other reports:
   logo and title header with the green rule, a tinted information panel, navy section bars and
   the footer with page numbers. It follows the paper infraction / write-up: the warning type
   as three boxes with the chosen one checked, the route manager's drawn signature, and a blank
   line for the employee to sign and date by hand. generate-pdf.js runs the Generate PDF button
   and Saved PDFs; the company line and logo come from brand.js. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "Employee Infraction"; // "Employee Write-Up" until 2026-12-10
    var NONE = "—";
    var TYPES = [["verbal", "Verbal (documented)"], ["written", "Written"], ["final", "Final"]];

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
        if (el.type === "date") return fmtDate(el.value.trim());
        return el.value.trim();
    }

    function warningType() {
        var r = document.querySelector('input[name="wu-type"]:checked');
        return r ? r.value : "";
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

        // Wrapped text, page-breaking as needed
        function para(str, size, style, c) {
            font(style || "normal", size || 9, c);
            var lh = (size || 9) * 1.3;
            doc.splitTextToSize(String(str), CONTENT_W).forEach(function (line) {
                ensure(lh);
                doc.text(line, M, y + lh - 2);
                y += lh;
            });
        }

        // Ruled lines to write on by hand, as on the paper form
        function writeLines(n) {
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            for (var i = 0; i < n; i++) {
                ensure(22);
                y += 22;
                doc.line(M, y, M + CONTENT_W, y);
            }
            y += 6;
        }

        // A section: its bar, then what was written (or lines to write on)
        function section(title, value, blankLines) {
            bar(title);
            if (value) para(value);
            else if (blankLines) writeLines(blankLines);
            else para(NONE, 9, "normal", GRAY);
            y += 4;
        }

        /* ---- Header ---- */
        var brand = window.RouteIQBrand || {};
        if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
        var titleX = logo ? M + 42 : M;
        font("bold", 14, NAVY);
        doc.text("Employee Infraction", titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- The tinted panel: who, when, what, and the warning type ---- */
        var panelTop = y, panelH = 102;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("EMPLOYEE INFORMATION", M + 10, y + 10);
        y += 14;
        var GAP = 16, w = (CONTENT_W - 20 - GAP * 2) / 3;
        function cell(label, value, x, width) {
            font("normal", 6, GRAY);
            doc.text(label.toUpperCase(), x, y + 7);
            font("bold", 9, INK);
            doc.text(doc.splitTextToSize(value || NONE, width)[0], x, y + 17);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(x, y + 20, x + width, y + 20);
        }
        cell("Employee", text("emp-name"), M + 10, w);
        cell("Date", text("wu-date"), M + 10 + w + GAP, w);
        cell("Route", text("wu-route"), M + 10 + (w + GAP) * 2, w);
        y += 24;
        cell("Infraction", text("wu-infraction"), M + 10, CONTENT_W - 20);
        y += 26;
        font("normal", 6, GRAY);
        doc.text("WARNING TYPE", M + 10, y + 7);
        var chosen = warningType(), bx = M + 10;
        TYPES.forEach(function (t) {
            var on = t[0] === chosen;
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(bx, y + 11, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(bx + 2, y + 15.5, bx + 4, y + 18);
                doc.line(bx + 4, y + 18, bx + 7.5, y + 12.5);
            }
            font(on ? "bold" : "normal", 9, on ? INK : GRAY);
            doc.text(t[1], bx + 14, y + 18.5);
            bx += 14 + doc.getTextWidth(t[1]) + 22;
        });
        y = panelTop + panelH + 4;

        /* ---- What happened and what's next ---- */
        section("DESCRIPTION OF INFRACTION", text("wu-description"));
        section("COURSE OF ACTION / EXPECTATIONS", text("wu-action"));
        section("EMPLOYEE COMMENTS", text("wu-comments"), 3);

        /* ---- Signatures: the route manager's drawn, the employee's a line to sign by hand ---- */
        ensure(170);
        bar("SIGNATURES");
        var sigW = CONTENT_W - 150, dateX = M + sigW + 24, dateW = CONTENT_W - sigW - 24;

        // The route manager: the drawn signature over the line, printed name and date
        var boxH = 44, data = signature("wu-sig-manager");
        y += 4;
        if (data) {
            var pr = doc.getImageProperties(data);
            var scale = Math.min((sigW - 10) / pr.width, (boxH - 4) / pr.height);
            doc.addImage(data, "PNG", M + 4, y + boxH - 4 - pr.height * scale, pr.width * scale, pr.height * scale, undefined, "FAST");
        }
        function signLine(label, name, date) {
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
            y += boxH + 16;
        }
        signLine("Route Manager Signature", text("wu-manager"), text("wu-sig-date"));
        y += 8;
        // Left blank: the employee signs the printed copy
        signLine("Employee Signature", text("emp-name"), "");
        para("Employee signature acknowledges receipt, not necessarily agreement.", 7.5, "italic", GRAY);

        /* ---- Footer on every page ---- */
        var pages = doc.getNumberOfPages();
        var footer = [TITLE, text("emp-name"), text("wu-date")].filter(Boolean).join("  ·  ");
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

    window.EmployeeWriteupPdf = {
        build: build,
        logo: (window.RouteIQBrand || {}).logo,
        // "Employee Infraction - Jane Doe - 2026-11-01.pdf"
        fileName: function () {
            return [TITLE, text("emp-name"), byId("wu-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        subject: function () {
            return text("emp-name");
        },
        // Employee, date, infraction and warning type are needed; an unsigned write-up asks first,
        // unless its signature is left blank to be signed by hand
        check: function () {
            var form = byId("wu-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var blank = window.RouteIQSignature && window.RouteIQSignature.leftBlank();
            if (!signature("wu-sig-manager") && !blank) {
                return confirm("The route manager hasn't signed this infraction yet. Make the PDF anyway?");
            }
            return true;
        }
    };

    // A new write-up is dated today (a draft put back keeps its own dates)
    var d = new Date();
    var today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ["wu-date", "wu-sig-date"].forEach(function (id) {
        var el = byId(id);
        if (el && !el.value) el.value = today;
    });
})();
