# Multi-Host Chat

Farklı makinelerdeki sohbetlerini tek Paseo penceresinde aç. Her oturum kendi makinesinde kalır.

**Kod incelemesiyle başla.** İki ajandan aynı değişikliği incelemesini iste. Yanıtlarını yan yana karşılaştır, ardından testleri yazacak ajan için bir takip mesajı hazırla. Ajanlar sırayla çalışacaksa **İş akışı** ile her birine hangi önceki yanıtın aktarılacağını seç.

**Dosyalar** seçili sohbetin çalışma klasörünü sözdizimi renklendirmeli ve satır numaralı önizlemelerle gösterir; **Değişiklikler** sekmesi ise mevcut Git dalını, değişen dosyaları ve farkları salt okunur olarak listeler. Başka sohbete geçerken açık dosyayı korumak için projeyi sabitle. Dosyalarına bakacağın her makinede bu sürümü kur ve izin ver. Sunucu bileşeni yalnızca klasörleri ve dosyaları okur ve sohbetin çalışma klasöründe sabit argümanlı, salt okunur Git durum/fark komutları çalıştırır (kancalar, indeks yazımı ve harici fark sürücüleri kapalıdır; depoda tanımlı `clean` filtreleri Git tarafından çalıştırılabilir). Dosyalar veya farklar hassas veri içerebileceğinden yalnız güvendiğin depolarda aç.

**Terminal** seçili sohbetin makinesini ve klasörünü gösterir. Mevcut bir terminali aç veya **Yeni terminal** ile bu klasörde bir kabuk başlat. Paseo terminali kendi sekmesinde açar. Eklenti komut göndermez. Kenar çubuğundan panona dönebilirsin.

## Başlangıç

Eklentiyi uygulamanın bağlandığı makinelerden birine kur. Makineler ve sohbetler Paseo'da önceden hazır olmalı.

```sh
paseo plugin add tahaahiskali/multi-host-chat
```

Kenar çubuğundan **Multi-Host Chat**'i aç. Paseo önce eklentiye bu cihazda izin vermeni isteyebilir.

- **Göz at.** Boş panoda **Demoyu dene** ile altı kurgusal sohbeti keşfet. Hiçbir şey kaydedilmez veya gönderilmez.
- **Sohbetlerini ekle.** **Sohbet ekle**'ye bas, farklı makinelerden sohbetleri işaretle ve tek seferde ekle. Her makineye ayrı sütun için **Makineye göre**'yi aç.
- **Düzenle.** En fazla sekiz pano ve pano başına on sohbet kullanabilirsin. Masaüstü ve web'de **Düzeni değiştir** modunda ayırıcıları sürükleyerek boyutlandır, **Bitti** ile boyutları kilitle. Renkli şerit makineyi gösterir.

**Pano ayarları**'nda Paseo'nun dilini izle veya English, Türkçe ya da 简体中文 seç.

## Birlikte çalışma

- **Gruba gönder.** **Görevler**'de sohbetleri seç, tek mesaj yaz, içeriği ve alıcıları kontrol edip onayla. Varsayılan seçenek **Sıraya al**'dır. **Yönlendir**, bazı sağlayıcılarda çalışan komutu kesebilir.
- **Yanıtları karşılaştır.** Yanıtları yan yana oku, ortak ifadeleri grupla, Markdown olarak veya yazdırma penceresinden PDF olarak dışa aktar. Eşleştirme sözcükleri karşılaştırır. Anlamı sen değerlendir.
- **İş akışı kur.** Sohbetleri sırala, talimatları yaz ve her birinin hangi önceki yanıtı alacağını seç. **Görsel** görünümde sayılar sırayı, oklar aktarılacak yanıtı gösterir. Geçersiz bağlantıları incelemeden önce düzelt.
- **Aradığını bul.** Komut paleti bağlı makinelerdeki sohbetlerde arama yapar. Etkinlik merkezi çalışan, boşta ve dikkat bekleyen oturumları makine yanıt süreleriyle gösterir.
- **Panoya dön.** Dosya açınca tekli sohbete geçebilirsin. Sohbetin üst çubuğundaki **Panoya dön** düğmesi veya Ctrl/Cmd+Shift+H, gönderilmemiş taslakların yerindeyken seni panoya döndürür.

İncelediğin iş akışını başlatmak, seçtiğin yanıtların belirtilen sohbetlere ve sağlayıcılarına otomatik aktarılmasına izin verir. Pencereyi açık tut. Durdurmak sonraki adımları engeller, gönderilmiş mesajlar sohbetlerde kalır. Her yanıtı tek tek onaylamak istiyorsan elle ilet.

## Gereksinimler

Uygulamada ve makinelerde Paseo 0.20.3 veya üzeri gerekir. Kompakt mod masaüstü ve web'de çalışır. Tarayıcıdan göndermek için HTTPS veya localhost gerekir. Telefonda sohbetler tek tek, Paseo'nun kendi mesaj kutusuyla açılır. **Önceki** ve **Sonraki** ile geçiş yap, daha fazla seçenek için alt panelin tutamacını yukarı çek.

Eklenti, Paseo'nun tema seçicisine dört tema da ekler.

## Veriler ve sınırlar

Pano oturum durumunu, sohbetleri, mesaj kuyruklarını ve sağlayıcı kullanımını mevcut Paseo bağlantıların üzerinden okur. Seçtiğin her makine, onayladığın mesajın ve ekinin kendi kopyasını yapılandırılmış sağlayıcısı için alır. Masaüstü ve web'de grup mesajına bir UTF-8 metin dosyası veya bir görsel ekleyebilirsin.

Düzenler, panoyu görüntülediğin cihazda saklanır. Dışa aktarılan düzen dosyası pano adlarını, makine ve oturum kimliklerini ve görünüm ayarlarını içerir.

Kompakt taslaklar, yarım kalan görevler, istek şablonları ve görev geçmişi varsayılan olarak bellekte tutulur. Panodan ayrılınca korunur, Paseo yenilenince veya kapanınca silinir. Güvendiğin masaüstü veya tarayıcıda Pano ayarları'ndaki **Yerel kurtarmayı aç**, ekler dahil parola korumalı bir kopya saklar. Unutulan parola kurtarılamaz. **Yerel kurtarmayı sil** bu kopyayı kaldırır. Geri yükleme hiçbir zaman mesaj göndermez.
