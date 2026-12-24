/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // ── chat_messages: the message carries an inline "collect" box ────────────
  // { kind: "phone" | "email" } — the widget renders an input + Send +
  // "No, thanks" under that bubble instead of asking for a typed reply.
  const messages = app.findCollectionByNameOrId("pbc_102036695")
  messages.fields.add(new Field({
    "hidden": false, "id": "json_msg_collect_cl", "maxSize": 300,
    "name": "collect", "presentable": false, "required": false, "system": false, "type": "json"
  }))
  app.save(messages)

  // ── chat_conversations: how many invalid answers in a row (give up after 2) ──
  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.add(new Field({
    "hidden": false, "id": "number_conv_awaiting_tries_cl", "max": null, "min": null,
    "name": "awaiting_tries", "onlyInt": true, "presentable": false, "required": false,
    "system": false, "type": "number"
  }))
  app.save(convs)
}, (app) => {
  const messages = app.findCollectionByNameOrId("pbc_102036695")
  messages.fields.removeById("json_msg_collect_cl")
  app.save(messages)

  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.removeById("number_conv_awaiting_tries_cl")
  app.save(convs)
})
