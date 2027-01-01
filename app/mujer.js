/* ENTRENA YOUR LIFE · Salud de la mujer: cuatro preguntas y avisos. No diagnostica.
   Respuestas en nutri_cliente.data.salud = {abundante, orina, sop, endo, fecha} (leyendo y combinando).
   Regla ausente: más de 3 meses con ciclos regulares o 6 con irregulares (ASRM 2024); sin contar embarazo, posparto,
   menopausia, anticonceptivo ni 45 años o más (corte práctico).
   Fuentes: REDs (COI 2023, doi:10.1136/bjsports-2023-106994) · hierro (JAMA 2025, doi:10.1001/jama.2025.0452) ·
   suelo pélvico (doi:10.1177/19417381231195305) · SOP (guía 2023, doi:10.1210/clinem/dgad463).
   Endometriosis: criterio práctico. */
(function () {
  "use strict";
  var PREG = [
    { k: "abundante", t: "¿Tu regla es tan abundante que te condiciona el día?", o: [["no", "No"], ["si", "Sí"]] },
    { k: "orina", t: "¿Se te escapa la orina al saltar, toser o levantar peso?", o: [["no", "No"], ["aveces", "A veces"], ["si", "Sí"]] },
    { k: "sop", t: "¿Te han diagnosticado ovario poliquístico?", o: [["no", "No"], ["si", "Sí"]] },
    { k: "endo", t: "¿Te han diagnosticado endometriosis?", o: [["no", "No"], ["si", "Sí"]] }
  ];
  var CONSEJO = {
    abundante: "Regla abundante: coméntalo con tu médico y pide una analítica con ferritina. El hierro bajo cansa aunque no haya anemia. No tomes suplementos de hierro por tu cuenta.",
    orina: "Escapes de orina: es frecuente y se puede mejorar con ejercicios de suelo pélvico. Si sigue, pide cita con fisio de suelo pélvico, y dile a tu entrenador en qué ejercicios te pasa.",
    sop: "Ovario poliquístico: la fuerza y el cardio forman parte del tratamiento. Mantén tu entreno y el seguimiento con tu médico.",
    endo: "Endometriosis: los días de dolor baja peso o series, sin dejarlo a cero si te encuentras capaz, y sigue las indicaciones de tu médico."
  };
  var CORTO = { abundante: "regla abundante", orina: "escapes de orina", sop: "ovario poliquístico", endo: "endometriosis" };

  function dias(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5); }
  function hoy() { var d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
  /* null, o {dias} / {sinRegla:true} si conviene ir al médico. Sin DOM. */
  function falta(d, fecha) {
    var e = (d.entrevistaCli && d.entrevistaCli.data) || {}, k = d.ciclo || {}, et = (d.etapa && d.etapa.tipo) || e.situacion;
    if ((d.sexo || e.sexo) !== "m") return null;
    if (k.anticonceptivo || e.anticonceptivo === "si") return null;
    if (et === "embarazo" || et === "posparto" || et === "menopausia") return null;
    if (+(e.edad || d.edad || 0) >= 45) return null;
    var st = (k.hist || []).concat(k.inicio ? [k.inicio] : []).filter(Boolean).sort(), ult = st[st.length - 1];
    if (!ult) return e.cicloRegular === "na" ? { sinRegla: true } : null;
    var n = dias(ult, fecha || hoy()), tope = k.regular === false || e.cicloRegular === "no" ? 180 : 90;
    return n > tope ? { dias: n } : null;
  }

  /* La pregunta de la regla abundante solo tiene sentido si hay regla. */
  function hayRegla(d) {
    var e = (d.entrevistaCli && d.entrevistaCli.data) || {}, et = d.etapa || {}, t = et.tipo || e.situacion;
    if (t === "embarazo") return false;
    if (t === "menopausia") return !(/^post/.test(et.estadio || "") || et.meno === "post");
    if (t === "posparto") { var k = d.ciclo || {}; return !!(k.inicio && (!et.parto || k.inicio > et.parto)); }
    return true;
  }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (a) {
      if (a === "text") e.textContent = attrs[a];
      else if (a === "class") e.className = attrs[a];
      else if (attrs[a] !== null && attrs[a] !== undefined && attrs[a] !== false) e.setAttribute(a, attrs[a]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function lee(sb, tabla, id) {
    return sb.from(tabla).select("data").eq("cliente_id", id).maybeSingle().then(function (r) {
      if (r.error) throw r.error; return (r.data && r.data.data) || {};
    });
  }
  function todo(sb, id) {
    return Promise.all([lee(sb, "nutri_plan", id), lee(sb, "nutri_cliente", id)]).then(function (r) { return Object.assign({}, r[0], r[1]); });
  }
  function textoFalta(f) {
    return f.sinRegla ? "Has indicado que no tienes la regla. Si no es por anticonceptivo, embarazo o menopausia, pide cita con tu médico."
      : "Llevas " + f.dias + " días sin apuntar la regla. Si es porque no te ha bajado, pide cita con tu médico (descarta primero un embarazo). Si te bajó y no la apuntaste, márcala en «Mi ciclo».";
  }

  /* cliente: en «Mi ciclo» (preguntas y avisos) o, con soloAviso, en «Hoy» (solo la regla ausente) */
  function card(o) {
    var box = h("section", { class: "card salud", hidden: true });
    if (!o.sb || !o.client) return box;
    var id = o.client.id;
    todo(o.sb, id).then(pinta).catch(function () {});
    function pinta(d, editar) {
      var f = o.sinAviso ? null : falta(d), s = d.salud;
      var preg = PREG.filter(function (p) { return p.k !== "abundante" || hayRegla(d); });
      box.innerHTML = ""; box.hidden = true;
      if (f) {
        box.appendChild(h("p", { class: "tkick", text: "⚠️ Tu regla" }));
        box.appendChild(h("p", { text: textoFalta(f) }));
        box.hidden = false;
      }
      if (o.soloAviso) return;
      box.hidden = false;
      box.appendChild(h("p", { class: "tkick", text: "🩺 Para cuidarte mejor" }));
      if (!s || editar === true) {
        var resp = Object.assign({}, s);
        box.appendChild(h("p", { class: "meta", text: "Unas preguntas rápidas. Solo las veis tú y tu entrenador." }));
        var guardar = h("button", { class: "btn primary", type: "button", text: "Guardar" });
        function comprueba() { guardar.disabled = preg.some(function (p) { return !resp[p.k]; }); }
        preg.forEach(function (p) {
          var ops = p.o.map(function (x) {
            var b = h("button", { type: "button", class: "btn " + (resp[p.k] === x[0] ? "primary" : "ghost"), "aria-pressed": String(resp[p.k] === x[0]), text: x[1] });
            b.onclick = function () {
              resp[p.k] = x[0];
              [].forEach.call(b.parentNode.children, function (c) { var si = c === b; c.className = "btn " + (si ? "primary" : "ghost"); c.setAttribute("aria-pressed", String(si)); });
              comprueba();
            };
            return b;
          });
          box.appendChild(h("div", { class: "preg" }, [h("p", { text: p.t }), h("div", { class: "avisobtns" }, ops)]));
        });
        comprueba();
        guardar.onclick = function () {
          guardar.disabled = true; resp.fecha = hoy();
          lee(o.sb, "nutri_cliente", id).then(function (n) {
            return o.sb.from("nutri_cliente").upsert({ cliente_id: id, data: Object.assign({}, n, { salud: resp }) }).then(function (r) { if (r.error) throw r.error; });
          }).then(function () { d.salud = resp; pinta(d); }, function () { guardar.disabled = false; if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); });
        };
        box.appendChild(guardar);
        return;
      }
      var si = preg.filter(function (p) { return s[p.k] && s[p.k] !== "no"; });
      if (!si.length) box.appendChild(h("p", { class: "meta", text: "Respuestas guardadas. Si algo cambia, actualízalas." }));
      si.forEach(function (p) { box.appendChild(h("p", { text: CONSEJO[p.k] })); });
      var cambiar = h("button", { class: "btn ghost", type: "button", text: "Cambiar respuestas" });
      cambiar.onclick = function () { pinta(d, true); };
      box.appendChild(cambiar);
    }
    return box;
  }

  /* entrenador: solo sale si hay algo que mirar */
  function coachCard(o) {
    var box = h("section", { class: "card salud coach", hidden: true });
    if (!o.sb || !o.client) return box;
    todo(o.sb, o.client.id).then(function (d) {
      var f = falta(d), s = d.salud || {}, l = PREG.filter(function (p) { return s[p.k] && s[p.k] !== "no"; }).map(function (p) { return CORTO[p.k]; });
      if (f) l.unshift(f.sinRegla ? "no tiene la regla" : f.dias + " días sin apuntar la regla");
      if (!l.length) return;
      box.appendChild(h("p", { class: "tkick", text: "🩺 Salud de " + (o.client.nombre || "la clienta") }));
      box.appendChild(h("p", { text: l.join(" · ") }));
      box.hidden = false;
    }).catch(function () {});
    return box;
  }

  window.EYLMujer = { card: card, coachCard: coachCard, falta: falta, hayRegla: hayRegla };
})();
