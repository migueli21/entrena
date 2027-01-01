/* ENTRENA YOUR LIFE · «Tu movimiento»: el informe de la prueba de 4 vídeos.
   Lo escribe el entrenador desde el simulador en nutri_cliente.data.movilidad.informe; aquí solo se lee y se pinta. */
(function () {
  "use strict";
  var MOV_APP = window.EYLMov;
  var DATOS = {}, PIDE = {};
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
  function fmt(s) { try { return new Date(s + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "long" }); } catch (e) { return s; } }
  function lee(sb, id) {
    if (!PIDE[id]) PIDE[id] = sb.from("nutri_cliente").select("data").eq("cliente_id", id).maybeSingle().then(function (r) {
      if (r.error) throw r.error;
      var m = r.data && r.data.data && r.data.data.movilidad;
      DATOS[id] = (m && m.informe) || null;
      return DATOS[id];
    }).catch(function (e) { delete PIDE[id]; throw e; });
    return PIDE[id];
  }
  /* Vídeos de movilidad que van primero, según el informe. */
  function prio(id) {
    var inf = DATOS[id], out = [];
    ((inf && inf.mejorar) || []).forEach(function (m) { (m.movilidad || []).forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); }); });
    return out;
  }
  function nombreMov(v) {
    var m = MOV_APP && MOV_APP.CAT.filter(function (x) { return x.id === v; })[0];
    return m ? m.n : "";
  }
  function lista(titulo, items) {
    return items.length ? h("div", null, [h("p", { class: "tkick", text: titulo }), h("ul", { class: "movlista" }, items)]) : null;
  }
  function pinta(inf) {
    var mejorar = (inf.mejorar || []).map(function (m) {
      var videos = (m.movilidad || []).map(nombreMov).filter(Boolean);
      return h("div", { class: "movarea" }, [
        h("h3", { text: m.nombre }),
        m.adaptar ? h("p", null, [h("b", { text: "Hoy: " }), m.adaptar]) : null,
        m.ganar ? h("p", null, [h("b", { text: "Para ganar recorrido: " }), m.ganar]) : null,
        videos.length ? h("p", null, [h("b", { text: "Movilidad: " }), videos.join(", ") + ". Te sale aquí, en «Antes de empezar»."]) : null
      ]);
    });
    var ej = inf.ejercicios || [];
    function grupo(estado) { return ej.filter(function (e) { return e.estado === estado; }); }
    return [
      lista("✅ Lo que haces bien", (inf.bien || []).map(function (b) { return h("li", { text: b.nombre }); })),
      mejorar.length ? h("div", null, [h("p", { class: "tkick", text: "🎯 Lo que vamos a mejorar" })].concat(mejorar)) : null,
      lista("🤝 Lo vemos juntos", (inf.dolor || []).map(function (d) { return h("li", { text: d.nombre + ": te ha molestado, lo miramos antes de proponerte nada." }); })),
      lista("🏋️ Tal cual", grupo("ok").map(function (e) { return h("li", { text: e.nombre }); })),
      lista("🔧 Con este ajuste", grupo("ajuste").map(function (e) { return h("li", { text: e.nombre + (e.ajuste ? ": " + e.ajuste : "") }); })),
      lista("⏳ De momento no", grupo("no").map(function (e) { return h("li", { text: e.nombre }); })),
      inf.nota ? h("p", { class: "avisotxt", text: inf.nota }) : null,
      inf.proxima ? h("p", { class: "meta", text: "Repetimos la prueba hacia el " + fmt(inf.proxima) + "." }) : null
    ];
  }
  /* Tarjeta de Entreno. alLlegar() se llama una vez, cuando hay vídeos que priorizar. */
  function card(o) {
    var box = h("section", { class: "card movinf", hidden: true });
    if (!o.sb || !o.client) return box;
    var id = o.client.id, primera = !PIDE[id];
    function monta(inf) {
      if (!inf) return;
      var clave = "eyl-mov-visto-" + id, visto = null;
      try { visto = localStorage.getItem(clave); } catch (e) {}
      var tit = h("summary", null, [h("span", { text: "🧍 Tu movimiento · " + fmt(inf.fecha) }), visto === inf.id || o.coach ? null : h("b", { class: "movnuevo", text: "NUEVO" })]);
      var det = h("details", null, [tit].concat(pinta(inf)));
      det.addEventListener("toggle", function () {
        if (!det.open || o.coach) return;
        try { localStorage.setItem(clave, inf.id); } catch (e) {}
        var n = det.querySelector(".movnuevo"); if (n) n.remove();
      });
      box.appendChild(det); box.hidden = false;
    }
    if (DATOS[id] !== undefined) monta(DATOS[id]);
    else lee(o.sb, id).then(function (inf) {
      monta(inf);
      if (primera && prio(id).length && o.alLlegar) o.alLlegar();
    }, function () {});
    return box;
  }
  window.EYLMovimiento = { card: card, prio: prio };
})();
