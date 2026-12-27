# AnatomiLab 3D – Veteriner Anatomi & Klinik Stüdyo (Pro v2)

6 katmanlı etkileşimli 3B veteriner anatomi atlası, gerçek Smithsonian USNM CC0 osteoloji taramaları, canlı 3-düzlem MPR DICOM/BT-MR istasyonu, Evre I–IV patoloji simülatörü, ICU vital monitör ve çok aşamalı OSCE vaka sınavı.

## Öne Çıkan Özellikler

- **6 Katmanlı Tam Vücut Veteriner Atlası:** Köpek, Kedi, At, Sığır (4 bölmeli rumen/retikulum/omasum/abomasum), Kartal ve Alabalık.
- **Gerçek 3B Müze Osteoloji Taramaları (`models/*.glb`):** Smithsonian USNM koleksiyonundan 6 adet ikili `.glb` model (`canis`, `cat`, `cetacean`, `tortoise`, `shark`, `diodon`) isteğe bağlı (on-demand) akışlı yükleme ile sunulur.
- **🩻 3-Düzlem Canlı MPR DICOM / BT-MR İstasyonu:** Axial, Sagittal ve Dorsal düzlemlerde Kemik / Yumuşak Doku / Akciğer / MRI T2 pencereleme (W/L), Hounsfield Birimi (HU) okuyucu ve 3B kesit senkronizasyonu.
- **🧬 3B Canlı Klinik Patoloji Simülatörü (Evre I–IV):** Türe özgü hastalıklarda (MMVD, GDV, LDA, TRP, kolik, FLUTD vb.) gerçek zamanlı organ deformasyonu, renk değişimi, efekt halesi ve vital tepki.
- **💓 Canlı ICU Vital Monitörü:** Lead II EKG (VPC/galop/taşikardi), SpO₂ pletismograf, EtCO₂ kapnografi dalgaları ve alarm durumları.
- **🏥 İnteraktif OSCE Klinik Vaka Simülatörü:** 6 gerçekçi vakada 2 aşamalı (organ seçimi + tanı/protokol) değerlendirme ve `localStorage` ilerleme takibi.
- **🔗 Paylaşılabilir Derin Bağlantı & 🎙️ Sesli Telaffuz:** Kamera, katman, tema, seçili yapı ve patoloji durumunu tek URL ile paylaşma; Türkçe & Latince Web Speech telaffuzu.
- **🪒 Sanal Katman Soyma, 🧊 ViewCube, `Ctrl+K` Komut Paleti & `?` Kısayol Rehberi**
- **PWA / Çevrimdışı Destek:** `manifest.json`, `assets/icon.svg`, `sw.js` (`.glb` ve kütüphaneler cache-first, uygulama kabuğu network-first).

## Vercel Dağıtımı (Statik)

Depo doğrudan Vercel üzerinden ek derleme adımı gerektirmeden dağıtılacak şekilde yapılandırılmıştır:
- `vercel.json`: `.glb` (`model/gltf-binary`), `/lib/*`, `/assets/*` için immutable önbellek, `index.html` / `sw.js` için `no-cache`, ve güvenlik başlıkları.
- `.vercelignore` ve `.gitignore`: Çevrimdışı `file://` yedeği olan `js/scans.js` (8.15 MB Base64) ve `*.zip` dosyaları hariç tutulur.

## Yerel Çalıştırma

Herhangi bir statik sunucu ile servis edilebilir (örn. `npx serve .` veya `python -m http.server`). Yerel çevrimdışı pakette `index.html` doğrudan `file://` üzerinden de çalışır (`js/scans.js` yedeğiyle).
