/* ENTRENA YOUR LIFE · «Tus primeros pasos»: lo que le falta por hacer a un cliente nuevo, sin quitarle el acceso al entreno.
   Cada paso se marca solo con lo que ya hay guardado. Lo marcado a mano va en nutri_cliente.data.primeros (leyendo y combinando).
   Sale a los clientes dados de alta desde DESDE, o si el entrenador lo activa (planes.data.primeros).
   La prueba de movimiento solo aparece si el entrenador la pide (planes.data.pruebaMov). */
(function () {
  "use strict";
  var DESDE = "2027-01-01", PRUEBA = "../simulador/cliente/";
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (a) {
      if (a === "text") e.textContent = attrs[a];
      else if (a === "class") e.className = attrs[a];
      else if (a.slice(0, 2) === "on") e.addEventListener(a.slice(2), attrs[a]);
      else if (attrs[a] !== null && attrs[a] !== undefined && attrs[a] !== false) e.setAttribute(a, attrs[a]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function instalada() {
    return !!(window.navigator.standalone || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches));
  }
  function lee(sb, tabla, id) {
    return sb.from(tabla).select("data").eq("cliente_id", id).maybeSingle().then(function (r) {
      if (r.error) throw r.error; return (r.data && r.data.data) || {};
    });
  }
  function marca(sb, id, clave, valor) {
    return lee(sb, "nutri_cliente", id).then(function (d) {
      var p = Object.assign({}, d.primeros); p[clave] = valor;
      return sb.from("nutri_cliente").upsert({ cliente_id: id, data: Object.assign({}, d, { primeros: p }) }).then(function (r) { if (r.error) throw r.error; });
    });
  }
  function hayPrueba(sb, id, d) {
    if (d.movilidad) return Promise.resolve(true);
    var cubo = sb.storage.from("nutri"), base = id + "/movilidad";
    return cubo.list(base).then(function (r) {
      var l = (r && r.data) || [];
      return Promise.all(l.map(function (c) {
        return cubo.list(base + "/" + c.name).then(function (f) { return ((f && f.data) || []).some(function (x) { return x.name === "envio.json"; }); });
      })).then(function (v) { return v.indexOf(true) >= 0; });
    }).catch(function () { return false; });
  }
  /* Lista de pasos a partir de lo guardado. Sin DOM. */
  function pasos(d, plan, o) {
    var e = d.entrevistaCli || {}, p = d.primeros || {};
    var fotos = d.fotos && Object.keys(d.fotos).length > 0;
    var l = [
      { k: "clave", t: "Cambia tu contraseña", x: "Para que solo tú entres en tu cuenta.", ok: !o.debeCambiar },
      { k: "entrevista", t: "Rellena la entrevista inicial", x: "Con ella se prepara tu plan y se cuida tu salud.", ok: !!d.entrevistaFecha || e.estado === "enviada" || e.estado === "validada", b: "Rellenar" },
      { k: "icono", t: "Pon la app en tu pantalla de inicio", x: "En el iPhone, abre esta página en Safari, toca Compartir y «Añadir a pantalla de inicio».", ok: !!o.instalada || !!p.icono, b: "Ya la tengo" },
      { k: "medidas", t: "Apunta tu peso y tus medidas", x: "Es el punto de partida para ver cómo avanzas.", ok: !!((d.pesos || []).length && (d.perim || []).length), b: "Apuntar" },
      { k: "fotos", t: "Sube tus fotos (opcional)", x: "Frente, perfil y espalda, con la misma luz.", ok: fotos || p.fotos === "no", b: "Subir", b2: "Prefiero no" }
    ];
    if (plan && plan.pruebaMov) l.push({ k: "prueba", t: "Haz la prueba de movimiento",
      x: "4 vídeos cortos de perfil, con el móvil quieto y el cuerpo entero a la vista. La página te guía uno a uno.", ok: !!o.prueba, b: "Hacer la prueba" });
    l.push({ k: "tecnica", t: "Decide si quieres revisión de técnica", x: "Acepta o rechaza enviar vídeos de tus ejercicios. Tienes la pregunta más abajo, en «Entreno».", ok: !!d.consTecnica });
    return l;
  }
  function esNuevo(client, plan) { return !!(plan && plan.primeros) || String((client && client.created_at) || "") >= DESDE; }

  // ---- cliente ----
  function card(o) {
    var box = h("section", { class: "card pasos", hidden: true });
    if (!o.sb || !o.client || !esNuevo(o.client, o.plan)) return box;
    var id = o.client.id;
    Promise.all([lee(o.sb, "nutri_cliente", id), lee(o.sb, "nutri_plan", id)]).then(function (r) {
      var d = Object.assign({}, r[1], r[0]);
      return (o.plan && o.plan.pruebaMov ? hayPrueba(o.sb, id, d) : Promise.resolve(false)).then(function (prueba) { pinta(d, prueba); });
    }).catch(function () {});
    function pinta(d, prueba) {
      var l = pasos(d, o.plan, { debeCambiar: o.client.must_change_password, instalada: instalada(), prueba: prueba });
      var hechos = l.filter(function (s) { return s.ok; }).length;
      box.innerHTML = "";
      if (hechos === l.length) { box.hidden = true; return; }
      function guarda(clave, valor, b) {
        b.disabled = true;
        marca(o.sb, id, clave, valor).then(function () { var c = Object.assign({}, d.primeros); c[clave] = valor; d.primeros = c; pinta(d, prueba); },
          function () { b.disabled = false; if (o.flash) o.flash("No se ha guardado. Revisa la conexión."); });
      }
      function boton(texto, fn, cls) { var b = h("button", { class: "btn " + (cls || "primary"), type: "button", text: texto }); b.onclick = function () { fn(b); }; return b; }
      var items = l.map(function (s) {
        var bts = [];
        if (!s.ok) {
          if (s.k === "icono") bts.push(boton(s.b, function (b) { guarda("icono", true, b); }, "ghost"));
          else if (s.k === "prueba") bts.push(h("a", { class: "btn primary", href: PRUEBA, text: s.b }));
          else if (s.b && o.ir) bts.push(boton(s.b, function () { o.ir(s.k); }));
          if (s.k === "fotos") bts.push(boton(s.b2, function (b) { guarda("fotos", "no", b); }, "ghost"));
        }
        return h("li", { class: s.ok ? "hecho" : "" }, [
          h("div", { class: "pasot", text: (s.ok ? "✅ " : "⬜ ") + s.t }),
          s.ok ? null : h("p", { class: "meta", text: s.x }),
          bts.length ? h("div", { class: "avisobtns" }, bts) : null
        ]);
      });
      box.appendChild(h("p", { class: "tkick", text: "👋 Tus primeros pasos · " + hechos + " de " + l.length }));
      box.appendChild(h("p", { class: "meta", text: "Puedes ver y hacer tu entreno desde ya. Completa esto cuando puedas." }));
      box.appendChild(h("ul", null, items));
      box.hidden = false;
    }
    return box;
  }

  // ---- entrenador: cómo va y pedirle la prueba ----
  function coachCard(o) {
    var box = h("section", { class: "card pasos coach" }), id = o.client.id, plan = o.plan, nuevo = esNuevo(o.client, plan);
    box.appendChild(h("p", { class: "tkick", text: "👋 Primeros pasos de " + (o.client.nombre || "el cliente") }));
    var estado = h("p", { class: "meta", text: nuevo ? "Comprobando…" : "No los ve: es un cliente anterior." });
    box.appendChild(estado);
    if (nuevo) lee(o.sb, "nutri_cliente", id).then(function (d) {
      return lee(o.sb, "nutri_plan", id).then(function (pl) {
        var todo = Object.assign({}, pl, d);
        return hayPrueba(o.sb, id, todo).then(function (prueba) {
          var l = pasos(todo, plan, { debeCambiar: o.client.must_change_password, instalada: false, prueba: prueba });
          var faltan = l.filter(function (s) { return !s.ok; });
          estado.textContent = faltan.length ? "Le falta: " + faltan.map(function (s) { return s.t.toLowerCase(); }).join("; ") + "." : "Lo tiene todo hecho.";
        });
      });
    }).catch(function () { estado.textContent = "No se ha podido comprobar."; });
    function conmuta(clave, si, no) {
      var b = h("button", { class: "btn ghost", type: "button", text: plan[clave] ? no : si });
      b.onclick = function () {
        var antes = plan[clave]; if (antes) delete plan[clave]; else plan[clave] = true;
        b.disabled = true;
        o.save().then(function () { o.rerender(); }, function () { if (antes) plan[clave] = antes; else delete plan[clave]; b.disabled = false; if (o.flash) o.flash("No se ha guardado."); });
      };
      return b;
    }
    var bts = [];
    if (String(o.client.created_at || "") < DESDE) bts.push(conmuta("primeros", "Enseñarle los primeros pasos", "Dejar de enseñárselos"));
    if (nuevo) bts.push(conmuta("pruebaMov", "Pedirle la prueba de movimiento", "Quitar la prueba de movimiento"));
    box.appendChild(h("div", { class: "avisobtns" }, bts));
    return box;
  }

  window.EYLPrimeros = { card: card, coachCard: coachCard, pasos: pasos, esNuevo: esNuevo };
})();
