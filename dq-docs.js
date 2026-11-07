/* DQ Documents (dq-docs.html): a trainee's driver's license, front and back, and medical card,
   photographed for their driver qualification file and made a PDF in the house format: the
   details on page 1, the license front and back together on page 2, the medical card on page 3.

   Photos work like a scanner app: after the picture, Route IQ looks for the card against the
   background and puts the four corners on it (Find Card); they can be dragged onto the card's
   corners by hand. Use Photo flattens what's inside the corners into a straight rectangle and,
   with the Scan look, evens out the light and whitens the background (Color keeps it as taken,
   Black & White for a faint card). Turn turns the photo a quarter at a time. The photo as taken
   is kept with its corners, so Adjust can redo it.

   The license class, number, expiration and endorsements and the medical card's issue and
   expiration dates are what the roster keeps: typed here, they're saved to the trainee's roster
   card (and the roster's own form edits the same). Nothing else from the medical card is kept.
   The photos stay on the device for 30 days (dq-store.js); the PDF is downloaded or sent but
   not kept in Saved PDFs. generate-pdf.js runs the buttons; brand.js gives the company line and
   logo. */
(function () {
    "use strict";

    var NAVY = [4, 57, 96];
    var GREEN = [4, 102, 53];
    var INK = [26, 26, 26];
    var GRAY = [110, 118, 126];
    var RULE = [214, 222, 230];
    var TINT = [244, 247, 250];

    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var TITLE = "DQ Documents";
    var NONE = "—";
    var TRAINEES_KEY = "fleetMgrTrainees";
    var SOURCE_PX = 2400, RESULT_PX = 1600;
    var SLOTS = [
        { key: "front", title: "Driver's License: Front", pdf: "DRIVER'S LICENSE: FRONT" },
        { key: "back", title: "Driver's License: Back", pdf: "DRIVER'S LICENSE: BACK" },
        { key: "med", title: "Medical Card", pdf: "MEDICAL EXAMINER'S CERTIFICATE (MEDICAL CARD)" }
    ];
    var CLASSES = { A: "Class A CDL", B: "Class B CDL", C: "Class C CDL", "non-cdl": "Not a CDL" };

    function byId(id) {
        return document.getElementById(id);
    }

    function el(tag, cls, txt) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    var nameEl = byId("dq-name");
    function traineeName() {
        return nameEl.value.trim().replace(/\s+/g, " ");
    }

    /* ---------- The roster: trainees, and the details it keeps ---------- */

    function loadTrainees() {
        try {
            var list = JSON.parse(localStorage.getItem(TRAINEES_KEY) || "[]");
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function findTrainee(list, name) {
        var k = String(name || "").trim().toLowerCase();
        return k ? list.filter(function (t) { return t && t.name && t.name.trim().toLowerCase() === k; })[0] : null;
    }

    var listEl = byId("dq-trainees");
    loadTrainees().filter(function (t) { return t && t.name && t.status !== "released"; }).forEach(function (t) {
        var o = document.createElement("option");
        o.value = t.name;
        listEl.appendChild(o);
    });

    var D = {
        number: byId("dq-dl-number"), cls: byId("dq-dl-class"), expires: byId("dq-dl-expires"),
        medIssued: byId("dq-med-issued"), medExpires: byId("dq-med-expires")
    };
    var endorseBoxes = document.querySelectorAll('input[name="dq-endorse"]');

    function endorsements() {
        return Array.prototype.filter.call(endorseBoxes, function (b) { return b.checked; }).map(function (b) { return b.value; });
    }

    // Endorsements are a CDL's
    function syncClass() {
        byId("dq-endorse-field").hidden = !/^[ABC]$/.test(D.cls.value);
    }
    D.cls.addEventListener("change", syncClass);

    var filling = false;
    function fillFromRoster() {
        var t = findTrainee(loadTrainees(), traineeName());
        var note = byId("dq-roster-note");
        note.textContent = !traineeName() ? "" : t ? "License and medical card details are saved to " + t.name + "'s roster card."
            : "Not on the Trainee Roster: the details print on the PDF but aren't saved to a roster card.";
        if (!t) return;
        var dl = t.license || {}, med = t.medical || {};
        filling = true;
        D.number.value = dl.number || "";
        D.cls.value = dl.class || "";
        D.expires.value = dl.expires || "";
        Array.prototype.forEach.call(endorseBoxes, function (b) { b.checked = (dl.endorsements || []).indexOf(b.value) !== -1; });
        D.medIssued.value = med.issued || "";
        D.medExpires.value = med.expires || "";
        [D.expires, D.medIssued, D.medExpires].forEach(function (i) { i.dispatchEvent(new Event("change", { bubbles: true })); });
        filling = false;
        syncClass();
    }

    // Typed in here, saved to the roster card straight away
    var saveTimer = null;
    function saveToRoster() {
        if (filling) return;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
            var list = loadTrainees();
            var t = findTrainee(list, traineeName());
            if (!t) return;
            t.license = {
                number: D.number.value.trim().toUpperCase(),
                class: D.cls.value,
                expires: D.expires.value,
                endorsements: /^[ABC]$/.test(D.cls.value) ? endorsements() : []
            };
            t.medical = { issued: D.medIssued.value, expires: D.medExpires.value };
            t.updated = Date.now();
            try { localStorage.setItem(TRAINEES_KEY, JSON.stringify(list)); } catch (e) { /* storage full */ }
        }, 300);
    }
    [D.number, D.cls, D.expires, D.medIssued, D.medExpires].forEach(function (i) {
        i.addEventListener("input", saveToRoster);
        i.addEventListener("change", saveToRoster);
    });
    Array.prototype.forEach.call(endorseBoxes, function (b) { b.addEventListener("change", saveToRoster); });

    /* ---------- The photo slots ---------- */

    var slotsEl = byId("dq-slots");
    var shots = {};      // slot -> the stored record
    var previews = {};   // slot -> { dataUrl, w, h } of the finished picture, for the page and the PDF
    var slotEls = {};

    function readAsDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(r.result); };
            r.onerror = function () { reject(r.error); };
            r.readAsDataURL(blob);
        });
    }

    SLOTS.forEach(function (s) {
        var card = el("div", "dq-slot");
        card.appendChild(el("h3", "dq-slot-title", s.title));
        var frame = el("div", "dq-slot-frame");
        var img = el("img", "dq-slot-img");
        img.alt = s.title;
        img.hidden = true;
        var empty = el("p", "dq-slot-empty", "No photo yet");
        frame.appendChild(img);
        frame.appendChild(empty);
        card.appendChild(frame);

        var camera = el("input");
        camera.type = "file";
        camera.accept = "image/*";
        camera.setAttribute("capture", "environment");
        camera.hidden = true;
        var picker = el("input");
        picker.type = "file";
        picker.accept = "image/*";
        picker.hidden = true;
        [camera, picker].forEach(function (input) {
            input.addEventListener("change", function () {
                var file = input.files[0];
                input.value = "";
                if (file) newPhoto(s, file);
            });
            card.appendChild(input);
        });

        var row = el("div", "dq-slot-actions");
        function btn(label, cls, fn) {
            var b = el("button", cls, label);
            b.type = "button";
            b.addEventListener("click", fn);
            row.appendChild(b);
            return b;
        }
        var take = btn("Take Photo", "generate-pdf dq-take", function () { if (ready()) camera.click(); });
        var choose = btn("Choose File", "mt-btn", function () { if (ready()) picker.click(); });
        var adjust = btn("Adjust", "mt-btn", function () { if (shots[s.key]) editStored(s); });
        var remove = btn("Remove", "mt-btn", function () {
            DqStore.remove(traineeName(), s.key).then(loadShots);
        });
        card.appendChild(row);
        slotsEl.appendChild(card);
        slotEls[s.key] = { img: img, empty: empty, take: take, choose: choose, adjust: adjust, remove: remove };
    });

    function ready() {
        if (traineeName()) return true;
        alert("Enter the trainee first: the photos are kept with their name.");
        nameEl.focus();
        return false;
    }

    function showSlots() {
        var soonest = 0;
        SLOTS.forEach(function (s) {
            var e = slotEls[s.key], p = previews[s.key];
            e.img.hidden = !p;
            e.empty.hidden = !!p;
            if (p) e.img.src = p.dataUrl;
            else e.img.removeAttribute("src");
            e.take.textContent = p ? "Retake" : "Take Photo";
            e.adjust.hidden = e.remove.hidden = !p;
            if (shots[s.key]) {
                var exp = DqStore.expires(shots[s.key]);
                if (!soonest || exp < soonest) soonest = exp;
            }
        });
        byId("dq-keep-note").textContent = "Photos stay on this device for " + DqStore.KEEP_DAYS + " days after they're taken, then they're removed automatically." +
            (soonest ? " The first of these goes " + new Date(soonest).toLocaleDateString([], { month: "long", day: "numeric" }) + "." : "");
    }

    var loadToken = 0;
    function loadShots() {
        var token = ++loadToken, name = traineeName();
        if (!window.DqStore || !name) {
            shots = {};
            previews = {};
            showSlots();
            return Promise.resolve();
        }
        return DqStore.get(name).then(function (found) {
            return Promise.all(SLOTS.map(function (s) {
                var r = found[s.key];
                return r && r.result ? readAsDataUrl(r.result).then(function (url) { return [s.key, { dataUrl: url, w: r.w, h: r.h }]; }) : null;
            })).then(function (pairs) {
                if (token !== loadToken) return;
                shots = found;
                previews = {};
                pairs.forEach(function (p) { if (p) previews[p[0]] = p[1]; });
                showSlots();
            });
        }).catch(function (err) { console.error(err); });
    }

    nameEl.addEventListener("change", function () {
        fillFromRoster();
        loadShots();
    });

    /* ---------- Images ---------- */

    function loadImage(src) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error("That picture couldn't be opened.")); };
            img.src = src;
        });
    }

    // The photo as a canvas no bigger than SOURCE_PX on its long side (the camera's turn applied)
    function toCanvas(img, maxPx) {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var k = Math.min(1, maxPx / Math.max(w, h));
        var c = document.createElement("canvas");
        c.width = Math.round(w * k);
        c.height = Math.round(h * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        return c;
    }

    function rotated(canvas) {
        var c = document.createElement("canvas");
        c.width = canvas.height;
        c.height = canvas.width;
        var ctx = c.getContext("2d");
        ctx.translate(c.width, 0);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(canvas, 0, 0);
        return c;
    }

    function toBlob(canvas, quality) {
        return new Promise(function (resolve) { canvas.toBlob(resolve, "image/jpeg", quality); });
    }

    // The card against its background: the photo is shrunk; the background at each spot is
    // estimated from the photo's edges (so a table lit unevenly still reads as table); what
    // differs from it is the card's, keeping only the largest connected patch; and its
    // farthest-out points give the four corners
    function findCard(canvas) {
        var S = 240, k = S / Math.max(canvas.width, canvas.height);
        var w = Math.max(8, Math.round(canvas.width * k)), h = Math.max(8, Math.round(canvas.height * k));
        var c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        var ctx = c.getContext("2d");
        ctx.drawImage(canvas, 0, 0, w, h);
        var px = ctx.getImageData(0, 0, w, h).data;
        function at(x, y, ch) { return px[(y * w + x) * 4 + ch]; }
        // Each edge smoothed, as the background's color along it
        function edge(len, get) {
            var out = [];
            for (var i = 0; i < len; i++) {
                var sum = [0, 0, 0], n = 0;
                for (var d = -4; d <= 4; d++) {
                    var q = Math.max(0, Math.min(len - 1, i + d));
                    for (var ch = 0; ch < 3; ch++) sum[ch] += get(q, ch);
                    n++;
                }
                out.push([sum[0] / n, sum[1] / n, sum[2] / n]);
            }
            return out;
        }
        var top = edge(w, function (x, ch) { return (at(x, 0, ch) + at(x, 1, ch)) / 2; });
        var bottom = edge(w, function (x, ch) { return (at(x, h - 1, ch) + at(x, h - 2, ch)) / 2; });
        var left = edge(h, function (y, ch) { return (at(0, y, ch) + at(1, y, ch)) / 2; });
        var right = edge(h, function (y, ch) { return (at(w - 1, y, ch) + at(w - 2, y, ch)) / 2; });
        var mask = new Uint8Array(w * h), x, y;
        for (y = 0; y < h; y++) {
            var fy = y / (h - 1);
            for (x = 0; x < w; x++) {
                var fx = x / (w - 1), diff = 0;
                for (var ch = 0; ch < 3; ch++) {
                    var vert = top[x][ch] * (1 - fy) + bottom[x][ch] * fy;
                    var horiz = left[y][ch] * (1 - fx) + right[y][ch] * fx;
                    diff += Math.abs(at(x, y, ch) - (vert + horiz) / 2);
                }
                if (diff > 75) mask[y * w + x] = 1;
            }
        }
        // The largest connected patch
        var label = new Int32Array(w * h), best = 0, bestSize = 0, next = 1, stack = [];
        for (var p0 = 0; p0 < w * h; p0++) {
            if (!mask[p0] || label[p0]) continue;
            var size = 0;
            label[p0] = next;
            stack.push(p0);
            while (stack.length) {
                var p = stack.pop(), px0 = p % w, py0 = (p - px0) / w;
                size++;
                if (px0 > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = next; stack.push(p - 1); }
                if (px0 < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = next; stack.push(p + 1); }
                if (py0 > 0 && mask[p - w] && !label[p - w]) { label[p - w] = next; stack.push(p - w); }
                if (py0 < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = next; stack.push(p + w); }
            }
            if (size > bestSize) { bestSize = size; best = next; }
            next++;
        }
        // Too little or nearly all of it: no card found against a plain background
        if (!best || bestSize < w * h * 0.06 || bestSize > w * h * 0.95) return null;
        var tl = null, tr = null, br = null, bl = null;
        for (y = 0; y < h; y++) {
            for (x = 0; x < w; x++) {
                if (label[y * w + x] !== best) continue;
                if (!tl || x + y < tl.x + tl.y) tl = { x: x, y: y };
                if (!br || x + y > br.x + br.y) br = { x: x, y: y };
                if (!tr || x - y > tr.x - tr.y) tr = { x: x, y: y };
                if (!bl || y - x > bl.y - bl.x) bl = { x: x, y: y };
            }
        }
        return [tl, tr, br, bl].map(function (q) { return { x: (q.x + 0.5) / k, y: (q.y + 0.5) / k }; });
    }

    function wholePhoto(canvas) {
        var ix = canvas.width * 0.04, iy = canvas.height * 0.04;
        return [{ x: ix, y: iy }, { x: canvas.width - ix, y: iy }, { x: canvas.width - ix, y: canvas.height - iy }, { x: ix, y: canvas.height - iy }];
    }

    // The mapping from the flat rectangle to the four corners on the photo
    function homography(from, to) {
        var A = [], b = [];
        for (var i = 0; i < 4; i++) {
            var x = from[i].x, y = from[i].y, u = to[i].x, v = to[i].y;
            A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
            A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
        }
        for (var col = 0; col < 8; col++) {
            var piv = col;
            for (var r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
            var t = A[col]; A[col] = A[piv]; A[piv] = t;
            var tb = b[col]; b[col] = b[piv]; b[piv] = tb;
            for (r = 0; r < 8; r++) {
                if (r === col) continue;
                var f = A[r][col] / A[col][col];
                for (var c2 = col; c2 < 8; c2++) A[r][c2] -= f * A[col][c2];
                b[r] -= f * b[col];
            }
        }
        return b.map(function (v, k2) { return v / A[k2][k2]; });
    }

    function dist(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }

    // What's inside the corners, flattened into a straight rectangle, with the look applied
    function flatten(source, corners, look) {
        var W = Math.max(dist(corners[0], corners[1]), dist(corners[3], corners[2]));
        var H = Math.max(dist(corners[0], corners[3]), dist(corners[1], corners[2]));
        var k = Math.min(1, RESULT_PX / Math.max(W, H));
        W = Math.max(10, Math.round(W * k));
        H = Math.max(10, Math.round(H * k));
        var h = homography([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }], corners);
        var sw = source.width, sh = source.height;
        var src = source.getContext("2d").getImageData(0, 0, sw, sh).data;
        var out = document.createElement("canvas");
        out.width = W;
        out.height = H;
        var octx = out.getContext("2d");
        var img = octx.createImageData(W, H), dst = img.data;
        for (var y = 0; y < H; y++) {
            for (var x = 0; x < W; x++) {
                var X = x + 0.5, Y = y + 0.5;
                var den = h[6] * X + h[7] * Y + 1;
                var sx = (h[0] * X + h[1] * Y + h[2]) / den - 0.5;
                var sy = (h[3] * X + h[4] * Y + h[5]) / den - 0.5;
                var x0 = Math.max(0, Math.min(sw - 2, Math.floor(sx))), y0 = Math.max(0, Math.min(sh - 2, Math.floor(sy)));
                var fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0));
                var i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
                var o = (y * W + x) * 4;
                for (var ch = 0; ch < 3; ch++) {
                    dst[o + ch] = (src[i00 + ch] * (1 - fx) + src[i10 + ch] * fx) * (1 - fy) + (src[i01 + ch] * (1 - fx) + src[i11 + ch] * fx) * fy;
                }
                dst[o + 3] = 255;
            }
        }
        applyLook(dst, look);
        octx.putImageData(img, 0, 0);
        return out;
    }

    // Scan: the light evened out (the darkest 1% to black, the brightest 2% to white) and the
    // paper whitened; Black & White the same in gray with more contrast; Color as taken
    function applyLook(d, look) {
        if (look === "color") return;
        var hist = new Uint32Array(256), n = d.length / 4;
        for (var i = 0; i < d.length; i += 4) hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++;
        function pct(p) {
            var want = n * p, sum = 0;
            for (var v = 0; v < 256; v++) { sum += hist[v]; if (sum >= want) return v; }
            return 255;
        }
        var lo = pct(0.01), hi = pct(0.98);
        if (hi - lo < 30) { lo = 0; hi = 255; }
        var scale = 255 / (hi - lo);
        for (i = 0; i < d.length; i += 4) {
            if (look === "bw") {
                var g = ((d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) - lo) * scale;
                g = (g - 128) * 1.35 + 128;
                g = g < 0 ? 0 : g > 255 ? 255 : g;
                d[i] = d[i + 1] = d[i + 2] = g;
            } else {
                for (var ch = 0; ch < 3; ch++) {
                    var v = (d[i + ch] - lo) * scale;
                    // The near-white paper goes white
                    if (v > 215) v = v + (v - 215) * 1.5;
                    d[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
                }
            }
        }
    }

    /* ---------- The corner editor ---------- */

    var editor = byId("dq-editor");
    var stage = byId("dq-stage"), inner = byId("dq-stage-inner"), view = byId("dq-canvas");
    var outline = byId("dq-outline"), handles = editor.querySelectorAll(".dq-handle");
    var edit = null; // { slot, source (canvas), corners, scale }

    function look() {
        var r = editor.querySelector('input[name="dq-look"]:checked');
        return r ? r.value : "scan";
    }

    function layout() {
        if (!edit) return;
        var src = edit.source;
        var avail = { w: stage.clientWidth - 32, h: stage.clientHeight - 32 };
        var k = Math.min(avail.w / src.width, avail.h / src.height);
        edit.scale = k;
        var w = Math.round(src.width * k), h = Math.round(src.height * k);
        inner.style.width = w + "px";
        inner.style.height = h + "px";
        var dpr = window.devicePixelRatio || 1;
        view.width = Math.round(w * dpr);
        view.height = Math.round(h * dpr);
        view.style.width = w + "px";
        view.style.height = h + "px";
        view.getContext("2d").drawImage(src, 0, 0, view.width, view.height);
        outline.setAttribute("width", w);
        outline.setAttribute("height", h);
        drawCorners();
    }

    function drawCorners() {
        var k = edit.scale;
        Array.prototype.forEach.call(handles, function (hEl, i) {
            hEl.style.left = edit.corners[i].x * k + "px";
            hEl.style.top = edit.corners[i].y * k + "px";
        });
        outline.querySelector("polygon").setAttribute("points", edit.corners.map(function (c) { return (c.x * k) + "," + (c.y * k); }).join(" "));
    }

    Array.prototype.forEach.call(handles, function (hEl) {
        var i = +hEl.getAttribute("data-corner");
        hEl.addEventListener("pointerdown", function (e) {
            e.preventDefault();
            hEl.setPointerCapture(e.pointerId);
            hEl.classList.add("is-dragging");
        });
        hEl.addEventListener("pointermove", function (e) {
            if (!hEl.hasPointerCapture(e.pointerId) || !edit) return;
            var r = inner.getBoundingClientRect();
            edit.corners[i] = {
                x: Math.max(0, Math.min(edit.source.width, (e.clientX - r.left) / edit.scale)),
                y: Math.max(0, Math.min(edit.source.height, (e.clientY - r.top) / edit.scale))
            };
            drawCorners();
        });
        function end(e) {
            if (hEl.hasPointerCapture(e.pointerId)) hEl.releasePointerCapture(e.pointerId);
            hEl.classList.remove("is-dragging");
        }
        hEl.addEventListener("pointerup", end);
        hEl.addEventListener("pointercancel", end);
    });

    function openEditor(slot, source, corners, lookValue) {
        edit = { slot: slot, source: source, corners: corners };
        byId("dq-editor-title").textContent = slot.title;
        Array.prototype.forEach.call(editor.querySelectorAll('input[name="dq-look"]'), function (r) { r.checked = r.value === (lookValue || "scan"); });
        editor.showModal();
        requestAnimationFrame(layout);
    }

    window.addEventListener("resize", function () { if (editor.open) layout(); });

    byId("dq-rotate").addEventListener("click", function () {
        if (!edit) return;
        edit.source = rotated(edit.source);
        edit.corners = findCard(edit.source) || wholePhoto(edit.source);
        layout();
    });
    byId("dq-find").addEventListener("click", function () {
        if (!edit) return;
        var found = findCard(edit.source);
        if (!found) alert("The card couldn't be found against the background. Drag the corners onto it, or retake the photo on a plain, darker surface.");
        edit.corners = found || edit.corners;
        drawCorners();
    });
    byId("dq-whole").addEventListener("click", function () {
        if (!edit) return;
        edit.corners = wholePhoto(edit.source);
        drawCorners();
    });
    byId("dq-editor-cancel").addEventListener("click", function () {
        editor.close();
        edit = null;
    });

    byId("dq-editor-use").addEventListener("click", function () {
        if (!edit) return;
        var e = edit, useBtn = byId("dq-editor-use");
        useBtn.disabled = true;
        useBtn.textContent = "Working…";
        setTimeout(function () {
            var result = flatten(e.source, e.corners, look());
            Promise.all([toBlob(result, 0.88), toBlob(e.source, 0.9)]).then(function (blobs) {
                return DqStore.put({
                    trainee: traineeName(), slot: e.slot.key, result: blobs[0], w: result.width, h: result.height,
                    source: blobs[1], corners: e.corners, look: look(), captured: Date.now()
                });
            }).then(function () {
                editor.close();
                edit = null;
                return loadShots();
            }).catch(function (err) {
                console.error(err);
                alert("The photo couldn't be saved on this device.");
            }).then(function () {
                useBtn.disabled = false;
                useBtn.textContent = "Use Photo";
            });
        }, 30);
    });

    function newPhoto(slot, file) {
        var url = URL.createObjectURL(file);
        loadImage(url).then(function (img) {
            URL.revokeObjectURL(url);
            var source = toCanvas(img, SOURCE_PX);
            openEditor(slot, source, findCard(source) || wholePhoto(source), "scan");
        }).catch(function (err) {
            URL.revokeObjectURL(url);
            alert(err.message);
        });
    }

    // Adjust: the photo as taken, with the corners and look it had
    function editStored(slot) {
        var r = shots[slot.key];
        if (!r || !r.source) return;
        var url = URL.createObjectURL(r.source);
        loadImage(url).then(function (img) {
            URL.revokeObjectURL(url);
            openEditor(slot, toCanvas(img, SOURCE_PX), r.corners, r.look);
        }).catch(function (err) {
            URL.revokeObjectURL(url);
            alert(err.message);
        });
    }

    // A new form is dated today (a draft put back keeps its own date)
    var d = new Date();
    if (!byId("dq-date").value) byId("dq-date").value = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    syncClass();
    showSlots();
    // Opened from the roster, or a draft put back: the name is filled in before this runs or just after
    if (traineeName()) { fillFromRoster(); loadShots(); }

    /* ---------- Reading the form ---------- */

    function fmtDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : (v || "");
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

        function header() {
            y = M;
            if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
            var titleX = logo ? M + 42 : M;
            font("bold", 14, NAVY);
            doc.text("Driver Qualification Documents", titleX, y + 16);
            if (brand.company) {
                font("normal", 7, GRAY);
                doc.text(brand.company, titleX, y + 27);
            }
            font("bold", 9, INK);
            doc.text(traineeName(), PAGE_W - M, y + 16, { align: "right" });
            y += 38;
            color("setFillColor", GREEN);
            doc.rect(M, y, CONTENT_W, 2, "F");
            y += 8;
        }

        function bar(title) {
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 13, "F");
            font("bold", 8, [255, 255, 255]);
            doc.text(title, M + 7, y + 9.5);
            y += 13;
        }

        /* ---- Page 1's tinted panel: the trainee and what the roster keeps ---- */
        function panel() {
            var cdl = /^[ABC]$/.test(D.cls.value);
            var ROWS = [
                [["Trainee", traineeName(), 2], ["Date", fmtDate(byId("dq-date").value)], ["License Class", CLASSES[D.cls.value] || ""]],
                [["License Number", D.number.value.trim().toUpperCase(), 2], ["License Expires", fmtDate(D.expires.value)], ["Endorsements", cdl ? endorsements().join(", ") || "None" : "N/A"]],
                [["Medical Card Issued", fmtDate(D.medIssued.value), 2], ["Medical Card Expires", fmtDate(D.medExpires.value), 2]]
            ];
            var GAP = 14, unit = (CONTENT_W - 20 - GAP * 3) / 4, ROW_H = 22;
            var panelH = 14 + ROWS.length * ROW_H;
            color("setFillColor", TINT);
            doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
            font("bold", 6.5, NAVY);
            doc.text("TRAINEE, LICENSE AND MEDICAL CARD", M + 10, y + 10);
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
            y += panelH + 10;
        }

        // A document's picture, as large as its room allows, framed
        function picture(p, maxH) {
            var k = Math.min(CONTENT_W / p.w, maxH / p.h);
            var w = p.w * k, h = p.h * k, x = M + (CONTENT_W - w) / 2;
            doc.addImage(p.dataUrl, "JPEG", x, y + 4, w, h, undefined, "FAST");
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            doc.rect(x, y + 4, w, h, "S");
            y += h + 8;
        }

        /* ---- Page 1: the details; page 2: the license, front and back; page 3: the medical card ---- */
        header();
        panel();
        var pages = [["front", "back"], ["med"]].map(function (keys) {
            return SLOTS.filter(function (s) { return keys.indexOf(s.key) !== -1 && previews[s.key]; });
        }).filter(function (list) { return list.length; });
        if (!pages.length) {
            font("italic", 9, GRAY);
            doc.text("No document photos were taken.", M, y + 10);
        }
        pages.forEach(function (list) {
            doc.addPage();
            header();
            // Each picture gets an equal share of the page under the header
            var room = (BOTTOM - y) / list.length - 13 - 12;
            list.forEach(function (s) {
                bar(s.pdf);
                picture(previews[s.key], room);
                y += 4;
            });
        });

        /* ---- Footer on every page ---- */
        var pageTotal = doc.getNumberOfPages();
        var footer = [TITLE, traineeName(), fmtDate(byId("dq-date").value)].filter(Boolean).join("  ·  ");
        for (var pg = 1; pg <= pageTotal; pg++) {
            doc.setPage(pg);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(M, PAGE_H - 28, PAGE_W - M, PAGE_H - 28);
            font("normal", 6.5, GRAY);
            doc.text(footer, M, PAGE_H - 17);
            doc.text("Page " + pg + " of " + pageTotal, PAGE_W - M, PAGE_H - 17, { align: "right" });
        }
        return doc;
    }

    /* ---------- What generate-pdf.js asks for ---------- */

    window.DqDocsPdf = {
        build: build,
        logo: (window.RouteIQBrand || {}).logo,
        // Personal documents: downloaded or sent, never kept in Saved PDFs
        noStore: true,
        // "DQ Documents - Jane Doe - 2026-11-07.pdf"
        fileName: function () {
            return [TITLE, traineeName(), byId("dq-date").value].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
        },
        subject: function () {
            return traineeName();
        },
        check: function () {
            var form = byId("dq-form");
            if (form.reportValidity && !form.reportValidity()) return false;
            var missing = SLOTS.filter(function (s) { return !previews[s.key]; }).map(function (s) { return s.title; });
            if (missing.length) return confirm("No photo yet for: " + missing.join(", ") + ". Make the PDF anyway?");
            return true;
        }
    };
})();
