# ChatLite — a light web chat on PocketBase

A small embeddable chat widget for businesses that just need *"don't lose the visitor"* — a real chat with
automations in the backend, without Chatwoot's four containers and 4 GB of RAM. Everything runs on one
PocketBase binary (SQLite, ~40–80 MB RAM).

- **Bilingual (EN / ES)** — widget language per site (`lang: es | en`), inbox UI language toggle.
- **Automations in the panel** — keyword rules, business hours, lead capture, webhooks (n8n / Google Chat / Slack / Discord).
- **One container** — PocketBase + hooks + inbox + widget; built to `ghcr.io/wannaco/chatlite`.

> **Status:** v0.1 — widget, routes, automations, agent inbox and the Automations panel work end to end.
> Licensed under the PolyForm Internal Use License (free internal/personal use, no redistribution) — see
> [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Run it (Docker)

```bash
docker run -d --name chatlite -p 8090:8090 \
  -v chatlite-data:/data \
  -e PB_ADMIN_EMAIL=you@example.com \
  -e PB_ADMIN_PASSWORD='a-long-password' \
  ghcr.io/wannaco/chatlite:latest
```

The entrypoint creates the PocketBase superuser from those two env vars (first boot, idempotent) and
serves on 8090. Then:

- **Widget demo:** `/demo/` · **Agent inbox:** `/inbox/` · **Admin:** `/_/`

## Run it (local dev)

```bash
cp .env.example .env        # fill PB_ADMIN / PB_PASS — there is NO default password in the code
set -a; . ./.env; set +a

./pocketbase superuser upsert "$PB_ADMIN" "$PB_PASS" --dir=./pb_data   # first time
python3 setup.py            # collections + seed the mayorga-demo site (uses PB_ADMIN/PB_PASS)
./dev.sh start              # or: ./dev.sh status | logs | restart | stop
```

- **Demo page:** http://127.0.0.1:8093/demo/ (Mayorga Autopartes with the widget)
- **Agent inbox:** http://127.0.0.1:8093/inbox/ (superuser login — see `.env`)
- **Admin:** http://127.0.0.1:8093/_/
- **Side-by-side view:** http://127.0.0.1:8093/side-by-side/

### Credentials

Nothing sensitive is committed. `.env` and `pb_public/demo-config.js` are gitignored.

- `setup.py` needs `PB_ADMIN` / `PB_PASS` in the environment and refuses to run without them.
- The inbox login's **"Entrar con la cuenta demo"** button only appears if `pb_public/demo-config.js`
  exists (local dev only) and defines `window.CHATLITE_DEMO = { email, password }`:

  ```js
  window.CHATLITE_DEMO = { email: 'admin@example.com', password: '…' };
  ```

### PocketBase binary

PocketBase moved off GitHub — releases live at **https://ganigeorgiev.com/pocketbase/pocketbase**.
The `Dockerfile` downloads **v0.43.3** (release record `d9b135udzmc2ifa`) at build time; the GitHub repo
stops at 0.40.6. `./pocketbase update` fetches from there too.

## Collections (all locked — no collection API access)

| Collection | Purpose |
|---|---|
| `chat_sites` | one row per customer site: `site_key`, `lang`, `greeting`, `away_message`, `hours`, `utc_offset`, `whatsapp`, `accent`, `rules`, `notify_webhook`, `bot_enabled`, `enabled` |
| `chat_visitors` | one per browser: `site`, `token` (stored in localStorage), `name`, `email`, `phone`, `page`, `last_seen` |
| `chat_conversations` | per visitor: `site`, `visitor`, `status`, `bot` (true until a human replies), `tags`, `unread_agent`, `last_message_at` |
| `chat_messages` | `conversation`, `role` (visitor / bot / agent / system), `body` |

`setup.py` holds the exact field definitions; the site row is the whole per-client config.

## Routes (pb_hooks/chatlite.pb.js)

| Route | Who | What |
|---|---|---|
| `POST /api/chat/session` | widget | `{site_key, token?, page?}` → `{token, site, conversation, messages}`; creates visitor + conversation and sends the greeting |
| `POST /api/chat/message` | widget | `{token, text}` → stores the message, runs the automations, returns all messages |
| `GET /api/chat/messages?token=` | widget | poll (the widget polls every 2.5 s while open) |
| `POST /api/chat/agent-reply` | superuser | `{conversation, text, agent?}` → agent message, flips `bot` off |

Handlers run in an isolated JSVM runtime, so the helpers live in `pb_hooks/utils.js` and are pulled in with
`require(__hooks + "/utils.js")`.

## Automations (after every visitor message, while `bot` is on)

1. **Business hours** — outside `hours` (site-local via `utc_offset`) send `away_message` once, tag `after-hours`.
2. **Keyword rules** — `rules: [{match: [...], reply, tag}]`; first hit per rule replies once and tags the conversation.
3. **Lead capture** — an email or phone number in the message is saved on the visitor, tagged `lead`, and POSTed to `notify_webhook` (`{event:"chatlite.lead", site, conversation, visitor, message}`) — e.g. into n8n.
   - **Webhook shape is auto-adapted by URL:** `chat.googleapis.com` (Google Chat incoming webhook) and `hooks.slack.com` get `{"text": "🔔 Nuevo lead…"}`; `discord.com/api/webhooks` gets `{"content": …}`; **ntfy** (`https://ntfy.sh/<topic>`, or your own ntfy host) gets a plain-text body with `Title` / `Priority` / `Tags` headers — the ntfy app on the phone pushes it; anything else gets the raw ChatLite JSON (n8n, Zapier, your own endpoint).
   - **ntfy (phone push, no PWA):** install the ntfy app → subscribe to a topic (use a long random name; the topic is the secret) → paste `https://ntfy.sh/<topic>` in **Automatizaciones → Webhook**.
   - Google Chat: Space → Apps & integrations → Webhooks → copy URL → paste it in **Automatizaciones → Webhook**.
4. **Human takeover** — once an agent replies, `bot` goes false and later messages fire `chatlite.message` webhooks instead of bot replies.

### Editing them

Everything above is data on the site's `chat_sites` record, not code. Two ways to change it:

- **In the inbox UI:** the **⚙** button (top-left) opens **Automatizaciones / Automations** — greeting, away
  message, WhatsApp, accent, widget language (ES/EN), webhook, bot/site switches, the weekly hours grid and
  the keyword rules (add / remove / edit) — and saves with `Guardado ✓` / `Saved ✓`.
- **Or** PocketBase admin → `/_/` → `chat_sites` → record → edit `hours` / `rules` JSON by hand.

## Agents, assignment, notes, canned replies, signature

The inbox is multi-user: **agents are PocketBase `users`** (auth collection), the superuser still works too.

- **Create an agent** — PocketBase admin → `/_/` → `users` → New record (email + password), then set `name`,
  `role` (`admin`/`agent`) and `signature` (appended to their replies). Public sign-up is disabled
  (`createRule: null`); only the superuser creates agents.
- **Login** — `/inbox/` accepts either an agent (`users`) or the superuser.
- **Assign** — the thread header has an agent selector (`chat_conversations.assignee`); the list shows the
  assignee tag; the reply automatically assigns the conversation to you if it was unassigned. Filters:
  *Todos / Míos / Sin asignar*; a **site** filter narrows the list to one `chat_sites` record.
- **Internal notes** — tick *Nota interna* in the reply bar: stored as `chat_messages.role = note`, shown in
  yellow in the thread, **never** returned by the widget routes.
- **Canned replies** — collection `chat_canned` (`site`, `shortcut`, `title`, `body`), managed in
  ⚙ Automatizaciones → *Respuestas rápidas*. Insert in the reply box with the **`/` autocomplete** (type `/`,
  filter by shortcut/title, Tab/Enter or click → the body is pasted into the textarea, still editable) or
  from the *Plantillas…* dropdown. Typing `/precio` and sending without picking also expands on submit.
- **Signature** — set in ⚙ Automatizaciones → *Mi firma* (your own `users.signature`); the *Firma* checkbox
  in the reply bar appends it to agent replies.

Limitations of the v1: any authenticated agent can see every site (the `users.sites` field exists but rules
don't scope by it yet); the `role` field is informational; no per-agent notifications/round-robin yet.

## Menus (buttons)

Optional. A ChatKit-style menu shown as tappable buttons in the widget — no WhatsApp API, plain
website chat.

`chat_sites.menu`:

```json
{
  "prompt": "¿Qué necesitás? Elegí una opción:",
  "home_keywords": ["menu", "menú", "inicio"],
  "handoff_message": "Te paso con una persona del equipo…",
  "items": [
    { "key": "cotizar", "label": "Cotizar un repuesto", "reply": "…", "tag": "pricing" },
    { "key": "humano",  "label": "Hablar con una persona", "handoff": true },
    { "key": "mas",    "label": "Más opciones", "submenu": [ … ] }
  ]
}
```

- A fresh conversation sends the greeting and then the menu prompt, with the options attached to the
  message (`chat_messages.options`) — the widget renders them as numbered buttons.
- Tapping a button posts its label as a normal visitor message; typing `1`, `2`, … or the label/key
  works too. `submenu` opens a child menu; `handoff: true` replies `handoff_message` and flips `bot` off
  (a human takes over); a normal reply re-sends the main menu.
- `home_keywords` re-open the menu (plus built-in greetings: hola, hey, hello, hi, buenas…); after a pick the
  menu is not re-sent — type `menu`/`hola` to get it back. The keyword `rules` still fire when no menu item matches.
- Edit it in the inbox **⚙ Automatizaciones → Menú (botones)** (option label, reply, tag, hand-off)
  or as raw JSON in PocketBase admin.

## Notifications

- **Inbox desktop notifications** — click the 🔔 in the inbox header (next to ES/EN): the browser asks for
  permission (Notification API, HTTPS/localhost only) and from then on every new visitor message raises a
  system notification (click it to jump to that conversation). It works while the inbox tab is open; there
  is no service worker/Web Push, so a closed tab means no notifications from the browser.
- **Phone / off-machine** — use the `notify_webhook` (see Automations above): **ntfy** (`https://ntfy.sh/<topic>`
  + the ntfy app), Google Chat, Slack, Discord, or n8n → any push channel.

## Languages (EN / ES)

- **Widget:** follows the site's `lang` field (`es` default, or `en`). Also overridable per embed with
  `<script … data-lang="en">`.
- **Inbox:** the **ES / EN** button (sidebar and login card) switches the whole UI; the choice is stored
  in `localStorage`. Built-in EN starting point with `setup.py` / the seed migration (`mayorga-demo`, ES).

## Add the widget to any website

1. **Create the site** — PocketBase admin → `/_/` → `chat_sites` → **New record** with a `site_key`
   (e.g. `my-shop`), `name`, `greeting`, `lang` (`es`/`en`), `accent`, `hours`, `rules`, `whatsapp`,
   `bot_enabled: true`, `enabled: true`. `site_key` is the only identifier the embed needs (it is not a
   secret — visitors only get the public info through the widget's session route).
2. **Paste one line** before `</body>` on the site:

   ```html
   <script src="https://chatlite.pve.thinkcloud.dev/widget.js" data-site="SITE_KEY" defer></script>
   ```

3. Done — the bubble appears bottom-right, visitors get the greeting, the automations run, and the
   conversation shows up in `/inbox/` in real time.

Attributes (all optional except `data-site`):

| Attribute | Default | Meaning |
|---|---|---|
| `data-site` | — (required) | `site_key` of the `chat_sites` record |
| `data-lang` | the record's `lang` (`es`) | `es` or `en` widget strings |
| `data-position` | `right` | `right` or `left` corner |
| `data-api` | the script's own origin | ChatLite server base (needed only if you host `widget.js` elsewhere) |

It works from **any origin** — PocketBase answers `Access-Control-Allow-Origin: *`, so a page on a
third-party domain can load `widget.js` and talk to `/api/chat/*` directly (verified from an unrelated
page: widget injected, greeting sent, bot replied).

Vanilla JS, ~13 KB uncompressed, no dependencies; injects its own styles, uses the site's `accent` colour,
keeps the visitor token in `localStorage`, renders bot/agent/visitor bubbles, and shows a
**"Seguir por WhatsApp" / "Continue on WhatsApp"** link when the site has a `whatsapp` number.

## CI/CD

Push to `main` → GitHub Actions (`.github/workflows/build-push.yml`) builds the `Dockerfile`
(linux/amd64 + linux/arm64) and pushes `ghcr.io/wannaco/chatlite:latest` and `:<sha>`.

## Next steps

- **Inbox hardening** — per-agent accounts (today it's superuser-only), canned replies, unread sound/desktop notifications, search/assignment.
- **Per-site rules** — today keyword + hours + webhook; later: quick replies for the agent, handoff to WhatsApp after N turns, simple menus (ChatKit-style), rate limits.
- **Ops** — `pb_data` volume + nightly copy, one PB for many client sites (`chat_sites` is already the tenant key).
