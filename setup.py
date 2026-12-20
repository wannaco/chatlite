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

SITE_KEY = "mayorga-demo"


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
    "name": "Mayorga Autopartes",
    "site_key": SITE_KEY,
    "greeting": "¡Hola! 👋 ¿En qué te podemos ayudar? Si buscás un repuesto, contanos marca, modelo y año.",
    "away_message": "Estamos fuera de horario. Dejanos tu correo o escribinos por WhatsApp y te respondemos a primera hora.",
    "whatsapp": "50361813470",
    "accent": "#FF4B12",
    "timezone": "America/El_Salvador",
    "utc_offset": -6,
    "lang": "es",  # widget UI language: es | en
    # 0=sunday … 6=saturday, each a list of [from, to] local times
    "hours": {
        "1": [["08:00", "18:00"]], "2": [["08:00", "18:00"]], "3": [["08:00", "18:00"]],
        "4": [["08:00", "18:00"]], "5": [["08:00", "18:00"]], "6": [["08:00", "13:00"]], "0": [],
    },
    "rules": [
        {"match": ["precio", "cuánto", "cuanto", "cotizar", "cotización", "cotizacion", "cuesta"],
         "reply": "¡Con gusto te cotizamos! Mandanos marca, modelo, año y la pieza — o tocá «Seguir por WhatsApp» acá abajo.",
         "tag": "pricing"},
        {"match": ["horario", "abierto", "hora", "atienden"],
         "reply": "Atendemos de lunes a viernes de 8:00 a 18:00 y sábados de 8:00 a 13:00.",
         "tag": "hours"},
        {"match": ["envío", "envio", "enviar", "domicilio", "entrega"],
         "reply": "Entregamos en San Salvador en 24–48 h y enviamos a todo el país. ¿A qué lugar lo necesitás?",
         "tag": "shipping"},
    ],
    "menu": {
            "prompt": "¿Qué necesitás? Elegí una opción:",
            "home_keywords": [
                    "menu",
                    "menú",
                    "inicio"
            ],
            "handoff_message": "Te paso con una persona del equipo — en breve te respondemos por acá.",
            "items": [
                    {
                            "key": "cotizar",
                            "label": "Cotizar un repuesto",
                            "reply": "¡Con gusto! Mandanos marca, modelo y año de tu carro y qué repuesto necesitás.",
                            "tag": "pricing"
                    },
                    {
                            "key": "horario",
                            "label": "Horario y ubicación",
                            "reply": "Atendemos de lunes a viernes de 8:00 a 18:00 y sábados de 8:00 a 13:00.",
                            "tag": "hours"
                    },
                    {
                            "key": "envios",
                            "label": "Envíos y entregas",
                            "reply": "Entregamos en San Salvador en 24–48 h y enviamos a todo el país.",
                            "tag": "shipping"
                    },
                    {
                            "key": "humano",
                            "label": "Hablar con una persona",
                            "handoff": true
                    }
            ]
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
