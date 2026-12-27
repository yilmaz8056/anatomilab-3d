/* ==========================================================================
   pro.js – AnatomiLab 3D Pro Veteriner İş İstasyonu Modülleri
   1. 🩻 3-Düzlem Canlı MPR DICOM / BT-MR Tomografi İş İstasyonu (W/L + HU Okuyucu)
   2. 🧬 3B Canlı Klinik Patoloji & Evre I–IV Simülatörü (Organ + Vital Tepki)
   3. 💓 Canlı ICU Vital Monitörü (Lead II EKG, SpO₂ Pletismograf, EtCO₂ Kapnografi)
   4. 🪒 Sanal Katman Soyma / Ghost Diseksiyon Bistürisi & 🖱️ Sağ Tık Bağlam Menüsü
   5. 🧊 İnteraktif 3B Yönelim Küpü (ViewCube) + ⌨️ Ctrl+K Komut Paleti + Telemetri
   ========================================================================== */
(function () {
  const A = window.__anat;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

  /* ---------- Ortak Durumlar ---------- */
  const mpr = { on: false, win: 'bone', axis: 'z', pos: 0, cursor: { x: 0, y: 0, z: 0 }, cache: [], dirty: true, lastPos: 99, lastAxis: '' };
  const patho = { on: false, idx: 0, sev: 0.5, active: null, saved: [], group: new THREE.Group() };
  const mon = { on: false, histEkg: new Array(220).fill(0), histSpo2: new Array(220).fill(0), histCo2: new Array(220).fill(0), lastDraw: 0 };
  const monTx = { o2: false, fluid: false, diur: false, antiarr: false };
  const layerOp = { bone: 1, muscle: 1, saved: { bone: [], muscle: [] } };
  const spot = { part: null, saved: [] };

  function syncHudOffsets() {
    const topEl = $('#stageTop');
    if (!topEl) return;
    const h = topEl.getBoundingClientRect().height || 84;
    document.documentElement.style.setProperty('--hud-top', Math.ceil(h + 18) + 'px');
  }
  syncHudOffsets();
  window.addEventListener('resize', syncHudOffsets);
  if (typeof ResizeObserver !== 'undefined' && $('#stageTop')) {
    new ResizeObserver(syncHudOffsets).observe($('#stageTop'));
  }
  const peel = { on: false, mode: 'hide', stack: [] };
  const osce = { on: false, idx: 0, stage: 1, solved: false, pendingLoad: false, done: [] };
  const tel = { frames: 0, lastTs: performance.now(), fps: 0, tris: 0 };
  const cmd = { open: false, items: [], selIdx: 0 };
  const OSCE_KEY = 'anatomilab_osce_v1';
  try { const raw = JSON.parse(localStorage.getItem(OSCE_KEY) || '[]'); if (Array.isArray(raw)) osce.done = raw; } catch (e) {}

  let toastTimer = null;
  function showToast(msg, dur = 2600) {
    const el = $('#proToast'); if (!el) return;
    el.textContent = msg;
    el.classList.remove('hide');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hide'), dur);
  }

  /* ---------- 🎙️ Sesli Türkçe & Latince Anatomi Telaffuzu ---------- */
  function speak(trName, latinName) {
    if (!trName) return;
    showToast(`🔊 ${trName}${latinName ? ' — ' + latinName : ''}`, 3000);
    if (!('speechSynthesis' in window)) {
      showToast('⚠️ Tarayıcınız sesli okuma (Speech Synthesis) desteklemiyor.', 3000);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u1 = new SpeechSynthesisUtterance(trName);
      u1.lang = 'tr-TR'; u1.rate = 0.96;
      window.speechSynthesis.speak(u1);
      if (latinName) {
        const cleanLat = String(latinName).split('(')[0].trim();
        if (cleanLat) {
          const u2 = new SpeechSynthesisUtterance(cleanLat);
          u2.lang = 'la'; u2.rate = 0.86;
          window.speechSynthesis.speak(u2);
        }
      }
    } catch (e) {}
  }

  /* ---------- 🔗 Tek Tık Paylaşılabilir 3B Derin Bağlantı (Deep-Link) ---------- */
  function buildShareUrl() {
    const p = new URLSearchParams();
    const cur = A.getCurAnimal();
    if (cur) p.set('a', cur.id);
    const visLayers = Object.keys(A.st.layers).filter(k => A.st.layers[k]);
    if (visLayers.length) p.set('l', visLayers.join(','));
    if (A.st.theme && A.st.theme !== 'studio') p.set('th', A.st.theme);
    if (A.st.viewMode && A.st.viewMode !== 'photo') p.set('vm', A.st.viewMode);
    if (typeof A.st.skinOp === 'number' && A.st.skinOp < 0.99) p.set('sop', A.st.skinOp.toFixed(2));
    if (A.st.exp > 0.01) p.set('exp', A.st.exp.toFixed(2));
    const cp = A.camera.position, ct = A.controls.target;
    p.set('cam', [cp.x, cp.y, cp.z, ct.x, ct.y, ct.z].map(n => n.toFixed(3)).join(','));
    if (patho.on && patho.idx > 0) {
      p.set('patho', String(patho.idx));
      p.set('sev', patho.sev.toFixed(2));
    }
    if (mon.on) p.set('mon', '1');
    if (mpr.on) {
      p.set('mpr', '1');
      p.set('win', mpr.win);
      p.set('ax', mpr.axis);
      p.set('pos', mpr.pos.toFixed(2));
    }
    if (A.st.sel && A.st.sel.userData && A.st.sel.userData.info) {
      p.set('sel', A.st.sel.userData.info.name);
    }
    if (osce.on) p.set('osce', String(osce.idx + 1));
    return location.origin + location.pathname + '#' + p.toString();
  }

  function copyFallback(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch (e) { return false; }
  }

  function shareCurrentView() {
    const url = buildShareUrl();
    const cur = A.getCurAnimal();
    const isTouch = matchMedia('(pointer: coarse)').matches;
    if (isTouch && navigator.share) {
      navigator.share({
        title: `AnatomiLab 3D – ${cur ? cur.name : 'Veteriner Atlas'}`,
        text: 'AnatomiLab 3D klinik görünüm bağlantısı',
        url
      }).catch(() => {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => showToast('🔗 3B klinik görünüm bağlantısı kopyalandı!'))
        .catch(() => {
          copyFallback(url);
          showToast('🔗 3B klinik görünüm bağlantısı kopyalandı!');
        });
    } else {
      copyFallback(url);
      showToast('🔗 3B klinik görünüm bağlantısı kopyalandı!');
    }
  }

  /* ---------- 🏥 İnteraktif OSCE Klinik Vaka & Ayırıcı Tanı Veritabanı ---------- */
  const OSCE_CASES = [
    {
      id: 'dog_mmvd', animal: 'dog', pathoIdx: 1, sev: 0.80,
      re: /kalp|heart|cor\b/i,
      title: 'Vaka 1 · Köpek (Kardiyoloji Acil)',
      anamnesis: '<b>Anamnez:</b> 10 yaşlı Cavalier King Charles. Gece artan öksürük, egzersiz intoleransı, oskültasyonda sol apikal 4/6 sistolik üfürüm ve belirgin taşipne izleniyor. <b>Aşama 1:</b> Model üzerinde primer etkilenen organa tıklayın.',
      options: [
        { txt: 'MMVD Evre C — Furosemid IV, O₂ desteği ve Pimobendan', ok: true },
        { txt: 'Astım atağı — Tek başına yüksek doz kortikosteroid', ok: false },
        { txt: 'GDV şüphesi — Acil gastrik trokarizasyon', ok: false },
        { txt: 'Hipotiroidizm — Oral levotiroksin başlanması', ok: false }
      ],
      rationale: 'Doğru! Sol atriyum dilatasyonu ve pulmoner ödem ile seyreden Miksomatöz Mitral Kapak Hastalığında (ACVIM Evre C) acil diürez (furosemid), oksijenizasyon ve pozitif inodilatör (pimobendan) esastır.'
    },
    {
      id: 'dog_gdv', animal: 'dog', pathoIdx: 2, sev: 0.82,
      re: /mide|ventriculus|gaster/i,
      title: 'Vaka 2 · Köpek (Gastrointestinal Acil)',
      anamnesis: '<b>Anamnez:</b> 7 yaşlı Alman Çoban Köpeği. Yemek sonrası sonuçsuz öğürme, dakikalar içinde şişen gergin karın, soluk mukoza ve CRT > 3 sn. <b>Aşama 1:</b> Model üzerinde dönerek şişen primer organa tıklayın.',
      options: [
        { txt: 'GDV — Şok sıvısı, gastrik dekompresyon ve acil gastropeksi', ok: true },
        { txt: 'Basit gastrit — Antiemetik verip evde gözlem', ok: false },
        { txt: 'Kistitis — Oral antibiyotik reçetesi', ok: false },
        { txt: 'Pankreatit — 48 saat yalnız analjezi ve istirahat', ok: false }
      ],
      rationale: 'Doğru! Mide Dilatasyon-Volvulus (GDV) saniyelerle yarışan bir acildir: agresif IV kristaloid şok sıvısı, orogastrik/trokar dekompresyon ve ardından acil cerrahi derotasyon + gastropeksi gerekir.'
    },
    {
      id: 'cow_lda', animal: 'cow', pathoIdx: 2, sev: 0.78,
      re: /abomasum|şirden/i,
      title: 'Vaka 3 · Sığır (Ruminant Metabolizma & Cerrahi)',
      anamnesis: '<b>Anamnez:</b> Doğumdan 12 gün sonra süt veriminde ani düşüş, ketonüri ve sol 9–13. kaburgalar üzerinde karakteristik metalik "ping" sesi saptanıyor. <b>Aşama 1:</b> Model üzerinde yer değiştiren mide bölmesine tıklayın.',
      options: [
        { txt: 'Sol Abomasum Deplasmanı (LDA) — Omentopeksi / piloropeksi', ok: true },
        { txt: 'Akut köpüklü timpani — Sadece oral antiasit', ok: false },
        { txt: 'Basit ketozis — Cerrahi düşünmeden taburculuk', ok: false },
        { txt: 'Mastitis — Meme içi antibiyotik uygulaması', ok: false }
      ],
      rationale: 'Doğru! Doğum sonrası gazla dolan abomasumun (şirden) sol karın duvarı ile rumen arasına yükselmesi sol 9–13. kostalarda "ping" verir; kalıcı tedavi cerrahi fiksasyondur (omentopeksi/piloropeksi).'
    },
    {
      id: 'cow_trp', animal: 'cow', pathoIdx: 3, sev: 0.80,
      re: /retikulum|börkenek/i,
      title: 'Vaka 4 · Sığır (Travmatik Yabancı Cisim)',
      anamnesis: '<b>Anamnez:</b> Yüksek ateş (40.5°C), kambur duruş, ksifoid ağrı testi (+) ve belirgin jugular nabız. Kalp sesleri derinden ve boğuk geliyor. <b>Aşama 1:</b> Model üzerinde metal cismin deldiği mide bölmesine tıklayın.',
      options: [
        { txt: 'Travmatik Retiküloperitonitis (TRP) — Mıknatıs / ruminotomi + antibiyoterapi', ok: true },
        { txt: 'Hipokalsemi (Süt Humması) — Sadece kalsiyum glukonat infüzyonu', ok: false },
        { txt: 'Paraziter enterit — Geniş spektrumlu antelmintik', ok: false },
        { txt: 'Laminitis — Yalnız tırnak bakımı ve NSAİİ', ok: false }
      ],
      rationale: 'Doğru! Retikulumdan diyaframı aşan metal cisim perikarda ulaşarak travmatik perikarditise yol açar. Rumen mıknatısı/ruminotomi, sistemik antibiyoterapi ve destek tedavisi gerekir.'
    },
    {
      id: 'horse_colic', animal: 'horse', pathoIdx: 1, sev: 0.80,
      re: /sekum|caecum|çekum|kolon|colon/i,
      title: 'Vaka 5 · At (Akut Kolik Acili)',
      anamnesis: '<b>Anamnez:</b> Şiddetli terleme, karnına bakma, yere yatıp yuvarlanma, kalp hızı > 70 bpm ve sağ açlık çukurunda belirgin timpani mevcut. <b>Aşama 1:</b> Model üzerinde gazla gerilen kalın bağırsak bölümüne tıklayın.',
      options: [
        { txt: 'Akut Gaz Koliği — Nazogastrik entübasyon, IV sıvı ve analjezi', ok: true },
        { txt: 'Akut laminitis — Yalnız soğuk buz uygulaması', ok: false },
        { txt: 'Tetenus — Yalnız karanlık ahırda bekletme', ok: false },
        { txt: 'Dermatit — Topikal şampuan ve kortizon', ok: false }
      ],
      rationale: 'Doğru! Atta HR > 60 bpm ve kontrol edilemeyen yuvarlanma kritik kolik alarmıdır. Acil nazogastrik dekompresyon, yoğun IV sıvı resüsitasyonu, fluniksin/α2-agonist analjezi ve cerrahi değerlendirme şarttır.'
    },
    {
      id: 'cat_flutd', animal: 'cat', pathoIdx: 2, sev: 0.85,
      re: /mesane|vesica/i,
      title: 'Vaka 6 · Kedi (Üriner & Elektrolit Acili)',
      anamnesis: '<b>Anamnez:</b> 4 yaşlı kısırlaştırılmış erkek kedi. 24 saattir idrar yapamama, palpasyonda portakal büyüklüğünde sert kitle ve EKG’de sivri T dalgası izleniyor. <b>Aşama 1:</b> Model üzerinde aşırı gerilen organa tıklayın.',
      options: [
        { txt: 'Üretral Obstrüksiyon (FLUTD) — Hiperkalemi stabilizasyonu + üretral kateterizasyon', ok: true },
        { txt: 'Kabızlık — Oral laksatif verip 2 gün bekleme', ok: false },
        { txt: 'Üst solunum yolu enfeksiyonu — Nebulizasyon', ok: false },
        { txt: 'Diabetes mellitus — Acil yüksek doz insülin bolusu', ok: false }
      ],
      rationale: 'Doğru! Yaşamı tehdit eden hiperkalemiye bağlı kardiyak aritmi riski nedeniyle önce kalsiyum glukonat/sıvı ile kalp stabilize edilir, ardından anestezi altında üretral obstrüksiyon açılarak kateter yerleştirilir.'
    }
  ];

  A.scene.add(patho.group);

  const ghostMatBase = new THREE.MeshPhysicalMaterial({
    color: 0x9ec5e6, transparent: true, opacity: 0.14, roughness: 0.25,
    depthWrite: false, side: THREE.DoubleSide
  });

  /* ---------- Türlere Göre Fizyolojik Bazal Vitaller ---------- */
  const BASE_VITALS = {
    dog:   { hr: 90,  spo2: 99, rr: 20, sys: 120, dia: 78, temp: 38.5 },
    cat:   { hr: 140, spo2: 99, rr: 26, sys: 124, dia: 82, temp: 38.6 },
    horse: { hr: 38,  spo2: 99, rr: 12, sys: 118, dia: 74, temp: 37.8 },
    cow:   { hr: 65,  spo2: 99, rr: 24, sys: 128, dia: 82, temp: 38.6 },
    eagle: { hr: 180, spo2: 99, rr: 28, sys: 145, dia: 95, temp: 41.2 },
    fish:  { hr: 54,  spo2: 96, rr: 45, sys: 42,  dia: 28, temp: 14.0 },
    _def:  { hr: 80,  spo2: 98, rr: 18, sys: 120, dia: 80, temp: 38.2 }
  };

  /* ---------- 🧬 Türe Özgü 3B Canlı Klinik Patoloji Veritabanı ---------- */
  const PATHO_DB = {
    dog: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal Anatomi)', desc: 'Tüm organ ve sistemler fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'mmvd', name: '💔 MMVD – Kardiyomegali & Pulmoner Ödem',
        re: /kalp|heart|cor\b/i, re2: /akciğer|pulmo/i,
        scale: [1.48, 1.38, 1.48], color: 0xb82935, color2: 0xd98fa6,
        fx: 'edema', auscMode: 'murmur',
        v: { hr: 62, spo2: -11, rr: 28, sys: -18, dia: -8, temp: 0.2, rhythm: 'vpc' },
        desc: '<b>Miksomatöz Mitral Kapak Hastalığı (ACVIM Evre C/D):</b> Sol atriyum ve ventrikülde belirgin eksantrik hipertrofi (kardiyomegali; VHS > 10.5), trakea elevasyonu ve intersitisyel/alveoler <b>pulmoner ödem</b> (akciğer konjesyonu). Vital monitörde taşikardi, desatürasyon ve VPC aritmisi izlenir.'
      },
      {
        id: 'gdv', name: '⚠️ GDV – Mide Dilatasyon-Volvulus (Acil)',
        re: /mide|ventriculus|gaster/i, re2: /dalak|splen/i,
        scale: [1.95, 1.72, 1.85], rotZ: 1.15, color: 0xe66f51, color2: 0x3b0f2c,
        fx: 'gas', auscMode: 'normal',
        v: { hr: 96, spo2: -7, rr: 34, sys: -44, dia: -26, temp: -0.9, rhythm: 'tachy' },
        desc: '<b>Mide Dilatasyon-Volvulus (GDV):</b> Mide kendi ekseni etrafında dönerek gazla aşırı şişer; kaudal vena kava ve portal vene bası yaparak obstrüktif şok, splanknik konjesyon (büyümüş morumsu dalak) ve şiddetli sinüs taşikardisi oluşturur.'
      },
      {
        id: 'cirrhosis', name: '🟡 Karaciğer Sirozu & Abdominal Asit',
        re: /karaciğer|hepar|liver/i,
        scale: [0.76, 0.78, 0.80], color: 0xb08a42,
        fx: 'ascites',
        v: { hr: 22, spo2: -3, rr: 10, sys: -16, dia: -10, temp: -0.2, rhythm: 'sinus' },
        desc: '<b>Kronik Hepatopati / Siroz:</b> Karaciğer parankiminde rejeneratif nodüller, mikrohepatia, sarımsı-kahverengi fibrotik renk değişimi ve portal hipertansiyona sekonder karın boşluğunda serbest sıvı (<b>asit</b>).'
      },
      {
        id: 'ckd', name: '🫘 Kronik Böbrek Hastalığı & Hidronefroz',
        re: /böbrek|ren\b|kidney/i,
        scale: [1.55, 1.48, 1.50], color: 0xc29e96,
        fx: 'fluid',
        v: { hr: 26, spo2: -2, rr: 8, sys: 34, dia: 18, temp: -0.4, rhythm: 'sinus' },
        desc: '<b>Hidronefroz & Renal Hipertansiyon:</b> Üreteral obstrüksiyona bağlı renal pelvis dilatasyonu, soluk korteks rengi ve sistemik arteriyel hipertansiyon (RAAS aktivasyonu).'
      }
    ],
    cow: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal Ruminant Anatomisi)', desc: '4 bölmeli mide ve toraks fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'bloat', name: '💨 Akut Köpüklü Rumen Timpanisi (Şişkinlik)',
        re: /rumen|işkembe/i,
        scale: [1.62, 1.52, 1.72], posOff: [0, 0.08, 0.08], color: 0xd97d54,
        fx: 'gas',
        v: { hr: 58, spo2: -13, rr: 30, sys: -28, dia: -14, temp: 0.4, rhythm: 'tachy' },
        desc: '<b>Akut Rumen Timpanisi:</b> Baklagil merasında aşırı fermentasyon gazının köpük şeklinde hapsolması. Sol açlık çukurunu (<i>fossa paralumbalis sinistra</i>) taşarak diyaframa ve akciğerlere bası yapar; acil <b>trokarizasyon</b> gerektirir.'
      },
      {
        id: 'lda', name: '🔄 Sol Abomasum Deplasmanı (LDA)',
        re: /abomasum|şirden/i,
        scale: [1.58, 1.50, 1.42], posOff: [0.08, 0.24, 0.36], rotZ: 0.45, color: 0xe38b6d,
        fx: 'gas',
        v: { hr: 24, spo2: -2, rr: 8, sys: -8, dia: -4, temp: 0.1, rhythm: 'sinus' },
        desc: '<b>Sol Abomasum Deplasmanı (LDA):</b> Doğum sonrası gazla dolan abomasum (şirden), karın tabanından sol karın duvarı ile rumen arasına yükselir. Sol 9–13. kaburgalar üzerinde karakteristik metalik <b>"ping"</b> sesi verir.'
      },
      {
        id: 'trp', name: '🔩 Travmatik Retiküloperitonitis (TRP / Yabancı Cisim)',
        re: /retikulum|börkenek/i, re2: /kalp|cor\b/i,
        scale: [1.28, 1.24, 1.25], color: 0xc9423a, color2: 0x7c1c28,
        fx: 'wire',
        v: { hr: 44, spo2: -6, rr: 22, sys: -18, dia: -10, temp: 1.9, rhythm: 'tachy' },
        desc: '<b>TRP (Donanım Hastalığı):</b> Yutulan metal tel/çivinin retikulum duvarını ve diyaframı delerek perikard kesesine (<i>travmatik perikarditis</i>) ulaşması. Yüksek ateş, jugular nabız, ksifoid ağrı ve perikardiyal efüzyon halkası izlenir.'
      }
    ],
    horse: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal At Anatomisi)', desc: 'Tüm sistemler fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'colic', name: '⚠️ Akut Sekum Gaz Koliği & Timpani',
        re: /sekum|caecum|çekum|kolon|colon/i,
        scale: [1.65, 1.55, 1.65], color: 0xd96b52,
        fx: 'gas',
        v: { hr: 48, spo2: -5, rr: 20, sys: -22, dia: -12, temp: 0.5, rhythm: 'tachy' },
        desc: '<b>Akut Gaz Koliği:</b> Çekum ve büyük kolonda aşırı gaz birikimi, mezenterik gerilme ve ağrıya bağlı taşikardi (atta HR > 60 bpm kritik kolik uyarısıdır!).'
      },
      {
        id: 'laminitis', name: '🦴 Akut Laminitis (P3 Rotasyonu)',
        re: /distal falanks|p3|toynak/i,
        scale: [1.14, 1.14, 1.14], rotZ: -0.34, color: 0xd63638,
        fx: 'inflam',
        v: { hr: 26, spo2: -1, rr: 14, sys: 18, dia: 10, temp: 0.8, rhythm: 'sinus' },
        desc: '<b>Akut Laminitis:</b> Toynak lamellerinde enflamasyon ve derin dijital fleksör tendon çekmesi sonucu distal falanksın (P3) palmar rotasyonu ve dijital nabız artışı.'
      }
    ],
    cat: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal Kedi Anatomisi)', desc: 'Tüm sistemler fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'hcm', name: '💔 HCM – Hipertrofik Kardiyomiyopati',
        re: /kalp|cor\b|heart/i,
        scale: [1.46, 1.32, 1.46], color: 0x9e1b32,
        fx: 'edema', auscMode: 'gallop',
        v: { hr: 56, spo2: -10, rr: 32, sys: -16, dia: -6, temp: -0.3, rhythm: 'gallop' },
        desc: '<b>Kedi Hipertrofik Kardiyomiyopatisi (HCM):</b> Sol ventrikül duvarında konsantrik kalınlaşma, sol atriyum genişlemesi ve S3 galop ritmi. Arteriyel tromboembolizm (ATE) ve akciğer ödemi riski.'
      },
      {
        id: 'flutd', name: '⚠️ FLUTD – Üretral Tıkanıklık & Mesane Distansiyonu',
        re: /mesane|vesica/i,
        scale: [2.25, 2.15, 2.15], color: 0xd94646,
        fx: 'fluid',
        v: { hr: 42, spo2: -4, rr: 18, sys: -24, dia: -14, temp: -1.1, rhythm: 'vpc' },
        desc: '<b>Üretral Obstrüksiyon (Acil):</b> İdrar kesesinde aşırı gerginlik, hiperkalemiye bağlı EKG’de sivri T / aritmiler ve post-renal azotemi.'
      }
    ],
    eagle: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal Kartal Anatomisi)', desc: 'Tüm sistemler fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'airsac', name: '🫁 Aspergilloz / Hava Kesesi Enfeksiyonu',
        re: /hava kesesi|saccus/i, re2: /akciğer|pulmo/i,
        scale: [1.28, 1.24, 1.28], color: 0xe8d984,
        fx: 'edema',
        v: { hr: 38, spo2: -12, rr: 22, sys: -12, dia: -6, temp: 1.4, rhythm: 'tachy' },
        desc: '<b>Avian Aspergillozis:</b> Karın ve klavikular hava keselerinde sarımsı granülomatöz plaklar ve solunum sıkıntısı.'
      },
      {
        id: 'crop', name: '⚠️ Kursak Stazı / Impaksiyonu',
        re: /kursak|ingluvies/i,
        scale: [1.85, 1.72, 1.78], color: 0xd9745e,
        fx: 'gas',
        v: { hr: 22, spo2: -3, rr: 10, sys: -10, dia: -4, temp: 0.4, rhythm: 'sinus' },
        desc: '<b>Kursak Stazı (Sour Crop):</b> Ingluvies boşalmasında duraklama, gaz-sıvı distansiyonu ve regürjitasyon.'
      }
    ],
    fish: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal Alabalık Anatomisi)', desc: 'Tüm sistemler fizyolojik sınırlar içindedir.', v: {} },
      {
        id: 'sbd', name: '💧 Yüzme Kesesi Hiperinflasyonu',
        re: /yüzme kesesi|natatoria/i,
        scale: [1.45, 1.65, 1.65], color: 0xcbe8ff,
        fx: 'gas',
        v: { hr: 16, spo2: -8, rr: 18, sys: 4, dia: 2, temp: 0.5, rhythm: 'tachy' },
        desc: '<b>Yüzme Kesesi Hastalığı:</b> Gaz dengesizliği ve aşırı şişkinlik sonucu balığın yüzeyde yan yatması ve solunum hızlanması.'
      },
      {
        id: 'gill', name: '⚠️ Solungaç Nekrozu & Hipoksi',
        re: /solungaç filament|lamellae/i,
        scale: [1.18, 1.12, 1.18], color: 0x8f7a68,
        fx: 'inflam',
        v: { hr: -14, spo2: -22, rr: 28, sys: -12, dia: -8, temp: 2.5, rhythm: 'vpc' },
        desc: '<b>Solungaç Nekrozu (Flavobacterium / Hipoksi):</b> Parlak kırmızı lamellerde soluk-kahverengi nekroz, mukus artışı ve ciddi oksijen düşüşü.'
      }
    ],
    scan_canis: [
      { id: 'healthy', name: '✓ Sağlıklı Müze Örneği', desc: 'Kemik yüzeyleri doğal durumdadır.', v: {} },
      { id: 'malar', name: '🦷 Üst P4 Karnasiyal Malar Apse & Osteolizis', re: /premolar|karnasiyal/i, scale: [1.03, 1.03, 1.03], color: 0xd94e3f, fx: 'abscess', v: { hr: 22, spo2: 0, rr: 8, sys: 8, dia: 4, temp: 1.5, rhythm: 'sinus' }, desc: '<b>Malar (İnfraorbital) Apse:</b> Üst 4. premolar (P4) slab kırığı sonrası kök ucunda periapikal apse ve maksiller osteolizis odağı.' }
    ],
    scan_cat: [
      { id: 'healthy', name: '✓ Sağlıklı Müze Örneği', desc: 'Kemik yüzeyleri doğal durumdadır.', v: {} },
      { id: 'forl', name: '🦷 Kanin Alveoler Osteitis & Rezorpsiyon', re: /kanin|maksilla/i, scale: [1.03, 1.03, 1.03], color: 0xe0524d, fx: 'abscess', v: { hr: 26, spo2: 0, rr: 6, sys: 6, dia: 2, temp: 1.1, rhythm: 'sinus' }, desc: '<b>Alveoler Osteitis / FORL:</b> Üst kanin alveol çevresinde kemik genişlemesi ve inflamatuar rezorpsiyon.' }
    ],
    scan_tortoise: [
      { id: 'healthy', name: '✓ Sağlıklı Karapaks Örneği', desc: 'Karapaks ve plastron bütünlüğü tamdır.', v: {} },
      { id: 'shellfx', name: '⚠️ Travmatik Karapaks Kırığı & Enfeksiyon', re: /karapaks kubbesi/i, scale: [1.02, 1.02, 1.02], color: 0xd9483f, fx: 'abscess', v: { hr: 18, spo2: -6, rr: 8, sys: -6, dia: -2, temp: 1.4, rhythm: 'sinus' }, desc: '<b>Karapaks Kırığı:</b> Dorsal kostal-nöral plak kırık hattı ve hemen altındaki akciğer parankimine yakın travmatik alan.' }
    ],
    _default: [
      { id: 'healthy', name: '✓ Sağlıklı (Normal)', desc: 'Fizyolojik normal görünüm.', v: {} },
      { id: 'inflam', name: '⚠️ Lokal Enflamasyon / Ödem Odakları', re: /./, scale: [1.04, 1.04, 1.04], color: 0xd9534f, fx: 'inflam', v: { hr: 20, spo2: -3, rr: 8, sys: 6, dia: 4, temp: 1.2, rhythm: 'sinus' }, desc: 'Lokal hiperemi, ödem ve ateş artışı bulguları.' }
    ]
  };

  /* ---------- 1. 🩻 MPR DICOM / BT-MR 3-Düzlem Tomografi Motoru ---------- */
  const HU_MAP = {
    bone: 920,
    skin: -40,
    muscle: 52,
    vessel: 195,
    nerve: 34,
    organ: 62
  };
  function guessHU(layer, name) {
    const t = name.toLocaleLowerCase('tr');
    if (layer === 'bone') return /disk|kıkırdak|cartil/.test(t) ? 140 : 940;
    if (layer === 'organ') {
      if (/akciğer|pulmo|hava kesesi|saccus/.test(t)) return -740;
      if (/trake|soluk|bronş/.test(t)) return -920;
      if (/kalp|cor\b/.test(t)) return 210;
      if (/mide|rumen|retikulum|abomasum|sekum|yüzme kesesi/.test(t)) return -320;
      if (/bağırsak|kolon|rektum/.test(t)) return 18;
      if (/mesane|vesica|safra/.test(t)) return 10;
      if (/karaciğer|hepar/.test(t)) return 68;
      if (/dalak|splen/.test(t)) return 56;
      if (/böbrek|ren\b/.test(t)) return 44;
      if (/göz|bulbus/.test(t)) return 22;
      return 55;
    }
    if (layer === 'vessel') return 220;
    if (layer === 'nerve') return 36;
    if (layer === 'muscle') return 50;
    return -55;
  }

  function rebuildMprCache() {
    mpr.cache = [];
    const bb = A.getBbox();
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    const bTmp = new THREE.Box3(), cTmp = new THREE.Vector3(), sTmp = new THREE.Vector3();
    parts.forEach(p => {
      if (p.visible === false) return;
      const inf = p.userData.info;
      if (!inf || !A.st.layers[inf.layer]) return;
      bTmp.setFromObject(p);
      if (bTmp.isEmpty()) return;
      bTmp.getCenter(cTmp); bTmp.getSize(sTmp);
      mpr.cache.push({
        part: p,
        layer: inf.layer,
        name: inf.name,
        latin: inf.latin,
        hu: guessHU(inf.layer, inf.name + ' ' + inf.latin),
        min: bTmp.min.clone(),
        max: bTmp.max.clone(),
        ctr: cTmp.clone(),
        half: sTmp.clone().multiplyScalar(0.5)
      });
    });
    const ctr = bb.getCenter(new THREE.Vector3());
    mpr.cursor.x = ctr.x; mpr.cursor.y = ctr.y; mpr.cursor.z = ctr.z;
    mpr.dirty = true;
  }

  function huToGray(hu, win) {
    if (win === 'mri') {
      // T2 MR kontrast eğrisi (sıvı ve beyin parlak, kortikal kemik koyu, hava siyah)
      if (hu > 500) return 38;
      if (hu < -400) return 6;
      if (hu >= 0 && hu <= 42) return 215; // BOS/sıvı/sinir
      if (hu > 150) return 45; // Kan akış boşluğu
      return Math.round(90 + (hu + 40) * 0.65);
    }
    const wl = win === 'bone' ? [2000, 400] : (win === 'lung' ? [1500, -600] : [400, 40]);
    const low = wl[1] - wl[0] * 0.5, high = wl[1] + wl[0] * 0.5;
    return Math.max(0, Math.min(255, Math.round(((hu - low) / (high - low)) * 255)));
  }

  function renderMprSlice(canvasId, sliceAxis) {
    const cv = $(canvasId); if (!cv) return;
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    const bb = A.getBbox(), sz = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
    const pad = 1.08;
    // Düzlem eksenleri (u: yatay, v: dikey, n: kesit normali)
    let uAx = 'x', vAx = 'y';
    if (sliceAxis === 'x') { uAx = 'z'; vAx = 'y'; }
    else if (sliceAxis === 'y') { uAx = 'x'; vAx = 'z'; }
    else { uAx = 'x'; vAx = 'y'; }

    const uSpan = (sz[uAx] || 1) * pad, vSpan = (sz[vAx] || 1) * pad;
    const scale = Math.min(W / uSpan, H / vSpan);
    const sliceCoord = mpr.cursor[sliceAxis];

    const toPxU = u => W * 0.5 + (u - ctr[uAx]) * scale;
    const toPxV = v => H * 0.5 - (v - ctr[vAx]) * scale;

    ctx.fillStyle = '#03060a';
    ctx.fillRect(0, 0, W, H);

    // Hafif medikal CT kalibrasyon ızgarası
    ctx.strokeStyle = 'rgba(39,211,195,0.08)'; ctx.lineWidth = 1;
    for (let x = 24; x < W; x += 28) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 24; y < H; y += 28) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Doku sırası (deri -> kas -> organ -> damar -> sinir -> kemik)
    const order = { skin: 0, muscle: 1, organ: 2, vessel: 3, nerve: 4, bone: 5 };
    const hitItems = [];
    for (let i = 0; i < mpr.cache.length; i++) {
      const it = mpr.cache[i];
      const tol = Math.max(it.half[sliceAxis], sz[sliceAxis] * 0.018);
      const dist = Math.abs(sliceCoord - it.ctr[sliceAxis]);
      if (dist <= tol) {
        const f = Math.sqrt(Math.max(0.08, 1 - Math.pow(dist / (tol * 1.02), 2)));
        hitItems.push({ it, f, ord: order[it.layer] || 0 });
      }
    }
    hitItems.sort((a, b) => a.ord - b.ord);

    const win = mpr.win;
    const isScan = A.getCurAnimal() && A.getCurAnimal().isScan;
    hitItems.forEach(({ it, f }) => {
      const px = toPxU(it.ctr[uAx]);
      const py = toPxV(it.ctr[vAx]);
      const rx = Math.max(2.2, it.half[uAx] * scale * (isScan ? 0.92 : f));
      const ry = Math.max(2.2, it.half[vAx] * scale * (isScan ? 0.92 : f));
      const g = huToGray(it.hu, win);
      const col = win === 'mri'
        ? `rgba(${Math.max(0, g - 12)},${Math.min(255, g + 4)},${Math.min(255, g + 16)},0.88)`
        : `rgba(${g},${g},${Math.min(255, g + 6)},0.90)`;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Kemikte kortikal kabuk + trabeküler medüller merkez efekti (gerçek BT görünümü!)
      if (it.layer === 'bone' && rx > 5 && ry > 5 && win !== 'mri') {
        const medG = huToGray(60, win);
        ctx.fillStyle = `rgba(${medG},${medG},${medG + 4},0.72)`;
        ctx.beginPath();
        ctx.ellipse(px, py, rx * 0.56, ry * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Seçili yapı turkuaz vurgu konturu
      if (A.st.sel === it.part) {
        ctx.strokeStyle = '#27d3c3'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(px, py, rx + 1, ry + 1, 0, 0, Math.PI * 2); ctx.stroke();
      }
    });

    // DICOM kesişim kılavuz çizgileri (Crosshairs)
    const cx = toPxU(mpr.cursor[uAx]);
    const cy = toPxV(mpr.cursor[vAx]);
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = uAx === 'x' ? 'rgba(56,189,248,0.75)' : 'rgba(250,204,21,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
    ctx.strokeStyle = vAx === 'y' ? 'rgba(244,63,94,0.75)' : 'rgba(56,189,248,0.75)';
    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.stroke();
    ctx.setLineDash([]);

    // DICOM köşe meta bilgileri
    const an = A.getCurAnimal();
    const scCm = A.SCALE_CM[an && an.id] || 45;
    const mm = ((sliceCoord - ctr[sliceAxis]) * scCm * 10).toFixed(0);
    const lblEl = $(sliceAxis === 'x' ? '#mprLblX' : (sliceAxis === 'y' ? '#mprLblY' : '#mprLblZ'));
    if (lblEl) lblEl.textContent = `${mm} mm`;

    ctx.fillStyle = 'rgba(39,211,195,0.85)';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.fillText(win === 'mri' ? 'MR T2 SE' : 'CT 120kVp', 5, 11);
    const wlTag = win === 'bone' ? 'W2000/L400' : (win === 'lung' ? 'W1500/L-600' : (win === 'mri' ? 'TR3200/TE90' : 'W400/L40'));
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(148,163,184,0.82)';
    ctx.fillText(`${wlTag}`, W - 5, 11);
    ctx.fillText('ST:1.5mm', W - 5, H - 5);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(203,213,225,0.78)';
    ctx.fillText(`Pos:${mm}mm`, 5, H - 5);
    const dirs = sliceAxis === 'x' ? ['L', 'R', 'D', 'V'] : (sliceAxis === 'y' ? ['Cd', 'Cr', 'L', 'R'] : ['Cd', 'Cr', 'D', 'V']);
    ctx.fillText(dirs[2], W * 0.5 - 3, 11);
    ctx.fillText(dirs[3], W * 0.5 - 3, H - 5);
    ctx.fillText(dirs[0], 4, H * 0.5 + 3);
    ctx.fillText(dirs[1], W - 14, H * 0.5 + 3);
  }

  function renderAllMpr() {
    if (!mpr.on) return;
    if (!mpr.cache.length) rebuildMprCache();
    renderMprSlice('#mprAxial', 'x');
    renderMprSlice('#mprSagittal', 'z');
    renderMprSlice('#mprCoronal', 'y');
    mpr.dirty = false;
  }

  function sync3DSectionFromMpr() {
    const bb = A.getBbox(), ctr = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    const half = (sz[mpr.axis] || 1) * 0.5;
    mpr.cursor[mpr.axis] = ctr[mpr.axis] + mpr.pos * half;
    A.st.sect.on = true;
    A.st.sect.axis = mpr.axis;
    A.st.sect.pos = mpr.pos;
    if ($('#cSect')) $('#cSect').checked = true;
    if ($('#rSect')) $('#rSect').value = mpr.pos;
    $$('#axis button').forEach(x => x.classList.toggle('on', x.dataset.axis === mpr.axis));
    if ($('#oMprPos')) $('#oMprPos').textContent = Math.round(mpr.pos * 100) + '%';
    A.applyClip();
    mpr.dirty = true;
    renderAllMpr();
  }

  function probeMprCanvas(cv, sliceAxis, ev, applyClick) {
    const r = cv.getBoundingClientRect();
    const x = (ev.clientX - r.left) * (cv.width / r.width);
    const y = (ev.clientY - r.top) * (cv.height / r.height);
    const bb = A.getBbox(), sz = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
    let uAx = 'x', vAx = 'y';
    if (sliceAxis === 'x') { uAx = 'z'; vAx = 'y'; }
    else if (sliceAxis === 'y') { uAx = 'x'; vAx = 'z'; }
    const scale = Math.min(cv.width / ((sz[uAx] || 1) * 1.08), cv.height / ((sz[vAx] || 1) * 1.08));
    const uVal = ctr[uAx] + (x - cv.width * 0.5) / scale;
    const vVal = ctr[vAx] - (y - cv.height * 0.5) / scale;

    if (applyClick) {
      mpr.cursor[uAx] = uVal;
      mpr.cursor[vAx] = vVal;
      const half = (sz[mpr.axis] || 1) * 0.5;
      mpr.pos = Math.max(-0.95, Math.min(0.95, (mpr.cursor[mpr.axis] - ctr[mpr.axis]) / half));
      if ($('#rMprPos')) $('#rMprPos').value = mpr.pos;
      sync3DSectionFromMpr();
    }

    const pt = { x: mpr.cursor.x, y: mpr.cursor.y, z: mpr.cursor.z };
    pt[uAx] = uVal; pt[vAx] = vVal;
    let best = null;
    for (let i = mpr.cache.length - 1; i >= 0; i--) {
      const it = mpr.cache[i];
      if (Math.abs(pt.x - it.ctr.x) <= Math.max(it.half.x, 0.015) &&
          Math.abs(pt.y - it.ctr.y) <= Math.max(it.half.y, 0.015) &&
          Math.abs(pt.z - it.ctr.z) <= Math.max(it.half.z, 0.015)) {
        if (!best || it.layer === 'bone') { best = it; if (it.layer === 'bone') break; }
      }
    }
    const out = $('#mprProbeTxt');
    if (out) {
      if (best) {
        out.innerHTML = `📍 Yapı: <b>${best.name}</b> <i>(${best.latin})</i> · Yoğunluk: <b>${best.hu > 0 ? '+' : ''}${best.hu} HU</b> · Katman: ${A.LAYERS[best.layer][0]}`;
        if (applyClick) A.select(best.part);
      } else {
        out.innerHTML = `📍 Ortam: <b>Hava / Boşluk</b> · Yoğunluk: <b>-1000 HU</b>`;
      }
    }
  }

  function toggleMpr(on) {
    mpr.on = on !== undefined ? on : !mpr.on;
    if (mpr.on) {
      A.closeOtherClickModes('mpr');
      if (A.ensureInternalVisible) A.ensureInternalVisible(true);
    }
    if ($('#btnMpr')) $('#btnMpr').classList.toggle('on', mpr.on);
    if ($('#mprBar')) $('#mprBar').classList.toggle('hide', !mpr.on);
    if (mpr.on) {
      rebuildMprCache();
      sync3DSectionFromMpr();
    } else {
      A.st.sect.on = false;
      if ($('#cSect')) $('#cSect').checked = false;
      A.applyClip();
    }
  }

  /* ---------- 2. 🧬 3B Canlı Klinik Patoloji & Evre I–IV Simülatörü ---------- */
  function restorePatho() {
    patho.saved.forEach(s => {
      const p = s.part;
      if (s.scale) p.scale.copy(s.scale);
      if (s.pos) p.position.copy(s.pos);
      if (s.rot) p.rotation.copy(s.rot);
      if (s.mats) s.mats.forEach(([m, mat]) => {
        if (m.material && m.material !== mat && m.material.dispose) m.material.dispose();
        m.material = mat;
      });
    });
    patho.saved = [];
    A.clearGroup(patho.group);
    patho.active = null;
    resetMonTx(true);
    const an = A.getCurAnimal();
    if (an) {
      A.ausc.bpm = A.SPECIES_BPM[an.id] || 84;
      if ($('#rAuscBpm')) $('#rAuscBpm').value = A.ausc.bpm;
      if ($('#oAuscBpm')) $('#oAuscBpm').textContent = A.ausc.bpm;
    }
  }

  function populatePathoSelect() {
    const sel = $('#pathoSelect'); if (!sel) return;
    const an = A.getCurAnimal();
    const list = (an && PATHO_DB[an.id]) || PATHO_DB._default;
    sel.innerHTML = list.map((p, i) => `<option value="${i}">${p.name}</option>`).join('');
    patho.idx = 0;
  }

  function tintPart(p, hexColor, mixAmt, savedMats) {
    const col = new THREE.Color(hexColor);
    p.traverse(m => {
      if (!m.isMesh || !m.material || !m.material.clone) return;
      savedMats.push([m, m.material]);
      const cm = m.material.clone();
      if (cm.color) cm.color.lerp(col, mixAmt);
      if (cm.emissive) { cm.emissive.copy(col); cm.emissiveIntensity = 0.22 * mixAmt; }
      m.material = cm;
    });
  }

  function applyPathology(idx, sev) {
    if (A.clearHover) A.clearHover();
    restorePatho();
    const an = A.getCurAnimal(); if (!an) return;
    const list = PATHO_DB[an.id] || PATHO_DB._default;
    const p = list[idx] || list[0];
    patho.idx = idx; patho.sev = sev;
    const stageLbl = sev < 0.08 ? 'Normal' : (sev < 0.34 ? 'Evre I' : (sev < 0.64 ? 'Evre II' : (sev < 0.85 ? 'Evre III' : 'Evre IV')));
    if ($('#oPathoSev')) $('#oPathoSev').textContent = `${stageLbl} (%${Math.round(sev * 100)})`;
    if ($('#rPathoSev')) $('#rPathoSev').value = sev;
    if ($('#pathoDesc')) $('#pathoDesc').innerHTML = p.desc;
    if (!p || p.id === 'healthy' || sev <= 0.02) return;

    patho.active = p;
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    let primaryCenter = null, primarySize = 0.1;

    const applyToMatch = (re, sc, col, posOff, rotZ) => {
      if (!re) return;
      parts.forEach(part => {
        const inf = part.userData.info;
        if (!inf || !re.test(inf.name + ' ' + inf.latin)) return;
        const saved = { part, scale: part.scale.clone(), pos: part.position.clone(), rot: part.rotation.clone(), mats: [] };
        if (sc) {
          part.scale.set(
            part.scale.x * (1 + (sc[0] - 1) * sev),
            part.scale.y * (1 + (sc[1] - 1) * sev),
            part.scale.z * (1 + (sc[2] - 1) * sev)
          );
        }
        if (posOff) part.position.add(new THREE.Vector3(posOff[0] * sev, posOff[1] * sev, posOff[2] * sev));
        if (rotZ) part.rotation.z += rotZ * sev;
        if (col) tintPart(part, col, Math.min(0.82, 0.35 + sev * 0.55), saved.mats);
        patho.saved.push(saved);
        if (!primaryCenter) {
          const b = new THREE.Box3().setFromObject(part);
          primaryCenter = b.getCenter(new THREE.Vector3());
          primarySize = Math.max(b.getSize(new THREE.Vector3()).length() * 0.5, A.getBodySize() * 0.06);
        }
      });
    };

    applyToMatch(p.re, p.scale, p.color, p.posOff, p.rotZ);
    if (p.re2) applyToMatch(p.re2, [1.14, 1.10, 1.14], p.color2 || p.color);

    // 3B Özel Patoloji Görsel Efektleri (Gaz halesi, metal yabancı cisim, efüzyon, apse)
    if (primaryCenter) {
      if (p.fx === 'wire') {
        // TRP: Parlayan yabancı metal tel + perikardiyal efüzyon halkası
        const wire = new THREE.Mesh(
          new THREE.CylinderGeometry(primarySize * 0.03, primarySize * 0.03, primarySize * 1.45, 8),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xff5500, emissiveIntensity: 0.9, metalness: 0.9, roughness: 0.15, depthTest: false })
        );
        wire.position.copy(primaryCenter).add(new THREE.Vector3(primarySize * 0.35, primarySize * 0.1, 0));
        wire.rotation.z = -1.1; wire.renderOrder = 96;
        patho.group.add(wire);
      }
      if (p.fx === 'gas' || p.fx === 'fluid' || p.fx === 'edema' || p.fx === 'abscess' || p.fx === 'inflam' || p.fx === 'ascites') {
        const fxCol = p.fx === 'gas' ? 0xf59e0b : (p.fx === 'ascites' || p.fx === 'fluid' ? 0x38bdf8 : 0xf43f5e);
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(primarySize * (p.fx === 'abscess' ? 0.42 : (0.72 + sev * 0.35)), 22, 16),
          new THREE.MeshPhysicalMaterial({
            color: fxCol, emissive: fxCol, emissiveIntensity: 0.35 * sev,
            transparent: true, opacity: (p.fx === 'abscess' ? 0.58 : 0.22) * sev,
            roughness: 0.2, depthWrite: false, side: THREE.DoubleSide
          })
        );
        halo.position.copy(primaryCenter);
        halo.renderOrder = 92;
        patho.group.add(halo);
      }
    }

    // Stetoskop ve Vital Monitörü patolojiyle senkronize et
    const baseHr = (BASE_VITALS[an.id] || BASE_VITALS._def).hr;
    if (p.v && p.v.hr !== undefined) {
      A.ausc.bpm = Math.max(24, Math.min(240, Math.round(baseHr + p.v.hr * sev)));
      if ($('#rAuscBpm')) $('#rAuscBpm').value = A.ausc.bpm;
      if ($('#oAuscBpm')) $('#oAuscBpm').textContent = A.ausc.bpm;
    }
    if (p.auscMode && $('#auscMode')) {
      $('#auscMode').value = p.auscMode;
      A.ausc.mode = p.auscMode;
    }
    // Katman görünürlüğünü garanti et
    if (!an.isScan && !A.st.layers.organ) { A.st.layers.organ = true; A.applyLayers(); }
    if (mpr.on) { rebuildMprCache(); renderAllMpr(); }
  }

  function togglePatho(on) {
    patho.on = on !== undefined ? on : !patho.on;
    if (patho.on) {
      A.closeOtherClickModes('patho');
      if (A.ensureInternalVisible) A.ensureInternalVisible(false);
    }
    if ($('#btnPatho')) $('#btnPatho').classList.toggle('on', patho.on);
    if ($('#pathoBar')) $('#pathoBar').classList.toggle('hide', !patho.on);
    if (patho.on) {
      populatePathoSelect();
      if ($('#pathoSelect') && $('#pathoSelect').options.length > 1) {
        $('#pathoSelect').value = '1';
        applyPathology(1, patho.sev);
      }
      if (!mon.on) toggleMon(true);
    } else {
      restorePatho();
    }
  }

  /* ---------- 3. 💓 Canlı ICU Vital Monitörü & Acil Müdahale Simülatörü ---------- */
  function syncMonTxUI() {
    $$('#monTxBar button[data-tx]').forEach(b => b.classList.toggle('on', !!monTx[b.dataset.tx]));
    // 3B patoloji halesine canlı tedavi tepkisi (diüretik/O2 ödemi küçültür)
    if (patho.group && patho.group.children.length) {
      const k = Math.max(0.28, 1 - (monTx.diur ? 0.42 : 0) - (monTx.o2 ? 0.22 : 0) - (monTx.fluid ? 0.12 : 0));
      patho.group.children.forEach(obj => {
        if (obj.material && obj.material.transparent) obj.material.opacity = Math.min(0.6, 0.26 * (patho.sev || 0.6) * k);
        obj.scale.setScalar(0.85 + 0.22 * k);
      });
    }
  }
  function resetMonTx(silent) {
    monTx.o2 = false; monTx.fluid = false; monTx.diur = false; monTx.antiarr = false;
    syncMonTxUI();
    if (!silent) showToast('↺ ICU tedavi müdahaleleri sıfırlandı');
  }
  function currentVitals() {
    const an = A.getCurAnimal();
    const base = BASE_VITALS[an && an.id] || BASE_VITALS._def;
    const p = patho.active, s = p ? patho.sev : 0;
    const d = (p && p.v) || {};
    let hr = base.hr + (d.hr || 0) * s;
    let spo2 = base.spo2 + (d.spo2 || 0) * s;
    let rr = base.rr + (d.rr || 0) * s;
    let sys = base.sys + (d.sys || 0) * s;
    let dia = base.dia + (d.dia || 0) * s;
    const temp = +(base.temp + (d.temp || 0) * s).toFixed(1);
    let rhythm = (s > 0.25 && d.rhythm) ? d.rhythm : 'sinus';

    if (monTx.o2) { spo2 += 7; rr -= 6; }
    if (monTx.fluid) { sys += 22; dia += 12; hr -= 14; }
    if (monTx.diur) { spo2 += 5; rr -= 8; sys -= 4; }
    if (monTx.antiarr) { if (rhythm === 'vpc' || rhythm === 'tachy') rhythm = 'sinus'; hr -= 18; }

    hr = Math.max(20, Math.round(hr));
    spo2 = Math.max(68, Math.min(100, Math.round(spo2)));
    rr = Math.max(6, Math.round(rr));
    sys = Math.max(40, Math.round(sys));
    dia = Math.max(22, Math.round(dia));
    return { hr, spo2, rr, sys, dia, temp, rhythm };
  }

  /* ---------- ✨ Katman Şeffaflığı (Kemik/Kas Cam Modu) & Canlı Stüdyo Işığı ---------- */
  function clearLayerOpacitySaved(layerName) {
    (layerOp.saved[layerName] || []).forEach(([m, mat]) => {
      if (m.material && m.material !== mat && m.material.dispose) m.material.dispose();
      m.material = mat;
    });
    layerOp.saved[layerName] = [];
  }
  function applyLayerOpacity(layerName, val) {
    if (A.clearHover) A.clearHover();
    layerOp[layerName] = val;
    const lbl = $(layerName === 'bone' ? '#oBoneOp' : '#oMuscOp');
    if (lbl) lbl.textContent = Math.round(val * 100) + '%';
    if (spot.part) clearSpotlight();
    clearLayerOpacitySaved(layerName);
    if (val >= 0.99) return;
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    parts.forEach(p => {
      if (!p.userData.info || p.userData.info.layer !== layerName) return;
      p.traverse(m => {
        if (!m.isMesh || !m.material || !m.material.clone) return;
        layerOp.saved[layerName].push([m, m.material]);
        const cm = m.material.clone();
        cm.transparent = true;
        cm.opacity = val;
        cm.depthWrite = val > 0.65;
        m.material = cm;
      });
    });
  }
  function applyStudioLightAngle(deg) {
    if ($('#oLightAng')) $('#oLightAng').textContent = Math.round(deg) + '°';
    const key = A.keyLight;
    if (!key) return;
    const bs = A.getBodySize() || 2;
    const rad = (deg * Math.PI) / 180;
    key.position.set(Math.cos(rad) * bs * 1.9, bs * 1.8, Math.sin(rad) * bs * 1.9);
  }

  /* ---------- 🔦 3B Anatomik Odak Karartma (Spotlight) ---------- */
  function clearSpotlight() {
    spot.saved.forEach(([m, mat]) => { m.material = mat; });
    spot.saved = [];
    spot.part = null;
    if ($('#aSpot')) $('#aSpot').classList.remove('on');
  }
  function toggleSpotlight(targetPart) {
    if (!targetPart) { clearSpotlight(); return false; }
    if (A.clearHover) A.clearHover();
    if (spot.part === targetPart) { clearSpotlight(); showToast('🔦 Odak karartma kapatıldı'); return false; }
    clearSpotlight();
    spot.part = targetPart;
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    parts.forEach(p => {
      if (p === targetPart) return;
      p.traverse(m => {
        if (!m.isMesh) return;
        spot.saved.push([m, m.material]);
        m.material = ghostMatBase;
      });
    });
    A.select(targetPart);
    A.flyTo(new THREE.Box3().setFromObject(targetPart).getCenter(new THREE.Vector3()), targetPart);
    showToast(`🔦 Spotlight: ${targetPart.userData.info.name}`);
    return true;
  }

  function ekgSample(ph, rhythm, beatIdx) {
    // Gerçekçi Lead II P–QRS–T dalga sentezi
    if (rhythm === 'vpc' && beatIdx % 4 === 3) {
      // Geniş anormal Ventriküler Erken Vuru (VPC)
      return -0.55 * Math.exp(-Math.pow((ph - 0.18) * 14, 2)) + 0.95 * Math.exp(-Math.pow((ph - 0.28) * 11, 2)) - 0.42 * Math.exp(-Math.pow((ph - 0.44) * 9, 2));
    }
    const p = 0.14 * Math.exp(-Math.pow((ph - 0.12) * 28, 2));
    const q = -0.18 * Math.exp(-Math.pow((ph - 0.235) * 65, 2));
    const r = 1.00 * Math.exp(-Math.pow((ph - 0.26) * 58, 2));
    const s = -0.28 * Math.exp(-Math.pow((ph - 0.288) * 60, 2));
    const t = 0.24 * Math.exp(-Math.pow((ph - 0.48) * 18, 2));
    return p + q + r + s + t;
  }

  function updateMonitor(t) {
    if (!mon.on) return;
    const now = performance.now();
    if (now - mon.lastDraw < 32) return;
    mon.lastDraw = now;

    const v = currentVitals();
    const an = A.getCurAnimal();
    if ($('#monSpecies')) $('#monSpecies').textContent = an ? an.name : '—';
    if ($('#monHr')) $('#monHr').textContent = v.hr;
    if ($('#monSpo2')) $('#monSpo2').textContent = v.spo2;
    if ($('#monRr')) $('#monRr').textContent = v.rr;
    if ($('#monNibp')) $('#monNibp').textContent = `${v.sys}/${v.dia}`;
    if ($('#monTemp')) $('#monTemp').textContent = v.temp.toFixed(1);

    const crit = v.spo2 < 90 || v.sys < 85 || v.hr > ((BASE_VITALS[an && an.id] || BASE_VITALS._def).hr * 1.65);
    const warn = !crit && (v.spo2 < 95 || v.hr > ((BASE_VITALS[an && an.id] || BASE_VITALS._def).hr * 1.25));
    const alm = $('#monAlarm'), card = $('#monCard');
    if (alm) {
      alm.className = 'monAlarm ' + (crit ? 'crit' : (warn ? 'warn' : 'ok'));
      alm.textContent = crit ? 'KRİTİK ALARM' : (warn ? 'DİKKAT' : 'STABİL');
    }
    if (card) card.classList.toggle('alarm', crit);

    const beatRate = v.hr / 60;
    const rawB = t * beatRate;
    const ph = rawB % 1, bIdx = Math.floor(rawB);
    const ekg = ekgSample(ph, v.rhythm, bIdx);
    const spPh = (rawB + 0.82) % 1;
    const spo2W = 0.85 * Math.sin(Math.pow(spPh, 0.72) * Math.PI) * Math.exp(-spPh * 0.6) + 0.16 * Math.exp(-Math.pow((spPh - 0.52) * 14, 2));
    const rPh = (t * (v.rr / 60)) % 1;
    const co2W = rPh < 0.18 ? 0 : (rPh < 0.28 ? (rPh - 0.18) / 0.10 : (rPh < 0.74 ? 0.92 + (rPh - 0.28) * 0.18 : Math.max(0, 1 - (rPh - 0.74) / 0.10)));

    mon.histEkg.push(ekg); mon.histEkg.shift();
    mon.histSpo2.push(spo2W); mon.histSpo2.shift();
    mon.histCo2.push(co2W); mon.histCo2.shift();

    const cv = $('#monCanvas'); if (!cv) return;
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    ctx.fillStyle = '#02060b'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(34,197,94,0.09)'; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 22) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 22) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const drawTrace = (arr, col, yBase, amp) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.7; ctx.beginPath();
      for (let i = 0; i < arr.length; i++) {
        const x = (i / (arr.length - 1)) * W;
        const y = yBase - arr[i] * amp;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    drawTrace(mon.histEkg, '#22c55e', 28, 16);
    drawTrace(mon.histSpo2, '#22d3ee', 74, 20);
    drawTrace(mon.histCo2, '#facc15', 116, 20);

    ctx.font = 'bold 8.5px Consolas, monospace';
    ctx.fillStyle = '#22c55e'; ctx.fillText(`ECG II · ${v.rhythm.toUpperCase()}`, 4, 9);
    ctx.fillStyle = '#22d3ee'; ctx.fillText(`SpO₂ PLETH`, 4, 48);
    ctx.fillStyle = '#facc15'; ctx.fillText(`EtCO₂ CAPNO`, 4, 88);
  }

  function toggleMon(on) {
    mon.on = on !== undefined ? on : !mon.on;
    if ($('#btnMon')) $('#btnMon').classList.toggle('on', mon.on);
    if ($('#monCard')) $('#monCard').classList.toggle('hide', !mon.on);
    if (mon.on) {
      // İlk açılışta ekran boş görünmesin diye dalgaları önceden doldur
      const v = currentVitals();
      for (let i = 0; i < mon.histEkg.length; i++) {
        const tFake = i * 0.032;
        const rawB = tFake * (v.hr / 60), ph = rawB % 1, bIdx = Math.floor(rawB);
        mon.histEkg[i] = ekgSample(ph, v.rhythm, bIdx);
        const spPh = (rawB + 0.82) % 1;
        mon.histSpo2[i] = 0.85 * Math.sin(Math.pow(spPh, 0.72) * Math.PI) * Math.exp(-spPh * 0.6) + 0.16 * Math.exp(-Math.pow((spPh - 0.52) * 14, 2));
        const rPh = (tFake * (v.rr / 60)) % 1;
        mon.histCo2[i] = rPh < 0.18 ? 0 : (rPh < 0.28 ? (rPh - 0.18) / 0.10 : (rPh < 0.74 ? 0.92 + (rPh - 0.28) * 0.18 : Math.max(0, 1 - (rPh - 0.74) / 0.10)));
      }
      updateMonitor(0);
    }
  }

  /* ---------- 4. 🪒 Sanal Katman Soyma & Ghost Diseksiyon Bistürisi ---------- */
  function updatePeelCount() {
    if ($('#peelCount')) $('#peelCount').textContent = `Soyulan: ${peel.stack.length}`;
  }
  function peelPart(p, forceMode) {
    if (!p) return;
    if (p.userData && p.userData.info && p.userData.info.layer === 'skin' && !A.st.layers.bone && !A.st.layers.organ) {
      A.st.layers.bone = true; A.st.layers.organ = true; A.st.layers.vessel = true; A.st.layers.nerve = true;
      A.applyLayers();
    }
    const mode = forceMode || peel.mode;
    if (mode === 'hide') {
      peel.stack.push({ p, type: 'hide' });
      p.visible = false;
    } else {
      const saved = [];
      p.traverse(m => { if (m.isMesh) { saved.push([m, m.material]); m.material = ghostMatBase; } });
      peel.stack.push({ p, type: 'ghost', saved });
    }
    A.rebuildPins();
    updatePeelCount();
  }
  function undoPeel() {
    const it = peel.stack.pop(); if (!it) return;
    if (it.type === 'hide') it.p.visible = true;
    else if (it.saved) it.saved.forEach(([m, mat]) => { m.material = mat; });
    A.rebuildPins();
    updatePeelCount();
  }
  function restoreAllPeel() {
    while (peel.stack.length) undoPeel();
  }
  function togglePeel(on) {
    peel.on = on !== undefined ? on : !peel.on;
    if (peel.on) A.closeOtherClickModes('peel');
    if ($('#btnPeel')) $('#btnPeel').classList.toggle('on', peel.on);
    if ($('#peelBar')) $('#peelBar').classList.toggle('hide', !peel.on);
  }

  /* ---------- 🖱️ Sağ Tık Hızlı Anatomik Bağlam Menüsü ---------- */
  const ctxEl = $('#ctxMenu');
  function hideCtx() { if (ctxEl) ctxEl.classList.add('hide'); }
  document.addEventListener('click', hideCtx);
  $('#c').addEventListener('contextmenu', e => {
    hideCtx();
    const p = A.pick(e);
    if (!p || !ctxEl) return;
    e.preventDefault();
    A.select(p);
    const inf = p.userData.info;
    ctxEl.innerHTML = `
      <div class="ctxHead"><b>${inf.name}</b><small>${inf.latin || ''}</small></div>
      <button data-ca="focus">🎯 Yapıya Odaklan</button>
      <button data-ca="spot">🔦 Odak Karartma (Spotlight)</button>
      <button data-ca="iso">🔍 Yalnızca Bunu Göster (İzole Et)</button>
      <button data-ca="ghost">👻 Cam Gibi Şeffaflaştır</button>
      <button data-ca="peel">🪒 Soyarak Kaldır (Gizle)</button>
      <button data-ca="copy">📋 Türkçe & Latince Adı Kopyala</button>
      <button data-ca="speak">🔊 Telaffuzu Dinle</button>
      <button data-ca="stl">🖨️ Bu Yapıyı .STL İndir</button>
    `;
    ctxEl.style.left = Math.min(e.clientX, window.innerWidth - 225) + 'px';
    ctxEl.style.top = Math.min(e.clientY, window.innerHeight - 265) + 'px';
    ctxEl.classList.remove('hide');
    ctxEl.querySelectorAll('button').forEach(b => b.onclick = ev => {
      ev.stopPropagation();
      const act = b.dataset.ca;
      if (act === 'focus') A.flyTo(new THREE.Box3().setFromObject(p).getCenter(new THREE.Vector3()), p);
      else if (act === 'spot') toggleSpotlight(p);
      else if (act === 'iso') {
        ((typeof Anat !== 'undefined' && Anat && Anat.parts) || []).forEach(q => q.visible = (q === p));
        A.st.layers[inf.layer] = true; A.st.iso = true;
        if ($('#isoBar')) $('#isoBar').classList.remove('hide');
        A.applyLayers();
      } else if (act === 'ghost') peelPart(p, 'ghost');
      else if (act === 'peel') peelPart(p, 'hide');
      else if (act === 'copy' && navigator.clipboard) { navigator.clipboard.writeText(`${inf.name} (${inf.latin})`); showToast('📋 Kopyalandı: ' + inf.name); }
      else if (act === 'speak') speak(inf.name, inf.latin);
      else if (act === 'stl') A.exportSTL();
      hideCtx();
    });
  });

  /* ---------- 5. 🧊 İnteraktif 3B Yönelim Küpü & Canlı Telemetri ---------- */
  const vcEl = $('#viewCube');
  function updateViewCube() {
    if (!vcEl) return;
    const m = A.camera.matrixWorldInverse.elements;
    // CSS matrix3d ile kameranın rotasyonunu birebir yansıt (y ekseni ters)
    const css = `matrix3d(${m[0].toFixed(4)},${(-m[1]).toFixed(4)},${m[2].toFixed(4)},0,${(-m[4]).toFixed(4)},${m[5].toFixed(4)},${(-m[6]).toFixed(4)},0,${m[8].toFixed(4)},${(-m[9]).toFixed(4)},${m[10].toFixed(4)},0,0,0,0,1)`;
    vcEl.style.transform = css;
  }
  $$('#viewCube .vcFace').forEach(b => b.onclick = () => A.setAnatCompassView(b.dataset.vc));

  function updateTelemetry(force) {
    tel.frames++;
    const now = performance.now();
    if (!force && now - tel.lastTs < 650) return;
    const dt = Math.max(16, now - tel.lastTs);
    if (!force) tel.fps = Math.round((tel.frames * 1000) / dt);
    tel.frames = 0; tel.lastTs = now;
    const el = $('#proTelemetry');
    if (el && typeof Anat !== 'undefined' && Anat) {
      const kTris = tel.tris >= 1000 ? `${Math.round(tel.tris / 1000)}K▲` : `${tel.tris}▲`;
      el.textContent = tel.fps > 0 && !force ? `${Anat.parts.length} parça · ${kTris} · ${tel.fps} FPS` : `${Anat.parts.length} parça · ${kTris}`;
    }
  }
  function countSceneTris() {
    let t = 0;
    if (typeof Anat !== 'undefined' && Anat && Anat.root) {
      Anat.root.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        const g = o.geometry;
        t += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      });
    }
    tel.tris = Math.round(t);
  }

  /* ---------- ⌨️ Ctrl+K Komut ve Yapı Arama Paleti ---------- */
  function buildCmdIndex() {
    const out = [];
    A.ANIMALS.forEach(a => out.push({ em: a.em, title: a.name, sub: a.latin, tag: 'Tür', run: () => A.loadAnimal(a.id) }));
    A.SCANS.forEach(s => out.push({ em: s.em, title: s.name, sub: s.latin, tag: '3B Tarama', run: () => A.loadAnimal(s.id) }));
    [
      ['🩻', 'MPR DICOM / BT-MR Kesit İstasyonu', '3 düzlem canlı Hounsfield (HU) tomografi', 'Pro Modül', () => toggleMpr(true)],
      ['🦊', 'Fotogerçekçi Dış Görünüm (Katı 3B)', 'Orijinal PBR dokulu katı dış görünüm', 'Görünüm', () => A.setViewMode && A.setViewMode('photo')],
      ['👻', 'Şeffaf Katman Görünümü (Glass)', 'Şeffaf dış kabuk içinde iskelet & organlar', 'Görünüm', () => A.setViewMode && A.setViewMode('glass')],
      ['🦴', 'İç Anatomi Diseksiyon Görünümü', 'Dış örtü gizli tam iç sistem görünümü', 'Görünüm', () => A.setViewMode && A.setViewMode('anat')],
      ['🧬', '3B Canlı Klinik Patoloji Simülatörü', 'Evre I–IV hastalık ve organ deformasyonu', 'Pro Modül', () => togglePatho(true)],
      ['💓', 'ICU Vital Monitör (EKG / SpO₂ / EtCO₂)', 'Gerçek zamanlı yoğun bakım dalga izleri', 'Pro Modül', () => toggleMon(true)],
      ['🪒', 'Sanal Katman Soyma Bistürisi', 'Tıklayarak katman kaldır veya şeffaflaştır', 'Pro Modül', () => togglePeel(true)],
      ['🏥', 'OSCE Klinik Vaka & Ayırıcı Tanı', '6 gerçekçi vaka: organ bul + protokol seç', 'Sınav', () => toggleOsce(true)],
      ['💊', 'Acil Doz & Sıvı Hesaplayıcı', 'Türe özgü sıvı bolusu, Furosemid, Lidokain, Adrenalin', 'Klinik', () => toggleDoseModal(true)],
      ['🔗', '3B Klinik Görünüm Bağlantısını Paylaş', 'Kamera, katman, tema ve patoloji URL kopyala', 'Paylaş', shareCurrentView],
      ['⌨️', 'Klavye Kısayolları Rehberi (?)', 'Hızlı tuşlar ve profesyonel kullanım ipuçları', 'Yardım', () => toggleHelp(true)],
      ['📡', 'Sanal Ultrasonografi (USG)', 'B-Mod & Renkli Doppler', 'Araç', () => A.toggleUsg(true)],
      ['🔊', 'Sanal Stetoskop & PCG', 'Canlı kalp ve akciğer sesleri', 'Araç', () => A.toggleAusc(true)],
      ['💉', 'Enjeksiyon / Ponksiyon Simülatörü', 'Hedef anatomik giriş testi', 'Araç', () => A.toggleSim(true)],
      ['🧊', 'Bölgesel Sinir Bloğu Simülatörü', 'Lokal anestezik difüzyon zonu', 'Araç', () => A.toggleBlock(true)],
      ['🔩', 'Kırık & Plak Osteosentez', 'DCP plak / İM pin / eksternal fiksatör', 'Araç', () => A.toggleOsteo(true)],
      ['🔪', 'Cerrahi İnsizyon & Sütür Planlayıcı', 'Laparotomi / Torakotomi / Sütürler', 'Araç', () => A.toggleSurg(true)],
      ['🦷', 'Veteriner Odontogram & Dental Formül', 'Triadan numaralandırma & patolojiler', 'Modal', () => A.toggleDentalModal(true)],
      ['📊', 'Morfometri Radar Analizi', 'Türler arası osteometrik kıyas', 'Modal', () => A.toggleChartModal(true)],
      ['📄', 'A4 Klinik Epikriz Raporu', 'Yazdırılabilir klinik PDF raporu', 'Modal', () => A.toggleReportModal(true)],
      ['🌑', 'Koyu Stüdyo Teması', 'Medikal koyu sahne', 'Tema', () => A.setTheme('studio')],
      ['☀️', 'Aydınlık Akademik Atlas Teması', 'Ders / PDF sunum görünümü', 'Tema', () => A.setTheme('atlas')],
      ['🩻', 'BT Kemik Penceresi Teması', 'Yüksek kontrast radyoloji', 'Tema', () => A.setTheme('ct')],
      ['🌡️', 'Termal / Floresan Teması', 'Sistem renk kodlu parlama', 'Tema', () => A.setTheme('thermal')]
    ].forEach(x => out.push({ em: x[0], title: x[1], sub: x[2], tag: x[3], run: x[4] }));

    const cur = A.getCurAnimal();
    const pList = (cur && PATHO_DB[cur.id]) || [];
    pList.filter(p => p.id !== 'healthy').forEach((p, idx) => {
      out.push({ em: '🧬', title: p.name, sub: cur.name + ' canlı patolojisi', tag: 'Patoloji', run: () => { togglePatho(true); $('#pathoSelect').value = String(idx + 1); applyPathology(idx + 1, 0.7); } });
    });

    const seen = new Set();
    ((typeof Anat !== 'undefined' && Anat && Anat.parts) || []).forEach(p => {
      const inf = p.userData.info;
      if (!inf || seen.has(inf.name)) return;
      seen.add(inf.name);
      out.push({
        em: '•', title: inf.name, sub: `${inf.latin} · ${A.LAYERS[inf.layer][0]}`, tag: 'Yapı',
        run: () => { A.st.layers[inf.layer] = true; p.visible = true; A.exitIsolation(true); A.applyLayers(); A.select(p); A.flyTo(new THREE.Box3().setFromObject(p).getCenter(new THREE.Vector3()), p); }
      });
    });
    return out;
  }

  function renderCmdList(q) {
    const box = $('#cmdList'); if (!box) return;
    const ql = (q || '').trim().toLocaleLowerCase('tr');
    const all = buildCmdIndex();
    cmd.items = ql ? all.filter(it => (it.title + ' ' + it.sub + ' ' + it.tag).toLocaleLowerCase('tr').includes(ql)).slice(0, 32) : all.slice(0, 22);
    cmd.selIdx = 0;
    box.innerHTML = cmd.items.map((it, i) => `
      <button class="cmdItem${i === 0 ? ' on' : ''}" data-ci="${i}">
        <i>${it.em}</i>
        <div class="cmTxt"><b>${it.title}</b><small>${it.sub}</small></div>
        <span class="cmTag">${it.tag}</span>
      </button>
    `).join('') || '<small style="padding:12px;color:var(--mut);display:block;text-align:center">Eşleşen sonuç bulunamadı.</small>';
    box.querySelectorAll('.cmdItem').forEach(b => b.onclick = () => {
      const it = cmd.items[+b.dataset.ci];
      if (it) { closeCmd(); it.run(); }
    });
  }
  function openCmd() {
    cmd.open = true;
    $('#cmdModal').classList.remove('hide');
    $('#cmdInput').value = '';
    renderCmdList('');
    setTimeout(() => $('#cmdInput').focus(), 20);
  }
  function closeCmd() {
    cmd.open = false;
    $('#cmdModal').classList.add('hide');
  }

  /* ---------- 🏥 OSCE Klinik Vaka Simülatörü Mantığı ---------- */
  function saveOsceDone() {
    try { localStorage.setItem(OSCE_KEY, JSON.stringify(osce.done)); } catch (e) {}
  }
  function renderOsceCase() {
    const c = OSCE_CASES[osce.idx] || OSCE_CASES[0];
    if ($('#osceTitle')) $('#osceTitle').textContent = c.title;
    if ($('#osceAnamnesis')) $('#osceAnamnesis').innerHTML = c.anamnesis;
    if ($('#osceProgress')) $('#osceProgress').textContent = `Tamam: ${osce.done.length}/${OSCE_CASES.length}`;
    if ($('#osceStage')) $('#osceStage').textContent = osce.stage === 1 ? 'Aşama 1/2 · Organ Seç' : 'Aşama 2/2 · Tanı & Protokol';
    const feed = $('#osceFeed');
    if (feed) { feed.textContent = ''; feed.className = 'osceFeed'; }
    const optsBox = $('#osceOpts');
    if (optsBox) {
      optsBox.classList.toggle('hide', osce.stage < 2);
      if (osce.stage >= 2) {
        optsBox.innerHTML = c.options.map((o, i) => `<button class="osceOpt" data-oi="${i}">${String.fromCharCode(65 + i)}) ${o.txt}</button>`).join('');
        optsBox.querySelectorAll('.osceOpt').forEach(btn => btn.onclick = () => {
          if (osce.solved) return;
          const idx = +btn.dataset.oi;
          const chosen = c.options[idx];
          if (chosen && chosen.ok) {
            osce.solved = true;
            btn.classList.add('ok');
            optsBox.querySelectorAll('.osceOpt').forEach(b => b.disabled = true);
            if (!osce.done.includes(c.id)) { osce.done.push(c.id); saveOsceDone(); }
            if ($('#osceProgress')) $('#osceProgress').textContent = `Tamam: ${osce.done.length}/${OSCE_CASES.length}`;
            if (feed) { feed.textContent = '✓ ' + c.rationale; feed.className = 'osceFeed ok'; }
            showToast('🏆 OSCE vakası başarıyla tamamlandı!');
          } else {
            btn.classList.add('err');
            btn.disabled = true;
            if (feed) { feed.textContent = '✗ Klinik tablo ve canlı vital monitör bulgularıyla uyuşmuyor. Tekrar deneyin.'; feed.className = 'osceFeed err'; }
          }
        });
      }
    }
  }
  function applyOsceScene() {
    const c = OSCE_CASES[osce.idx] || OSCE_CASES[0];
    populatePathoSelect();
    if ($('#pathoSelect') && c.pathoIdx < $('#pathoSelect').options.length) {
      $('#pathoSelect').value = String(c.pathoIdx);
    }
    applyPathology(c.pathoIdx, c.sev);
    if (!mon.on) toggleMon(true);
    renderOsceCase();
  }
  function loadOsceCase(idx) {
    osce.idx = ((idx % OSCE_CASES.length) + OSCE_CASES.length) % OSCE_CASES.length;
    osce.stage = 1;
    osce.solved = false;
    const c = OSCE_CASES[osce.idx];
    const cur = A.getCurAnimal();
    if (!cur || cur.id !== c.animal) {
      osce.pendingLoad = true;
      renderOsceCase();
      A.loadAnimal(c.animal);
    } else {
      osce.pendingLoad = false;
      applyOsceScene();
    }
  }
  function toggleOsce(on, caseIdx) {
    osce.on = on !== undefined ? on : !osce.on;
    if (osce.on) {
      A.closeOtherClickModes('osce');
      if (A.ensureInternalVisible) A.ensureInternalVisible(false);
    }
    if ($('#osceBar')) $('#osceBar').classList.toggle('hide', !osce.on);
    if ($('#btnOsceFromQuiz')) $('#btnOsceFromQuiz').classList.toggle('on', osce.on);
    if (osce.on) {
      loadOsceCase(caseIdx !== undefined ? caseIdx : osce.idx);
    } else {
      osce.pendingLoad = false;
      restorePatho();
    }
  }
  function handleOscePartClick(p) {
    if (!osce.on || !p || osce.stage !== 1) return false;
    const c = OSCE_CASES[osce.idx];
    const inf = p.userData.info;
    const feed = $('#osceFeed');
    A.select(p);
    if (inf && c.re.test(inf.name + ' ' + inf.latin)) {
      osce.stage = 2;
      renderOsceCase();
      if (feed) {
        feed.textContent = `✓ Doğru organ (${inf.name})! Şimdi Aşama 2: uygun tanı ve acil tedavi protokolünü seçin.`;
        feed.className = 'osceFeed ok';
      }
      return true;
    }
    if (feed) {
      feed.textContent = `✗ ${inf ? inf.name : 'Seçilen yapı'} primer odak değil. Tekrar deneyin veya "Hedefi Göster" butonunu kullanın.`;
      feed.className = 'osceFeed warn';
    }
    return true;
  }

  /* ---------- 💊 Türe Özgü Acil Doz & Sıvı Hesaplayıcı ---------- */
  const DOSE_DEFAULTS = { dog: 18, cat: 4.5, horse: 500, cow: 600, eagle: 4.5, fish: 1.5 };
  function renderDoseTable(kgRaw) {
    const an = A.getCurAnimal();
    const id = (an && an.id) || 'dog';
    const kg = Math.max(0.2, Math.min(1200, Number(kgRaw) || DOSE_DEFAULTS[id] || 18));
    if ($('#doseSpecies')) $('#doseSpecies').textContent = an ? `${an.em} ${an.name}` : 'Köpek';
    const warnEl = $('#doseWarn');
    if (warnEl) {
      if (id === 'cat') {
        warnEl.textContent = '⚠️ KEDİ GÜVENLİK UYARISI: IV Lidokain kedilerde şiddetli kardiyotoksisite ve konvülsiyon riski taşır; kullanmaktan kaçının. Ayrıca sıvı yüklemesine karşı bolus 10 mL/kg ile sınırlandırılmıştır.';
        warnEl.classList.remove('hide');
      } else if (id === 'horse') {
        warnEl.textContent = '⚠️ AT GÜVENLİK UYARISI: Atropin ileus/kolik riski nedeniyle yalnızca yaşamı tehdit eden bradikardide dikkatle uygulanır.';
        warnEl.classList.remove('hide');
      } else {
        warnEl.classList.add('hide');
      }
    }
    const isLarge = id === 'horse' || id === 'cow';
    const bolusRate = id === 'cat' ? 10 : (id === 'eagle' ? 15 : 20);
    const maintRate = isLarge ? 1.5 : 2;
    const furoDose = isLarge ? 1 : 2;
    const lidoCell = id === 'cat'
      ? '<span class="dBad">⚠️ KULLANMAYIN (Toksik)</span>'
      : `<span class="dAmt">${(kg * (id === 'horse' ? 1.3 : 2)).toFixed(1)} mg</span> (${((kg * (id === 'horse' ? 1.3 : 2)) / 20).toFixed(2)} mL)`;
    const rows = [
      ['💧 Kristaloid Şok Bolusu (RL / %0.9 NaCl)', `${bolusRate} mL/kg IV`, `<span class="dAmt">${Math.round(kg * bolusRate)} mL</span>`, '15–20 dk içinde kontrollü infüzyon'],
      ['💧 İdame Sıvı Hızı', `${maintRate} mL/kg/saat`, `<span class="dAmt">${(kg * maintRate).toFixed(1)} mL/saat</span>`, 'Sürekli IV infüzyon (elektrolit takibi)'],
      ['💊 Furosemid IV (50 mg/mL)', `${furoDose} mg/kg`, `<span class="dAmt">${(kg * furoDose).toFixed(1)} mg</span> (${((kg * furoDose) / 50).toFixed(2)} mL)`, 'Pulmoner ödem / akut kalp yetmezliği'],
      ['⚡ Lidokain %2 (20 mg/mL) IV Bolus', id === 'cat' ? 'Kontrendike' : (id === 'horse' ? '1.3 mg/kg' : '2 mg/kg'), lidoCell, id === 'cat' ? 'Kardiyotoksisite riski!' : 'Ventriküler aritmi / VPC stabilizasyonu'],
      ['💉 Atropin (0.5 mg/mL) IV', isLarge ? '0.02 mg/kg' : '0.04 mg/kg', `<span class="dAmt">${(kg * (isLarge ? 0.02 : 0.04)).toFixed(2)} mg</span> (${((kg * (isLarge ? 0.02 : 0.04)) / 0.5).toFixed(2)} mL)`, isLarge ? 'İleus riskine dikkat!' : 'Semptomatik bradikardi'],
      ['🚨 Adrenalin 1:1000 (1 mg/mL) CPR', '0.01 mg/kg IV', `<span class="dAmt">${(kg * 0.01).toFixed(2)} mg</span> (${(kg * 0.01).toFixed(2)} mL)`, 'Kardiyopulmoner resüsitasyon (her 3–5 dk)']
    ];
    if (id === 'dog') rows.push(['❤️ Pimobendan PO', '0.25 mg/kg q12h', `<span class="dAmt">${(kg * 0.25).toFixed(2)} mg</span>`, 'MMVD Evre B2/C/D pozitif inodilatör']);
    else if (isLarge) rows.push(['🩹 Fluniksin Meglumin IV', '1.1 mg/kg', `<span class="dAmt">${(kg * 1.1).toFixed(1)} mg</span>`, 'Kolik / endotoksemi analjezisi']);
    else if (id === 'cat') rows.push(['🛡️ Kalsiyum Glukonat %10 IV', '0.5–1.0 mL/kg', `<span class="dAmt">${(kg * 0.5).toFixed(1)}–${(kg * 1.0).toFixed(1)} mL</span>`, 'FLUTD hiperkalemi kardiyoproteksiyonu (yavaş IV)']);
    if ($('#doseTable')) {
      $('#doseTable').innerHTML = rows.map(r => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    }
  }
  function toggleDoseModal(on) {
    const el = $('#doseModal'); if (!el) return;
    const show = on !== undefined ? on : el.classList.contains('hide');
    el.classList.toggle('hide', !show);
    if (show) {
      const an = A.getCurAnimal();
      const def = DOSE_DEFAULTS[an && an.id] || 18;
      if ($('#doseKg')) $('#doseKg').value = def;
      if ($('#rDoseKg')) $('#rDoseKg').value = Math.min(800, def);
      renderDoseTable(def);
    }
  }

  /* ---------- 📄 Epikriz İçin Canlı Klinik Özet & Kalıcı Tercihler ---------- */
  const PREFS_KEY = 'anatomilab_prefs_v1';
  function savePrefs() {
    try {
      const p = {
        theme: A.st.theme,
        grid: $('#cGrid') ? $('#cGrid').checked : true,
        lightAng: $('#rLightAng') ? +$('#rLightAng').value : 48
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch (e) {}
  }
  function getClinicalSnapshot() {
    const vit = currentVitals();
    const an = A.getCurAnimal();
    const txMap = { o2: 'O₂ %100', fluid: 'IV Sıvı', diur: 'Furosemid IV', antiarr: 'Lidokain IV' };
    const txArr = Object.keys(monTx).filter(k => monTx[k]).map(k => txMap[k]);
    const pathoText = patho.active
      ? `${patho.active.name} (${$('#oPathoSev') ? $('#oPathoSev').textContent : Math.round(patho.sev * 100) + '%'})`
      : 'Normal fizyolojik anatomi (aktif patoloji yok)';
    return {
      species: an ? an.name : '',
      vitals: vit,
      pathoText,
      txText: txArr.length ? txArr.join(', ') : 'Aktif acil müdahale yok',
      osceText: `${osce.done.length}/${OSCE_CASES.length} vaka tamamlandı`,
      shareUrl: buildShareUrl()
    };
  }

  /* ---------- ⌨️ Klavye Kısayolları Rehberi ---------- */
  function toggleHelp(on) {
    const el = $('#helpModal'); if (!el) return;
    const show = on !== undefined ? on : el.classList.contains('hide');
    el.classList.toggle('hide', !show);
  }

  /* ---------- Olay Bağlantıları ---------- */
  if ($('#btnMpr')) $('#btnMpr').onclick = () => toggleMpr();
  if ($('#qBtnMpr')) $('#qBtnMpr').onclick = () => toggleMpr(true);
  if ($('#mprClose')) $('#mprClose').onclick = () => toggleMpr(false);
  if ($('#mprWin')) $('#mprWin').onchange = e => { mpr.win = e.target.value; renderAllMpr(); };
  if ($('#mprAxis')) $('#mprAxis').onchange = e => { mpr.axis = e.target.value; sync3DSectionFromMpr(); };
  if ($('#rMprPos')) $('#rMprPos').oninput = e => { mpr.pos = +e.target.value; sync3DSectionFromMpr(); };
  [['#mprAxial', 'x'], ['#mprSagittal', 'z'], ['#mprCoronal', 'y']].forEach(([sel, ax]) => {
    const cv = $(sel); if (!cv) return;
    cv.addEventListener('pointermove', ev => probeMprCanvas(cv, ax, ev, false));
    cv.addEventListener('click', ev => probeMprCanvas(cv, ax, ev, true));
    cv.addEventListener('wheel', ev => {
      ev.preventDefault();
      if (!mpr.on) return;
      const bb = A.getBbox(), ctr = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
      const half = (sz[ax] || 1) * 0.5;
      const delta = (ev.deltaY > 0 ? 1 : -1) * 0.045;
      mpr.axis = ax;
      mpr.pos = Math.max(-0.95, Math.min(0.95, ((mpr.cursor[ax] - ctr[ax]) / (half || 1)) + delta));
      if ($('#mprAxis')) $('#mprAxis').value = ax;
      if ($('#rMprPos')) $('#rMprPos').value = mpr.pos;
      sync3DSectionFromMpr();
    }, { passive: false });
  });
  const MPR_PRESET_RE = {
    skull: /kafatası|cranium|beyin|encephalon/i,
    thorax: /kalp|heart|cor\b|akciğer|pulmo/i,
    abdomen: /mide|rumen|karaciğer|hepar|gaster/i,
    pelvis: /mesane|kalça|ilium|böbrek|vesica/i
  };
  $$('#mprPresets button').forEach(btn => btn.onclick = () => {
    const re = MPR_PRESET_RE[btn.dataset.mp];
    if (!re) return;
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    const hit = parts.find(p => p.userData.info && re.test(p.userData.info.name + ' ' + p.userData.info.latin));
    if (!hit) { showToast('⚠️ Bu modelde ilgili anatomik bölge bulunamadı.'); return; }
    const pt = new THREE.Box3().setFromObject(hit).getCenter(new THREE.Vector3());
    const bb = A.getBbox(), ctr = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    mpr.cursor.x = pt.x; mpr.cursor.y = pt.y; mpr.cursor.z = pt.z;
    mpr.axis = 'x';
    mpr.pos = Math.max(-0.95, Math.min(0.95, (pt.x - ctr.x) / ((sz.x || 1) * 0.5)));
    if ($('#mprAxis')) $('#mprAxis').value = 'x';
    if ($('#rMprPos')) $('#rMprPos').value = mpr.pos;
    sync3DSectionFromMpr();
    showToast(`🩻 MPR odak: ${btn.textContent.trim()}`);
  });
  if ($('#monDoseBtn')) $('#monDoseBtn').onclick = () => toggleDoseModal(true);
  if ($('#qBtnDose')) $('#qBtnDose').onclick = () => toggleDoseModal(true);
  if ($('#doseClose')) $('#doseClose').onclick = () => toggleDoseModal(false);
  if ($('#doseModal')) $('#doseModal').addEventListener('click', e => { if (e.target.id === 'doseModal') toggleDoseModal(false); });
  if ($('#doseKg')) $('#doseKg').oninput = e => { if ($('#rDoseKg')) $('#rDoseKg').value = Math.min(800, +e.target.value || 1); renderDoseTable(+e.target.value); };
  if ($('#rDoseKg')) $('#rDoseKg').oninput = e => { if ($('#doseKg')) $('#doseKg').value = +e.target.value; renderDoseTable(+e.target.value); };
  if ($('#cGrid')) $('#cGrid').addEventListener('change', savePrefs);
  if ($('#rLightAng')) $('#rLightAng').addEventListener('change', savePrefs);
  $$('#themeSeg button').forEach(b => b.addEventListener('click', () => setTimeout(savePrefs, 20)));

  if ($('#btnPatho')) $('#btnPatho').onclick = () => togglePatho();
  if ($('#qBtnPatho')) $('#qBtnPatho').onclick = () => togglePatho(true);
  if ($('#pathoSelect')) $('#pathoSelect').onchange = e => applyPathology(+e.target.value, patho.sev);
  if ($('#rPathoSev')) $('#rPathoSev').oninput = e => applyPathology(patho.idx, +e.target.value);
  if ($('#pathoReset')) $('#pathoReset').onclick = () => { if ($('#pathoSelect')) $('#pathoSelect').value = '0'; applyPathology(0, 0); };
  if ($('#pathoClose')) $('#pathoClose').onclick = () => togglePatho(false);

  if ($('#btnMon')) $('#btnMon').onclick = () => toggleMon();
  if ($('#qBtnMon')) $('#qBtnMon').onclick = () => toggleMon(true);
  if ($('#monClose')) $('#monClose').onclick = () => toggleMon(false);
  const TX_MSGS = {
    o2: '💨 %100 Oksijen desteği uygulandı — SpO₂ yükseliyor, solunum rahatlıyor',
    fluid: '💧 IV Kristaloid şok sıvısı verildi — Kan basıncı (NIBP) toparlanıyor',
    diur: '💊 Furosemid IV uygulandı — Pulmoner ödem azalıyor, SpO₂ yükseliyor',
    antiarr: '⚡ Lidokain bolusu verildi — VPC aritmisi baskılanıyor, HR düşüyor'
  };
  $$('#monTxBar button[data-tx]').forEach(btn => btn.onclick = () => {
    const k = btn.dataset.tx;
    monTx[k] = !monTx[k];
    syncMonTxUI();
    showToast(monTx[k] ? TX_MSGS[k] : `↩️ ${btn.textContent.trim()} durduruldu`);
  });
  if ($('#monTxReset')) $('#monTxReset').onclick = () => resetMonTx(false);

  if ($('#rBoneOp')) $('#rBoneOp').oninput = e => applyLayerOpacity('bone', +e.target.value);
  if ($('#rMuscOp')) $('#rMuscOp').oninput = e => applyLayerOpacity('muscle', +e.target.value);
  if ($('#rLightAng')) $('#rLightAng').oninput = e => applyStudioLightAngle(+e.target.value);
  if ($('#btnStudioReset')) $('#btnStudioReset').onclick = () => {
    if ($('#rBoneOp')) $('#rBoneOp').value = '1';
    if ($('#rMuscOp')) $('#rMuscOp').value = '1';
    if ($('#rLightAng')) $('#rLightAng').value = '48';
    applyLayerOpacity('bone', 1);
    applyLayerOpacity('muscle', 1);
    applyStudioLightAngle(48);
    showToast('↺ Katman şeffaflığı ve stüdyo ışığı sıfırlandı');
  };

  if ($('#btnPeel')) $('#btnPeel').onclick = () => togglePeel();
  if ($('#qBtnPeel')) $('#qBtnPeel').onclick = () => togglePeel(true);
  if ($('#btnShare')) $('#btnShare').onclick = shareCurrentView;
  if ($('#btnOsceFromQuiz')) $('#btnOsceFromQuiz').onclick = () => toggleOsce(true, 0);
  if ($('#qBtnOsce')) $('#qBtnOsce').onclick = () => toggleOsce(true, 0);
  if ($('#osceClose')) $('#osceClose').onclick = () => toggleOsce(false);
  if ($('#osceNext')) $('#osceNext').onclick = () => loadOsceCase(osce.idx + 1);
  if ($('#osceHint')) $('#osceHint').onclick = () => {
    const c = OSCE_CASES[osce.idx];
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    const target = parts.find(p => p.userData.info && c.re.test(p.userData.info.name + ' ' + p.userData.info.latin));
    if (target) {
      A.select(target);
      A.flyTo(new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3()), target);
      showToast('💡 Hedef yapıya odaklanıldı: ' + target.userData.info.name);
    }
  };
  if ($('#helpClose')) $('#helpClose').onclick = () => toggleHelp(false);
  if ($('#helpModal')) $('#helpModal').addEventListener('click', e => { if (e.target.id === 'helpModal') toggleHelp(false); });
  $$('#peelModeSeg button').forEach(b => b.onclick = () => {
    peel.mode = b.dataset.pm;
    $$('#peelModeSeg button').forEach(x => x.classList.toggle('on', x === b));
  });
  if ($('#peelUndo')) $('#peelUndo').onclick = undoPeel;
  if ($('#peelRestore')) $('#peelRestore').onclick = restoreAllPeel;
  if ($('#peelClose')) $('#peelClose').onclick = () => togglePeel(false);

  if ($('#btnCmd')) $('#btnCmd').onclick = openCmd;
  if ($('#cmdClose')) $('#cmdClose').onclick = closeCmd;
  if ($('#cmdModal')) $('#cmdModal').addEventListener('click', e => { if (e.target.id === 'cmdModal') closeCmd(); });
  if ($('#cmdInput')) {
    $('#cmdInput').addEventListener('input', e => renderCmdList(e.target.value));
    $('#cmdInput').addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); cmd.selIdx = Math.min(cmd.items.length - 1, cmd.selIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); cmd.selIdx = Math.max(0, cmd.selIdx - 1); }
      else if (e.key === 'Enter' && cmd.items[cmd.selIdx]) { e.preventDefault(); const it = cmd.items[cmd.selIdx]; closeCmd(); it.run(); return; }
      else if (e.key === 'Escape') { closeCmd(); return; }
      else return;
      $$('#cmdList .cmdItem').forEach((el, i) => {
        el.classList.toggle('on', i === cmd.selIdx);
        if (i === cmd.selIdx) el.scrollIntoView({ block: 'nearest' });
      });
    });
  }
  function orbitByKey(dAz, dPol) {
    const off = A.camera.position.clone().sub(A.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    sph.theta += dAz;
    sph.phi = Math.max(0.08, Math.min(Math.PI - 0.08, sph.phi + dPol));
    A.camera.position.copy(A.controls.target).add(new THREE.Vector3().setFromSpherical(sph));
    A.controls.update();
  }
  function zoomByKey(factor) {
    const off = A.camera.position.clone().sub(A.controls.target);
    const len = off.length();
    const nLen = Math.max(A.controls.minDistance || 0.1, Math.min(A.controls.maxDistance || 40, len * factor));
    off.setLength(nLen);
    A.camera.position.copy(A.controls.target).add(off);
    A.controls.update();
  }
  addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); cmd.open ? closeCmd() : openCmd(); return; }
    if (e.key === 'Escape') {
      if (cmd.open) closeCmd();
      else if ($('#doseModal') && !$('#doseModal').classList.contains('hide')) toggleDoseModal(false);
      else if ($('#helpModal') && !$('#helpModal').classList.contains('hide')) toggleHelp(false);
      else if (spot.part) { clearSpotlight(); showToast('🔦 Odak karartma kapatıldı'); }
      return;
    }
    if (typing || cmd.open) return;
    if (e.key === '?') { e.preventDefault(); toggleHelp(); }
    else if (e.code === 'Space') {
      e.preventDefault();
      if ($('#cAnim')) { $('#cAnim').checked = !$('#cAnim').checked; $('#cAnim').dispatchEvent(new Event('change')); showToast($('#cAnim').checked ? '▶️ Animasyon devam ediyor' : '⏸️ Animasyon duraklatıldı'); }
    } else if (e.key.toLowerCase() === 'r') { A.setView('free'); showToast('↺ Kamera 3/4 açıya sıfırlandı'); }
    else if (e.key.toLowerCase() === 't') {
      const order = ['studio', 'atlas', 'ct', 'thermal'];
      const nxt = order[(order.indexOf(A.st.theme) + 1) % order.length];
      A.setTheme(nxt); savePrefs(); showToast(`🎨 Tema: ${nxt.toUpperCase()}`);
    } else if (e.key.toLowerCase() === 'h' && A.st.sel) { peelPart(A.st.sel, 'hide'); showToast('🪒 Seçili yapı gizlendi'); }
    else if (e.key.toLowerCase() === 's' && A.st.sel) { toggleSpotlight(A.st.sel); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); orbitByKey(0.24, 0); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); orbitByKey(-0.24, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); orbitByKey(0, -0.17); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); orbitByKey(0, 0.17); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomByKey(0.82); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomByKey(1.22); }
  });

  /* ---------- app.js Yaşam Döngüsü Kancaları ---------- */
  window.__anatProClose = (window.__anatProClose || []).concat([keep => {
    if (keep !== 'mpr' && mpr.on) toggleMpr(false);
    if (keep !== 'patho' && patho.on) togglePatho(false);
    if (keep !== 'peel' && peel.on) togglePeel(false);
    if (keep !== 'osce' && osce.on) toggleOsce(false);
  }]);

  window.__anatProClick = e => {
    if (osce.on && osce.stage === 1) {
      const p = A.pick(e);
      if (p) return handleOscePartClick(p);
    }
    if (peel.on) {
      const p = A.pick(e);
      if (p) { peelPart(p); return true; }
    }
    return false;
  };

  window.__anatProHover = p => {
    if (osce.on && osce.stage === 1 && p) {
      return `<div class="tipRow"><i class="tDot" style="background:#facc15"></i><div><b>🏥 OSCE Seçimi: ${p.userData.info.name}</b><small>${p.userData.info.latin}</small></div></div>`;
    }
    if (peel.on && p) {
      return `<div class="tipRow"><i class="tDot" style="background:#facc15"></i><div><b>${peel.mode === 'hide' ? '🪒 Katmanı soy: ' : '👻 Şeffaflaştır: '}${p.userData.info.name}</b><small>${p.userData.info.latin}</small></div></div>`;
    }
    return null;
  };

  window.__anatProLoad = (window.__anatProLoad || []).concat([() => {
    peel.stack = []; updatePeelCount();
    clearSpotlight();
    layerOp.saved = { bone: [], muscle: [] };
    if (layerOp.bone < 0.99) applyLayerOpacity('bone', layerOp.bone);
    if (layerOp.muscle < 0.99) applyLayerOpacity('muscle', layerOp.muscle);
    if ($('#rLightAng')) applyStudioLightAngle(+$('#rLightAng').value);
    restorePatho();
    syncHudOffsets();
    populatePathoSelect();
    countSceneTris();
    updateTelemetry(true);
    rebuildMprCache();
    if (mpr.on) sync3DSectionFromMpr();
    if (osce.on && osce.pendingLoad) {
      osce.pendingLoad = false;
      applyOsceScene();
    } else if (patho.on && $('#pathoSelect') && $('#pathoSelect').options.length > 1) {
      const qs = new URLSearchParams(location.hash.slice(1));
      const pi = Math.max(1, +(qs.get('patho') || 1));
      const sevVal = qs.get('sev') !== null ? Math.max(0, Math.min(1, +qs.get('sev'))) : 0.72;
      if (pi < $('#pathoSelect').options.length) { $('#pathoSelect').value = String(pi); applyPathology(pi, sevVal); }
    }
  }]);

  window.__anatProTick = (window.__anatProTick || []).concat([t => {
    updateViewCube();
    updateTelemetry();
    updateMonitor(t);
    if (mpr.on && (mpr.dirty || A.st.sect.pos !== mpr.lastPos || A.st.sect.axis !== mpr.lastAxis)) {
      mpr.lastPos = A.st.sect.pos; mpr.lastAxis = A.st.sect.axis;
      mpr.pos = A.st.sect.pos; mpr.axis = A.st.sect.axis;
      renderAllMpr();
    }
  }]);

  // URL hash otomatik mod ve derin bağlantı geri yükleme + kalıcı tercihler
  const qs = new URLSearchParams(location.hash.slice(1));
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (saved) {
      if (!qs.get('th') && saved.theme) setTimeout(() => A.setTheme(saved.theme), 360);
      if (typeof saved.lightAng === 'number' && $('#rLightAng')) {
        $('#rLightAng').value = String(saved.lightAng);
        setTimeout(() => applyStudioLightAngle(saved.lightAng), 390);
      }
      if (typeof saved.grid === 'boolean' && $('#cGrid')) {
        $('#cGrid').checked = saved.grid;
        setTimeout(() => $('#cGrid').dispatchEvent(new Event('change')), 390);
      }
    }
  } catch (e) {}
  if (qs.get('th')) setTimeout(() => A.setTheme(qs.get('th')), 380);
  if (qs.get('vm') && A.setViewMode) setTimeout(() => A.setViewMode(qs.get('vm')), 390);
  else if (qs.get('sop') !== null && $('#rSkin')) setTimeout(() => { A.st.skinOp = Math.max(0, Math.min(1, +qs.get('sop'))); $('#rSkin').value = A.st.skinOp; A.applySkin(); }, 400);
  if (qs.get('mon') === '1') setTimeout(() => toggleMon(true), 450);
  if (qs.get('mpr') === '1') setTimeout(() => {
    if (qs.get('win') && $('#mprWin')) { mpr.win = qs.get('win'); $('#mprWin').value = mpr.win; }
    if (qs.get('ax') && $('#mprAxis')) { mpr.axis = qs.get('ax'); $('#mprAxis').value = mpr.axis; }
    if (qs.get('pos') !== null && $('#rMprPos')) { mpr.pos = Math.max(-0.95, Math.min(0.95, +qs.get('pos'))); $('#rMprPos').value = mpr.pos; }
    toggleMpr(true);
  }, 520);
  if (qs.get('osce')) {
    const oi = Math.max(0, (+qs.get('osce') || 1) - 1);
    setTimeout(() => toggleOsce(true, oi), 580);
  } else if (qs.get('patho')) setTimeout(() => {
    togglePatho(true);
    const pi = +qs.get('patho');
    const sevVal = qs.get('sev') !== null ? Math.max(0, Math.min(1, +qs.get('sev'))) : 0.78;
    if (pi >= 1 && $('#pathoSelect') && pi < $('#pathoSelect').options.length) {
      $('#pathoSelect').value = String(pi);
      applyPathology(pi, sevVal);
    }
  }, 560);
  if (qs.get('peel') === '1') setTimeout(() => togglePeel(true), 520);
  if (qs.get('cam')) setTimeout(() => {
    const nums = qs.get('cam').split(',').map(Number);
    if (nums.length === 6 && nums.every(Number.isFinite)) {
      A.camera.position.set(nums[0], nums[1], nums[2]);
      A.controls.target.set(nums[3], nums[4], nums[5]);
      A.controls.update();
    }
  }, 660);
  if (qs.get('sel')) setTimeout(() => {
    const want = qs.get('sel');
    const parts = (typeof Anat !== 'undefined' && Anat && Anat.parts) || [];
    const hit = parts.find(p => p.userData.info && p.userData.info.name === want);
    if (hit) A.select(hit);
  }, 700);

  // PWA Service Worker & Kurulum İstemi (yalnız HTTP/HTTPS)
  let deferredPrompt = null;
  if (location.protocol !== 'file:') {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredPrompt = e;
      if ($('#btnInstallPwa')) $('#btnInstallPwa').classList.remove('hide');
    });
    if ($('#btnInstallPwa')) {
      $('#btnInstallPwa').onclick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (e) {}
        deferredPrompt = null;
        $('#btnInstallPwa').classList.add('hide');
      };
    }
  }

  window.__anatPro = { toggleMpr, togglePatho, toggleMon, togglePeel, toggleOsce, toggleHelp, toggleDoseModal, openCmd, applyPathology, speak, shareCurrentView, buildShareUrl, showToast, getVitals: currentVitals, getClinicalSnapshot, toggleSpotlight, clearSpotlight, isSpotlightActive: () => !!spot.part, applyLayerOpacity };
})();
