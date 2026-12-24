"""Webhook receiver with Flask.

pip install flask "git+https://github.com/bnsware/valorant-api-unofficial#subdirectory=python"
UGIAPI_WEBHOOK_SECRET=whsec_... flask --app webhook_flask run
"""
import os

from flask import Flask, request

from ugiapi import WebhookReceiver

app = Flask(__name__)
# Checks the signature, answers in time and skips repeated deliveries.
# Repeats are remembered in memory; with several workers, also check event["delivery_id"] in your database.
hooks = WebhookReceiver(os.environ["UGIAPI_WEBHOOK_SECRET"])


@hooks.on("match.new")
def new_match(event):
    m = event["data"]["last_match"]
    print(f"{event['label']}: {'won' if m['won'] else 'lost'} {m['kills']}/{m['deaths']}/{m['assists']}")


@hooks.on("rank.changed")
def rank_changed(event):
    print(event["label"], event["data"]["rank"]["tier_name"], event["data"]["rank"]["rr"], "RR")


@app.post("/ugi")
def ugi_webhook():
    return "", hooks.handle(request.get_data(), request.headers)
