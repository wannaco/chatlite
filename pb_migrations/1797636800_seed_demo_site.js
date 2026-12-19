/// <reference path="../pb_data/types.d.ts" />
// Seed the demo site (mayorga-demo) so a fresh container is usable without setup.py.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1137538920");

  try {
    app.findFirstRecordByData("chat_sites", "site_key", "mayorga-demo");
    return; // already seeded
  } catch (err) {
    // not found -> create it
  }

  const rec = new Record(collection);
  rec.set("name", "Mayorga Autopartes");
  rec.set("site_key", "mayorga-demo");
  rec.set("greeting", "¡Hola! 👋 ¿En qué te podemos ayudar? Si buscás un repuesto, contanos marca, modelo y año.");
  rec.set("away_message", "Estamos fuera de horario. Dejanos tu correo o escribinos por WhatsApp y te respondemos a primera hora.");
  rec.set("whatsapp", "50361813470");
  rec.set("accent", "#FF4B12");
  rec.set("timezone", "America/El_Salvador");
  rec.set("utc_offset", -6);
  rec.set("lang", "es");
  rec.set("hours", {
    "1": [["08:00", "18:00"]],
    "2": [["08:00", "18:00"]],
    "3": [["08:00", "18:00"]],
    "4": [["08:00", "18:00"]],
    "5": [["08:00", "18:00"]],
    "6": [["08:00", "13:00"]],
    "0": [],
  });
  rec.set("rules", [
    {
      match: ["precio", "cuánto", "cuanto", "cotizar", "cotización", "cotizacion", "cuesta"],
      reply: "¡Con gusto te cotizamos! Mandanos marca, modelo, año y la pieza — o tocá «Seguir por WhatsApp» acá abajo.",
      tag: "pricing",
    },
    {
      match: ["horario", "abierto", "hora", "atienden"],
      reply: "Atendemos de lunes a viernes de 8:00 a 18:00 y sábados de 8:00 a 13:00.",
      tag: "hours",
    },
    {
      match: ["envío", "envio", "enviar", "domicilio", "entrega"],
      reply: "Entregamos en San Salvador en 24–48 h y enviamos a todo el país. ¿A qué lugar lo necesitás?",
      tag: "shipping",
    },
  ]);
  rec.set("bot_enabled", true);
  rec.set("enabled", true);
  rec.set("menu", {
      "prompt": "¿Qué necesitás? Elegí una opción:",
      "home_keywords": [
          "menu",
          "menú",
          "inicio"
      ],
      "handoff_message": "Te paso con una persona del equipo — en breve te respondemos por acá.",
      "items": [
          {
              "key": "cotizar",
              "label": "Cotizar un repuesto",
              "reply": "¡Con gusto! Mandanos marca, modelo y año de tu carro y qué repuesto necesitás.",
              "tag": "pricing"
          },
          {
              "key": "horario",
              "label": "Horario y ubicación",
              "reply": "Atendemos de lunes a viernes de 8:00 a 18:00 y sábados de 8:00 a 13:00.",
              "tag": "hours"
          },
          {
              "key": "envios",
              "label": "Envíos y entregas",
              "reply": "Entregamos en San Salvador en 24–48 h y enviamos a todo el país.",
              "tag": "shipping"
          },
          {
              "key": "humano",
              "label": "Hablar con una persona",
              "handoff": true
          }
      ]
  });

  app.save(rec);
}, (app) => {
  try {
    const rec = app.findFirstRecordByData("chat_sites", "site_key", "mayorga-demo");
    app.delete(rec);
  } catch (err) {
    // nothing to roll back
  }
});
