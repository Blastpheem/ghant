/* Ghant manual: use the same light/dark theme as the app, show the version, and wire the Print button.
   Reads only this browser's own settings; sends nothing anywhere. */
(function () {
  var r = document.documentElement, t = null;
  try { t = localStorage.getItem("ghant.theme"); } catch (e) { /* ignore */ }
  if (t === "dark" || t === "light") r.dataset.theme = t;
  document.addEventListener("DOMContentLoaded", function () {
    var v = new URLSearchParams(location.search).get("v");
    if (v && /^[\w.-]{1,30}$/.test(v)) document.getElementById("ver").textContent = "version " + v;
    document.getElementById("printBtn").addEventListener("click", function () { print(); });
  });
})();
