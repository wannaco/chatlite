/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // ── chat_sites: may the visitor end the chat, and what happens next? ───────
  // visitor_close: show the "end chat" button in the widget header (default off)
  // after_close:   what the widget offers once the conversation is closed
  //                "new"    -> only "Start a new conversation"
  //                "reopen" -> only "Reopen this conversation"
  //                "ask"    -> both buttons
  //                (empty / unset is treated as "new")
  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.add(new Field({
    "hidden": false,
    "id": "bool_site_visitor_close_cl",
    "name": "visitor_close",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "bool"
  }))
  sites.fields.add(new Field({
    "hidden": false,
    "id": "select_site_after_close_cl",
    "maxSelect": 1,
    "name": "after_close",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "select",
    "values": [
      "new",
      "reopen",
      "ask"
    ]
  }))
  app.save(sites)

  // ── chat_conversations: who closed it and when ────────────────────────────
  // closed_by: "visitor" | "agent" | "auto" (idle/pending timers)
  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.add(new Field({
    "hidden": false,
    "id": "txt_conv_closed_by_cl",
    "max": 20,
    "min": 0,
    "name": "closed_by",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "text"
  }))
  convs.fields.add(new Field({
    "hidden": false,
    "id": "date_conv_closed_at_cl",
    "max": "",
    "min": "",
    "name": "closed_at",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "date"
  }))
  app.save(convs)
}, (app) => {
  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.removeById("bool_site_visitor_close_cl")
  sites.fields.removeById("select_site_after_close_cl")
  app.save(sites)

  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.removeById("txt_conv_closed_by_cl")
  convs.fields.removeById("date_conv_closed_at_cl")
  app.save(convs)
})
