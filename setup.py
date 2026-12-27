#!/usr/bin/env python3
"""ChatLite — PocketBase schema + demo seed.

Creates the collections and one demo site on a running PocketBase instance.

    python3 setup.py                       # defaults to http://127.0.0.1:8093
    PB=http://127.0.0.1:8093 python3 setup.py
"""
import json
import os
import urllib.error
import urllib.request

PB = os.environ.get("PB", "http://127.0.0.1:8093").rstrip("/")
# Credentials are never hardcoded: set PB_ADMIN / PB_PASS in the environment
# (see .env.example). setup.py refuses to run without them.
ADMIN_EMAIL = os.environ.get("PB_ADMIN") or os.environ.get("CHATLITE_ADMIN_EMAIL") or ""
ADMIN_PASS = os.environ.get("PB_PASS") or os.environ.get("CHATLITE_ADMIN_PASSWORD") or ""

SITE_KEY = "example"


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(PB + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", token)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        return e.code, (json.loads(raw) if raw else {})


def auth():
    if not ADMIN_EMAIL or not ADMIN_PASS:
        raise SystemExit(
            "PB_ADMIN / PB_PASS are not set.\n"
            "  export PB_ADMIN=you@example.com PB_PASS='…'\n"
            "  (or put them in a local .env file and `set -a; . ./.env; set +a`)"
        )
    st, d = call("POST", "/api/collections/_superusers/auth-with-password",
                 {"identity": ADMIN_EMAIL, "password": ADMIN_PASS})
    if st != 200:
        raise SystemExit(f"auth failed ({st}): {d}")
    return d["token"]


def text(name, **kw):
    return {"name": name, "type": "text", "required": False, "max": 1000, **kw}


def collection(name, fields, indexes=()):
    return {
        "name": name,
        "type": "base",
        # locked: nothing here is reachable through the collection API.
        # Only the custom routes in pb_hooks (running as $app) touch them.
        "listRule": None, "viewRule": None, "createRule": None,
        "updateRule": None, "deleteRule": None,
        "fields": fields + [
            {"name": "created", "type": "autodate", "onCreate": True, "onUpdate": False},
            {"name": "updated", "type": "autodate", "onCreate": True, "onUpdate": True},
        ],
        "indexes": list(indexes),
    }


COLLECTIONS = [
    collection("chat_sites", [
        text("name", required=True, max=120),
        text("site_key", required=True, max=60),
        text("greeting", max=500),
        text("away_message", max=500),
        text("whatsapp", max=30),
        text("accent", max=20),
        text("timezone", max=60),
        {"name": "utc_offset", "type": "number"},
        text("notify_webhook", max=300),
        {"name": "hours", "type": "json", "maxSize": 5000},
        {"name": "rules", "type": "json", "maxSize": 5000},
        {"name": "timers", "type": "json", "maxSize": 2000},
        {"name": "bot_enabled", "type": "bool"},
        {"name": "enabled", "type": "bool"},
    ], ["CREATE UNIQUE INDEX `idx_chat_sites_key` ON `chat_sites` (`site_key`)"]),

    collection("chat_visitors", [
        text("site", max=30),
        text("token", max=64),
        text("name", max=120),
        text("email", max=200),
        text("phone", max=60),
        text("page", max=300),
        {"name": "last_seen", "type": "date"},
    ], ["CREATE UNIQUE INDEX `idx_chat_visitors_token` ON `chat_visitors` (`token`)"]),

    collection("chat_conversations", [
        text("site", max=30),
        text("visitor", max=30),
        {"name": "status", "type": "select", "values": ["open", "pending", "closed"], "maxSelect": 1},
        text("agent", max=60),
        text("last_message", max=500),
        {"name": "last_message_at", "type": "date"},
        {"name": "unread_agent", "type": "number", "onlyInt": True},
        {"name": "unread_visitor", "type": "number", "onlyInt": True},
        {"name": "tags", "type": "json", "maxSize": 2000},
        {"name": "bot", "type": "bool"},
        {"name": "followup_sent", "type": "date"},
        {"name": "reminder_sent", "type": "date"},
    ], ["CREATE INDEX `idx_chat_conv_visitor` ON `chat_conversations` (`visitor`)"]),

    collection("chat_messages", [
        text("conversation", max=30),
        {"name": "role", "type": "select", "values": ["visitor", "agent", "bot", "system"], "maxSelect": 1},
        text("body", max=4000),
    ], ["CREATE INDEX `idx_chat_msg_conv` ON `chat_messages` (`conversation`)"]),
]

SITE = {
    "name": "Example site",
    "site_key": SITE_KEY,
    "greeting": "Hi! 👋 How can we help you today?",
    "away_message": "We're closed right now. Leave your email or phone number and we'll get back to you as soon as we're open.",
    "whatsapp": "",  # e.g. "15551234567": adds a "Continue on WhatsApp" button
    "accent": "#FF4B12",
    "timezone": "UTC",
    "utc_offset": 0,
    "lang": "en",  # widget UI language: es | en
    # Office hours, optional: 0=sunday … 6=saturday, each a list of [from, to]
    # local times. Left out = always open.
    "rules": [
        {"match": ["price", "prices", "cost", "quote", "how much"],
         "reply": "Happy to help with prices. Tell us what you need and we'll get back to you with a quote.",
         "tag": "pricing"},
        {"match": ["hours", "open", "opening", "closed"],
         "reply": "Leave your question here and we'll answer as soon as we can.",
         "tag": "hours"},
    ],
    "menu": {
        "prompt": "What can we help you with?",
        "home_keywords": ["menu", "start"],
        "handoff_message": "Connecting you with someone from the team. We'll reply here shortly.",
        "items": [
            {"key": "prices", "label": "Prices and quotes",
             "reply": "Tell us what you need and we'll get back to you with a quote.", "tag": "pricing"},
            {"key": "hours", "label": "Opening hours",
             "reply": "Leave your question here and we'll answer as soon as we can.", "tag": "hours"},
            {"key": "person", "label": "Talk to a person", "handoff": True},
        ],
    },
    "bot_enabled": True,
    "enabled": True,
}


def main() -> None:
    token = auth()

    # collections
    for c in COLLECTIONS:
        st, d = call("GET", f"/api/collections/{c['name']}", token=token)
        if st == 200:
            st2, d2 = call("PATCH", f"/api/collections/{d['id']}", c, token=token)
            print(f"{c['name']}: updated ({st2})" + ("" if st2 == 200 else f" {d2}"))
        else:
            st2, d2 = call("POST", "/api/collections", c, token=token)
            print(f"{c['name']}: created ({st2})" + ("" if st2 == 200 else f" {d2}"))

    # seed the demo site (idempotent: update if the site_key already exists)
    st, d = call("GET", "/api/collections/chat_sites/records?filter=" +
                 urllib.parse.quote(f"(site_key='{SITE_KEY}')") if False else
                 "/api/collections/chat_sites/records?perPage=50", token=token)
    existing = next((r for r in d.get("items", []) if r.get("site_key") == SITE_KEY), None)
    if existing:
        st2, d2 = call("PATCH", f"/api/collections/chat_sites/records/{existing['id']}", SITE, token=token)
        print(f"site {SITE_KEY}: updated ({st2})")
    else:
        st2, d2 = call("POST", "/api/collections/chat_sites/records", SITE, token=token)
        print(f"site {SITE_KEY}: created ({st2})" + ("" if st2 == 200 else f" {d2}"))


if __name__ == "__main__":
    import urllib.parse  # noqa: F401  (kept for the filter helper above)
    main()
