# ChatLite

**A light web chat for small businesses** — an embeddable chat widget on your site, a small agent inbox,
and backend automations (business hours, keyword replies, menus, leads, notifications).

One container. PocketBase (SQLite) inside. ~40–80 MB RAM instead of Chatwoot's 4 containers and 4 GB.

- **Widget** — one `<script>` line on any website (any origin, no build step)
- **Inbox** — realtime conversations, assign to an agent, internal notes, canned replies, signature
- **Bot** — greeting, clickable menu buttons, keyword rules, business hours / away message, lead capture
- **Link previews** — put a URL in a bot (or agent) reply, or in the *Link* field of a menu option, and the widget shows it as a card: image, title, description and domain, tappable. Read server-side from the page's Open Graph tags (with `<title>`/`description` as fallback), cached in `chat_links` so each URL is fetched once. Visitor messages are never fetched, and private/loopback addresses are refused
- **Campaigns** — a small popup the widget shows on chosen pages, N seconds after the page loads (Chatwoot-style): URL rules (*contains* / *equals*, or empty = any page), optional start/end dates for a one-off campaign, optional image, and a CTA that either opens the chat with a text prefilled or opens a link. Clicking either CTA records the campaign on the visitor's conversation (`campaign` + tag `campaign`) and adds the campaign message to the thread, the way Chatwoot does — a link CTA also opens the URL. Counts impressions and clicks; *once per visitor* by default. Managed from the 📣 **Campaigns** button in the inbox
- **Notifications** — desktop notifications, plus webhooks to ntfy (phone push), Google Chat, Slack, Discord or n8n
- **Multi-site** — one install serves several websites (each with its own `site_key`)
- **Bilingual** — every widget and the inbox in English / Español. The inbox starts in the browser's language and the **ES / EN** button remembers your choice (per site, per browser)

---

## Install (one line, ~2 minutes)

**You need:** a Linux server with Docker (any small VPS works — 1 CPU / 512 MB RAM is plenty) and the
`docker compose` plugin (comes with Docker Engine on modern distros and Docker Desktop).

### Option A — one line

```bash
curl -fsSL https://raw.githubusercontent.com/wannaco/chatlite/main/install.sh | bash
```

The script creates `~/chatlite` (compose file + `.env`), asks for your **admin email**, generates a strong
password, pulls the image, starts ChatLite, and prints the addresses and your login.

> **What the one-liner does and doesn't do:** it assumes **Docker and the compose plugin are already
> installed**, and it serves **plain HTTP** (fine on a private network or behind your own proxy). For a
> public domain + automatic HTTPS, run `./setup-https.sh` after installing — it adds one tiny Caddy
> sidecar and obtains the certificate for you.

### Option B — from a clone

```bash
git clone https://github.com/wannaco/chatlite.git
cd chatlite
./install.sh          # same installer, files are already there
```

### Option C — plain `docker run` (no compose)

```bash
docker run -d --name chatlite --restart unless-stopped \
  -p 8090:8090 -v chatlite-data:/data \
  -e PB_ADMIN_EMAIL=you@example.com \
  -e PB_ADMIN_PASSWORD=choose-a-long-password \
  ghcr.io/wannaco/chatlite:latest
```

The image is **`ghcr.io/wannaco/chatlite:latest`** (GitHub Container Registry, public, amd64 + arm64),
built by GitHub Actions on every push to `main`.

### Open the inbox

```
http://<your-server-ip>:8090/inbox/
```

Log in with the email/password from the installer. That's it — ChatLite is running.

---

## Put the chat on your website

Copy this line into your site, just before `</body>`:

```html
<script src="http://<your-server>:8090/widget.js" data-site="example" defer></script>
```

`data-site` is the site's **site_key**. ChatLite ships with one sample site (`example`) — open the
inbox's **⚙** button to change its name, greeting, colours or menu, or create a new site from the site
selector at the top of the sidebar (**＋ New site…**). Each site has its own widget, settings and
conversations.

Optional attributes:

| Attribute | Default | Meaning |
|---|---|---|
| `data-site` | *(required)* | the site's `site_key` |
| `data-lang` | the site's `lang` | `es` or `en` widget text |
| `data-position` | `right` | `right` or `left` corner |

### Open the chat from your own button

The widget exposes three helpers — the equivalent of Chatwoot's `window.$chatwoot.toggle()`:

| Call | What it does |
|---|---|
| `window.ChatLite.open()` | open the chat panel |
| `window.ChatLite.close()` | close it |
| `window.ChatLite.toggle()` | open if closed, close if open |

```html
<button type="button" onclick="window.ChatLite && window.ChatLite.toggle()">Chat with us</button>
```

The script is loaded with `defer`, so if the button can be clicked before it lands, retry briefly:

```html
<script>
  function openChat() {
    if (window.ChatLite) return window.ChatLite.toggle();
    var tries = 0, iv = setInterval(function () {
      if (window.ChatLite) { clearInterval(iv); window.ChatLite.toggle(); }
      else if (++tries > 10) clearInterval(iv);
    }, 200);
  }
</script>
<button type="button" onclick="openChat()">Chat with us</button>
```

---

## Everyday use (the inbox)

| What | Where |
|---|---|
| Answer a visitor | pick the conversation, type in the box, **Enviar** |
| Send / new line | **Enter** sends · **Shift+Enter** starts a new line (Ctrl/⌘+Enter also sends). The box starts one line tall and grows with the text, up to 40% of the screen, then scrolls |
| Pending queue | sidebar **Cola (N)** filter — conversations waiting for a human (visitor asked for a person, or wrote while the bot is off); an agent reply clears them |
| Assign | agent dropdown in the thread header — the assignee shows as an avatar + name chip in the list, your own chats are tinted; filter *Todos / Míos / Sin asignar* |
| What the visitor sees | when a chat is assigned (from the dropdown, or by an agent's first reply) the widget header shows *You are chatting with {name}* / *Te atiende {name}*, a centred *{name} joined the chat* line is added to the thread, and the footer stops saying *Automatic reply*. The name is the agent's profile **Name**, never their email; with no name set the line says *Someone from the team*. Handing the chat to someone else announces the new person; unassigning hides the name again |
| Internal note (visitor never sees it) | tick **Nota interna** before sending |
| Canned reply | type **`/`** in the reply box and pick (or *Plantillas…*), edit, send |
| Link preview card | write an `https://…` URL in a menu reply (or a keyword rule reply): the widget renders it as a card. A menu option can also carry a *Link* field of its own (⚙ → Bot → the option's **Enlace / Link** input) — the card appears under its reply |
| Signature | tick **Firma**; edit it in ⚙ → *Equipo* → *Mi firma* |
| Campaigns (popup on a page) | sidebar 📣 **Campañas** — name, enabled, URL rules, delay in seconds, message, image, CTA (open chat with a prefilled text, or open a link), once per visitor; impressions / clicks on each card |
| Take over / give back the bot | **Bot: …** button in the thread header |
| Close / reopen a conversation | **Cerrar / Close** in the thread header; closed threads leave *Abiertas* and show under the **Cerradas / Closed** filter. **Reabrir / Reopen** sets it back to `open` (an agent reply reopens it too) |
| Who closed it | the closed thread header and the list chip say **visitante / agente / auto** (with the time) — see *Closing a conversation* |
| Let visitors close the chat | ⚙ → *Sitio y widget* → **Permitir que el visitante termine el chat** + **Después de cerrar** — see *Closing a conversation* |
| Site filter | dropdown at the top of the sidebar |
| Contacts & history | sidebar **Contactos / Contacts** filter (with search) or the **👤** button in the thread — see *Contacts* below |
| Ask the visitor's WhatsApp / email | ⚙ → Bot → the option → **Al elegirla / When picked** → *ask for their WhatsApp number* / *ask for their email* (wording in *Textos al pedir WhatsApp o correo*) |
| Desktop notifications | **🔕 / 🔔** button — browser notifications, only while the inbox tab is open (see *Notifications*) |
| Everything about the bot | **⚙ Automatizaciones** — tabs *Sitio y widget · Bot · Horario · Temporizadores · Notificaciones · Equipo · Avanzado* (site selector in its header) |

### Editing the menu (⚙ → Bot)

The menu editor is a list of **cards**, one per button, collapsed to a title + a badge of what it
does (`Reply` · `Ask` · `Form` · `Hand-off` · `Submenu`). Open a card to edit it:

- **When picked** — a row of choices, and only the fields that apply appear: *just reply* ·
  *ask for their WhatsApp number / email / name* · *ask a question (free text)* · *show a form
  (several fields)* · *open a submenu*. **Then hand off to a person** works with any of them
  (ask first, hand off after — also the only way to combine a phone ask with the queue).
- **Form builder** — the form behaviour shows the field rows: label · type (`text`, `number`,
  `email`, `tel`, `select`) · key (how it is stored in `answers`) · options (for a select, comma
  separated) · `×`. "+ field" adds a row.
- **Submenus** — a submenu's sub-buttons are the same cards (any behaviour except a submenu of
  their own); the prompt above them is `submenu_prompt`.
- **Templates** — *Pick a template…* + *Add from template* drops a ready-made option (label,
  reply, question, fields): Google Workspace migration, quote, property, clinic appointment,
  hotel availability, callback.
- **Preview** — the strip above the list shows the buttons as the visitor gets them, in order;
  `↑ ↓` reorder, `⧉` duplicates, `✕` deletes.
- **Words that reopen the menu** — `home_keywords` (empty = the built-in menu / hola / inicio…).
- **Save checks** — a button with no text, a *just reply* without a reply, a form with no fields
  or a submenu with no sub-buttons is flagged on the card and the save stops instead of silently
  dropping it.

### Contacts (the right-hand panel)

The 👤 button in the thread header opens a **contact panel** for the visitor of the current
conversation (desktop: a right-hand column; phone: a slide-over with a close ×).

Sidebar **Contactos / Contacts** filter lists every visitor (name, phone/email, last seen, how many
conversations) with a **search box**; clicking one opens their latest conversation with the contact
panel on the right.

| What | How |
|---|---|
| Name / email / phone | edit the fields — saved on blur. A phone is stored as international digits using the site's `dial_code` (e.g. `+503`, ⚙ → *Site & widget*), so `7123 4567` becomes `50371234567` |
| **Chat on WhatsApp** | appears when there is a phone — opens `https://wa.me/<digits>` with a prefilled text (that chat continues in your own WhatsApp, not in ChatLite) |
| Tags | type + **Enter** to add, **×** to remove (`chat_visitors.tags`) |
| Notes | free-text note for the contact (`chat_visitors.notes`) |
| Their conversations | every conversation of this visitor — click one to open it in the thread |
| **Merge** | if another contact in the same site has the same phone or email, the panel offers **Merge** — `POST /api/chat/visitor/merge` moves their conversations, unions tags, appends notes and deletes the duplicate |

Identity is the browser token (the same visitor row on the same browser); the phone/email is
whatever the visitor gave — so merging is offered as a button, never silently.

### Asking the visitor something (bot)

Any menu option can ask for a detail instead of just replying: **⚙ → Bot → the option →
*Al elegirla / When picked*** →

| Value | The box asks for | Saved on the contact |
|---|---|---|
| *(just reply)* | — | — |
| *ask for their WhatsApp number* (`phone`) | `tel` | `chat_visitors.phone`, normalised with the site's `dial_code`, tag `lead` |
| *ask for their email* (`email`) | `email` | `chat_visitors.email` (lower-cased), tag `lead` |
| *ask for their name* (`name`) | `text` | `chat_visitors.name` (shows on the contact card and in the list), tag `lead` |
| *ask a question (free text)* (`text`) | `text` | `chat_visitors.answers[<option key>]` — shown as **Bot answers** in the contact panel |

Each option also has its own **Pregunta propia / Own question (optional)** field (`ask_prompt`) — e.g. *"¿Qué marca, modelo y año?"* — which wins over the generic question for that button.

### A form with several fields (`ask_form`)

When the questions are a **fixed set** — no branching — collect them in one go instead of asking one
bubble at a time. On the menu item:

```json
{ "key": "google-workspace-migrati", "label": "Google Workspace migration",
  "reply": "We migrate Gmail, Drive, Calendar and Contacts — …",
  "ask_prompt": "A couple of quick questions so we can size it:",
  "ask_form": [
    { "key": "source_platform", "label": "Source platform", "type": "select",
      "options": ["Google Workspace", "Microsoft 365", "Dropbox", "On-prem / IMAP", "Not sure"] },
    { "key": "mailboxes", "label": "How many mailboxes?", "type": "number", "placeholder": "25" },
    { "key": "storage", "label": "Roughly how much data?", "type": "select",
      "options": ["Under 50 GB", "100 GB – 1 TB", "1–5 TB", "5 TB+", "Not sure"] }
  ] }
```

- The widget renders one **card** under the question: a labelled input per field (`text`, `number`,
  `email`, `tel`, or `select` with `options`), then **Enviar / Send** and **No, gracias / No, thanks**.
- `POST /api/chat/form {token, values}` stores every answered field in `chat_visitors.answers` (keyed
  by the field's `key`), adds a readable summary to the thread (visitor side) and confirms with the
  `form_done` text. *No, gracias* posts to the decline route with `kind: "form"` (`form_declined`).
- `ask_prompt` is the line above the card (falls back to a built-in "A couple of quick questions…").
- The ⚙ menu editor does not edit `ask_form` — it lives in the menu JSON (`/_/` → `chat_sites`) and is
  preserved when the menu is saved from the inbox.
- No phone ask needed here: a phone belongs later (a hand-off option, or *Pricing*), not as the first
  thing a visitor is asked for.

**Ask and hand off together** — an option can be both: mark it *Hand off to human* **and** set
*Al elegirla* (e.g. *ask for their name*). The bot asks first, then hands off — whether the visitor
answers, presses *No, gracias*, or misses twice. That is how *"Talk to a human"* in the ThinkCloud menu
collects the name before the chat lands in the Queue.

What the visitor sees:

1. the option's **reply** (what it is about), then
2. the **question** — *"What's your WhatsApp number?"* / *"What email should we use?"* — with a small
   **collect box** under the bubble: an input (telephone / email keyboard) plus **Send** and
   **No, thanks**. Enter in the input sends it.
3. the next message is read as the answer (`chat_conversations.awaiting`):
   - **phone** → digits normalised with the site's `dial_code` (`+503`, ⚙ → *Sitio y widget*), so
     `7123 4567` is stored as `50371234567`; accepted when the result is 8–15 digits. Saved on the
     visitor, tagged `lead`, then the confirmation line.
   - **email** → the address is lower-cased and saved on the visitor, tagged `lead`, confirmation.
   - **No, thanks** (or typing a refusal: `no`, `no gracias`, `no thanks`, `prefiero no`, `later`,
     `skip`…) → `POST /api/chat/ask/decline` clears the question and sends the *"if they say no"*
     line — **no loop**. The refusal is recorded as a visitor message, so the thread reads naturally.
   - **not a valid answer** → the *"if the answer is not valid"* line comes back **with the box
     again**, and the bot asks **at most twice** (`chat_conversations.awaiting_tries`); after the
     second miss it stops and sends the *"if they say no"* line. Typing `menu` / `hola` / `hello` / a
     numbered option (`2`) skips the question immediately and is handled as usual.
4. that phone / email is what the **contact panel** shows, what the **💬 Chat on WhatsApp** button
   uses, and what **Merge** matches on.

**The wording is per site** — ⚙ → Bot → *Textos al pedir WhatsApp o correo* (stored in
`chat_sites.ask_texts`; keys `phone_*`, `email_*`, `name_*`, `text_*` for prompt / again / done / declined). An empty field = the built-in default for the site's language:

| Field | Key | Sent when |
|---|---|---|
| Question — WhatsApp | `phone_prompt` | the visitor picks an option set to *ask for their WhatsApp number* |
| If the answer is not valid | `phone_again` | the reply does not look like a phone number |
| When saved | `phone_done` | a valid number was stored |
| If they say no | `phone_declined` | the visitor presses *No, thanks*, types a refusal, or misses twice |
| Question — email | `email_prompt` | the visitor picks an option set to *ask for their email* |
| If the answer is not valid | `email_again` | the reply is not an email address |
| When saved | `email_done` | a valid email was stored |
| If they say no | `email_declined` | the visitor presses *No, thanks*, types a refusal, or misses twice |
| *name* / *text* | `name_prompt` … `text_declined` | the same four keys for the name and free-text asks |
| *form* | `form_done`, `form_declined` | after a multi-field form is sent or skipped (its intro is the option's `ask_prompt`) |

---

**Agents** are PocketBase users: admin panel → `/_/` → **Collections → users → New record** (email,
password, name, role, signature). Only the superuser can create them — there is no public sign-up.

---

## Notifications

Two channels: the **🔔 in the inbox** (a browser notification, only while the inbox tab is open)
and a **webhook** that pushes to wherever the team works — Google Chat, Slack, Discord, ntfy on a
phone, or your own endpoint (n8n / Zapier).

### What triggers a notification

| Event | Fires when | Silent when |
|---|---|---|
| `chatlite.handoff` | the visitor picks a menu option marked **Hand off to human** — the bot switches off and the chat lands in the **Queue** | — |
| `chatlite.message` | the visitor writes while the bot is off and **nobody is handling the chat** | the chat is **assigned**, or an **agent has already replied** in it |
| `chatlite.lead` | an email or phone number is captured from a visitor message (bot on) | — |
| `chatlite.reminder` | a chat has been waiting for a human for `pending_minutes` (⚙ → Timers, 0 = off) | `pending_minutes` is 0, or the chat was answered |

Agent messages, bot messages, the idle follow-up, campaign clicks, and a brand-new visitor's
greeting / menu picks never notify.

That second column is what keeps a shared space quiet: two agents can be in it — a chat only pings
while it is waiting for *someone*; the moment it is assigned or answered, it goes silent. (An agent
reply also sets the assignee, so the two conditions usually coincide.)

### Turn events on or off — ⚙ → Notifications → *Notify me when*

Four checkboxes, per site:

| Checkbox | Event |
|---|---|
| A visitor asks for a human | `handoff` |
| A visitor leaves an email or phone | `lead` |
| A visitor writes while the bot is off | `message` |
| A conversation is waiting (reminder) | `reminder` |

Stored as `chat_sites.notify_events = ["handoff","lead","message","reminder"]`.
**Unset = all four on** (the default); an empty list = nothing on.

### Where to send it — ⚙ → Notifications → *Notification webhook*

Paste one URL; the format is detected from it:

| URL | Body |
|---|---|
| `https://chat.googleapis.com/v1/spaces/<id>/messages?key=…&token=…` (Space → *Apps & integrations* → *Webhooks*) | **hand-off → a card**, everything else plain text. The card shows the topic (menu option), page, email/phone, tags, the last 8 messages and an **Open in inbox** button → `<appURL>/inbox/?conv=<id>` |
| `https://ntfy.sh/<long-topic>` (or a self-hosted ntfy) — the ntfy app on a phone | plain text + `Title`, `Priority` (`high` for leads) and `Tags` headers |
| `https://hooks.slack.com/…` | `{"text": "…"}` |
| `https://discord.com/api/webhooks/…` | `{"content": "…"}` |
| anything else (n8n, Zapier, your endpoint) | the raw JSON payload |

Raw JSON for a hand-off:

```json
{ "event": "chatlite.handoff", "site": "ThinkCloud", "lang": "en",
  "conversation": "e18qxx547hjmyc3", "option": "Talk to a human",
  "page": "https://thinkcloud.dev/", "tags": ["menu", "handoff"],
  "visitor": { "name": "", "email": "", "phone": "", "page": "https://thinkcloud.dev/" },
  "messages": [ { "role": "visitor", "text": "6. Talk to a human" } ],
  "url": "https://chat.thinkcloud.dev/inbox/?conv=e18qxx547hjmyc3" }
```

`chatlite.message` and `chatlite.reminder` carry `{event, site, conversation, visitor, message}`;
`chatlite.lead` adds `visitor.page`.

The **Open in inbox** link is built from PocketBase's `appURL` — set it once under
`/_/` → *Settings* → *Application URL*; without it the card has no link. The inbox opens on that
conversation (`?conv=<id>`) and keeps the id in the address bar so the link can be copied.

### Things to know

- **One webhook per site** — Google Chat *or* ntfy, not both (multiple targets are not built yet);
  to change provider, replace the URL.
- **The URL is a secret** — anyone holding it can post to the space; an ntfy topic *is* the
  credential, so make it long and random.
- **🔕 / 🔔 in the inbox** is the browser Notification API — it only works **while the inbox tab is
  open** (it listens to the realtime stream). There is no service worker / Web Push in ChatLite;
  for a phone that buzzes with the app closed, use the ntfy or Google Chat webhook.
- The card / text language follows the site's `lang` (`es` → Spanish labels).
- The *Unanswered pending reminder* minutes live in **⚙ → Timers** (not in the Notifications tab).

---

## Domain + HTTPS (recommended)

ChatLite itself speaks plain HTTP. For your own domain with **automatic, auto-renewing HTTPS**, run the
helper — it adds one tiny Caddy sidecar and does the rest:

```bash
./setup-https.sh
```

It asks for your domain (e.g. `chat.example.com`) and an email for Let's Encrypt notices, writes the
`Caddyfile`, starts Caddy, and prints your `https://…` addresses. You need a real public domain pointed
at the server, with ports **80/443** open.

**On Cloudflare?** Two options:

- Proxy the DNS record through Cloudflare (orange cloud) — the default Let's Encrypt flow still works.
- Or use a **Cloudflare Origin Certificate**: choose option 2 in the helper and point it at the `.pem` /
  `.key` you downloaded from Cloudflare. Caddy serves those instead (no ACME needed). The key is copied
  into `./caddy-certs/` (gitignored — never commit it).

Prefer your own reverse proxy (Traefik / nginx / Dokploy / Caddy)? Point it at `127.0.0.1:8090`:

```caddyfile
chat.yourbusiness.com {
    reverse_proxy 127.0.0.1:8090
}
```

Once HTTPS is on, run every future command with the HTTPS file:

```bash
docker compose -f docker-compose.https.yml pull
docker compose -f docker-compose.https.yml up -d
```

(Desktop notifications and some browser features need HTTPS — the widget itself works either way.)

---

## Need a hand? (professional setup)

Want it fully handled — Docker, domain/DNS, HTTPS, backups and monitoring on your VPS? We deploy and
manage ChatLite (and the rest of your stack) for you.
[Book a free consultation](https://booking.thinkcloud.dev/book/free-consultation).

---

## Updating

```bash
docker compose pull
docker compose up -d
```

If you enabled HTTPS, add `-f docker-compose.https.yml` to those two commands.

Your data lives in the `chatlite-data` Docker volume — updates never touch it.

## Backup

```bash
docker run --rm -v chatlite-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/chatlite-$(date +%F).tar.gz -C /data .
```

## Logs / stop

```bash
docker compose logs -f      # watch logs
docker compose down         # stop (data stays)
```

If you enabled HTTPS, add `-f docker-compose.https.yml` to those commands too.

---

## How it works

```
Website visitor ── widget.js ──▶ PocketBase (one container)
                                     │  /api/chat/*  (session, message, polling)
                                     ▼
                               chat_messages / chat_conversations / chat_visitors
                                     ▲
Agent in the inbox ── /inbox/ ───────┘  (realtime over SSE)
```

Everything — widget, inbox, admin, database — is served by one PocketBase binary with a few added routes.
Collections are protected: the public API only exposes the chat routes, and the inbox is for logged-in
agents.

### Routes (for developers)

| Route | Who | What |
|---|---|---|
| `POST /api/chat/session` | widget | `{site_key, token?, page?}` → visitor token, site config, messages, `conversation`, `status` |
| `POST /api/chat/message` | widget | `{token, text}` → stores the message, runs the automations; after a close it reopens the chat in `reopen` mode, otherwise starts a new conversation |
| `GET /api/chat/messages?token=` | widget | poll (every 2.5 s while the chat is open) → `messages`, `conversation`, `status`, `closed_by`, `visitor_close`, `after_close` |
| `POST /api/chat/close` | widget | `{token}` — the visitor ends the chat (`403` unless the site has `visitor_close`); returns the thread + `after_close` |
| `POST /api/chat/reopen` | widget | `{token}` — reopens the closed conversation (`403` when `after_close` is `new`) |
| `POST /api/chat/conversation/new` | widget | `{token}` — starts a fresh conversation (greeting + menu), or returns the open one unchanged |
| `POST /api/chat/agent-reply` | agent / superuser | `{conversation, text, internal?, sign?, signature?}` |
| `POST /api/chat/ask/decline` | widget | `{token, label?}` — *No, thanks* on the collect box: clears the waiting question, records the refusal, sends the declined line |
| `POST /api/chat/visitor/merge` | agent / superuser | `{from, into}` — moves the source contact's conversations to `into`, unions tags, appends notes, deletes the source (same site only) |

Handlers live in `pb_hooks/chatlite.pb.js`; the shared logic (automations, menus, webhooks) is in
`pb_hooks/utils.js`. PocketBase runs every handler in an isolated JSVM, so helpers are pulled in with
`require(__hooks + "/utils.js")`.

### Automations (after every visitor message, while the bot is on)

1. **Menus** — clickable options shown in the widget; picking one replies, opens a **submenu**
   (one level by default, deeper if the menu JSON nests them), hands off to a human
   (`handoff: true` → bot off), or asks for something — phone / email / name / a free-text question
   (*Al elegirla / When picked*) or a **multi-field form** (`ask_form`); the answer is stored on the
   visitor (phone normalised with `dial_code`), tagged `lead` where it is contact data, and a
   **hand-off option asks first and hands off after** (answer, *No, thanks* or two misses — see
   *Asking the visitor something* and *A form with several fields*).
   Greetings like *hola* / *hey* open the menu; typing `1`, `2`… also works.
2. **Business hours** — outside `hours` (site-local, `utc_offset`) send the away message once, tag
   `after-hours`.
3. **Keyword rules** — `rules: [{match: [...], reply, tag}]`.
4. **Lead capture** — a phone/email in a message is saved on the visitor, tagged `lead`, and POSTed to
   `notify_webhook`.
5. **Human takeover** — once an agent replies, `bot` goes false for that conversation.

All of it is data on the site's `chat_sites` record — editable in **⚙ Automatizaciones** or in the admin
panel (`/_/` → `chat_sites`).

### Timed rules (cron, every minute)

Per site in **⚙ → Temporizadores** (`chat_sites.timers`); all three are in **minutes** (well, auto-close is in days):

| Setting | What it does |
|---|---|
| `idle_minutes` + `idle_message` | visitor quiet for N minutes after the last **bot** message (bot on) or **agent** message → the follow-up is sent once (tag `followup`) · legacy `idle_hours` still read (×60) |
| `pending_minutes` | conversation waiting for a human for N minutes → the webhook fires again as `chatlite.reminder` (tag `reminded`) |
| `autoclose_days` | nothing for N days → status `closed` (tag `auto-closed`) |

A new visitor message (or a new agent reply) resets the follow-up for that conversation; the reminder resets on a visitor message (`followup_sent` / `reminder_sent`). The *Mensaje de seguimiento* field shows a **live preview** of the bubble the visitor will see.

### Timezone and business hours

⚙ → **Hours** starts with a **timezone** select (the IANA list: `America/El_Salvador`,
`Europe/Madrid`, …). The hours below it are evaluated **in that timezone** — without it they would be
read as UTC (the server's clock).

- Saving the tab stores `chat_sites.timezone` (the zone name) **and** `chat_sites.utc_offset` (the
  zone's current offset in hours — fractional ones like `+5.5` included). The hook (`siteNow()`)
  uses `utc_offset`, because PocketBase's JSVM has no timezone database.
- Under the select you see *"Now in that zone: 14:30 (UTC−06)"*. If the stored offset no longer
  matches today's (daylight saving moved it) the line says so — **save** to refresh it.
- A new site created from the sidebar starts on the browser's own timezone.
- Day names/rows use the site's local day, `hours` keys `"0"`–`"6"` (0 = Sunday), each
  `[["08:00","18:00"]]`, `[]` = closed.

### Submenus and navigation (Back / Main menu)

A submenu message carries the submenu's options **plus ghost navigation buttons** (rendered under
the option buttons, not numbered):

- **🏠 Menú principal / Main menu** at any depth, and
- **← Volver / Back** from the third level on (deeper submenus — a submenu inside a submenu).

Where the visitor is gets stored in `chat_conversations.menu_path` (e.g. `["otras","garantia"]`).
Typing `volver` / `back` goes one level up, and `menu` / `hola` / `home` (plus the site's
`home_keywords`) returns to the root menu — that keyword path works at any depth.

**The end of a branch loops back.** An option with only a reply (nothing under it) sends that reply with
**← Back** (to the list it was picked from) and **🏠 Main menu**, so the visitor never has to type `menu`.
The same buttons follow a finished question (`ask`) or form, whether it was answered or skipped with
*No, thanks*. The exception is an option with `handoff`: once its question is answered or skipped, the chat
goes to a person and no buttons are shown.

### Pending queue (`status = pending`)

A conversation lands in the sidebar **Cola (N)** filter when the visitor asks for a person (menu option with
`handoff: true`) or sends a message while the bot is off. An agent reply sets it back to `open` — so the
queue is exactly the conversations waiting for a human.

### Closing a conversation

Chatwoot lets the visitor *end* a chat; ChatLite does the same with two site switches and one extra
field so you can see who closed it:

- **Let the visitor close the chat** — ⚙ → *Sitio y widget* → **Permitir que el visitante termine el
  chat** (`chat_sites.visitor_close`, **off** by default). With it on, the widget header shows an
  end-chat icon. A click calls `POST /api/chat/close`: the conversation becomes `closed`, its
  pending / awaiting state is cleared, and the reply box is replaced by a *chat ended* card.
- **What happens after a close** — **Después de cerrar** (`chat_sites.after_close`, default `new`):

| value | The visitor sees | Typing a message afterwards |
|---|---|---|
| `new` (default) | **Empezar una conversación nueva** | always starts a brand-new conversation |
| `reopen` | **Reabrir esta conversación** | reopens the same conversation (`status = open`) |
| `ask` | both buttons | starts a new conversation |

  `POST /api/chat/reopen` is refused (`403`) when the mode is `new`, and
  `POST /api/chat/conversation/new` returns the open conversation as it is instead of piling up
  duplicates. Closing does **not** reset the 24-hour message cap (see *Spam and abuse protection*).
- **Who closed it** — every close stores `closed_by` (`visitor` · `agent` · `auto`, the last one from
  the idle / auto-close timers) and `closed_at`. The thread header reads *cerrada por el visitante ·
  hace 5 min* and the list chip is **visitante / agente / auto**.

In the inbox, **Cerrar / Close** marks the thread `closed`, `closed_by = agent`; **Reabrir / Reopen**
puts it back to `open` and clears `closed_by`; an agent reply reopens it as well. Closed threads are
hidden from *Abiertas* and have their own **Cerradas / Closed** filter in the sidebar.

Chatwoot reference: its widget only lets a visitor *resolve* (end) a conversation (`end_conversation`),
`allow_messages_after_resolved` decides whether they can keep typing in it afterwards, and
`lock_to_single_conversation` (reopen vs. new) is only honoured by its non-widget channels. ChatLite's
`after_close` folds those two into one choice, and adds an explicit Reopen button.

### Collections

| Collection | Purpose |
|---|---|
| `chat_sites` | one row per website: `site_key`, `name`, `lang`, `greeting`, `menu`, `ask_texts`, `hours`, `rules`, `timers`, `utc_offset`, `dial_code`, `whatsapp`, `accent`, `notify_webhook`, `notify_events`, `bot_enabled`, `visitor_close`, `after_close` (`new`/`reopen`/`ask`), `enabled` |
| `chat_visitors` | one per browser (a *contact*): `site`, `token`, `name`, `email`, `phone`, `page`, `last_seen`, `tags`, `notes`, `answers`, `campaigns_seen` |
| `chat_conversations` | `site`, `visitor`, `status`, `closed_by` (`visitor`/`agent`/`auto`), `closed_at`, `bot`, `assignee`, `agent`, `tags`, `awaiting`, `awaiting_tries`, `awaiting_key`, `menu_path`, `unread_agent`, `last_message_at`, `followup_sent`, `reminder_sent`, `campaign` |
| `chat_messages` | `conversation`, `role` (`visitor`/`bot`/`agent`/`note`), `body`, `options`, `cards`, `collect` (`{kind:"phone"|"email"}` → the widget renders the inline box under that bubble) |
| `chat_canned` | canned replies: `site`, `shortcut`, `title`, `body` |
| `users` | agents (email, password, `name`, `role`, `signature`) |

---

## Updates and the browser cache

`pb_hooks/cache.pb.js` answers the HTML shells (`/`, `/inbox/`, any `.html`) with
`Cache-Control: no-cache, must-revalidate`, so a redeploy shows up on the next page load — the browser
revalidates with `If-Modified-Since` and gets a cheap `304` when nothing changed. (Without it
PocketBase sends only `Last-Modified`, browsers apply heuristic caching, and the inbox keeps running
the pre-deploy markup — new settings "aren't there" until a hard refresh.) Static assets such as
`widget.js` are left cacheable, since the widget URL is versioned (`widget.js?v=N`) instead.

---

## Local development (without Docker)

```bash
cp .env.example .env        # set CHATLITE_ADMIN_EMAIL / CHATLITE_ADMIN_PASSWORD (or PB_ADMIN / PB_PASS)
set -a; . ./.env; set +a

# grab the PocketBase binary (v0.43.3 — releases live on ganigeorgiev.com, not GitHub):
#   https://ganigeorgiev.com/pocketbase/pocketbase

./pocketbase superuser upsert "$CHATLITE_ADMIN_EMAIL" "$CHATLITE_ADMIN_PASSWORD" --dir=./pb_data
python3 setup.py            # collections + the sample site
./dev.sh start              # or: ./dev.sh status | logs | restart | stop | superuser
```

- Demo: http://127.0.0.1:8093/demo/ · Inbox: http://127.0.0.1:8093/inbox/ · Admin: http://127.0.0.1:8093/_/
- `python3 setup.py` is idempotent: it creates the collections and seeds the `example` site.
- The Docker image is built by `.github/workflows/build-push.yml` on every push to `main` →
  `ghcr.io/wannaco/chatlite:latest` (amd64 + arm64).

---

## Spam and abuse protection

The widget endpoints are public by design (no login), so ChatLite ships three layers:

| layer | what it does |
|---|---|
| **PocketBase rate limiter** (`pb_hooks/ratelimit.pb.js`) | On boot it enables `settings.rateLimits` and adds the ChatLite rules if they are missing: `/api/chat/session` **6 / min**, `/api/chat/message` **40 / min**, `/api/` 300 / 10 s, plus PocketBase's own `*:auth` rule (login). Per IP; existing rules are never overwritten — tune them in `/_/` → *Settings* → *Rate limits*. A blocked request gets **429**. |
| **Domain caps** (in the hooks) | **New chats**: 8 per hour per IP per site (`chat_visitors.ip_hash` = sha256 of IP + site, no raw IP stored) → `429 rate_limited`. **Messages**: 15 visitor messages a minute and 60 per visitor per 24 h across all of their conversations (closing the chat and starting a new one does not reset it) → `429 too_fast` / `conversation_limit` (the widget shows "you are sending messages very fast"). **Webhook burst**: at most 6 hand-offs, 12 leads, 20 messages and 20 reminders per site per hour — a bot looping *Talk to a human* can't turn into 100 cards in your chat space. Counters live in PocketBase's in-memory store and reset on restart. |
| **Honeypot + timing** (widget) | The collect box and the multi-field form carry a hidden `hp` field (off-screen, `aria-hidden`, no tab stop) and send the milliseconds since the card appeared. A submission with `hp` filled is acknowledged and **thrown away**; a form sent in under 0.8 s is dropped the same way. |

The limits are per IP — agents and visitors behind one office NAT share them, which is why the
per-minute numbers are generous; the per-visitor pacing is what stops a loop. Blocked agent
logins return 429 too (PocketBase `*:auth`, 2 requests / 3 s by default).

---

## FAQ

**Is this a Chatwoot replacement?** For *website chat* — yes: widget, inbox, agents, notes, canned
replies, bot menus. It has no email/WhatsApp/Instagram/Telegram inboxes and no SLA reports; if you need
those, keep Chatwoot.

**Do I need Redis / Postgres?** No. SQLite (inside PocketBase) and one process.

**Can I use it on more than one website?** Yes — create a site per website (＋ New site… in the sidebar)
and use its `site_key` in the embed line.

**Where is my data?** In the `chatlite-data` Docker volume (a SQLite file). Back it up with the one-liner
above.

**How do I add an agent?** Admin panel → `/_/` → Collections → `users` → New record.

---

## License

PolyForm Internal Use License 1.0.0 (free for your own business, no redistribution) — see [LICENSE](LICENSE).
Bundles PocketBase (MIT) — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
