/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // chat_messages.collect now carries multi-field form definitions
  // ({ kind: "form", fields: [...] }) — 300 bytes was only enough for {kind}.
  const messages = app.findCollectionByNameOrId("pbc_102036695")
  const field = messages.fields.getByName("collect")
  field.maxSize = 4000
  messages.fields.add(field)
  app.save(messages)
}, (app) => {
  const messages = app.findCollectionByNameOrId("pbc_102036695")
  const field = messages.fields.getByName("collect")
  field.maxSize = 300
  messages.fields.add(field)
  app.save(messages)
})
