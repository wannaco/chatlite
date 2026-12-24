/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1137538920")

  // add field: which events trigger the notification webhook
  // (handoff | lead | message | reminder). Unset = all of them.
  collection.fields.addAt(22, new Field({
    "help": "Events that call the notification webhook: handoff, lead, message, reminder (unset = all)",
    "hidden": false,
    "id": "json_notify_events_cl",
    "maxSize": 500,
    "name": "notify_events",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1137538920")
  collection.fields.removeById("json_notify_events_cl")
  return app.save(collection)
})
