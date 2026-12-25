/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // ── chat_visitors: hashed IP, used only to cap new sessions per hour ───────
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.add(new Field({
    "hidden": false, "id": "txt_visitor_ip_hash_cl", "max": 80, "min": 0,
    "name": "ip_hash", "presentable": false, "required": false, "system": false, "type": "text"
  }))
  app.save(visitors)
}, (app) => {
  const visitors = app.findCollectionByNameOrId("pbc_2791460478")
  visitors.fields.removeById("txt_visitor_ip_hash_cl")
  app.save(visitors)
})
