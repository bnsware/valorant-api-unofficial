<?php
// A small rank page. Put your key in the UGIAPI_KEY environment variable, then: php -S localhost:8000 rank_page.php
// Open http://localhost:8000/?player=Name%23Tag
require __DIR__ . '/vendor/autoload.php'; // composer require bnsware/ugiapi

use UgiApi\UgiApiException;
use UgiApi\UgiApi;

// Answers are kept in a folder, so visitors do not use up your limits. Keep it outside your web root.
$ugi = new UgiApi(userAgent: 'my-rank-page/1.0', cacheDir: sys_get_temp_dir() . '/ugiapi-cache');
$e = static fn($v): string => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
$text = 'Add ?player=Name%23Tag to the address.';

if (is_string($_GET['player'] ?? null)) {
    try {
        $rank = $ugi->rank($_GET['player'], is_string($_GET['region'] ?? null) ? $_GET['region'] : null);
        $text = "$rank->name#$rank->tag: $rank->tier, " . (int)$rank->rr . ' RR (peak ' . ($rank->peak ?? '-') . ')';
    } catch (UgiApiException $error) {
        $text = match ($error->errorCode) {
            'player_not_found' => 'Player not found.',
            'region_not_found' => 'No matches found. Add the region too, for example &region=eu',
            'rate_limited' => 'Busy, try again in a minute.',
            default => 'Something went wrong (' . $error->errorCode . ').',
        };
    } catch (InvalidArgumentException $error) {
        $text = $error->getMessage();
    }
}
?>
<!doctype html>
<meta charset="utf-8">
<title>Rank</title>
<h1><?= $e($text) ?></h1>
