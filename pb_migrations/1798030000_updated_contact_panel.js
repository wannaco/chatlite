/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // ── chat_visitors: contact-level tags + notes ─────────────────────────────
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.add(new Field({
    "hidden": false, "id": "json_visitor_tags_cl", "maxSize": 2000,
    "name": "tags", "presentable": false, "required": false, "system": false, "type": "json"
  }))
  visitors.fields.add(new Field({
    "hidden": false, "id": "txt_visitor_notes_cl", "max": 4000, "min": 0,
    "name": "notes", "presentable": false, "required": false, "system": false, "type": "text"
  }))
  app.save(visitors)

  // ── chat_sites: default country code for phone normalisation (e.g. +503) ─
  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.add(new Field({
    "hidden": false, "id": "txt_site_dial_code_cl", "max": 8, "min": 0,
    "name": "dial_code", "presentable": false, "required": false, "system": false, "type": "text"
  }))
  app.save(sites)

  // ── chat_conversations: the bot is waiting for an answer (phone / email) ──
  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.add(new Field({
    "hidden": false, "id": "txt_conv_awaiting_cl", "max": 20, "min": 0,
    "name": "awaiting", "presentable": false, "required": false, "system": false, "type": "text"
  }))
  app.save(convs)
}, (app) => {
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.removeById("json_visitor_tags_cl")
  visitors.fields.removeById("txt_visitor_notes_cl")
  app.save(visitors)

  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.removeById("txt_site_dial_code_cl")
  app.save(sites)

  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.removeById("txt_conv_awaiting_cl")
  app.save(convs)
})
