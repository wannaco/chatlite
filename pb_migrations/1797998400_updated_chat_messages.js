/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_102036695")

  // add field: link preview cards rendered under the message bubble
  collection.fields.addAt(7, new Field({
    "help": "Link previews for this message: [{url,title,description,image,domain}]",
    "hidden": false,
    "id": "json_cards_cl",
    "maxSize": 4000,
    "name": "cards",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_102036695")

  // remove field
  collection.fields.removeById("json_cards_cl")

  return app.save(collection)
})
