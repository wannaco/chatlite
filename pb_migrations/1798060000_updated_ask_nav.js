/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // ── chat_visitors: free-text answers collected by the bot, keyed by the option ──
  // { "cotizar-repuesto": "Toyota Corolla 2018" }
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.add(new Field({
    "hidden": false, "id": "json_visitor_answers_cl", "maxSize": 4000,
    "name": "answers", "presentable": false, "required": false, "system": false, "type": "json"
  }))
  app.save(visitors)

  // ── chat_conversations: where the visitor is in the menu (for Back / Home) ──
  // menu_path = ["other-tools"] (keys from the root to the submenu being shown)
  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.add(new Field({
    "hidden": false, "id": "json_conv_menu_path_cl", "maxSize": 500,
    "name": "menu_path", "presentable": false, "required": false, "system": false, "type": "json"
  }))
  convs.fields.add(new Field({
    "hidden": false, "id": "txt_conv_awaiting_key_cl", "max": 80, "min": 0,
    "name": "awaiting_key", "presentable": false, "required": false, "system": false, "type": "text"
  }))
  app.save(convs)
}, (app) => {
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.removeById("json_visitor_answers_cl")
  app.save(visitors)

  const convs = app.findCollectionByNameOrId("pbc_842969028")
  convs.fields.removeById("json_conv_menu_path_cl")
  convs.fields.removeById("txt_conv_awaiting_key_cl")
  app.save(convs)
})
