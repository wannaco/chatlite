/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_2791460478")

  // add field: campaigns already shown to this visitor (for once-per-visitor)
  collection.fields.addAt(9, new Field({
    "help": "Campaign ids already shown to this visitor",
    "hidden": false,
    "id": "json_camp_seen",
    "maxSize": 2000,
    "name": "campaigns_seen",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_2791460478")

  // remove field
  collection.fields.removeById("json_camp_seen")

  return app.save(collection)
})
