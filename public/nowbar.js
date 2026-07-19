/* nowbar.js — homepage "this week vs normal" banner, populated live from
 * /data/tracker.json so it stays fresh between annual rebuilds. Self-hosted (CSP). */
'use strict';
(function () {
  var bar = document.getElementById('nowbar'), txt = document.getElementById('nowbar-txt');
  if (!bar || !txt) return;
  fetch('/data/tracker.json', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !d.headline) return;
      var h = d.headline, s = h.anomaly >= 0 ? '+' : '';
      var warm = h.anomaly >= 0;
      bar.classList.toggle('warm', warm);
      bar.classList.toggle('cool', !warm);
      txt.innerHTML = 'This week in London: <b>' + s + h.anomaly +
        '°C</b> vs the 1991–2020 normal — ' + h.rank_text + '.';
      bar.hidden = false;
    })
    .catch(function () { /* leave hidden */ });
})();
