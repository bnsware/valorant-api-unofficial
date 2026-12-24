<?php
// A small rank page. Put your key in the UGIAPI_KEY environment variable, then: php -S localhost:8000 rank_page.php
// Open http://localhost:8000/?player=Name%23Tag&region=eu
require __DIR__ . '/../ugiapi.php'; // with Composer: require 'vendor/autoload.php';

use UgiApi\UgiApiException;
use UgiApi\UgiApi;

// Answers are kept in a folder, so visitors do not use up your limits. Keep it outside your web root.
$api = new UgiApi(getenv('UGIAPI_KEY') ?: null, userAgent: 'my-rank-page/1.0', cacheDir: sys_get_temp_dir() . '/ugiapi-cache');
$e = static fn($v): string => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
$text = 'Add ?player=Name%23Tag&region=eu to the address.';

if (is_string($_GET['player'] ?? null)) {
    try {
        $rank = $api->player(is_string($_GET['region'] ?? null) ? $_GET['region'] : 'eu', $_GET['player'])->rank()->data;
        $now = $rank['current_data'];
        $text = "{$rank['name']}#{$rank['tag']}: {$now['currenttierpatched']}, " . (int)$now['ranking_in_tier'] . ' RR (peak ' . ($rank['peak']['tier_patched'] ?? '-') . ')';
    } catch (UgiApiException $error) {
        $text = match ($error->errorCode) {
            'player_not_found' => 'Player not found.',
            'rate_limited' => 'Busy, try again in a minute.',
            default => 'Something went wrong (' . $error->errorCode . ').',
        };
    } catch (InvalidArgumentException) {
        $text = 'Write the player as Name#Tag.';
    }
}
?>
<!doctype html>
<meta charset="utf-8">
<title>Rank</title>
<h1><?= $e($text) ?></h1>
