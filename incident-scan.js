/* Incident Report: fill fields from a photo of a driver's license or an insurance card.

   License: every US (and Canadian) license carries a PDF417 barcode on the back holding the
   AAMVA record: name, license number, expiration, address. It's read with the browser's own
   BarcodeDetector (Android Chrome), else ZXing (vendor/zxing), and parsed exactly, so it's the
   reliable path; the front of a license isn't read.

   Insurance card: there's no standard barcode, so its text is read (Tesseract OCR, vendor/ocr)
   and picked apart by its labels (POLICY, NAIC, EFFECTIVE, EXPIRES, AGENT, CLAIMS...). That's a
   best guess, so nothing goes in until it's checked: a review shows each field found, editable,
   ticked to fill (unticked when the form already has something else there).

   Everything runs on the tablet; the photo is never sent anywhere or kept. The readers (about
   7 MB) download the first time a scan is used and are kept by the service worker. */
(function () {
    "use strict";

    var form = document.getElementById("ir-form");
    if (!form) return;

    var VENDOR = new URL("vendor/", location.href).href;
    var OCR_MAX_PX = 2000, BARCODE_SIZES = [1600, 1100, 2400];
    var BARCODE_TURNS = [0, 2.5, -2.5, 5, -5, 8, -8, 90, -90];
    // Vehicle makes, so a make run into its model ("HONDAACCORD") is split
    var MAKES = ["Acura", "Audi", "BMW", "Buick", "Cadillac", "Chevrolet", "Chevy", "Chrysler", "Dodge", "Fiat", "Ford",
        "Freightliner", "Genesis", "GMC", "Honda", "Hino", "Hyundai", "Infiniti", "International", "Isuzu", "Jaguar", "Jeep",
        "Kenworth", "Kia", "Land Rover", "Lexus", "Lincoln", "Mack", "Mazda", "Mercedes-Benz", "Mercedes", "Mini", "Mitsubishi",
        "Nissan", "Peterbilt", "Pontiac", "Porsche", "Ram", "Saturn", "Subaru", "Tesla", "Toyota", "Volkswagen", "VW", "Volvo",
        "Western Star"];

    /* ---------- Where each reading goes ----------
       "own" is the report's driver and Vehicle 1; "v2".."v4" an other vehicle's slot. */

    function targets(kind, who) {
        if (kind === "license") {
            if (who === "own") return { name: "emp-name", number: "ir-dl", expires: "ir-dl-exp" };
            var p = "ir-" + who + "-";
            return { name: p + "driver", number: p + "dl", expires: p + "dl-exp", address: p + "address" };
        }
        if (who === "own") {
            return {
                company: "ir-ins-company", policy: "ir-ins-policy", insured: "ir-ins-insured",
                effective: "ir-ins-effective", expires: "ir-ins-expires", naic: "ir-ins-naic",
                agent: "ir-ins-agent", agentPhone: "ir-ins-agent-phone", claimsPhone: "ir-ins-claims",
                vin: "ir-vin", year: "ir-year", make: "ir-make"
            };
        }
        var v = "ir-" + who + "-";
        return { company: v + "ins", policy: v + "policy", agent: v + "agent", yearMake: v + "yearmake", insured: v + "owner" };
    }

    var LABELS = {
        name: "Name", number: "License number", expires: "Expiration date", address: "Address",
        company: "Insurance company", policy: "Policy number", insured: "Named insured",
        effective: "Effective date", naic: "NAIC number", agent: "Agent / agency",
        agentPhone: "Agent phone", claimsPhone: "Claims phone", vin: "VIN", year: "Year",
        make: "Make / model", yearMake: "Year and make"
    };

    /* ---------- Reading a license's barcode (AAMVA) ---------- */

    // "MMDDCCYY" (US) or "CCYYMMDD" (Canada) to "YYYY-MM-DD"
    function aamvaDate(v) {
        var d = String(v || "").replace(/\D/g, "");
        if (d.length !== 8) return "";
        if (Number(d.slice(0, 4)) > 1231) return d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8);
        return d.slice(4, 8) + "-" + d.slice(0, 2) + "-" + d.slice(2, 4);
    }

    function titleCase(s) {
        return String(s || "").toLowerCase().replace(/(^|[\s\-'])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }).trim();
    }

    function parseAamva(raw) {
        if (!/ANSI|AAMVA|DAQ/.test(raw)) return null;
        var f = {};
        raw.split(/[\n\r\u001e]+/).forEach(function (line) {
            line = line.replace(/^.*?(?=D[A-Z]{2})/, "");
            // A subfile's first line carries its "DL" / "ID" designator before the first field
            var m = /^(?:DL|ID)?(D[A-Z]{2})(.*)$/.exec(line.trim());
            if (m && !(m[1] in f)) f[m[1]] = m[2].trim();
        });
        if (!f.DAQ) return null;
        var first = f.DAC || f.DCT || "", last = f.DCS || "", middle = f.DAD || "";
        if (!last && f.DAA) {
            // Older cards: "LAST,FIRST,MIDDLE" in one field
            var parts = f.DAA.split(/[,$]/);
            last = parts[0] || "";
            first = parts[1] || "";
            middle = parts[2] || "";
        }
        if (/^(NONE|UNAVL)$/i.test(middle)) middle = "";
        var out = {
            name: titleCase([first, middle, last].filter(Boolean).join(" ")),
            number: f.DAQ,
            expires: aamvaDate(f.DBA)
        };
        var zip = (f.DAK || "").replace(/^(\d{5})(\d{4})?.*$/, function (m, a, b) { return b && b !== "0000" ? a + "-" + b : a; });
        var street = [f.DAG, f.DAH].filter(Boolean).map(titleCase).join(" ");
        if (street) out.address = street + ", " + titleCase(f.DAI || "") + (f.DAJ ? ", " + f.DAJ : "") + (zip ? " " + zip : "");
        return out;
    }

    /* ---------- Reading an insurance card's text ---------- */

    var INSURERS = ["State Farm", "GEICO", "Progressive", "Allstate", "Nationwide", "Liberty Mutual", "Farmers",
        "USAA", "Travelers", "Erie", "American Family", "Auto-Owners", "Kemper", "Mercury", "Safeco", "The General",
        "Hartford", "Esurance", "Root", "Dairyland", "Westfield", "Encompass", "MetLife", "Plymouth Rock",
        "Great West Casualty", "Sentry", "Zurich", "Chubb", "Cincinnati", "Selective", "Penn National", "Donegal"];
    var PHONE = /\(?\b(\d{3})\)?[\s.\-]*(\d{3})[\s.\-]*(\d{4})\b/;
    var DATE = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g;

    function isoDate(m) {
        var y = Number(m[3]);
        if (y < 100) y += 2000;
        var mo = Number(m[1]), d = Number(m[2]);
        if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
        return y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    }

    function phoneText(m) {
        return m[1] + "-" + m[2] + "-" + m[3];
    }

    // What follows a label on its line, or the next line when the label stands alone
    function after(lines, re) {
        for (var i = 0; i < lines.length; i++) {
            var m = re.exec(lines[i]);
            if (!m) continue;
            var rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:#.\-]+/, "").trim();
            if (rest) return { text: rest, line: i };
            if (lines[i + 1]) return { text: lines[i + 1].trim(), line: i + 1 };
        }
        return null;
    }

    function parseInsurance(text) {
        var lines = text.split(/\n/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean);
        var all = lines.join("\n"), out = {};

        // Insurer: a known name, else a line that sounds like one
        INSURERS.some(function (name) {
            var re = new RegExp("\\b" + name.replace(/[-\s]/g, "[\\s\\-]?") + "\\b", "i");
            if (re.test(all)) { out.company = name; return true; }
            return false;
        });
        if (!out.company) {
            var co = lines.filter(function (l) { return /(insurance|casualty|mutual|indemnity|assurance|underwriters)\b/i.test(l) && !/card|identification|proof/i.test(l); })[0];
            if (co) out.company = co.replace(/[^A-Za-z0-9&.,'\s\-]/g, "").trim();
        }

        var pol = after(lines, /\bpolicy\s*(?:number|no\.?|#)?/i);
        if (pol) {
            // As printed ("123 4567-B12-38"), up to a wide gap or the next label on the line
            var tok = /[A-Z0-9][A-Z0-9\- ]{3,}[A-Z0-9]/i.exec(pol.text.split(/\s{2,}|\b(?:eff|exp|naic|insured|agent|vehicle|year)\b/i)[0]);
            if (tok) out.policy = tok[0].toUpperCase().trim();
        }

        var naic = /\bNAIC\s*(?:#|no\.?|number|code)?\s*:?\s*(\d{5})\b/i.exec(all);
        if (naic) out.naic = naic[1];

        // Dates: by their labels, else the first two dates on the card in order
        var eff = after(lines, /\beff(?:ective|\.)?\s*(?:date)?/i), exp = after(lines, /\bexp(?:ires|iration|\.)?\s*(?:date)?/i);
        function firstDate(s) { DATE.lastIndex = 0; var m = DATE.exec(s || ""); return m ? isoDate(m) : ""; }
        if (eff) out.effective = firstDate(eff.text);
        if (exp) out.expires = firstDate(exp.text);
        var dates = [], dm;
        DATE.lastIndex = 0;
        while ((dm = DATE.exec(all))) { var iso = isoDate(dm); if (iso) dates.push(iso); }
        // "Policy period 01/01/2026 - 07/01/2026" on one line
        if (!out.effective && dates[0]) out.effective = dates[0];
        if (!out.expires && dates[1] && dates[1] !== out.effective) out.expires = dates[1];
        if (out.effective && out.expires && out.expires < out.effective) { var t = out.effective; out.effective = out.expires; out.expires = t; }

        var insured = after(lines, /\b(?:named\s+)?insured(?:\s*name)?\b|\bpolicy\s*holder\b/i);
        if (insured && !/^\d/.test(insured.text)) out.insured = insured.text.replace(/[^A-Za-z&.,'\s\-]/g, "").trim();

        var agent = after(lines, /\b(?:agent|agency|producer)\b/i);
        if (agent) {
            out.agent = agent.text.replace(PHONE, "").replace(/[\s,:\-]+$/, "").trim();
            var ap = PHONE.exec(agent.text) || PHONE.exec(lines[agent.line + 1] || "");
            if (ap) out.agentPhone = phoneText(ap);
        }
        var claims = after(lines, /\bclaims?\b/i);
        if (claims) {
            var cp = PHONE.exec(claims.text) || PHONE.exec(lines[claims.line + 1] || "");
            if (cp) out.claimsPhone = phoneText(cp);
        }

        // A VIN is 17 letters and digits, never I, O or Q (so those are misread 1s and 0s), and the
        // reader sometimes splits it with a space: after its label the spaces are dropped
        function vinIn(s) {
            var m = /[A-Z0-9]{17}/.exec(String(s).toUpperCase().replace(/[OQ]/g, "0").replace(/I/g, "1"));
            return m ? m[0] : "";
        }
        var vinAt = after(lines, /\bVIN\b|vehicle\s+identification(?:\s+number)?|\bV\.I\.N\.?/i);
        out.vin = (vinAt && vinIn(vinAt.text.replace(/\s+/g, ""))) || vinIn(all.replace(/[^A-Za-z0-9\n ]/g, " ").split(/\s+/).join("\n").replace(/\n/g, " ")) || "";
        if (!out.vin) delete out.vin;
        // "2021 MACK" on a line that isn't a date (so 01/01/2026 isn't taken for a year)
        var noDates = lines.filter(function (l) { return !/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}/.test(l); }).join("\n");
        var ym = /\b((?:19|20)\d{2})[ \t]+([A-Z][A-Z0-9\- \t]{1,40})/i.exec(noDates);
        if (ym) {
            var words = ym[2].replace(/\s+/g, " ").trim();
            // The make by name when it's a known one (even run into the model), else the first word
            var known = MAKES.filter(function (mk) { return words.toUpperCase().replace(/\s/g, "").indexOf(mk.toUpperCase().replace(/[\s\-]/g, "")) === 0; })[0];
            var make = known || titleCase(words.split(" ")[0]);
            var model = known ? words.slice(known.replace(/[\s\-]/g, "").length).replace(/^[\s\-]+/, "") : words.split(" ").slice(1).join(" ");
            if (known && words.replace(/\s/g, "").length > known.replace(/[\s\-]/g, "").length && words.indexOf(" ") === -1) {
                model = words.slice(known.replace(/[\s\-]/g, "").length);
            }
            model = titleCase(model.split(/\s{2,}|\bvin\b/i)[0]);
            out.year = ym[1];
            // Vehicle 1's box is "Make / Model"; an other vehicle's is "Year and Make"
            out.make = [make, model].filter(Boolean).join(" ");
            out.yearMake = [out.year, make, model].filter(Boolean).join(" ");
        }
        if (out.agent && out.agentPhone) out.agentWithPhone = out.agent + ", " + out.agentPhone;
        return out;
    }

    /* ---------- The readers ---------- */

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement("script");
            s.src = src;
            s.onload = resolve;
            s.onerror = function () { reject(new Error("Couldn't load " + src.split("/").pop() + ". Check the signal; the first scan needs it.")); };
            document.head.appendChild(s);
        });
    }

    function photoCanvas(file, maxPx) {
        var load = window.createImageBitmap ? createImageBitmap(file, { imageOrientation: "from-image" }) :
            new Promise(function (resolve, reject) {
                var img = new Image();
                img.onload = function () { resolve(img); };
                img.onerror = reject;
                img.src = URL.createObjectURL(file);
            });
        return load.then(function (bmp) {
            var scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
            var c = document.createElement("canvas");
            c.width = Math.round(bmp.width * scale);
            c.height = Math.round(bmp.height * scale);
            c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
            return c;
        });
    }

    function readBarcode(file) {
        var native = "BarcodeDetector" in window ? BarcodeDetector.getSupportedFormats().then(function (f) { return f.indexOf("pdf417") !== -1; }).catch(function () { return false; }) : Promise.resolve(false);
        return native.then(function (ok) {
            if (!ok) return null;
            return createImageBitmap(file).then(function (bmp) {
                return new BarcodeDetector({ formats: ["pdf417"] }).detect(bmp);
            }).then(function (codes) { return codes.length ? codes[0].rawValue : null; }).catch(function () { return null; });
        }).then(function (raw) {
            if (raw) return raw;
            return (window.ZXing ? Promise.resolve() : loadScript(VENDOR + "zxing/zxing.min.js")).then(function () {
                var Z = window.ZXing;
                var hints = new Map();
                hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.PDF_417]);
                hints.set(Z.DecodeHintType.TRY_HARDER, true);
                // ZXing reads a level barcode; a photo is never quite level, so it's turned a few
                // degrees each way (and a quarter turn, for a photo taken upright), at a few sizes
                function decode(canvas, deg) {
                    var c = canvas;
                    if (deg) {
                        var quarter = Math.abs(deg) === 90;
                        c = document.createElement("canvas");
                        c.width = quarter ? canvas.height : canvas.width;
                        c.height = quarter ? canvas.width : canvas.height;
                        var g = c.getContext("2d");
                        g.fillStyle = "#FFFFFF";
                        g.fillRect(0, 0, c.width, c.height);
                        g.translate(c.width / 2, c.height / 2);
                        g.rotate(deg * Math.PI / 180);
                        g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
                    }
                    try {
                        var bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)));
                        return new Z.PDF417Reader().decode(bitmap, hints).getText();
                    } catch (e) { return null; }
                }
                return BARCODE_SIZES.reduce(function (chain, px, k) {
                    return chain.then(function (found) {
                        if (found) return found;
                        return photoCanvas(file, px).then(function (canvas) {
                            var turns = k ? [0, 3, -3] : BARCODE_TURNS;
                            for (var i = 0; i < turns.length; i++) {
                                var text = decode(canvas, turns[i]);
                                if (text) return text;
                            }
                            return null;
                        });
                    });
                }, Promise.resolve(null));
            });
        });
    }

    var ocrWorker = null;
    function ocr(file, progress) {
        var ready = window.Tesseract ? Promise.resolve() : loadScript(VENDOR + "ocr/tesseract.min.js");
        return ready.then(function () {
            if (!ocrWorker) {
                progress("Getting the card reader ready (the first time downloads about 7 MB)…");
                ocrWorker = Tesseract.createWorker("eng", 1, {
                    workerPath: VENDOR + "ocr/worker.min.js",
                    corePath: VENDOR + "ocr/tesseract-core-simd-lstm.wasm.js",
                    langPath: VENDOR + "ocr/lang",
                    workerBlobURL: false,
                    logger: function (m) {
                        if (m.status === "recognizing text") progress("Reading the card… " + Math.round(m.progress * 100) + "%");
                    }
                }).catch(function (err) { ocrWorker = null; throw err; });
            }
            return ocrWorker;
        }).then(function (worker) {
            progress("Reading the card…");
            return photoCanvas(file, OCR_MAX_PX).then(function (canvas) { return worker.recognize(canvas); });
        }).then(function (r) { return r.data.text || ""; });
    }

    /* ---------- The review ---------- */

    var dialog = document.createElement("dialog");
    dialog.className = "send-dialog ir-scan-dialog";
    dialog.innerHTML =
        '<form class="send-form" method="dialog">' +
            '<h2 class="ir-scan-title"></h2>' +
            '<p class="send-help ir-scan-status" aria-live="polite"></p>' +
            '<div class="ir-scan-rows"></div>' +
            '<div class="send-actions">' +
                '<button type="button" class="send-cancel ir-scan-cancel">Cancel</button>' +
                '<button type="button" class="send-submit ir-scan-fill" hidden>Fill In</button>' +
            '</div>' +
        '</form>';
    document.body.appendChild(dialog);
    var titleEl = dialog.querySelector(".ir-scan-title"), statusEl = dialog.querySelector(".ir-scan-status");
    var rowsEl = dialog.querySelector(".ir-scan-rows"), fillBtn = dialog.querySelector(".ir-scan-fill");
    var cancelBtn = dialog.querySelector(".ir-scan-cancel");
    var pending = null, busy = 0;

    cancelBtn.addEventListener("click", function () { busy++; dialog.close(); });

    function show(title, status) {
        titleEl.textContent = title;
        statusEl.textContent = status;
        rowsEl.textContent = "";
        fillBtn.hidden = true;
        cancelBtn.textContent = "Cancel";
        if (!dialog.open) dialog.showModal();
    }

    function review(found, map, who) {
        rowsEl.textContent = "";
        pending = [];
        Object.keys(map).forEach(function (key) {
            // An other vehicle's card has one "agent" box, so its phone goes in with the name
            var value = key === "agent" && who !== "own" ? (found.agentWithPhone || found.agent) : found[key];
            if (!value) return;
            var field = document.getElementById(map[key]);
            if (!field) return;
            var now = field.value.trim();
            var row = document.createElement("div");
            row.className = "send-field ir-scan-item";
            var id = "ir-scan-" + key;
            var tick = document.createElement("input");
            tick.type = "checkbox";
            // Something else already typed in stays unless it's ticked
            tick.checked = !now || now === value;
            var label = document.createElement("label");
            label.className = "ir-scan-label";
            label.appendChild(tick);
            label.appendChild(document.createTextNode(" " + LABELS[key]));
            var input = document.createElement("input");
            input.type = field.type === "date" || field.type === "tel" ? field.type : "text";
            // The same keypad as the form's box it fills (number pad for NAIC and year)
            if (field.inputMode) input.inputMode = field.inputMode;
            input.id = id;
            input.value = value;
            input.setAttribute("aria-label", LABELS[key]);
            row.appendChild(label);
            row.appendChild(input);
            if (now && now !== value) {
                var note = document.createElement("p");
                note.className = "ir-scan-now";
                note.textContent = "On the form now: " + now;
                row.appendChild(note);
            }
            rowsEl.appendChild(row);
            pending.push({ field: field, tick: tick, input: input });
        });
        fillBtn.hidden = !pending.length;
        cancelBtn.textContent = pending.length ? "Cancel" : "Close";
        return pending.length;
    }

    fillBtn.addEventListener("click", function () {
        (pending || []).forEach(function (p) {
            if (!p.tick.checked || !p.input.value.trim()) return;
            p.field.value = p.input.value.trim();
            p.field.dispatchEvent(new Event("input", { bubbles: true }));
            p.field.dispatchEvent(new Event("change", { bubbles: true }));
        });
        dialog.close();
    });

    /* ---------- The buttons ---------- */

    var picker = document.createElement("input");
    picker.type = "file";
    picker.accept = "image/*";
    picker.hidden = true;
    document.body.appendChild(picker);
    var currentKind = null, currentWho = null;

    form.addEventListener("click", function (e) {
        var btn = e.target.closest && e.target.closest("[data-scan]");
        if (!btn) return;
        currentKind = btn.getAttribute("data-scan");
        currentWho = btn.getAttribute("data-who") || "own";
        picker.value = "";
        picker.click();
    });

    picker.addEventListener("change", function () {
        var file = picker.files && picker.files[0];
        if (!file) return;
        var kind = currentKind, who = currentWho, run = ++busy;
        var title = kind === "license" ? "Driver's License" : "Insurance Card";
        show(title, kind === "license" ? "Looking for the barcode…" : "Reading the card…");
        var work = kind === "license" ? readBarcode(file).then(function (raw) { return raw ? parseAamva(raw) : null; })
            : ocr(file, function (msg) { if (run === busy) statusEl.textContent = msg; }).then(parseInsurance);
        work.then(function (found) {
            if (run !== busy) return;
            var n = found ? review(found, targets(kind, who), who) : 0;
            if (n) {
                statusEl.textContent = kind === "license" ? "Read from the barcode. Untick anything you don't want filled in."
                    : "Check each one against the card (the reader can misread). Untick anything you don't want filled in.";
            } else {
                statusEl.textContent = kind === "license"
                    ? "Couldn't find the barcode. Take the photo of the back of the license, flat and close, so the barcode fills most of the picture."
                    : "Couldn't read anything useful. Try again with the card flat, in good light, filling the picture, or type it in.";
                cancelBtn.textContent = "Close";
            }
        }).catch(function (err) {
            console.error(err);
            if (run !== busy) return;
            statusEl.textContent = (err && err.message) || "The reader didn't work on this device.";
            cancelBtn.textContent = "Close";
        });
    });

    window.addEventListener("pagehide", function () {
        if (ocrWorker) ocrWorker.then(function (w) { w.terminate(); }).catch(function () {});
        ocrWorker = null;
    });

    // For tests and the photo helpers
    window.IncidentScan = { parseAamva: parseAamva, parseInsurance: parseInsurance };
})();
