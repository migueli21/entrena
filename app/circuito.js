/* Circuito por tiempo: cronómetro a pantalla completa. ex.circ = {trabajo, cambio, rondas, pausa, ej:[nombres]} */
(function () {
  "use strict";
  var css = ".circgo{width:100%;margin:0 0 .8rem}" +
    ".circ-ov{position:fixed;inset:0;z-index:1000;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;align-items:center;text-align:center;" +
    "padding:calc(env(safe-area-inset-top,0px) + 1rem) 1rem calc(env(safe-area-inset-bottom,0px) + 1rem);font-family:var(--body);overflow:auto}" +
    ".circ-ov .top{font-size:1rem;color:var(--muted);margin:0}" +
    ".circ-ov .mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:.6rem;width:100%}" +
    ".circ-ov .fase{font-family:var(--display);font-weight:800;font-size:2rem;text-transform:uppercase;margin:0;color:var(--accent)}" +
    ".circ-ov .num{font-family:var(--num);font-weight:600;font-size:8.5rem;line-height:1;margin:0;font-variant-numeric:tabular-nums}" +
    ".circ-ov .ej{font-family:var(--display);font-weight:800;font-size:2.4rem;line-height:1.1;margin:0}" +
    ".circ-ov .sig{color:var(--muted);margin:0;font-size:1.1rem}" +
    ".circ-ov[data-f=cambio] .fase,.circ-ov[data-f=prep] .fase{color:var(--warn)}" +
    ".circ-ov[data-f=pausa] .fase{color:var(--cream)}" +
    ".circ-ov .btns{display:grid;grid-template-columns:1fr 1fr 1fr;gap:.6rem;width:100%;max-width:26rem}" +
    ".circ-ov .btns .btn{min-height:3.2rem}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  function node(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function phases(c, last) {
    var p = [{ f: "prep", s: 10, i: 0, r: 0 }];
    for (var r = 0; r < c.rondas; r++) c.ej.forEach(function (_, i) {
      p.push({ f: "trabajo", s: c.trabajo, i: i, r: r });
      var fin = r === c.rondas - 1 && i === c.ej.length - 1;
      if (!fin) p.push({ f: "cambio", s: c.cambio, i: (i + 1) % c.ej.length, r: i === c.ej.length - 1 ? r + 1 : r });
    });
    if (!last && c.pausa) p.push({ f: "pausa", s: c.pausa, i: 0, r: c.rondas - 1 });
    return p;
  }

  function start(titulo, c, last) {
    var P = phases(c, last), n = 0, left = P[0].s, end = Date.now() + left * 1000, paused = false, done = false, beeped = null, timer, lock = null, ac = null;
    try { var AC = window.AudioContext || window.webkitAudioContext; if (AC) { ac = new AC(); ac.resume(); } } catch (e) { ac = null; }
    function beep(freq, dur) {
      if (!ac) return;
      try { var o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = freq; g.gain.value = 0.25; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + dur); } catch (e) {}
    }
    function wake() { if (navigator.wakeLock && !done) navigator.wakeLock.request("screen").then(function (l) { lock = l; }, function () {}); }

    var ov = node("div", "circ-ov"); ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", titulo);
    var top = node("p", "top"), mid = node("div", "mid"), fase = node("p", "fase"), num = node("p", "num"), ej = node("p", "ej"), sig = node("p", "sig");
    mid.append(fase, num, ej, sig);
    var btns = node("div", "btns"), bP = node("button", "btn primary", "Pausa"), bS = node("button", "btn", "Saltar"), bX = node("button", "btn", "Salir");
    [bP, bS, bX].forEach(function (b) { b.type = "button"; btns.appendChild(b); });
    ov.append(top, mid, btns); document.body.appendChild(ov);

    function paint() {
      var p = P[n];
      ov.dataset.f = p.f;
      top.textContent = titulo + " · Ronda " + (p.r + 1) + " de " + c.rondas;
      fase.textContent = paused ? "En pausa" : { prep: "Prepárate", trabajo: "Trabajo", cambio: "Cambia", pausa: "Descanso" }[p.f];
      var s = Math.ceil(left);
      num.textContent = s >= 60 ? Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2) : String(s);
      if (p.f === "pausa") { ej.textContent = "Bloque terminado"; sig.textContent = "Prepara el siguiente bloque"; }
      else {
        ej.textContent = c.ej[p.i];
        sig.textContent = p.f === "trabajo" ? "Ejercicio " + (p.i + 1) + " de " + c.ej.length + " · después: " + (n === P.length - 1 || P[n + 1].f === "pausa" ? "descanso" : c.ej[P[n + 1].i]) : "Es lo que viene";
      }
    }
    function next() {
      if (n === P.length - 1) return finish();
      n++; left = P[n].s; end = Date.now() + left * 1000; beeped = null;
      beep(P[n].f === "trabajo" ? 1320 : 660, 0.35); paint();
    }
    function finish() {
      done = true; clearInterval(timer); if (lock) lock.release().catch(function () {});
      beep(1320, 0.8); ov.dataset.f = "trabajo"; fase.textContent = "Hecho"; num.textContent = "💪"; ej.textContent = titulo + " completado"; sig.textContent = "Sal y apunta tus reps"; bP.hidden = bS.hidden = true; bX.textContent = "Volver"; btns.style.gridTemplateColumns = "1fr";
    }
    function tick() {
      if (paused || done) return;
      left = (end - Date.now()) / 1000;
      if (left <= 0) return next();
      var s = Math.ceil(left);
      if (s <= 3 && beeped !== s) { beeped = s; beep(880, 0.12); }
      paint();
    }
    function visible() { if (document.visibilityState === "visible") wake(); }
    bP.onclick = function () {
      paused = !paused;
      if (paused) left = Math.max(0, (end - Date.now()) / 1000); else { end = Date.now() + left * 1000; if (ac) ac.resume(); }
      bP.textContent = paused ? "Seguir" : "Pausa"; paint();
    };
    bS.onclick = function () { paused = false; bP.textContent = "Pausa"; next(); };
    bX.onclick = function () {
      done = true; clearInterval(timer); if (lock) lock.release().catch(function () {}); if (ac) ac.close().catch(function () {});
      document.removeEventListener("visibilitychange", visible); ov.remove();
    };
    document.addEventListener("visibilitychange", visible);
    wake(); paint(); timer = setInterval(tick, 200);
  }

  window.EYLCirc = {
    button: function (ex) {
      var c = ex.circ; if (!c || !c.ej || !c.ej.length) return null;
      var b = node("button", "btn primary circgo", "▶ Empezar circuito (" + c.rondas + " rondas)"); b.type = "button";
      b.onclick = function () { start(ex.n, c, !c.pausa); };
      return b;
    }
  };
})();
