/* Light / dark mode. Loaded (not deferred) at the top of every page's <head>, so the page is
   painted in the right colors from the start instead of flashing light first.

   The choice is kept in localStorage ("fleetMgrTheme"):
     "auto"  (default)  dark from 7 PM to 8 AM, light the rest of the day
     "light" / "dark"   always that, whatever the time
   It sets data-theme="light" | "dark" on <html>; styles.css swaps its color roles on that.
   Every open tab is its own page, so each one follows along: a change made in Settings reaches
   the others through the storage event, and "auto" re-checks the clock once a minute. */
(function () {
    "use strict";

    var KEY = "fleetMgrTheme";
    var DARK_FROM = 19; // 7 PM
    var DARK_UNTIL = 8; // 8 AM

    function preference() {
        try {
            var v = localStorage.getItem(KEY);
            return v === "light" || v === "dark" ? v : "auto";
        } catch (e) {
            return "auto";
        }
    }

    function isNight(date) {
        var h = date.getHours();
        return h >= DARK_FROM || h < DARK_UNTIL;
    }

    function resolved() {
        var p = preference();
        if (p !== "auto") return p;
        return isNight(new Date()) ? "dark" : "light";
    }

    function apply() {
        var mode = resolved();
        if (document.documentElement.getAttribute("data-theme") !== mode) {
            document.documentElement.setAttribute("data-theme", mode);
            try { window.dispatchEvent(new CustomEvent("themechange", { detail: mode })); } catch (e) { /* old browser */ }
        }
    }

    apply();

    window.addEventListener("storage", function (ev) {
        if (ev.key === KEY || ev.key === null) apply();
    });
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") apply();
    });

    // Switch right on 7 PM and 8 AM while the app stays open: a timer set for the next of those,
    // re-set each time it fires. The once-a-minute check backs it up in case the tablet slept
    // through the timer.
    var switchTimer = null;
    function scheduleNextSwitch() {
        clearTimeout(switchTimer);
        var now = new Date();
        var next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), isNight(now) ? DARK_UNTIL : DARK_FROM, 0, 0, 0);
        if (next <= now) next.setDate(next.getDate() + 1);
        switchTimer = setTimeout(function () {
            apply();
            scheduleNextSwitch();
        }, next - now + 500);
    }
    scheduleNextSwitch();
    setInterval(apply, 60000);

    window.RouteIQTheme = {
        preference: preference,
        resolved: resolved,
        isNight: isNight,
        set: function (value) {
            try {
                if (value === "auto") localStorage.removeItem(KEY);
                else localStorage.setItem(KEY, value);
            } catch (e) { /* storage unavailable: applies to this page until it reloads */ }
            apply();
        }
    };
})();

/* Device type: tablet or phone, asked the first time the app opens on a device (settings.js) and
   kept in localStorage ("fleetMgrDeviceType"), changeable in Settings → Device Type. It sets
   data-device="tablet" | "phone" on <html>. Not chosen yet behaves as a tablet.

   A tablet keeps the app as it was built: a form or pop-up can put the cursor in its first box.
   A phone's keyboard covers half the screen, so on a phone:
     - nothing opens the keyboard on its own: code moving the cursor into a text box is ignored
       unless the keyboard is already up (typing on, like the hour box moving to the minutes),
       and a pop-up doesn't open with a text box selected; the keyboard waits for a tap;
     - the box being typed in is scrolled into view once the keyboard has made room;
     - the shell hides its header and tab bar while the keyboard is up (styles.css,
       html.keyboard-up), so the form gets the space above the keyboard.
   Loaded with theme.js at the top of every page, so every form follows the setting.
   (An iOS / iPad build would add its own choices here later.) */
(function () {
    "use strict";

    var KEY = "fleetMgrDeviceType";

    function get() {
        try {
            var v = localStorage.getItem(KEY);
            return v === "phone" || v === "tablet" ? v : "";
        } catch (e) {
            return "";
        }
    }

    function isPhone() {
        return get() === "phone";
    }

    function apply() {
        var v = get();
        if (v) document.documentElement.setAttribute("data-device", v);
        else document.documentElement.removeAttribute("data-device");
        if (v !== "phone") document.documentElement.classList.remove("keyboard-up");
    }
    apply();
    window.addEventListener("storage", function (ev) {
        if (ev.key === KEY || ev.key === null) apply();
    });

    // A box the keyboard opens for (not a checkbox, button, picker or drop-down)
    var NO_KEYBOARD = { checkbox: 1, radio: 1, button: 1, submit: 1, reset: 1, file: 1, range: 1, color: 1,
        hidden: 1, image: 1, date: 1, time: 1, "datetime-local": 1, month: 1, week: 1 };
    function isTextEntry(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        if (el.tagName === "TEXTAREA") return !el.readOnly;
        return el.tagName === "INPUT" && !NO_KEYBOARD[(el.type || "text").toLowerCase()] && !el.readOnly;
    }

    // What has the cursor, looking inside an open form's frame from the shell
    function deepActive(doc) {
        var el = doc.activeElement;
        try {
            while (el && el.tagName === "IFRAME" && el.contentDocument) el = el.contentDocument.activeElement;
        } catch (e) { /* not ours */ }
        return el;
    }

    // Phone: code can't open the keyboard, only move the cursor while it's already up
    var focusOf = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function () {
        if (isPhone() && isTextEntry(this) && !isTextEntry(document.activeElement)) return;
        return focusOf.apply(this, arguments);
    };

    // Phone: a pop-up opens without a text box selected
    if (window.HTMLDialogElement && HTMLDialogElement.prototype.showModal) {
        var showModalOf = HTMLDialogElement.prototype.showModal;
        HTMLDialogElement.prototype.showModal = function () {
            var r = showModalOf.apply(this, arguments);
            if (isPhone() && isTextEntry(document.activeElement) && this.contains(document.activeElement)) document.activeElement.blur();
            return r;
        };
    }

    // Phone: the box being typed in is brought into view once the keyboard has made room
    var scrollTimer = null;
    function revealActive() {
        if (!isPhone()) return;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(function () {
            var el = document.activeElement;
            if (isTextEntry(el) && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
        }, 350);
    }
    document.addEventListener("focusin", function (e) { if (isTextEntry(e.target)) revealActive(); });
    window.addEventListener("resize", function () { if (isTextEntry(document.activeElement)) revealActive(); });

    // The shell (the top page): the keyboard is up when the screen has lost a good part of its
    // height with a text box in use; the header and tab bar step aside for it (styles.css)
    if (window.top === window) {
        var baseH = window.innerHeight, baseW = window.innerWidth;
        function checkKeyboard() {
            // A turn of the screen starts over
            if (window.innerWidth !== baseW) {
                baseW = window.innerWidth;
                baseH = window.innerHeight;
            }
            if (window.innerHeight > baseH) baseH = window.innerHeight;
            var up = isPhone() && window.innerHeight < baseH - 150 && isTextEntry(deepActive(document));
            document.documentElement.classList.toggle("keyboard-up", up);
        }
        window.addEventListener("resize", checkKeyboard);
        // Leaving a box closes the keyboard: put the header back straight away
        document.addEventListener("focusout", function () { setTimeout(checkKeyboard, 100); }, true);
        window.RouteIQKeyboardCheck = checkKeyboard;
    }

    window.RouteIQDevice = {
        get: get,
        isPhone: isPhone,
        isTextEntry: isTextEntry,
        set: function (value) {
            try { localStorage.setItem(KEY, value === "phone" ? "phone" : "tablet"); } catch (e) { /* just this visit */ }
            apply();
            // Open tabs are their own pages; the storage event only reaches them from another page
            try {
                Array.prototype.forEach.call(document.querySelectorAll("iframe"), function (f) {
                    try { if (f.contentWindow.RouteIQDevice) f.contentWindow.RouteIQDevice.refresh(); } catch (e) { /* not ours */ }
                });
            } catch (e) { /* no frames */ }
        },
        refresh: apply
    };
})();
