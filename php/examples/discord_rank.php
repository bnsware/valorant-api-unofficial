<?php
// Posts a rank card to a Discord channel. Run it by hand or with cron.
// UGIAPI_KEY=... DISCORD_WEBHOOK_URL=... php discord_rank.php eu Name#Tag
require __DIR__ . '/../ugiapi.php'; // with Composer: require 'vendor/autoload.php';

use UgiApi\UgiApiException;
use UgiApi\UgiApi;
use UgiApi\DiscordCard;

[, $region, $riotId] = $argv + [null, 'eu', ''];
$api = new UgiApi(getenv('UGIAPI_KEY') ?: null, maxRetryWait: 60);
try {
    $player = $api->player($region, $riotId);
    $embed = DiscordCard::rankEmbed($player->rank()->data, $player->rankHistory(size: 5)->data);
} catch (UgiApiException $e) {
    exit($e->errorCode === 'player_not_found' ? "Player not found.\n" : "Error: {$e->errorCode}\n");
} catch (InvalidArgumentException) {
    exit("Usage: php discord_rank.php <region> <Name#Tag>\n");
}

$curl = curl_init((string)getenv('DISCORD_WEBHOOK_URL'));
curl_setopt_array($curl, [
    CURLOPT_POSTFIELDS => json_encode(['embeds' => [$embed]]),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
]);
curl_exec($curl);
echo curl_getinfo($curl, CURLINFO_RESPONSE_CODE) === 204 ? "Sent.\n" : "Discord did not accept the message.\n";
