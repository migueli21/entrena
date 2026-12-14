/* ENTRENA YOUR LIFE · Análisis de técnica.
   El entrenador sube el vídeo o la foto que le manda el cliente, elige hasta 4 fotogramas, la app detecta el esqueleto
   (MediaPipe, en el propio navegador: el vídeo no sale del dispositivo) y marca ángulos; él añade flechas, líneas,
   ángulos y textos, y una nota. Se guardan solo los fotogramas ya dibujados (JPEG) en la carpeta privada del cliente
   (storage «nutri», <cliente>/tecnica/…) y la lista en planes.data.tecnica[idEjercicio] = [{id, fecha, n, nota, fotos:[{p, t}]}].
   El cliente lo ve dentro del ejercicio, en «Tu técnica». */
(function () {
  "use strict";
  var MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  var MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
  var MAXF = 4, MAXPX = 1280;
  var COL = { rojo: "#ff5252", verde: "#00e676", amarillo: "#ffd740" };
  var URLS = {};

  function iso() { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
  function fmt(s) { try { return new Date(s + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "long" }); } catch (e) { return s; } }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (a) {
      var v = attrs[a];
      if (a === "text") e.textContent = v;
      else if (a === "class") e.className = v;
      else if (a.slice(0, 2) === "on") e.addEventListener(a.slice(2), v);
      else if (v !== null && v !== undefined && v !== false) e.setAttribute(a, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  // ---------- permiso del cliente (nutri_cliente.data.consTecnica = {ok, fecha, version}) ----------
  var CONS = {};
  function readNC(sb, id) {
    return sb.from("nutri_cliente").select("data").eq("cliente_id", id).maybeSingle().then(function (r) {
      if (r.error) throw r.error; return r.data && r.data.data ? r.data.data : {};
    });
  }
  function consent(sb, id) { if (!CONS[id]) { CONS[id] = readNC(sb, id).then(function (d) { return d.consTecnica || null; }); CONS[id].catch(function () { delete CONS[id]; }); } return CONS[id]; }
  function saveConsent(sb, id, ok) {
    return readNC(sb, id).then(function (d) {
      d = Object.assign({}, d); d.consTecnica = { ok: ok, fecha: iso(), version: 1 };
      return sb.from("nutri_cliente").upsert({ cliente_id: id, data: d }).then(function (r) { if (r.error) throw r.error; CONS[id] = Promise.resolve(d.consTecnica); });
    });
  }
  // ---------- vídeos y fotos que envía el cliente (nutri_cliente.data.envTecnica) ----------
  var MAXMB = 50, MAXSEG = 10, ENV = {};
  function envios(sb, id) { if (!ENV[id]) { ENV[id] = readNC(sb, id).then(function (d) { return d.envTecnica || []; }); ENV[id].catch(function () { delete ENV[id]; }); } return ENV[id]; }
  function editEnv(sb, id, fn) { // lee, cambia y guarda sin pisar otros datos
    return readNC(sb, id).then(function (d) {
      d = Object.assign({}, d); var L = (d.envTecnica || []).slice(); fn(L); d.envTecnica = L;
      return sb.from("nutri_cliente").upsert({ cliente_id: id, data: d }).then(function (r) { if (r.error) throw r.error; ENV[id] = Promise.resolve(L); return L; });
    });
  }
  // ---------- recorte del vídeo en el móvil: elige el tramo (máx. 10 s) y se graba de nuevo, más ligero ----------
  function pickMime() {
    var R = window.MediaRecorder; if (!R || !R.isTypeSupported) return null;
    var L = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    for (var i = 0; i < L.length; i++) if (R.isTypeSupported(L[i])) return L[i];
    return null;
  }
  function fmtS(t) { return (Math.round(t * 10) / 10).toFixed(1).replace(".", ",") + " s"; }
  function trimmer(f, coach, flash, done, cancel) {
    var url = URL.createObjectURL(f), D = 0, ini = 0, fin = 0, busy = false, loopOn = false;
    var ov = h("div", { class: "tq-ov", role: "dialog", "aria-modal": "true", "aria-label": "Recortar el vídeo" }), sh = h("div", { class: "tq-sheet" }); ov.appendChild(sh);
    function close() { loopOn = false; try { v.pause(); } catch (e) {} URL.revokeObjectURL(url); if (ov.parentNode) ov.parentNode.removeChild(ov); document.body.classList.remove("tq-lock"); }
    var v = h("video", { src: url, playsinline: true, muted: true, preload: "auto", class: "tq-video" }); v.muted = true;
    var rI = h("input", { type: "range", min: "0", max: "0", step: "0.1", value: "0", "aria-label": "Inicio del tramo" });
    var rF = h("input", { type: "range", min: "0", max: "0", step: "0.1", value: "0", "aria-label": "Final del tramo" });
    var lI = h("span", { class: "tq-time" }), lF = h("span", { class: "tq-time" }), info = h("p", { class: "meta" });
    var nota = h("textarea", { rows: "2", placeholder: "¿Qué quieres que mire " + coach + "? (opcional)" });
    var go = h("button", { class: "btn primary wide", type: "button", text: "Enviar este tramo", disabled: true });
    var prev = h("button", { class: "btn ghost small", type: "button", text: "▶ Ver el tramo" });
    function upd(which) {
      ini = parseFloat(rI.value); fin = parseFloat(rF.value);
      if (fin - ini > MAXSEG) { if (which === "i") fin = ini + MAXSEG; else ini = fin - MAXSEG; }
      if (fin - ini < 1) { if (which === "i") ini = Math.max(0, fin - 1); else fin = Math.min(D, ini + 1); }
      rI.value = String(ini); rF.value = String(fin);
      lI.textContent = "Desde " + fmtS(ini); lF.textContent = "Hasta " + fmtS(fin);
      info.textContent = "Tramo de " + fmtS(fin - ini) + (D > MAXSEG ? " (máximo " + MAXSEG + " s)" : "");
      v.pause(); loopOn = false; prev.textContent = "▶ Ver el tramo";
      v.currentTime = which === "f" ? fin : ini;
    }
    rI.oninput = function () { upd("i"); }; rF.oninput = function () { upd("f"); };
    v.addEventListener("loadedmetadata", function () {
      D = v.duration || 0; if (!isFinite(D) || !D) { info.textContent = "No se puede leer este vídeo. Prueba con otro."; return; }
      rI.max = rF.max = String(D); rI.value = "0"; rF.value = String(Math.min(D, MAXSEG)); upd("i"); go.disabled = false;
    });
    v.addEventListener("error", function () { info.textContent = "Este móvil no puede abrir el vídeo. Prueba con otro."; });
    v.addEventListener("timeupdate", function () { if (loopOn && v.currentTime >= fin) { v.currentTime = ini; } });
    prev.onclick = function () { if (loopOn) { loopOn = false; v.pause(); prev.textContent = "▶ Ver el tramo"; return; } loopOn = true; v.currentTime = ini; v.play(); prev.textContent = "⏸ Parar"; };
    go.onclick = function () {
      if (busy) return; busy = true; go.disabled = true; loopOn = false;
      var whole = ini < 0.15 && fin > D - 0.15 && f.size <= MAXMB * 1048576; // si ya es corto y se envía entero, no hace falta recortar
      if (whole) { var n0 = nota.value.trim(); close(); done(f, n0); return; }
      var mime = pickMime(), cv0 = document.createElement("canvas");
      if (!mime || !cv0.captureStream) { busy = false; go.disabled = false; info.textContent = "Este móvil no deja recortar aquí. Recórtalo en Fotos (Editar) a " + MAXSEG + " s y vuelve a enviarlo."; return; }
      var sc = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); cv0.width = Math.round(v.videoWidth * sc / 2) * 2; cv0.height = Math.round(v.videoHeight * sc / 2) * 2;
      var ctx = cv0.getContext("2d"), st = cv0.captureStream(30), rec, chunks = [];
      try { rec = new MediaRecorder(st, { mimeType: mime, videoBitsPerSecond: 2500000 }); } catch (e) { rec = new MediaRecorder(st); }
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var type = (rec.mimeType || mime).split(";")[0], blob = new Blob(chunks, { type: type });
        var out = new File([blob], "tramo." + (/mp4/.test(type) ? "mp4" : "webm"), { type: type });
        var n1 = nota.value.trim(); close(); done(out, n1);
      };
      info.textContent = "Recortando… 0,0 s de " + fmtS(fin - ini) + ". No cierres la app.";
      v.currentTime = ini;
      v.addEventListener("seeked", function start() {
        v.removeEventListener("seeked", start);
        ctx.drawImage(v, 0, 0, cv0.width, cv0.height); rec.start(250);
        v.play().then(function () {}, function () {});
        (function frame() {
          ctx.drawImage(v, 0, 0, cv0.width, cv0.height);
          info.textContent = "Recortando… " + fmtS(Math.max(0, v.currentTime - ini)) + " de " + fmtS(fin - ini) + ". No cierres la app.";
          if (v.currentTime >= fin || v.ended) { v.pause(); if (rec.state !== "inactive") rec.stop(); return; }
          requestAnimationFrame(frame);
        })();
      });
    };
    sh.appendChild(h("div", { class: "tq-top" }, [h("div", {}, [h("p", { class: "bkick", text: "Enviar a " + coach }), h("h2", { text: "Elige el momento" })]),
      h("button", { class: "tq-x", type: "button", "aria-label": "Cancelar", text: "✕", onclick: function () { close(); cancel(); } })]));
    sh.appendChild(h("p", { class: "meta", text: "Mueve las dos barras hasta dejar solo las repeticiones que quieres que vea (" + MAXSEG + " segundos como máximo)." }));
    sh.appendChild(v);
    sh.appendChild(h("div", { class: "tq-trim" }, [lI, rI, lF, rF]));
    sh.appendChild(h("div", { class: "tq-row" }, [info, prev]));
    sh.appendChild(h("label", { class: "tq-lab" }, ["Tu pregunta", nota]));
    sh.appendChild(go);
    document.body.appendChild(ov); document.body.classList.add("tq-lock");
  }
  function dur(f) { // duración del vídeo en segundos (0 si no se puede leer: entonces se deja pasar)
    return new Promise(function (res) {
      var u = URL.createObjectURL(f), v = document.createElement("video"), done = false;
      function end(x) { if (done) return; done = true; URL.revokeObjectURL(u); res(x); }
      v.preload = "metadata"; v.muted = true;
      v.onloadedmetadata = function () { end(isFinite(v.duration) ? v.duration : 0); };
      v.onerror = function () { end(0); }; setTimeout(function () { end(0); }, 8000);
      v.src = u;
    });
  }
  function pend(L, exId) { return L.filter(function (e) { return e.estado === "pendiente" && (!exId || e.ex === exId); }); }
  function sendBtn(o) {
    var wrap = h("div", { class: "tq-sendwrap" });
    var coach = o.coachName || "tu entrenador";
    Promise.all([consent(o.sb, o.client.id), envios(o.sb, o.client.id)]).then(function (r) {
      var c = r[0], P = pend(r[1], o.ex.id);
      if (c && c.ok === false) return;
      P.forEach(function (e) { wrap.appendChild(h("p", { class: "tq-pend", text: "⏳ " + (e.tipo === "foto" ? "Foto" : "Vídeo") + " enviado el " + fmt(e.fecha) + ". " + coach + " lo revisará y lo verás aquí." })); });
      var inp = h("input", { type: "file", accept: "video/*,image/*", class: "tq-file" });
      var b = h("label", { class: "btn ghost small tq-mini" }, [P.length ? "📤 Enviar otro vídeo o foto" : "📤 Enviar vídeo o foto a " + coach, inp]);
      if (!c) { inp.disabled = true; b.addEventListener("click", function () { if (o.flash) o.flash("Primero acepta el permiso de «Revisión de tu técnica», arriba en Entreno."); }); }
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; if (!f) return;
        if (/^image\//.test(f.type)) {
          if (f.size > MAXMB * 1048576) { if (o.flash) o.flash("La foto pesa demasiado."); inp.value = ""; return; }
          send(f, window.prompt("¿Qué quieres que mire " + coach + "? (opcional)") || ""); return;
        }
        trimmer(f, coach, o.flash, function (out, nota) { send(out, nota); }, function () { inp.value = ""; });
      };
      function send(f, nota) {
        var foto = /^image\//.test(f.type), ext = ((f.name.match(/\.([a-z0-9]+)$/i) || [])[1] || (foto ? "jpg" : "mp4")).toLowerCase();
        var id = Date.now().toString(36), path = o.client.id + "/tecnica/envios/" + id + "." + ext;
        b.classList.add("tq-busy"); b.firstChild.textContent = "Subiendo… no cierres la app";
        o.sb.storage.from("nutri").upload(path, f, { upsert: true, contentType: f.type || (foto ? "image/jpeg" : "video/mp4") }).then(function (r) {
          if (r && r.error) throw r.error;
          return editEnv(o.sb, o.client.id, function (L) { L.push({ id: id, ex: o.ex.id, n: o.ex.n, fecha: iso(), p: path, tipo: foto ? "foto" : "video", nota: nota.trim(), estado: "pendiente" }); });
        }).then(function () { if (o.flash) o.flash("Enviado. " + coach + " lo revisará y lo verás en este ejercicio."); if (o.rerender) o.rerender(); },
          function () { b.classList.remove("tq-busy"); b.firstChild.textContent = "📤 Enviar vídeo o foto a " + coach; inp.value = ""; if (o.flash) o.flash("No se ha enviado. Revisa la conexión y vuelve a probar."); });
      }
      wrap.appendChild(b);
      wrap.appendChild(h("p", { class: "tq-hint2", text: "Vídeos de " + MAXSEG + " segundos como máximo, grabados de lado y con el cuerpo entero a la vista." }));
    }, function () {});
    return wrap;
  }
  function dayOf(plan, exId) {
    var W = (plan && plan.semanas) || [];
    for (var i = W.length - 1; i >= 0; i--) { var D = W[i].dias || []; for (var j = 0; j < D.length; j++) if ((D[j].ej || []).some(function (e) { return e.id === exId; })) return String(D[j].nombre || "").replace(/ · descarga$/i, ""); }
    return "";
  }
  function pendingCard(o) { // entrenador: resumen arriba de lo que tiene por revisar
    var box = h("section", { class: "card tq-cons", hidden: true });
    if (!o.sb || !o.client) return box;
    envios(o.sb, o.client.id).then(function (L) {
      var P = pend(L); if (!P.length) return;
      box.appendChild(h("p", { class: "tkick", text: "📥 Técnica por revisar (" + P.length + ")" }));
      box.appendChild(h("ul", { class: "tq-plist" }, P.map(function (e) {
        var d = dayOf(o.plan, e.ex);
        return h("li", { text: (e.tipo === "foto" ? "Foto" : "Vídeo") + " de " + (e.n || "un ejercicio") + (d ? " (" + d + ")" : "") + " · " + fmt(e.fecha) + (e.nota ? " · «" + e.nota + "»" : "") });
      })));
      box.appendChild(h("p", { class: "meta", text: "Ábrelo desde ese ejercicio: «Analizar este vídeo». Al guardar la revisión, el vídeo original se borra y solo quedan tus fotogramas." }));
      box.hidden = false;
    }, function () {});
    return box;
  }
  function consentCard(o) {
    var box = h("section", { class: "card tq-cons", hidden: true });
    if (!o.sb || !o.client) return box;
    var coach = o.coachName || "tu entrenador";
    consent(o.sb, o.client.id).then(function (c) {
      if (c) return;
      function answer(ok, b) {
        b.disabled = true;
        saveConsent(o.sb, o.client.id, ok).then(function () {
          box.hidden = true; if (o.flash) o.flash(ok ? "Gracias. Ya puede revisar tu técnica." : "Hecho. Si cambias de idea, díselo a " + coach + ".");
        }, function () { b.disabled = false; if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); });
      }
      var yes = h("button", { class: "btn primary", type: "button", text: "Acepto" }), no = h("button", { class: "btn ghost", type: "button", text: "No, gracias" });
      yes.onclick = function () { answer(true, yes); }; no.onclick = function () { answer(false, no); };
      box.appendChild(h("p", { class: "tkick", text: "📹 Revisión de tu técnica" }));
      box.appendChild(h("p", { text: "Si le mandas a " + coach + " fotos o vídeos haciendo los ejercicios, puede analizarlos y dejarte en cada ejercicio los fotogramas marcados con sus correcciones. Para eso necesita tu permiso." }));
      box.appendChild(h("p", { class: "meta", text: "Acepto que " + coach + " (Entrena Your Life) use las fotos y vídeos de mis ejercicios que yo le envíe para analizar mi técnica. Solo se guardan los fotogramas que él marque, en una carpeta privada que solo vemos él y yo; no se publican ni se comparten. Puedo retirar el permiso cuando quiera pidiéndoselo, y se borran." }));
      box.appendChild(h("div", { class: "avisobtns" }, [yes, no]));
      box.hidden = false;
    }, function () {});
    return box;
  }

  function list(plan, ex) { return (plan && plan.tecnica && ex && plan.tecnica[ex.id]) || []; }

  // ---------- imágenes privadas (enlaces firmados que caducan) ----------
  function hydrate(sb, root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll("img[data-path]"));
    var need = imgs.map(function (i) { return i.getAttribute("data-path"); }).filter(function (p, k, a) { return !URLS[p] && a.indexOf(p) === k; });
    var go = need.length ? sb.storage.from("nutri").createSignedUrls(need, 3600).then(function (r) {
      (r.data || []).forEach(function (x) { if (x.signedUrl) URLS[x.path] = x.signedUrl; });
    }, function () {}) : Promise.resolve();
    go.then(function () { imgs.forEach(function (i) { var u = URLS[i.getAttribute("data-path")]; if (u) i.src = u; }); });
  }
  function zoom(src, cap) {
    var ov = h("div", { class: "tq-zoom", role: "dialog", "aria-modal": "true", "aria-label": "Foto de tu técnica" }, [
      h("img", { src: src, alt: cap || "Foto de tu técnica" }), cap ? h("p", { text: cap }) : null,
      h("button", { class: "btn primary wide", type: "button", text: "Cerrar" })]);
    function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
    ov.addEventListener("click", function (e) { if (e.target === ov || e.target.tagName === "BUTTON") close(); });
    document.body.appendChild(ov);
  }
  function analysisView(a, sb) {
    var box = h("div", { class: "tq-an" }, [
      h("p", { class: "tq-date", text: "Revisado el " + fmt(a.fecha) }),
      a.nota ? h("p", { class: "tq-nota", text: a.nota }) : null,
      a.auto ? autoView(a.auto) : null,
      h("div", { class: "tq-fotos" }, (a.fotos || []).map(function (f, i) {
        var im = h("img", { "data-path": f.p, alt: f.t || ("Fotograma " + (i + 1)) });
        return h("figure", { onclick: function () { if (im.src) zoom(im.src, f.t); } }, [im, f.t ? h("figcaption", { text: f.t }) : null]);
      }))
    ]);
    hydrate(sb, box);
    return box;
  }

  // ---------- bloque dentro del ejercicio ----------
  function block(o) {
    if (!o.ex || o.ex.extra || !o.sb) return null;
    var L = list(o.plan, o.ex);
    if (!o.coach) {
      var older = L.slice(1);
      return h("div", {}, [L.length ? h("section", { class: "tq-block" }, [
        h("p", { class: "tq-kick", text: "📹 Tu técnica · revisada por " + (o.coachName || "tu entrenador") }),
        analysisView(L[0], o.sb),
        older.length ? h("details", { class: "tq-old" }, [h("summary", { text: "Revisiones anteriores (" + older.length + ")" })].concat(older.map(function (a) { return analysisView(a, o.sb); }))) : null
      ]) : null, o.readOnly ? null : sendBtn(o)]);
    }
    var who = o.client.nombre || "tu cliente";
    function gate(btn, label) {
      btn.onclick = function () { btn.disabled = true; consent(o.sb, o.client.id).then(function (c) { btn.disabled = false;
        if (c && c.ok) editor(o);
        else if (o.flash) o.flash(c ? who + " no ha dado permiso para analizar fotos y vídeos de su técnica." : who + " todavía no ha aceptado el permiso de fotos y vídeos de técnica. Le sale en Entreno al entrar en la app."); },
        function () { btn.disabled = false; if (o.flash) o.flash("No se ha podido comprobar el permiso. Revisa la conexión."); }); };
      consent(o.sb, o.client.id).then(function (c) { if (!(c && c.ok)) { btn.textContent = label + (c ? " · sin permiso" : " · falta su permiso"); btn.classList.add("tq-nocons"); } }, function () {});
      return btn;
    }
    var inbox = h("div", { class: "tq-inbox" });
    envios(o.sb, o.client.id).then(function (EL) {
      pend(EL, o.ex.id).forEach(function (e) {
        var go = h("button", { class: "btn primary small", type: "button", text: e.tipo === "foto" ? "Analizar esta foto" : "Analizar este vídeo", onclick: function () { editor(o, e); } });
        var no = h("button", { class: "btn ghost small", type: "button", text: "Descartar" });
        no.onclick = function () {
          if (!window.confirm("¿Descartar lo que te ha enviado? Se borra sin revisarlo.")) return;
          editEnv(o.sb, o.client.id, function (L2) { L2.forEach(function (x) { if (x.id === e.id) { x.estado = "descartado"; x.cerrado = iso(); } }); })
            .then(function () { o.sb.storage.from("nutri").remove([e.p]).then(function () {}, function () {}); if (o.flash) o.flash("Descartado"); o.rerender(); }, function () { if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); });
        };
        inbox.appendChild(h("div", { class: "tq-env" }, [
          h("p", { class: "tq-kick", text: "📥 " + who + " te ha enviado " + (e.tipo === "foto" ? "una foto" : "un vídeo") + " · " + fmt(e.fecha) }),
          e.nota ? h("p", { class: "tq-nota", text: "«" + e.nota + "»" }) : null,
          h("div", { class: "avisobtns" }, [go, no])]));
      });
    }, function () {});
    if (!L.length) return h("div", {}, [inbox, gate(h("button", { class: "btn ghost small tq-mini", type: "button", text: "🎥 Analizar técnica (vídeo o foto)" }), "🎥 Analizar técnica")]);
    var box = h("section", { class: "tq-block coach" }, [inbox, h("p", { class: "tq-kick", text: "🎥 Técnica de " + (o.client.nombre || "tu cliente") })]);
    L.forEach(function (a, i) {
      var del = h("button", { class: "btn ghost small", type: "button", text: "Quitar" });
      del.onclick = function () {
        if (!window.confirm("¿Quitar esta revisión? El cliente dejará de verla y se borran sus fotos.")) return;
        var paths = (a.fotos || []).map(function (f) { return f.p; });
        L.splice(i, 1); if (!L.length) delete o.plan.tecnica[o.ex.id];
        o.save().then(function () {
          o.sb.storage.from("nutri").remove(paths).then(function () {}, function () {});
          if (o.flash) o.flash("Revisión quitada"); o.rerender();
        }, function () { if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); o.rerender(); });
      };
      var v = analysisView(a, o.sb); v.appendChild(del); box.appendChild(v);
    });
    box.appendChild(gate(h("button", { class: "btn ghost wide", type: "button", text: "🎥 Nueva revisión de técnica" }), "🎥 Nueva revisión"));
    return box;
  }
  function tag(plan, ex) {
    var L = list(plan, ex); if (!L.length) return null;
    return h("span", { class: "tq-tag", text: "📹 Técnica revisada" });
  }

  // ---------- esqueleto (MediaPipe) ----------
  var PM = null;
  function loadPose() {
    if (PM) return PM;
    PM = import(MP + "/vision_bundle.mjs").then(function (v) {
      return v.FilesetResolver.forVisionTasks(MP + "/wasm").then(function (fs) {
        return v.PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate: "CPU" }, runningMode: "IMAGE", numPoses: 1 });
      });
    });
    PM.catch(function () { PM = null; });
    return PM;
  }
  var SIDE = { L: { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27, he: 29, ft: 31, ear: 7 }, R: { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28, he: 30, ft: 32, ear: 8 } };
  function vis(lm, i) { return lm[i] ? (lm[i].visibility === undefined ? 1 : lm[i].visibility) : 0; }
  function bestSide(lm) {
    function s(k) { var S = SIDE[k]; return [S.sh, S.el, S.wr, S.hip, S.kn, S.an].reduce(function (a, i) { return a + vis(lm, i); }, 0); }
    return s("L") >= s("R") ? "L" : "R";
  }
  function ang(a, b, c) { // ángulo en b, en grados
    var v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    var d = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1))));
    return Math.round(d * 180 / Math.PI);
  }
  function poseAngles(F) {
    var lm = F.pose, S = SIDE[F.side], W = F.base.width, H = F.base.height, out = [];
    function P(i) { return { x: lm[i].x * W, y: lm[i].y * H }; }
    function ok(arr) { return arr.every(function (i) { return vis(lm, i) > 0.5; }); }
    if (ok([S.hip, S.kn, S.an])) out.push({ at: P(S.kn), t: "Rodilla " + ang(P(S.hip), P(S.kn), P(S.an)) + "°" });
    if (ok([S.sh, S.hip, S.kn])) out.push({ at: P(S.hip), t: "Cadera " + ang(P(S.sh), P(S.hip), P(S.kn)) + "°" });
    if (ok([S.sh, S.el, S.wr])) out.push({ at: P(S.el), t: "Codo " + ang(P(S.sh), P(S.el), P(S.wr)) + "°" });
    if (ok([S.sh, S.hip])) { var sh = P(S.sh), hp = P(S.hip); out.push({ at: { x: (sh.x + hp.x) / 2, y: (sh.y + hp.y) / 2 }, t: "Tronco " + ang(sh, hp, { x: hp.x, y: hp.y - 100 }) + "° de la vertical" }); }
    if (ok([S.kn, S.an])) { var kn = P(S.kn), an = P(S.an); out.push({ at: { x: (kn.x + an.x) / 2, y: (kn.y + an.y) / 2 }, t: "Tibia " + ang(kn, an, { x: an.x, y: an.y - 100 }) + "°" }); }
    return out;
  }

  // ---------- dibujo ----------
  function lw(W) { return Math.max(3, Math.round(W / 220)); }
  function label(ctx, W, x, y, t, color) {
    var fs = Math.max(14, Math.round(W / 30)); ctx.font = "700 " + fs + "px system-ui,-apple-system,Arial,sans-serif";
    var w = ctx.measureText(t).width, pad = fs * 0.3;
    x = Math.min(Math.max(x, 2), W - w - pad * 2 - 2);
    ctx.fillStyle = "rgba(0,0,0,.72)"; ctx.fillRect(x, y - fs - pad, w + pad * 2, fs + pad * 2);
    ctx.fillStyle = color || "#fff"; ctx.fillText(t, x + pad, y);
  }
  function arrowHead(ctx, a, b, s) {
    var an = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - s * Math.cos(an - 0.45), b.y - s * Math.sin(an - 0.45));
    ctx.lineTo(b.x - s * Math.cos(an + 0.45), b.y - s * Math.sin(an + 0.45));
    ctx.closePath(); ctx.fill();
  }
  function shape(ctx, W, d) {
    var c = COL[d.c] || d.c, w = lw(W); ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = w; ctx.lineCap = "round";
    var p = d.p;
    if ((d.k === "flecha" || d.k === "linea") && p.length > 1) {
      ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[1].x, p[1].y); ctx.stroke();
      if (d.k === "flecha") arrowHead(ctx, p[0], p[1], w * 5);
    } else if (d.k === "angulo") {
      ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); if (p[1]) ctx.lineTo(p[1].x, p[1].y); if (p[2]) ctx.lineTo(p[2].x, p[2].y); ctx.stroke();
      p.forEach(function (q) { ctx.beginPath(); ctx.arc(q.x, q.y, w * 1.4, 0, 7); ctx.fill(); });
      if (p.length === 3) label(ctx, W, p[1].x + w * 3, p[1].y - w * 3, ang(p[0], p[1], p[2]) + "°", c);
    } else if (d.k === "texto") label(ctx, W, p[0].x, p[0].y, d.t, c);
  }
  function paint(F, cv, temp) {
    var ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    ctx.drawImage(F.base, 0, 0, W, H);
    if (F.pose && F.showPose) {
      var lm = F.pose, S = SIDE[F.side], O = SIDE[F.side === "L" ? "R" : "L"], w = lw(W);
      function P(i) { return { x: lm[i].x * W, y: lm[i].y * H }; }
      function seg(sd, pairs, color, width) {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
        pairs.forEach(function (pr) { if (vis(lm, sd[pr[0]]) > 0.4 && vis(lm, sd[pr[1]]) > 0.4) { var a = P(sd[pr[0]]), b = P(sd[pr[1]]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } });
      }
      var pairs = [["ear", "sh"], ["sh", "el"], ["el", "wr"], ["sh", "hip"], ["hip", "kn"], ["kn", "an"], ["an", "he"], ["he", "ft"], ["an", "ft"]];
      seg(O, pairs, "rgba(255,255,255,.35)", Math.max(2, w * 0.6));
      seg(S, pairs, "#40c4ff", w);
      ctx.fillStyle = "#fff";
      Object.keys(S).forEach(function (k) { if (vis(lm, S[k]) > 0.4) { var q = P(S[k]); ctx.beginPath(); ctx.arc(q.x, q.y, w * 1.3, 0, 7); ctx.fill(); } });
      if (F.showAng) poseAngles(F).forEach(function (a) { label(ctx, W, a.at.x + w * 3, a.at.y, a.t, "#40c4ff"); });
    }
    F.draw.forEach(function (d) { shape(ctx, W, d); });
    if (temp) shape(ctx, W, temp);
  }
  function grab(src, w, h0) {
    var s = Math.min(1, MAXPX / Math.max(w, h0)), c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h0 * s); c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); return c;
  }


  // ---------- análisis automático de repeticiones (de momento, sentadilla) ----------
  var SQ = /sentadilla|squat/i;
  function seekTo(v, t) { return new Promise(function (res) { var done = false; function fin() { if (done) return; done = true; v.removeEventListener("seeked", fin); res(); } v.addEventListener("seeked", fin); v.currentTime = t; setTimeout(fin, 2500); }); }
  function small(src, w, h0, max) { var s = Math.min(1, max / Math.max(w, h0)), c = document.createElement("canvas"); c.width = Math.round(w * s); c.height = Math.round(h0 * s); c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); return c; }
  function angF(a, b, c) { var v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1]; return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / ((Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)) || 1)))) * 180 / Math.PI; }
  function squatReps(frames, W, H) { // frames: [{t, lm}] → {reps, lateral, seen}
    var ok = frames.filter(function (f) { return f.lm; }), L = 0, R = 0;
    ok.forEach(function (f) { [11, 23, 25, 27].forEach(function (i) { L += vis(f.lm, i); }); [12, 24, 26, 28].forEach(function (i) { R += vis(f.lm, i); }); });
    var S = L >= R ? [11, 23, 25, 27] : [12, 24, 26, 28], latS = 0, latN = 0;
    var d = frames.map(function (f) {
      if (!f.lm) return null; var lm = f.lm, v = S.reduce(function (a, i) { return a + vis(lm, i); }, 0) / 4; if (v < 0.4) return null;
      var p = S.map(function (i) { return [lm[i].x * W, lm[i].y * H]; }), sh = p[0], hp = p[1], kn = p[2], an = p[3];
      var torso = Math.abs(hp[1] - sh[1]) || 1; latS += Math.abs(lm[11].x - lm[12].x) * W / torso; latN++;
      return { t: f.t, knee: angF(hp, kn, an), thigh: Math.atan2(kn[1] - hp[1], Math.abs(kn[0] - hp[0])) * 180 / Math.PI, trunk: Math.atan2(Math.abs(sh[0] - hp[0]), hp[1] - sh[1]) * 180 / Math.PI, vis: v, hy: hp[1] / H };
    });
    var k = d.map(function (x, i) { if (!x) return null; var s = 0, n = 0; for (var j = i - 1; j <= i + 1; j++) if (d[j]) { s += d[j].knee; n++; } return s / n; });
    var reps = [], phase = "top", topT = null, bi = -1;
    for (var i = 0; i < d.length; i++) {
      if (k[i] == null) continue; var x = d[i];
      if (phase === "top") { if (k[i] > 155) topT = x.t; if (k[i] < 140 && topT != null) { phase = "down"; bi = i; } }
      else {
        if (k[i] < k[bi]) bi = i;
        if (k[i] > 155) {
          var b = d[bi], sv = 0, n2 = 0, jump = false, tr = 0, mk = 0;
          for (var j = 0; j < d.length; j++) { var y = d[j]; if (!y || y.t < topT || y.t > x.t) continue; n2++; sv += y.vis; tr = Math.max(tr, y.trunk); if (d[j - 1] && Math.abs(y.hy - d[j - 1].hy) > 0.12) jump = true; }
          for (var m = i; m < d.length && d[m] && d[m].t <= x.t + 0.6; m++) mk = Math.max(mk, k[m]);
          var r = { tb: b.t, th: b.thigh, kn: b.knee, down: b.t - topT, up: x.t - b.t, trunk: tr, lock: mk >= 165 }, vv = sv / (n2 || 1);
          r.st = (vv < 0.55 || jump || r.down + r.up < 0.4) ? "warn" : r.th <= 2 ? "ok" : "bad";
          if (r.st === "warn") r.why = jump ? "movimiento poco creíble (salto o fallo del vídeo)" : vv < 0.55 ? "parte del cuerpo se ve mal" : "demasiado rápida para medirla bien";
          reps.push(r); phase = "top"; topT = x.t;
        }
      }
    }
    return { reps: reps, lateral: latN ? latS / latN < 0.35 : false, seen: ok.length / (frames.length || 1) };
  }
  var RST = { ok: "Válida", warn: "Dudosa", bad: "A medias: no cuenta" };
  function nf(n) { return String(Math.round(n)); }
  function sf(n) { return (Math.round(n * 100) / 100).toFixed(2).replace(".", ","); }
  function repLine(r, tol) {
    if (r.st === "ok") return "El muslo llega a la horizontal o la pasa (" + nf(Math.abs(r.th)) + "° " + (r.th <= 0 ? "por debajo" : "por encima") + ", ±" + tol + "°). Rodilla a " + nf(r.kn) + "°.";
    if (r.st === "bad") return "La cadera no baja a la altura de la rodilla: el muslo se queda a " + nf(r.th) + "° (±" + tol + "°) por encima de la horizontal. Rodilla a " + nf(r.kn) + "°.";
    return "Dudosa: " + (r.why || ("justo en el límite, muslo a " + nf(r.th) + "° de la horizontal")) + ".";
  }
  function autoSum(A) { // resumen que se guarda y ve el cliente
    var R = A.reps, n = R.length || 1, val = R.filter(function (r) { return r.st === "ok"; }).length;
    function avg(key) { return R.reduce(function (a, r) { return a + r[key]; }, 0) / n; }
    return { ej: "sentadilla", n: R.length, val: val, bajada: avg("down"), subida: avg("up"), lateral: A.lateral,
      reps: R.map(function (r) { return { st: r.st, th: Math.round(r.th), kn: Math.round(r.kn), b: Math.round(r.down * 100) / 100, s: Math.round(r.up * 100) / 100 }; }) };
  }
  function autoView(s) {
    var tol = s.lateral ? 5 : 14;
    return h("div", { class: "tq-autov" }, [
      h("p", { class: "tq-autoh" }, [h("b", { text: s.val + " de " + s.n }), " repeticiones válidas · bajada media " + sf(s.bajada) + " s · subida " + sf(s.subida) + " s"]),
      h("ol", { class: "tq-autol" }, s.reps.map(function (r) {
        return h("li", { class: "st-" + r.st }, [h("b", { text: RST[r.st] }), " · " + repLine({ st: r.st, th: r.th, kn: r.kn }, tol).replace(/^Dudosa: /, "")]);
      }))]);
  }

  // ---------- editor del entrenador ----------
  function editor(o, env) {
    var frames = [], cur = -1, tool = "flecha", color = "rojo", temp = null, url = null, AUTO = null, autoChk = null;
    var ov = h("div", { class: "tq-ov", role: "dialog", "aria-modal": "true", "aria-label": "Analizar técnica" });
    var sheet = h("div", { class: "tq-sheet" }); ov.appendChild(sheet);
    function close() { if (url) URL.revokeObjectURL(url); if (ov.parentNode) ov.parentNode.removeChild(ov); document.body.classList.remove("tq-lock"); }
    sheet.appendChild(h("div", { class: "tq-top" }, [
      h("div", {}, [h("p", { class: "bkick", text: "Analizar técnica" }), h("h2", { text: o.ex.n })]),
      h("button", { class: "tq-x", type: "button", "aria-label": "Cerrar sin guardar", text: "✕", onclick: function () {
        if (!frames.length || window.confirm("¿Salir sin guardar?")) close(); } })]));
    var srcBox = h("div", { class: "tq-src" }), thumbs = h("div", { class: "tq-thumbs" }), edit = h("div", { class: "tq-edit", hidden: true });
    var nota = h("textarea", { rows: "3", placeholder: "Nota para el cliente: qué está bien y qué corregir" });
    var saveBtn = h("button", { class: "btn primary wide", type: "button", text: "Guardar y enviar al cliente", disabled: true });
    sheet.appendChild(srcBox); sheet.appendChild(thumbs); sheet.appendChild(edit);
    sheet.appendChild(h("label", { class: "tq-lab" }, ["Nota", nota]));
    sheet.appendChild(saveBtn);

    // 1. elegir archivo
    var file = h("input", { type: "file", accept: "video/*,image/*", class: "tq-file" });
    srcBox.appendChild(h("label", { class: "btn ghost wide tq-pick" }, ["📁 Elegir vídeo o foto", file]));
    srcBox.appendChild(h("p", { class: "meta", text: "Mejor grabado de lado y con el cuerpo entero a la vista. Los ángulos son aproximados (la cámara ve en 2D)." }));
    var media = h("div", { class: "tq-media" }); srcBox.appendChild(media);
    file.onchange = function () { var f = file.files && file.files[0]; if (f) loadFile(f); };
    function loadFile(f) {
      if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(f); media.innerHTML = "";
      if (/^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name)) {
        var im = new Image(); im.onload = function () { addFrame(grab(im, im.naturalWidth, im.naturalHeight)); }; im.onerror = function () { media.appendChild(h("p", { class: "tq-err", text: "No se puede abrir esta foto." })); }; im.src = url;
        return;
      }
      var v = h("video", { src: url, playsinline: true, muted: true, preload: "auto", class: "tq-video" });
      v.muted = true;
      var rg = h("input", { type: "range", min: "0", max: "0", step: "0.033", value: "0", "aria-label": "Momento del vídeo" });
      var tl = h("span", { class: "tq-time", text: "0,0 s" });
      function seek(t) { v.pause(); v.currentTime = Math.max(0, Math.min(v.duration || 0, t)); }
      v.addEventListener("loadedmetadata", function () { rg.max = String(v.duration || 0); seek(0.01); });
      v.addEventListener("timeupdate", function () { rg.value = String(v.currentTime); tl.textContent = v.currentTime.toFixed(1).replace(".", ",") + " s"; });
      v.addEventListener("error", function () { media.appendChild(h("p", { class: "tq-err", text: "Este navegador no puede abrir el vídeo. Prueba en Safari o pásalo a MP4." })); });
      rg.oninput = function () { seek(parseFloat(rg.value)); };
      var cap = h("button", { class: "btn primary", type: "button", text: "📸 Usar este fotograma" });
      cap.onclick = function () {
        if (frames.length >= MAXF) { if (o.flash) o.flash("Máximo " + MAXF + " fotogramas"); return; }
        if (!v.videoWidth) return; addFrame(grab(v, v.videoWidth, v.videoHeight), "");
      };
      media.appendChild(v);
      media.appendChild(h("div", { class: "tq-scrub" }, [
        h("button", { class: "btn ghost small", type: "button", text: "◀", "aria-label": "Fotograma anterior", onclick: function () { seek(v.currentTime - 1 / 30); } }),
        rg,
        h("button", { class: "btn ghost small", type: "button", text: "▶", "aria-label": "Fotograma siguiente", onclick: function () { seek(v.currentTime + 1 / 30); } })]));
      media.appendChild(h("div", { class: "tq-row" }, [tl, h("button", { class: "btn ghost small", type: "button", text: "▶ Reproducir", onclick: function () { v.paused ? v.play() : v.pause(); } }), cap]));
      if (SQ.test(o.ex.n || "")) media.appendChild(autoBox(v));
    }
    function autoBox(v) {
      var box = h("div", { class: "tq-auto" }), st = h("p", { class: "meta tq-status" }), out = h("div", {});
      var go = h("button", { class: "btn ghost wide", type: "button", text: "🤖 Análisis automático de repeticiones" });
      box.appendChild(h("p", { class: "tq-kick", text: "Análisis automático · prueba" }));
      box.appendChild(h("p", { class: "meta", text: "Cuenta las repeticiones, mide la profundidad y los tiempos. Tú decides qué se queda: el cliente solo ve lo que guardes." }));
      box.appendChild(go); box.appendChild(st); box.appendChild(out);
      go.onclick = function () {
        go.disabled = true; out.innerHTML = ""; st.textContent = "Cargando el detector… (la primera vez tarda unos segundos)";
        var fr = [], W = 0, H = 0, vw = v.videoWidth, vh = v.videoHeight;
        loadPose().then(function (pl) {
          var D = Math.min(v.duration || 0, 20); if (!D || !vw) throw new Error("vid");
          v.pause(); var ts = []; for (var t = 0; t <= D; t += 0.1) ts.push(t);
          return ts.reduce(function (p, t, i) {
            return p.then(function () { return seekTo(v, t); }).then(function () {
              var c = small(v, vw, vh, 640); W = c.width; H = c.height;
              var r = pl.detect(c), lm = r && r.landmarks && r.landmarks[0];
              fr.push({ t: t, lm: lm || null }); st.textContent = "Analizando… " + Math.round((i + 1) / ts.length * 100) + "%";
            });
          }, Promise.resolve());
        }).then(function () {
          var A = squatReps(fr, W, H); go.disabled = false; go.textContent = "↻ Repetir el análisis";
          if (!A.reps.length) { st.textContent = A.seen < 0.3 ? "No se ve bien el cuerpo en el vídeo (mejor de lado y entero)." : "No he encontrado ninguna repetición completa en este tramo."; AUTO = null; return; }
          st.textContent = ""; AUTO = A; show();
        }, function () { go.disabled = false; st.textContent = "No se ha podido hacer el análisis (¿sin conexión o vídeo ilegible?)."; });
        function show() {
          var A = AUTO, tol = A.lateral ? 5 : 14, s = autoSum(A); out.innerHTML = "";
          out.appendChild(h("p", { class: "tq-autoh" }, [h("b", { text: s.val + " de " + s.n }), " válidas · bajada media " + sf(s.bajada) + " s · subida " + sf(s.subida) + " s"]));
          if (!A.lateral) out.appendChild(h("p", { class: "tq-pend", text: "Ojo: no parece grabado justo de lado; las medidas llevan más margen (±14°)." }));
          A.reps.forEach(function (r, i) {
            var chips = h("div", { class: "tq-tools" }, ["ok", "warn", "bad"].map(function (k) {
              return h("button", { class: "tq-chip" + (r.st === k ? " on" : ""), type: "button", text: k === "ok" ? "Válida" : k === "warn" ? "Dudosa" : "No cuenta", onclick: function () { r.st = k; if (k === "warn") r.why = "la he marcado para revisarla"; show(); } });
            }));
            var use = h("button", { class: "btn ghost small", type: "button", text: "📸 Usar el fondo para dibujar" });
            use.onclick = function () {
              if (frames.length >= MAXF) { if (o.flash) o.flash("Máximo " + MAXF + " fotogramas"); return; }
              use.disabled = true; seekTo(v, r.tb).then(function () { addFrame(grab(v, vw, vh)); frames[cur].cap = "Repetición " + (i + 1) + " · " + RST[r.st]; capIn.value = frames[cur].cap; use.disabled = false; });
            };
            out.appendChild(h("div", { class: "tq-autor st-" + r.st }, [
              h("p", {}, [h("b", { text: (i + 1) + ". " + RST[r.st] }), h("br"), repLine(r, tol)]),
              h("p", { class: "meta", text: "Bajada " + sf(r.down) + " s · subida " + sf(r.up) + " s · tronco hasta " + nf(r.trunk) + "°" + (r.lock ? "" : " · no termina de extender") }),
              chips, use]));
          });
          autoChk = h("input", { type: "checkbox", checked: true });
          out.appendChild(h("label", { class: "tq-autochk" }, [autoChk, " Enseñar este resumen al cliente al guardar"]));
          saveBtn.disabled = false;
        }
      };
      return box;
    }
    if (env) {
      srcBox.querySelector(".tq-pick").hidden = true;
      var st0 = h("p", { class: "meta", text: "Cargando lo que te ha enviado…" }); srcBox.insertBefore(st0, media);
      if (env.nota) srcBox.insertBefore(h("p", { class: "tq-nota", text: "Te pregunta: «" + env.nota + "»" }), st0);
      o.sb.storage.from("nutri").createSignedUrl(env.p, 3600).then(function (r) {
        if (!r || !r.data || !r.data.signedUrl) throw new Error("sin enlace");
        return fetch(r.data.signedUrl).then(function (x) { if (!x.ok) throw new Error("descarga"); return x.blob(); });
      }).then(function (b) {
        st0.remove(); var ext = (env.p.match(/\.([a-z0-9]+)$/i) || [])[1] || "";
        loadFile(new File([b], "envio." + ext, { type: b.type || (env.tipo === "foto" ? "image/jpeg" : "video/mp4") }));
      }, function () { st0.textContent = "No se ha podido descargar. Revisa la conexión."; });
    }

    // 2. fotogramas
    function addFrame(base) {
      frames.push({ base: base, draw: [], pose: null, side: "L", showPose: true, showAng: true, cap: "" });
      cur = frames.length - 1; refreshThumbs(); openFrame(); saveBtn.disabled = false;
      detect(frames[cur]);
    }
    function refreshThumbs() {
      thumbs.innerHTML = "";
      frames.forEach(function (F, i) {
        var t = document.createElement("canvas"); t.width = 120; t.height = Math.round(120 * F.base.height / F.base.width); paint(F, t);
        thumbs.appendChild(h("button", { class: "tq-th" + (i === cur ? " on" : ""), type: "button", "aria-label": "Fotograma " + (i + 1), onclick: function () { cur = i; refreshThumbs(); openFrame(); } }, [t, h("span", { text: String(i + 1) })]));
      });
      if (frames.length) thumbs.insertBefore(h("p", { class: "tq-hint", text: "Fotogramas (" + frames.length + " de " + MAXF + ")" }), thumbs.firstChild);
    }
    var cv = h("canvas", { class: "tq-cv" }), status = h("p", { class: "meta tq-status" }), capIn = h("input", { type: "text", placeholder: "Qué se ve en este fotograma (opcional)" });
    capIn.oninput = function () { if (frames[cur]) frames[cur].cap = capIn.value; };
    function chip(txt, on, fn) { return h("button", { class: "tq-chip" + (on ? " on" : ""), type: "button", text: txt, onclick: fn }); }
    var bar = h("div", { class: "tq-tools" });
    function tools() {
      var F = frames[cur]; bar.innerHTML = "";
      [["flecha", "↗ Flecha"], ["linea", "／ Línea"], ["angulo", "∠ Ángulo"], ["texto", "T Texto"]].forEach(function (t) {
        bar.appendChild(chip(t[1], tool === t[0], function () { tool = t[0]; temp = null; tools(); redraw(); }));
      });
      Object.keys(COL).forEach(function (k) {
        var b = chip("", color === k, function () { color = k; tools(); }); b.style.background = COL[k]; b.setAttribute("aria-label", "Color " + k); b.classList.add("tq-col"); bar.appendChild(b);
      });
      bar.appendChild(chip("↶ Deshacer", false, function () { temp = null; F.draw.pop(); redraw(); }));
      bar.appendChild(chip("🦴 Esqueleto", F.pose && F.showPose, function () { if (!F.pose) { detect(F); return; } F.showPose = !F.showPose; tools(); redraw(); }));
      if (F.pose) {
        bar.appendChild(chip("° Ángulos", F.showAng, function () { F.showAng = !F.showAng; tools(); redraw(); }));
        bar.appendChild(chip("⇄ Otro lado", false, function () { F.side = F.side === "L" ? "R" : "L"; redraw(); }));
      }
      bar.appendChild(chip("🗑 Quitar fotograma", false, function () {
        frames.splice(cur, 1); cur = frames.length - 1; refreshThumbs(); saveBtn.disabled = !frames.length;
        if (cur < 0) { edit.hidden = true; } else openFrame();
      }));
    }
    function redraw() { if (frames[cur]) { paint(frames[cur], cv, temp); refreshThumbs(); } }
    function openFrame() {
      var F = frames[cur]; edit.hidden = false; edit.innerHTML = "";
      cv.width = F.base.width; cv.height = F.base.height; temp = null; cv.style.width = "min(100%, " + (72 * F.base.width / F.base.height).toFixed(2) + "vh)";
      capIn.value = F.cap; tools();
      edit.appendChild(bar); edit.appendChild(cv); edit.appendChild(status); edit.appendChild(capIn);
      status.textContent = F.pose ? "" : F.busy ? "Buscando el esqueleto…" : "";
      paint(F, cv);
    }
    function detect(F) {
      F.busy = true; if (frames[cur] === F) status.textContent = "Buscando el esqueleto… (la primera vez tarda unos segundos)";
      loadPose().then(function (pl) {
        var r = pl.detect(F.base); F.busy = false;
        var lm = r && r.landmarks && r.landmarks[0];
        if (!lm) { F.noPose = true; if (frames[cur] === F) status.textContent = "No se ve el cuerpo con claridad: dibuja tú encima."; return; }
        F.pose = lm; F.side = bestSide(lm);
        if (frames[cur] === F) { status.textContent = ""; tools(); redraw(); }
      }, function () { F.busy = false; if (frames[cur] === F) status.textContent = "No se ha podido cargar el detector de esqueleto (¿sin conexión?). Puedes dibujar igual."; });
    }
    function pt(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; }
    var downAt = null;
    cv.addEventListener("pointerdown", function (e) {
      var F = frames[cur]; if (!F) return; e.preventDefault(); var p = pt(e);
      if (tool === "texto") {
        var t = window.prompt("Texto para el fotograma"); if (t && t.trim()) { F.draw.push({ k: "texto", c: color, p: [p], t: t.trim() }); redraw(); } return;
      }
      if (tool === "angulo") {
        if (!temp || temp.k !== "angulo") temp = { k: "angulo", c: color, p: [] };
        temp.p.push(p); if (temp.p.length === 3) { F.draw.push(temp); temp = null; }
        redraw(); return;
      }
      downAt = p; temp = { k: tool, c: color, p: [p, p] }; try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    });
    cv.addEventListener("pointermove", function (e) { if (!downAt || !temp) return; e.preventDefault(); temp.p[1] = pt(e); paint(frames[cur], cv, temp); });
    function up(e) {
      if (!downAt || !temp) return; var F = frames[cur], a = temp.p[0], b = temp.p[1];
      if (Math.hypot(b.x - a.x, b.y - a.y) > cv.width / 40) F.draw.push(temp);
      temp = null; downAt = null; redraw();
    }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);

    // 3. guardar: se suben solo los fotogramas ya dibujados
    saveBtn.onclick = function () {
      if (!frames.length && !(AUTO && autoChk && autoChk.checked)) return;
      saveBtn.disabled = true; saveBtn.textContent = "Guardando…";
      var aid = Date.now().toString(36), base = o.client.id + "/tecnica/" + aid + "-";
      Promise.all(frames.map(function (F, i) {
        var c = document.createElement("canvas"); c.width = F.base.width; c.height = F.base.height; paint(F, c);
        return new Promise(function (r) { c.toBlob(r, "image/jpeg", 0.85); }).then(function (blob) {
          var p = base + (i + 1) + ".jpg";
          return o.sb.storage.from("nutri").upload(p, blob, { upsert: true, contentType: "image/jpeg" }).then(function (r) {
            if (r && r.error) throw r.error; URLS[p] = URL.createObjectURL(blob); return { p: p, t: (F.cap || "").trim() };
          });
        });
      })).then(function (fotos) {
        o.plan.tecnica = o.plan.tecnica || {};
        var L = o.plan.tecnica[o.ex.id] = o.plan.tecnica[o.ex.id] || [];
        var rec = { id: aid, fecha: iso(), n: o.ex.n, nota: nota.value.trim(), fotos: fotos };
        if (AUTO && autoChk && autoChk.checked) rec.auto = autoSum(AUTO);
        L.unshift(rec);
        return o.save();
      }).then(function () {
        if (!env) return;
        // el original del cliente se borra: solo quedan los fotogramas dibujados
        return editEnv(o.sb, o.client.id, function (L2) { L2.forEach(function (x) { if (x.id === env.id) { x.estado = "revisado"; x.rev = aid; x.cerrado = iso(); } }); })
          .then(function () { return o.sb.storage.from("nutri").remove([env.p]).then(function () {}, function () {}); }, function () {});
      }).then(function () { close(); if (o.flash) o.flash("Revisión guardada. El cliente ya la ve en el ejercicio."); o.rerender(); },
        function () { saveBtn.disabled = false; saveBtn.textContent = "Guardar y enviar al cliente"; if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); });
    };

    document.body.appendChild(ov); document.body.classList.add("tq-lock");
  }

  window.EYLTecnica = { block: block, tag: tag, consentCard: consentCard, pendingCard: pendingCard };
})();
