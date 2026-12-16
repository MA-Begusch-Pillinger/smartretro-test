/* Hell/Dunkel-Umschaltung. Startwert = Systemeinstellung; nach Klick wird die Wahl
   lokal im Browser gespeichert (localStorage "sr_theme": "dark"|"light", kein Personenbezug). */
(function () {
  var d = document.documentElement, K = 'sr_theme', saved = null;
  try { saved = localStorage.getItem(K); } catch (e) {}
  if (saved !== 'dark' && saved !== 'light') saved = null;
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z" fill="currentColor"/></svg>';
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7"/></g></svg>';
  function dark() { return d.getAttribute('data-theme') === 'dark'; }
  function label() {
    var en = (d.lang || '').indexOf('en') === 0, dk = dark();
    var t = dk ? (en ? 'Switch to light mode' : 'Hellen Modus einschalten') : (en ? 'Switch to dark mode' : 'Dunklen Modus einschalten');
    var bs = document.querySelectorAll('.thm');
    for (var i = 0; i < bs.length; i++) {
      bs[i].innerHTML = dk ? SUN : MOON;
      bs[i].setAttribute('aria-label', t); bs[i].title = t;
      bs[i].setAttribute('aria-pressed', dk ? 'true' : 'false');
    }
  }
  function apply(t) {
    d.setAttribute('data-theme', t);
    d.style.colorScheme = t;
    label();
    try { document.dispatchEvent(new CustomEvent('sr-theme', { detail: t })); } catch (e) {}
  }
  apply(saved || (mq.matches ? 'dark' : 'light'));
  var onSys = function (e) { if (!saved) apply(e.matches ? 'dark' : 'light'); };
  if (mq.addEventListener) mq.addEventListener('change', onSys); else if (mq.addListener) mq.addListener(onSys);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.thm');
    if (!b) return;
    saved = dark() ? 'light' : 'dark';
    try { localStorage.setItem(K, saved); } catch (err) {}
    apply(saved);
  });
  document.addEventListener('DOMContentLoaded', function () {
    label();
    if (window.MutationObserver) new MutationObserver(label).observe(d, { attributes: true, attributeFilter: ['lang'] });
  });
  window.SRTheme = { dark: dark };
})();
