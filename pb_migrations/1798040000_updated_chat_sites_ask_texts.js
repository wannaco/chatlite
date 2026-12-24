/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // per-site custom texts for the "ask for phone / email" step
  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.add(new Field({
    "hidden": false, "id": "json_site_ask_texts_cl", "maxSize": 3000,
    "name": "ask_texts", "presentable": false, "required": false, "system": false, "type": "json"
  }))
  app.save(sites)
}, (app) => {
  const sites = app.findCollectionByNameOrId("pbc_1137538920")
  sites.fields.removeById("json_site_ask_texts_cl")
  app.save(sites)
})
