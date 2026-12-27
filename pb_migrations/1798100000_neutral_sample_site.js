/// <reference path="../pb_data/types.d.ts" />
// Installs made before this release were seeded with a sample site copied from a
// real business ("Mayorga Autopartes", with its real WhatsApp number). Replace it
// with the neutral starter site, but ONLY if nobody has edited it: the name and
// the WhatsApp number must both still be the originals. Edited sites are left
// alone.
//
// The site_key changes to "example" only when the sample site has no
// conversations yet, so a website that already embeds data-site="mayorga-demo"
// keeps working (it just gets the neutral content and no WhatsApp button).
migrate((app) => {
  let rec;
  try {
    rec = app.findFirstRecordByData("chat_sites", "site_key", "mayorga-demo");
  } catch (err) {
    return; // no old sample site
  }
  if (rec.getString("name") !== "Mayorga Autopartes" || rec.getString("whatsapp") !== "50361813470") {
    return; // someone has made it their own: don't touch it
  }

  rec.set("name", "Example site");
  rec.set("greeting", "Hi! 👋 How can we help you today?");
  rec.set("away_message", "We're closed right now. Leave your email or phone number and we'll get back to you as soon as we're open.");
  rec.set("whatsapp", "");
  rec.set("timezone", "UTC");
  rec.set("utc_offset", 0);
  rec.set("lang", "en");
  rec.set("hours", null);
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

  let used = false;
  try {
    used = app.findRecordsByFilter("chat_conversations", "site = {:s}", "", 1, 0, { s: rec.id }).length > 0;
  } catch (err) {
    used = true; // can't tell: keep the key
  }
  let exampleTaken = false;
  try {
    app.findFirstRecordByData("chat_sites", "site_key", "example");
    exampleTaken = true;
  } catch (err) {
    // free
  }
  if (!used && !exampleTaken) rec.set("site_key", "example");

  app.save(rec);
}, (app) => {
  // No rollback: the original sample pointed visitors at a real business.
});
