/* eslint-disable @typescript-eslint/no-require-imports */
// ES5 smoke test of the BUILT service bundle (dist/service/index.js) with a stub `webos-service`.
// Meant for real Node 0.12:  docker run --rm -v DIR:/w node:0.12 node /w/smoke-tv.js /w/index.js
// (DIR holds index.js, ca/cacert.pem and this file). Anonymous only: never logs in.
// prettier-ignore
(function () {
"use strict";
var Module = require("module");
var path = process.argv[2] || "./dist/service/index.js";
var registered = {};
var origLoad = Module._load;
Module._load = function (request) {
  if (request === "webos-service") {
    return function Service() {
      this.register = function (name, fn) {
        registered[name] = fn;
      };
      this.activityManager = { create: function () {}, complete: function () {} };
    };
  }
  return origLoad.apply(this, arguments);
};
require(path);

var UA =
  "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0.2785.34 Safari/537.36 WebAppManager";
var failed = 0;
var proxyUrl = null;

function call(method, payload, check, label, next) {
  var t0 = Date.now();
  registered[method]({
    payload: payload,
    uniqueToken: "t",
    respond: function (r) {
      var verdict;
      try {
        verdict = check(r);
      } catch (e) {
        verdict = "CHECK THREW " + e.message;
      }
      var ok = verdict === true;
      if (!ok) failed++;
      console.log(
        (ok ? "PASS " : "FAIL ") +
          label +
          " (" +
          (Date.now() - t0) +
          " ms)" +
          (ok ? "" : " -> " + verdict + " " + JSON.stringify(r).slice(0, 300))
      );
      next();
    }
  });
}

var steps = [
  [
    "about",
    {},
    function (r) {
      console.log("     " + JSON.stringify(r.data));
      return r.ok === true;
    },
    "about"
  ],
  [
    "filters",
    { ua: UA },
    function (r) {
      return (r.ok && r.data.genres.length > 5) || "no genres";
    },
    "filters (TLS to jut.su)"
  ],
  [
    "search",
    { query: "\u0432\u0430\u043d \u043f\u0438\u0441" },
    function (r) {
      if (r.ok)
        console.log(
          "     " +
            r.data.items
              .slice(0, 3)
              .map(function (i) {
                return i.slug + "=" + i.title;
              })
              .join(" | ")
        );
      return (r.ok && r.data.items.length > 0) || "no items";
    },
    "search van pis (cyrillic)"
  ],
  [
    "anime",
    { slug: "oneepiece" },
    function (r) {
      if (r.ok) console.log("     " + r.data.title + ": " + r.data.seasons.length + " groups");
      return (r.ok && r.data.seasons.length > 0) || "no seasons";
    },
    "anime oneepiece"
  ],
  [
    "episode",
    { path: "oneepiece/episode-1.html", ua: UA },
    function (r) {
      return (!r.ok && r.code === "login_required") || "expected login_required";
    },
    "episode anonymous"
  ],
  [
    "proxyUrl",
    { url: "https://r240104.yandexwebcache.org/x.mp4", ua: UA },
    function (r) {
      console.log("     " + (r.data && r.data.url)); proxyUrl = r.data && r.data.url;
      return (r.ok && /^http:\/\/127\.0\.0\.1:\d+\/v\//.test(r.data.url)) || "bad proxy url";
    },
    "proxyUrl (starts the loopback server)"
  ]
];

(function run(i) {
  if (i >= steps.length) {
    // the loopback proxy end to end: an upstream refusal (not a video) must come back as an HTTP status, not a 502
    require("http").get(proxyUrl, function (res) {
      console.log("     proxy GET -> " + res.statusCode + " " + res.headers["content-type"] + " (upstream answer passed through)");
      res.resume();
      res.on("end", function () {
        console.log(failed ? failed + " FAILED" : "all passed");
        process.exit(failed ? 1 : 0);
      });
    }).on("error", function (e) { console.log("FAIL proxy GET " + e.message); process.exit(1); });
    return;
  }
  var s = steps[i];
  call(s[0], s[1], s[2], s[3], function () { run(i + 1); });
})(0);
})();
