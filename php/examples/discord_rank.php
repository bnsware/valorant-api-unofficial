<?php
// Posts a rank card to a Discord channel. Run it by hand or with cron.
// UGIAPI_KEY=... DISCORD_WEBHOOK_URL=... php discord_rank.php Name#Tag [region]
require __DIR__ . '/vendor/autoload.php'; // composer require bnsware/ugiapi

use UgiApi\UgiApiException;
use UgiApi\UgiApi;
use UgiApi\DiscordCard;

[, $player, $region] = $argv + [null, '', null];
$ugi = new UgiApi(maxRetryWait: 60);
try {
    $embed = DiscordCard::rankEmbed($ugi->rank($player, $region), $ugi->history($player, $region, size: 5));
} catch (UgiApiException $e) {
    exit($e->errorCode === 'player_not_found' ? "Player not found.\n" : "Error: {$e->errorCode}\n");
} catch (InvalidArgumentException $e) {
    exit($e->getMessage() . "\nUsage: php discord_rank.php <Name#Tag> [region]\n");
}

$curl = curl_init((string)getenv('DISCORD_WEBHOOK_URL'));
curl_setopt_array($curl, [
    CURLOPT_POSTFIELDS => json_encode(['embeds' => [$embed]]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($curl);
echo curl_getinfo($curl, CURLINFO_RESPONSE_CODE) === 204 ? "Sent.\n" : "Discord did not accept the message.\n";
