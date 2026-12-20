/// <reference path="../pb_data/types.d.ts" />
// reminder_sent was added right after followup_sent in the same second, so the
// auto-generated migration for chat_conversations only captured followup_sent.
// This adds the missing field (idempotent: skips if it already exists, e.g. dev DB).
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_842969028")

  let exists = false
  try { exists = !!collection.fields.getByName("reminder_sent") } catch (e) {}
  if (exists) return

  collection.fields.addAt(15, new Field({
    "help": "",
    "hidden": false,
    "id": "date4712846390",
    "max": "",
    "min": "",
    "name": "reminder_sent",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "date"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_842969028")

  try { collection.fields.removeById("date4712846390") } catch (e) {}
  return app.save(collection)
})
