<p align="center">
  <a href="https://api.ugilabs.com"><img src="https://api.ugilabs.com/assets/logo.png" alt="ugiAPI" width="88"></a>
</p>

<h1 align="center">ugiAPI · Resmî olmayan Valorant API</h1>

<p align="center">
  Rank, RR geçmişi, maçlar, ajan istatistikleri ve liderlik tablosu; temiz JSON olarak.<br>
  Ücretsiz başlayın, JavaScript, Python ve PHP kütüphaneleri hazır.
</p>

<p align="center">
  <a href="https://api.ugilabs.com/changelog"><img alt="API sürümü 1.5.0" src="https://img.shields.io/badge/API-v1.5.0-FF4D64?style=flat-square"></a>
  <a href="js/"><img alt="Node.js 18+" src="https://img.shields.io/badge/Node.js-18%2B-141B2A?style=flat-square"></a>
  <a href="python/"><img alt="Python 3.8+" src="https://img.shields.io/badge/Python-3.8%2B-141B2A?style=flat-square"></a>
  <a href="php/"><img alt="PHP 8.1+" src="https://img.shields.io/badge/PHP-8.1%2B-141B2A?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/ugiapi"><img alt="npm" src="https://img.shields.io/npm/v/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="https://pypi.org/project/ugiapi/"><img alt="PyPI" src="https://img.shields.io/pypi/v/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="https://packagist.org/packages/bnsware/ugiapi"><img alt="Packagist" src="https://img.shields.io/packagist/v/bnsware/ugiapi?style=flat-square&color=141B2A"></a>
  <a href="LICENSE"><img alt="MIT lisansı" src="https://img.shields.io/badge/lisans-MIT-141B2A?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://api.ugilabs.com/panel/"><b>Ücretsiz anahtar al</b></a> ·
  <a href="https://api.ugilabs.com/docs/?lang=tr">Dokümantasyon</a> ·
  <a href="https://api.ugilabs.com/examples?lang=tr">Örnekler</a> ·
  <a href="https://api.ugilabs.com/status?lang=tr">Sistem durumu</a> ·
  <a href="README.md">English</a>
</p>

---

Bu repoda [ugiAPI](https://api.ugilabs.com)'nin **açık kaynak kütüphaneleri**, çalışan örnekler ve OpenAPI tanımı var. API'nin kendisi hazır bir hizmettir: anahtar oluşturup HTTPS üzerinden çağırırsınız, sunucu kurmanız gerekmez.

**Neler yapılıyor:** Discord rank botları, yayın ekranları, kendi takımınız için istatistik sayfaları, maç bildirimleri, RR grafikleri.

## Bu sayfada

- [Hızlı başlangıç](#hızlı-başlangıç)
- [Hangi uç noktayı kullanmalıyım?](#hangi-uç-noktayı-kullanmalıyım)
- [Tüm uç noktalar](#tüm-uç-noktalar)
- [Kütüphaneler](#kütüphaneler)
- [Hazır örnekler](#hazır-örnekler)
- [Paketler ve limitler](#paketler-ve-limitler)
- [Daha az istek harcamak](#daha-az-istek-harcamak)
- [Hatalar](#hatalar)
- [Webhook](#webhook)
- [Sık sorulanlar](#sık-sorulanlar)
- [Kurallar](#kurallar)
- [Yasal](#yasal)

## Hızlı başlangıç

**1. Anahtar oluşturun.** [Geliştirici paneline](https://api.ugilabs.com/panel/) Discord ile girip bir API anahtarı oluşturun. Anahtarı sunucunuzun IP adreslerine ya da sitenizin adresine kilitleyebilirsiniz.

**2. Kütüphaneyi kurup ilk rankı çekin.** Dilinizi seçin, `API_ANAHTARINIZ` yerine anahtarınızı, `Isim#Etiket` yerine bir Riot ID yazın.

**JavaScript / TypeScript** · [npm](https://www.npmjs.com/package/ugiapi)

```bash
npm install ugiapi
```

```js
import { UgiApi } from 'ugiapi';

const ugi = new UgiApi('API_ANAHTARINIZ');
const rank = await ugi.rank('Isim#Etiket');

console.log(rank.tier, rank.rr);   // Ascendant 1 47
```

**Python** · [PyPI](https://pypi.org/project/ugiapi/)

```bash
pip install ugiapi
```

```python
from ugiapi import UgiApi

ugi = UgiApi("API_ANAHTARINIZ")
rank = ugi.rank("Isim#Etiket")

print(rank.tier, rank.rr)   # Ascendant 1 47
```

**PHP** · [Packagist](https://packagist.org/packages/bnsware/ugiapi)

```bash
composer require bnsware/ugiapi
```

```php
require 'vendor/autoload.php';

$ugi = new UgiApi\UgiApi('API_ANAHTARINIZ');
$rank = $ugi->rank('Isim#Etiket');

echo $rank->tier, ' ', $rank->rr;   // Ascendant 1 47
```

Hepsi bu kadar. Diğer komutlar da aynı şekilde çalışır:

| Komut | Ne verir? |
| --- | --- |
| `rank` | Kademe, RR, bu act'in galibiyetleri, en yüksek rank |
| `history` | Son maçlarda kazanılan ve kaybedilen RR |
| `matches` | Son maçlar: harita, ajan, K/D/A, skor |
| `stats` | Kazanma oranı, K/D, en çok oynanan ajanlar ve haritalar |
| `account` | Seviye, oyuncu kartı, unvan |

Kodunuzu paylaşacaksanız anahtarı içine yazmayın: `UGIAPI_KEY` ortam değişkenine koyun ve parantezi boş bırakın (`new UgiApi()`, `UgiApi()`).

### Bölgeyi yazmam gerekir mi?

Hayır. Yazmazsanız ugiAPI oyuncunun bölgesini kendisi bulur (`auto`). Biliyorsanız yazın, ilk istek daha ucuz ve daha hızlı olur: `ugi.rank('Isim#Etiket', { region: 'eu' })` (Python ve PHP'de `ugi.rank("Isim#Etiket", "eu")`).

| Bölge | Kimler için? |
| --- | --- |
| `eu` | Avrupa, **Türkiye**, Orta Doğu, Afrika, Rusya |
| `na` | Kuzey Amerika |
| `ap` | Asya Pasifik, Japonya, Hindistan, Avustralya |
| `kr` | Kore |
| `br` | Brezilya |
| `latam` | Latin Amerika |

**`auto` ne harcar?** Bölgeler `eu`, `na`, `ap`, `kr` sırasıyla denenir ve denenen her bölge Riot sorgu bütçenizden 1 sorgu düşer: oyuncu dördüncü bölgede bulunursa 4. Bulunan bölge 30 gün hatırlanır, bu sürede aynı oyuncu için yeniden harcanmaz. Brezilya ve Latin Amerika oyuncuları `na` olarak döner, aynı sunucuları kullanırlar. Hiçbir bölgede maçı yoksa `region_not_found` hatası gelir; o zaman bölgeyi siz yazın.

**Başka bir dil mi kullanıyorsunuz?** Bu düz bir HTTPS API'si, HTTP isteği atabilen her araçla çalışır:

```bash
curl "https://api.ugilabs.com/v1/rank/eu/Isim/Etiket" \
  -H "Authorization: Bearer API_ANAHTARINIZ"
```

**3. Kütüphanesiz mi çağırıyorsunuz?** Başarılı yanıtlarda sonuç `data` içindedir:

```jsonc
{
  "status": 200,
  "data": {
    "name": "Isim",
    "tag": "Etiket",
    "puuid": "6f1d2c3b-…",
    "current_data": {
      "currenttier": 21,
      "currenttierpatched": "Ascendant 1",
      "ranking_in_tier": 47,          // RR
      "wins": 31,                     // bu act
      "games": 58
    },
    "peak": { "tier": 22, "tier_patched": "Ascendant 2" },
    "by_season": [ /* her act için bir kayıt */ ]
  }
}
```

> [!WARNING]
> Anahtarınız şifre gibidir. Sunucunuzda ya da ortam değişkeninde tutun; tarayıcı koduna, herkese açık bir repoya veya ekran görüntüsüne koymayın. Sızarsa panelden yenileyin.

`X-API-Key: API_ANAHTARINIZ` başlığı da çalışır. `?api_key=` başlık gönderemeyen araçlar içindir, ama adresteki anahtar kayıtlara düşer.

## Hangi uç noktayı kullanmalıyım?

| Ne yapmak istiyorum? | Kullanın |
| --- | --- |
| Güncel rank ve en yüksek rank göstermek | `rank` |
| Son maçlarda kazanılan ve kaybedilen RR'ı göstermek | `rank-history` (en fazla 20 maç) |
| Daha uzun bir RR grafiği çizmek | `stored-rank-history` |
| Son maçları listelemek | `matches` |
| Daha geriye gitmek; harita, ajan veya act'e göre filtrelemek | `stored-matches` |
| Oyuncunun ajan ve harita sonuçlarını karşılaştırmak | `stats` |
| Bir maçın tam skor tablosunu göstermek | `match` |
| Oyuncu maç bitirince haber almak | Sürekli sormak yerine [webhook](#webhook) |

**`stored-*` ve `stats` bizim kayıtlarımızı okur.** PUUID ile sorduğunuzda Riot sorgusu harcamazlar, ama yalnızca ugiAPI üzerinden çekilmiş verileri içerirler. Eksik maç olabilir; "tüm zamanlar" diye göstermeyin.

## Tüm uç noktalar

Temel adres `https://api.ugilabs.com`. Bölgeler: `eu`, `na`, `ap`, `kr`, `br`, `latam`; oyuncu uçlarında `auto` da olur ([ne harcar?](#bölgeyi-yazmam-gerekir-mi)). İsimleri URL'ye uygun kodlayın (`Bir%20Oyuncu`); kütüphaneler bunu kendisi yapar.

**Oyuncu**

| Uç nokta | Ne döner | Seçenekler |
| --- | --- | --- |
| `GET /v1/account/{name}/{tag}` | PUUID, Riot ID, seviye, oyuncu kartı, unvan | `region`, `enrich=false` |
| `GET /v1/rank/{region}/{name}/{tag}` | Kademe, RR, galibiyet ve maç sayısı, en yüksek rank, act özeti | `force` |
| `GET /v1/rank-history/{region}/{name}/{tag}` | RR değişimleri: öncesi ve sonrası, bonus, iade, düşüş koruması | `size` 1–20, `force` |
| `GET /v1/stored-rank-history/{region}/{name}/{tag}` | Kayıtlı RR değişimleri ve özeti (net RR, zirve) | `season`, `size`, `page` |
| `GET /v1/stats/{region}/{name}/{tag}` | Ajan ve harita bazında toplamlar | `mode`, `map`, `agent`, `season` |

**Maçlar**

| Uç nokta | Ne döner | Seçenekler |
| --- | --- | --- |
| `GET /v1/matches/{region}/{name}/{tag}` | Son maçlar: K/D/A, headshot %, ADR, ilk kill, ekonomi | `size`, `mode`, `start`, `force` |
| `GET /v1/stored-matches/{region}/{name}/{tag}` | Kayıtlı maçlar ve özeti (kazanma %, K/D, HS %, ADR, ACS) | `mode`, `map`, `agent`, `season`, `size`, `page` |
| `GET /v1/match/{matchId}` | Bütün oyuncular, iki takım, bütün turlar | `region` |

**Oyun**

| Uç nokta | Ne döner | Seçenekler |
| --- | --- | --- |
| `GET /v1/leaderboard/{region}` | Liderlik tablosu | `actId`, `size` 1–200, `start`, `search` |
| `GET /v1/content` | Ajanlar, haritalar, act'ler, modlar, kartlar, unvanlar | `locale` (`en-US`, `tr-TR`) |
| `GET /v1/crosshair` | Nişangâh kodunun görseli | `code`, `size` 32–1024, `format` (`png`, `svg`) |
| `GET /v1/version` | Güncel oyun sürümü | |
| `GET /v1/status/{region}` | API ve Riot servis durumu, **anahtar gerekmez** | |

**Webhook oyuncuları**

| Uç nokta | Ne yapar |
| --- | --- |
| `GET /v1/webhook` | Webhook durumunu ve oyuncu sınırını gösterir |
| `GET /v1/webhook/players` | Takip edilen oyuncuları listeler |
| `POST /v1/webhook/players` | Oyuncuyu takibe alır |
| `DELETE /v1/webhook/players/{id}` | Oyuncuyu takipten çıkarır |

- **PUUID ile:** oyuncu alan her yolun `/v1/by-puuid/…` hâli de var, örneğin `/v1/by-puuid/rank/{region}/{puuid}`. Oyuncu adını değiştirse de PUUID aynı kalır.
- **`mode`:** `competitive`, `unrated`, `swiftplay`, `spikerush`, `deathmatch`, `teamdeathmatch`, `premier`, `escalation`, `replication`, `snowball`, `newmap`, `custom`.
- **`season`:** `/v1/content` içindeki act UUID'si.
- **Türkçe adlar:** Türkçesi olan harita, ajan ve rank adları için `?lang=tr` ekleyin.

Bütün alanlar [dokümantasyonda](https://api.ugilabs.com/docs/?lang=tr) ve [`openapi.json`](openapi.json) dosyasında (OpenAPI 3.1) anlatılıyor.

## Kütüphaneler

| | JavaScript / TypeScript | Python | PHP |
| --- | --- | --- | --- |
| Gereken | Node.js 18+, Deno veya Bun | Python 3.8+, `requests` | `curl` eklentili PHP 8.1+ |
| Kurulum | `npm install ugiapi` | `pip install ugiapi` | `composer require bnsware/ugiapi` |
| Rehber (İngilizce) | [`js/README.md`](js/README.md) | [`python/README.md`](python/README.md) | [`php/README.md`](php/README.md) |

Kısa komutlar en çok gereken alanları verir. Yanıtın tamamı `raw`, kalan limitleriniz `meta` içindedir:

```js
const rank = await ugi.rank('Isim#Etiket');

rank.raw.by_season;               // bütün alanlar, dokümantasyondaki gibi
rank.meta.rateLimit.remaining;    // bu dakika kalan istek
```

Her uç noktanın bir de tam komutu var (`getMatch`, `getLeaderboard`, `getStoredMatches`…); rehberlerde listeli.

Üçü de bütün uç noktaları kapsar ve sıkıcı işleri sizin yerinize yapar:

- **Limitler:** dakikalık limit bitince yavaşlar; `429` ve `503` yanıtlarında API'nin söylediği süre kadar bekleyip yeniden dener. Günlük kota bittiyse denemez.
- **Önbellek:** açarsanız aynı soru yeniden istek harcamaz. Eskiyen yanıt ETag ile kontrol edilir.
- **Hatalar:** sabit bir `code` taşıyan tek tip hata; limitler, önbellek durumu ve maliyet `meta` içinde.
- **Discord:** rank verisini tek satırda hazır karta çevirir.
- **Webhook:** bildirimin imzasını doğrular. JavaScript ve Python ayrıca tekrarları atlar ve her olay için sizin fonksiyonunuzu çağırır.
- **Python ve asyncio:** `AsyncUgiApi` aynı komutları `await` ile sunar, Discord botunuz donmaz.

Başka bir dil mi kullanıyorsunuz? [`openapi.json`](openapi.json) dosyasından [OpenAPI Generator](https://openapi-generator.tech/) ile kütüphane üretebilir ya da dosyayı Postman'e aktarabilirsiniz.

## Hazır örnekler

| Örnek | JavaScript | Python | PHP |
| --- | --- | --- | --- |
| `/rank` komutlu Discord botu | [discord-bot.js](js/examples/discord-bot.js) | [discord_bot.py](python/examples/discord_bot.py) | |
| Terminalde oyuncu özeti | [player-stats.js](js/examples/player-stats.js) | [player_stats.py](python/examples/player_stats.py) | |
| En çok oynanan ajanlar, haritalar ve RR gidişatı | [agent-stats.js](js/examples/agent-stats.js) | [agent_stats.py](python/examples/agent_stats.py) | [agent_stats.php](php/examples/agent_stats.php) |
| Bütün takımın rankı tek seferde | [team-ranks.js](js/examples/team-ranks.js) | [team_ranks.py](python/examples/team_ranks.py) | |
| Webhook alıcısı | [webhook-server.js](js/examples/webhook-server.js) | [webhook_flask.py](python/examples/webhook_flask.py) | [webhook.php](php/examples/webhook.php) |
| Kanala rank kartı gönderme | |  | [discord_rank.php](php/examples/discord_rank.php) |
| Önbellekli küçük rank sayfası | |  | [rank_page.php](php/examples/rank_page.php) |

Bütün örnekler yayındaki paketleri kullanır. Dosyayı boş bir klasöre kopyalayın, en üstünde yazan kurulum komutunu çalıştırın ve anahtarınızla başlatın.

Önizlemeli örneklerin tamamı: [api.ugilabs.com/examples](https://api.ugilabs.com/examples?lang=tr).

**Yayıncı mısınız?** Kod yazmanız gerekmeyebilir. Paneldeki [yayın araçları](https://api.ugilabs.com/panel/stream) OBS için canlı rank kutusu, Nightbot ve StreamElements için `!rank` komutu verir.

## Paketler ve limitler

| | Basic | Advanced | Premium |
| --- | :-: | :-: | :-: |
| Ücret | Ücretsiz | Ücretsiz, başvuruyla | Ücretli |
| Bir istekte maç | 5 | 10 | 20 |
| Bir sayfada kayıt | 20 | 50 | 100 |
| `?force=true` ile önbelleği atlama | – | – | ✓ |
| [Webhook](#webhook) | – | – | ✓ |

Her anahtar için üç şey sayılır:

1. **Dakikalık istek**
2. **Günlük istek**, her gün 00:00 UTC'de sıfırlanır
3. **Riot sorgu bütçesi**: yalnızca Riot'tan taze veri çekmemiz gerektiğinde harcanır. Önbellekten gelen yanıtlar bedavadır.

Paketlerin güncel rakamları ve veri tazeliği [canlı tabloda](https://api.ugilabs.com/docs/?lang=tr#rate-limiting). Değişebildikleri için koda sabit yazmayın, yanıt başlıklarından okuyun.

## Daha az istek harcamak

- **PUUID'yi saklayın.** Riot ID'yi bir kez arayın, sonra `by-puuid` yollarını kullanın.
- **ETag'i geri gönderin.** `If-None-Match` ile yollayın; veri değişmediyse boş bir `304` gelir.
- **Webhook kullanın,** aynı oyuncuyu her dakika sormayın.
- **Başlıkları izleyin** ve sıfıra yaklaşınca yavaşlayın.

| Başlık | Anlamı |
| --- | --- |
| `X-RateLimit-Limit`, `-Remaining`, `-Reset` | Bu dakikanın istekleri (gün için `X-RateLimit-Daily-*`) |
| `X-RateLimit-Upstream-*` | Dakikalık Riot sorgu bütçesi (gün için `X-RateLimit-Upstream-Daily-*`) |
| `X-Upstream-Cost` | Bu isteğin harcadığı Riot sorgusu; `0` ise hiç harcamadı |
| `X-Cache`, `Age`, `X-Cache-TTL` | `HIT` veya `MISS`, verinin yaşı, kaç saniye daha taze sayılacağı |
| `RateLimit`, `RateLimit-Policy` | Aynı limitler, IETF taslak biçiminde |
| `Retry-After` | Yeniden denemeden önce beklenecek saniye |
| `X-Region` | `auto` ile sorduğunuzda bulunan bölge |
| `X-Request-Id` | Yardım isterken bunu da yazın |

## Hatalar

```json
{ "status": 404, "error": "Player not found", "code": "player_not_found", "request_id": "ab85df05829198f2" }
```

Programınızda `code` alanına bakın. `error` metni insanlar içindir, değişebilir.

| HTTP | Ne oldu? | Kodlar |
| :-: | --- | --- |
| 400 | İstekte bir yanlışlık var | `bad_request`, `missing_parameters`, `invalid_region`, `invalid_name`, `invalid_tag`, `invalid_puuid`, `invalid_match_id`, `invalid_act`, `invalid_locale`, `invalid_mode`, `invalid_map`, `invalid_agent`, `invalid_parameter`, `invalid_body`, `invalid_crosshair`, `act_unknown`, `force_not_allowed` |
| 401 | Anahtar yok ya da geçersiz | `api_key_missing`, `api_key_invalid` |
| 403 | Anahtarın buna izni yok | `ip_not_allowed`, `origin_not_allowed`, `forbidden`, `tier_locked` |
| 404 | Bulunamadı | `player_not_found`, `region_not_found`, `not_found`, `endpoint_not_found` |
| 405 | Yanlış HTTP yöntemi | `method_not_allowed` |
| 409 | Webhook oyuncusu eklenemedi | `limit_reached`, `already_tracked` |
| 414 | Adres çok uzun | `bad_request` |
| 429 | Bir limit doldu | `rate_limited`, `daily_quota_exceeded`, `user_daily_quota_exceeded`, `upstream_budget_exceeded` |
| 503 | Geçici olarak kullanılamıyor | `service_unavailable`, `maintenance` |

## Webhook

Tekrar tekrar sormak yerine biz size haber verelim. [Panelde](https://api.ugilabs.com/panel/webhooks) bir adres girin, takip edilecek oyuncuları oradan ya da API ile ekleyin. Webhook **Premium** pakette var; güncel oyuncu sınırı ve kontrol sıklığı [dokümantasyonda](https://api.ugilabs.com/docs/?lang=tr#webhooks).

| Olay | Ne zaman gelir? |
| --- | --- |
| `match.new` | Oyuncunun geçmişinde yeni bir maç göründüğünde |
| `rank.changed` | Kademe veya RR değiştiğinde |
| `account.level_changed` | Hesap seviyesi değiştiğinde |
| `webhook.test` | Paneldeki deneme düğmesine bastığınızda |

```jsonc
{
  "event": "match.new",
  "delivery_id": "3f2a9c1e7b4d4f0a8e6b2c5d1a9f7e3b",
  "puuid": "44444444-…",
  "region": "eu",
  "label": "Ana hesap",
  "changes": { "rr": { "from": 50, "to": 71 } },   // yalnızca değişenler
  "data": {                                        // şu anki durum
    "account": { "name": "Isim", "tag": "Etiket", "account_level": 41 },
    "rank": { "tier": 12, "tier_name": "Gold 1", "rr": 71 },
    "last_match": { "queue": "competitive", "won": true, "kills": 20, "deaths": 10, "assists": 5 }
  },
  "sent_at": "2026-11-17T20:15:03Z"
}
```

Gelen bildirimi güvenle işlemek için:

1. **Doğrulayın:** `WebhookReceiver` (JavaScript ve Python) veya `WebhookReceiver::fromRequest` (PHP) bunu yapar. Kendiniz yazıyorsanız yeniden kodlanmış JSON'u değil, ham gövdeyi kullanın.
2. **5 saniye içinde `2xx` dönün,** uzun işleri sonra yapın.
3. **Tekrarları atlayın.** Yeniden denemelerde `X-UGI-Delivery` aynı kalır.

Ulaşmayan bildirim 1, 5 ve 30 dakika sonra yeniden denenir. Üst üste 20 başarısız denemede webhook kapanır, siz yeniden açana kadar kapalı kalır.

**Sadece Discord'a mesaj mı düşsün?** Panele bir Discord kanal webhook adresi yapıştırın; hazır kartlar gelir, sunucuya gerek kalmaz.

## Sık sorulanlar

**Ücretsiz mi?**
Basic ücretsiz. Advanced da başvurunuz onaylanınca ücretsiz. Premium ücretli.

**Gördüğüm rank birkaç dakika eski, neden?**
Yanıtlar ortak bir önbellekten gelir. En fazla ne kadar eski olabileceği paketinize bağlı; `Age` başlığı tam saniyesini söyler.

**Maç `matches` içinde var, `stored-matches` içinde yok?**
Kayıtlar, maçlar ugiAPI üzerinden çekildikçe birikir; eksik olabilir.

**Doğrudan sitemin tarayıcı kodundan çağırabilir miyim?**
Kendi sunucunuzdan çağırın. Tarayıcı kodundaki her şeyi ziyaretçiler okuyabilir, anahtarınızı da.

**Neler yok?**
Mağaza, envanter, canlı veya başlamamış maç, konsol oyuncuları, Premier takımları ve espor verileri.

**Eski `/v1/mmr` adresi hâlâ çalışıyor, değiştirmeli miyim?**
Evet, `/v1/rank` ve `/v1/rank-history` kullanın. Eski yollar kullanımdan kaldırılıyor.

**Nereden yardım alırım?**
[Panelin](https://api.ugilabs.com/panel/support) Destek sayfasından talep açın, `request_id` değerini de yazın. Sorun bu kütüphanelerdeyse [issue açın](https://github.com/bnsware/valorant-api-unofficial/issues). Anahtarınızı asla paylaşmayın.

## Kurallar

[Kullanım Koşulları](https://api.ugilabs.com/legal/terms?lang=tr) geçerlidir. Kısaca:

- Anahtarınızı paylaşmayın, limitlerini aşmaya çalışmayın.
- Başkalarının mağazasını, cüzdanını veya envanterini gösteren araçlar sunmayın.
- Gizlenmiş oyuncu isimlerini açığa çıkarmayın; alım satım veya değerleme için hesap kontrolü yapmayın.
- Oyuncuların bilgisi veya rızası olmadan büyük ölçekte veri toplamayın, profil çıkarmayın.
- Verileri kimseyi taciz etmek, takip etmek, zarar vermek ya da yasa dışı bir iş için kullanmayın.

Uymamak anahtarınızın ve hesabınızın kapatılmasına yol açabilir.

## Yasal

ugiAPI, Riot Games tarafından desteklenmemektedir ve Riot Games'in ya da Riot Games mülklerinin üretimi veya yönetimiyle resmî olarak ilgili kimsenin görüşlerini yansıtmaz. Riot Games, Valorant ve ilgili tüm mülkler Riot Games, Inc.'in ticari markaları veya tescilli ticari markalarıdır.

Bu repodaki kod [MIT Lisansı](LICENSE) ile yayınlanır. API "olduğu gibi" sunulur; kesintisiz çalışması veya verilerin doğruluğu garanti edilmez. Ajan, harita ve rank görselleri [valorant-api.com](https://valorant-api.com) kaynaklıdır.
