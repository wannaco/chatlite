/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "createRule": null,
    "listRule": "@request.auth.id != \"\"",
    "viewRule": "@request.auth.id != \"\""
  }, collection)

  // add field
  collection.fields.addAt(10, new Field({
    "help": "",
    "hidden": false,
    "id": "sel_role_cl",
    "maxSelect": 1,
    "name": "role",
    "presentable": true,
    "required": false,
    "system": false,
    "type": "select",
    "values": [
      "admin",
      "agent"
    ]
  }))

  // add field
  collection.fields.addAt(11, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "txt_signature_cl",
    "max": 500,
    "min": 0,
    "name": "signature",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  // add field
  collection.fields.addAt(12, new Field({
    "help": "[] = all sites",
    "hidden": false,
    "id": "json_sites_cl",
    "maxSize": 5000,
    "name": "sites",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "createRule": "",
    "listRule": "id = @request.auth.id",
    "viewRule": "id = @request.auth.id"
  }, collection)

  // remove field
  collection.fields.removeById("sel_role_cl")

  // remove field
  collection.fields.removeById("txt_signature_cl")

  // remove field
  collection.fields.removeById("json_sites_cl")

  return app.save(collection)
})
