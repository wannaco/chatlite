/// <reference path="../pb_data/types.d.ts" />
// Seed one neutral starter site (site_key "example") so a fresh container is
// usable without setup.py. No WhatsApp number and no office hours (= always
// open): the owner fills those in from the inbox settings.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1137538920");

  for (const key of ["example", "mayorga-demo"]) {
    try {
      app.findFirstRecordByData("chat_sites", "site_key", key);
      return; // a starter site already exists
    } catch (err) {
      // not found -> keep looking
    }
  }

  const rec = new Record(collection);
  rec.set("name", "Example site");
  rec.set("site_key", "example");
  rec.set("greeting", "Hi! 👋 How can we help you today?");
  rec.set("away_message", "We're closed right now. Leave your email or phone number and we'll get back to you as soon as we're open.");
  rec.set("whatsapp", "");
  rec.set("accent", "#FF4B12");
  rec.set("timezone", "UTC");
  rec.set("utc_offset", 0);
  rec.set("lang", "en");
  rec.set("rules", [
    {
      match: ["price", "prices", "cost", "quote", "how much"],
      reply: "Happy to help with prices. Tell us what you need and we'll get back to you with a quote.",
      tag: "pricing",
    },
    {
      match: ["hours", "open", "opening", "closed"],
      reply: "Leave your question here and we'll answer as soon as we can.",
      tag: "hours",
    },
  ]);
  rec.set("bot_enabled", true);
  rec.set("enabled", true);
  rec.set("menu", {
    prompt: "What can we help you with?",
    home_keywords: ["menu", "start"],
    handoff_message: "Connecting you with someone from the team. We'll reply here shortly.",
    items: [
      { key: "prices", label: "Prices and quotes", reply: "Tell us what you need and we'll get back to you with a quote.", tag: "pricing" },
      { key: "hours", label: "Opening hours", reply: "Leave your question here and we'll answer as soon as we can.", tag: "hours" },
      { key: "person", label: "Talk to a person", handoff: true },
    ],
  });

  app.save(rec);
}, (app) => {
  try {
    const rec = app.findFirstRecordByData("chat_sites", "site_key", "example");
    app.delete(rec);
  } catch (err) {
    // nothing to roll back
  }
});
