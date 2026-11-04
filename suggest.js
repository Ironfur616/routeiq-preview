/* Suggestions under a text box, from the <datalist> it names.
   Browsers show a datalist differently (an iPad only puts it in the bar above the keyboard,
   and not at all with Predictive off), so every input with list="..." gets this dropdown
   instead. The pages keep filling their datalists as before; this reads them as you type.
   Inputs added later (or given a list later) are picked up too. */
(function () {
    "use strict";

    var MAX = 8;
    var SHOW_ALL_UP_TO = 30;   // an empty box lists everything only when the list is short

    var box = null, owner = null, items = [], active = -1;

    function listFor(input) {
        var id = input.getAttribute("data-suggest");
        var dl = id && document.getElementById(id);
        if (!dl) return [];
        var seen = {}, out = [];
        Array.prototype.forEach.call(dl.querySelectorAll("option"), function (o) {
            var v = (o.value || o.textContent || "").trim();
            var k = v.toLowerCase();
            if (v && !seen[k]) { seen[k] = true; out.push(v); }
        });
        return out;
    }

    // Starts-with first, then every typed word anywhere; the exact text itself isn't offered
    function matches(input) {
        var all = listFor(input);
        var q = input.value.trim().toLowerCase();
        if (!q) return all.length <= SHOW_ALL_UP_TO ? all.slice(0, MAX) : [];
        var words = q.split(/\s+/);
        var starts = [], within = [];
        all.forEach(function (v) {
            var k = v.toLowerCase();
            if (k === q) return;
            if (k.indexOf(q) === 0) starts.push(v);
            else if (words.every(function (w) { return k.indexOf(w) !== -1; })) within.push(v);
        });
        return starts.concat(within).slice(0, MAX);
    }

    function hide() {
        if (box && box.parentNode) box.parentNode.removeChild(box);
        if (owner) owner.setAttribute("aria-expanded", "false");
        owner = null;
        items = [];
        active = -1;
    }

    function pick(value) {
        var input = owner;
        hide();
        if (!input) return;
        input.value = value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function mark(i) {
        active = i;
        Array.prototype.forEach.call(box.children, function (li, n) {
            li.classList.toggle("is-active", n === i);
            li.setAttribute("aria-selected", String(n === i));
        });
        if (owner) {
            if (i >= 0) owner.setAttribute("aria-activedescendant", box.children[i].id);
            else owner.removeAttribute("aria-activedescendant");
        }
    }

    function show(input) {
        var list = matches(input);
        if (!list.length) { if (owner === input) hide(); return; }
        if (!box) {
            box = document.createElement("ul");
            box.className = "suggest-list";
            box.id = "suggest-list";
            box.setAttribute("role", "listbox");
            // Keeps the keyboard up and the focus in the box while a suggestion is tapped
            box.addEventListener("pointerdown", function (e) { e.preventDefault(); });
            box.addEventListener("mousedown", function (e) { e.preventDefault(); });
            box.addEventListener("click", function (e) {
                var li = e.target.closest("li");
                if (li) pick(li.getAttribute("data-value"));
            });
        }
        owner = input;
        items = list;
        box.textContent = "";
        list.forEach(function (v, n) {
            var li = document.createElement("li");
            li.id = "suggest-item-" + n;
            li.setAttribute("role", "option");
            li.setAttribute("data-value", v);
            li.textContent = v;
            box.appendChild(li);
        });
        active = -1;
        // Placed in the input's own container so it shows inside dialogs and scrolls with the form
        var parent = input.parentNode;
        if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
        if (box.parentNode !== parent) parent.appendChild(box);
        box.style.left = input.offsetLeft + "px";
        box.style.top = (input.offsetTop + input.offsetHeight) + "px";
        box.style.width = input.offsetWidth + "px";
        input.setAttribute("aria-expanded", "true");
        input.setAttribute("aria-controls", box.id);
    }

    function onKey(e) {
        var input = e.target;
        if (owner !== input || !items.length) {
            if (e.key === "ArrowDown" && input.getAttribute("data-suggest")) { show(input); e.preventDefault(); }
            return;
        }
        if (e.key === "ArrowDown") { mark((active + 1) % items.length); e.preventDefault(); }
        else if (e.key === "ArrowUp") { mark(active <= 0 ? items.length - 1 : active - 1); e.preventDefault(); }
        else if (e.key === "Enter" && active >= 0) { pick(items[active]); e.preventDefault(); }
        else if (e.key === "Escape") { hide(); e.preventDefault(); e.stopPropagation(); }
    }

    function upgrade(input) {
        var id = input.getAttribute("list");
        if (!id) return;
        // Taking the list off stops the browser's own suggestions showing as well
        input.setAttribute("data-suggest", id);
        input.removeAttribute("list");
        input.setAttribute("autocomplete", "off");
        input.setAttribute("role", "combobox");
        input.setAttribute("aria-autocomplete", "list");
        input.setAttribute("aria-expanded", "false");
        if (input.dataset.suggestReady) return;
        input.dataset.suggestReady = "1";
        input.addEventListener("input", function () { show(input); });
        input.addEventListener("focus", function () { show(input); });
        input.addEventListener("keydown", onKey);
        input.addEventListener("blur", function () { setTimeout(function () { if (owner === input) hide(); }, 150); });
    }

    function scan(root) {
        if (root.matches && root.matches("input[list]")) upgrade(root);
        if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll("input[list]"), upgrade);
    }

    function start() {
        scan(document);
        new MutationObserver(function (records) {
            records.forEach(function (r) {
                if (r.type === "attributes") { if (r.target.getAttribute("list")) upgrade(r.target); }
                else Array.prototype.forEach.call(r.addedNodes, function (n) { if (n.nodeType === 1) scan(n); });
            });
        }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["list"] });
        // A tap anywhere else closes it; so does the box's form going away
        document.addEventListener("pointerdown", function (e) {
            if (owner && e.target !== owner && !(box && box.contains(e.target))) hide();
        });
        window.addEventListener("resize", function () { if (owner) show(owner); });
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();
