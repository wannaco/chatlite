/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_842969028")

  // add field: campaign name the visitor clicked (set by the campaign CTA)
  collection.fields.addAt(16, new Field({
    "autogeneratePattern": "",
    "help": "Campaign the visitor clicked to start this conversation",
    "hidden": false,
    "id": "txt_conv_campaign",
    "max": 120,
    "min": 0,
    "name": "campaign",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_842969028")

  // remove field
  collection.fields.removeById("txt_conv_campaign")

  return app.save(collection)
})
