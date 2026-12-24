<?php
// Webhook receiver. Put it on your HTTPS site, set its address in the panel and
// store your secret in the UGIAPI_WEBHOOK_SECRET environment variable.
require __DIR__ . '/../ugiapi.php'; // with Composer: require 'vendor/autoload.php';

use UgiApi\WebhookReceiver;

$event = WebhookReceiver::fromRequest((string)getenv('UGIAPI_WEBHOOK_SECRET'));
if ($event === null) {
    http_response_code(401);
    exit;
}

// Retries keep the same delivery_id. In a real project store it in your database and skip repeats.
if ($event['event'] === 'match.new') {
    $m = $event['data']['last_match'];
    error_log(sprintf('%s: %s %d/%d/%d', $event['label'] ?? $event['puuid'], $m['won'] ? 'won' : 'lost', $m['kills'], $m['deaths'], $m['assists']));
} else {
    error_log($event['event'] . ' ' . json_encode($event['changes']));
}
http_response_code(204); // answer within 5 seconds
