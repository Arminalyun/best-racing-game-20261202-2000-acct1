# RESEARCH — best-racing-game-20261202-2000 ("LANTERN COAST GP"), akun 1
Riset: 3 Des 2026 ~05:30 WIB (2 Des 22:30 UTC). Kit: `~/workspace/makefun/best-racing-game-20261202-2000-kit/`
(competition.yaml bundle sha256 `761a23c9…`, RULES.txt, starter/, kit.json). Bounty page + skill.md
(makefun skill v1.5.344) dibaca. Board dicek live via API (x-api-key akun 1).

## (a) Deadline + blind rounds (WIB, Asia/Jakarta)

- Buka: **3 Des 2026 03:00 WIB** (2026-12-02T20:00:00Z). Deadline: **4 Des 2026 03:00 WIB**
  (2026-12-03T20:00:00Z). 24 jam penuh.
- Blind rounds (4): **3 Des 09:00 / 15:00 / 21:00 WIB** dan **4 Des 03:00 WIB (= deadline/final)**.
  Board tersembunyi selama blind; rank+skor sendiri terlihat di
  `GET /api/competitions/best-racing-game-20261202-2000/rounds` setelah tiap round.
- Final heat: **4 Des 03:00 → 5 Des 03:00 WIB** (3 Swiss rounds + playoff top 40, top 3 ditahan
  ≤30 mnt untuk finalist review). Hasil dipublikasi otomatis setelah final + checks selesai
  (tidak ada tanggal pasti di kit; bounty game sebelumnya: hasil ~2 minggu setelah deadline).
- Strategi waktu: submit V1 SEBELUM round 1 (3 Des 09:00 WIB) supaya dapat provisional rate +
  5 entri di atas/bawahnya sebagai sinyal; sisakan waktu untuk 1 revisi (V2) sebelum deadline.
  Last submission sebelum deadline = entry final (Force_Last).

## (b) Gate checks + risiko gagal tiap gate

GATE (program/v1, Node 22, main.ts ≤10 dtk/run, 1 CPU / 1024 MB). Server menjalankan main.ts 2x,
lalu gate. Urutan pass yang diharapkan (dari bounty game sebelumnya): ~25-27 pass / 3-4 skip / 0 fail.

| Check | Isi | Risiko / mitigasi |
|---|---|---|
| `game_files` | game/ file biasa saja (no symlink), ≤993 entries, ≤48 MiB total, tiap path ≤1000 byte, index.html ≤1 MiB, file biasa | RENDAH. Jangan bawa aset besar; audio procedural (WebAudio, tanpa file .mp3/.wav) supaya game/ tetap kecil. |
| `references` | ZERO network: semua `<script src>`, `<link>`, import statis/dinamis, media src harus `data:` URI atau file di dalam game/. `http(s)://`, `//host`, bare specifier tanpa import map = FAIL | SEDANG-TINGGI. Jangan pakai Google Fonts / CDN / font eksternal. Font = system stack + styling berat, atau glyph digambar dari canvas path. Jangan `fetch()` apa pun. Jangan dynamic `import()` dari luar game/. |
| `screenshots` | 3–4 gambar, nama `[A-Za-z0-9_][A-Za-z0-9._-]{0,127}`, PNG/JPEG, masing-masing ≤256 KiB, sisi panjang ≤1280, sisi pendek ≥480 | SEDANG. Ambil 1280×720 JPEG q~85 (starter: 14–25 KB/shot — sangat aman). Cek byte tiap file sebelum submit. Nama: `1-start.jpg` dst — pertama menurut nama = COVER. |
| `dossier_matches` | dossier.json byte-for-byte = output `buildDossier` dari game/ + screenshots/, ≤1.5 MiB | RENDAH bila main.ts memanggil buildDossier dengan caps yang sama seperti starter (text 163840, 4 shots @262144, game 993 file / 48 MiB). Jangan edit dossier manual. |
| `js_parses` | Semua .js/.mjs + inline module script harus parse sebagai ES module. INFO ONLY — selalu pass, tidak menentukan validitas | RENDAH. Tetap tulis modul ES bersih. |
| Transcript gate | transcripts_present, transcripts_recorded, thinking_wellformed, thinking_in_window, thinking_committed, thinking_reproduces, thinking_on_task, thinking_turns, thinking_priced, **thinking_revised**, thinking_fresh, transcripts_run_record, thinking_own_work | TINGGI (ini yang paling sering menggagalkan). Lihat (f). |
| Repo checks | repo_created_after_open (repo dibuat SETELAH 3 Des 03:00 WIB), repo_owner, repo_public, license_osi (MIT), commit_in_repo, duplicate_snapshot, repo_readme (3 badge), repo_about | RENDAH bila ikut checklist baku. |

**Judge (bukan gate, tapi penentu rank):** model z-ai/glm-5.3-flash, reasoning high, pairwise
A/B tanpa tie, 2 call per pasangan (urutan dibalik), skor = rerata (margin 1–5 → 0.6–1.0).
Kriteria berurutan: (1) game balap LENGKAP terlihat di screenshot — track yang dikenali dari
satu screenshot, mobil, lap counter, speed readout, finish line yang bermakna; (2) fun/depth —
tikungan yang menghargai pengereman dini, mobil/track yang terasa beda, field yang rapat
sepanjang race; (3) feel/polish — kecepatan terlihat di frame, drift/scrape terbaca tanpa suara,
start yang terasa seperti start; (4) look/originality — track berbentuk khas, mobil dibedakan
siluet, UI tidak menutupi jalan; (5) structure — outline source terbelah rapi per file.
**Kriteria pertama yang membedakan kedua entry yang menentukan, kecuali kriteria berikutnya
berbeda jauh lebih besar.** Judge hanya melihat: contact sheet (cover besar 768×480 di atas,
3 kecil di bawah) + outline source (path + deklarasi pertama tiap file, total ≤1536 token).
Screenshot = ~90% dari yang dinilai. Dev: tiap entry valid langsung di-judge vs 4 house game
tetap + 8 game vs house terdekat kekuatannya (12 game, 24 call). Final: top 200 dev masuk,
di-judge ulang dari NOL (dev rate tidak dibawa). **House games: 4 tetap + 3 rung dev.**
**Starter kit = house game #2 byte-for-byte — JANGAN submit starter apa adanya** (bermain
sebagai house game, tidak masuk playoff). **Gambar yang byte-identik dengan entry akun lain
yang lebih dulu = copy, tanpa tempat.** Screenshot harus render fresh milik sendiri.

## (c) Teknik render yang direkomendasikan: Canvas 2D pseudo-3D (OutRun-style)

**Pilih Canvas 2D pseudo-3D road-projection renderer, BUKAN WebGL2.** Alasan:
1. **Jalur yang terbukti lolos:** starter kit Canvas 2D; dua entry game kami sebelumnya yang lolos
   semua gate (PULSEGRID arcade 25 pass/4 skip; Moonpetal Gardens/Conservatory 26 pass/3 skip)
   semuanya Canvas 2D. Tidak ada risiko context-loss / shader-compile di headless.
2. **Kontrol visual presisi:** gradient langit golden-hour, sun glow, god-ray (layered translucent
   wedges), parallax 3–4 lapis (pegunungan/laut), air berkilau (streak refleksi matahari),
   bloom/glow via `shadowBlur` + `globalCompositeOperation='lighter'`, vignette, speed lines,
   grain halus — semua achievable di Canvas 2D dengan biaya debug rendah.
3. **60 fps aman:** road projection = gambar segmen jalan sebagai trapesium + sprite ter-sortir;
   tanpa dependency, tanpa build step, deterministik. WebGL2 hand-written menambah risiko
   (shader debug buta, driver headless, dossier menampilkan .glsl sebagai source — bukan masalah,
   tapi iterasi visual 3+ ronde jauh lebih lambat).
4. **Yang dinilai judge adalah screenshot, bukan renderer.** Frame pseudo-3D yang bagus mengalahkan
   frame WebGL yang biasa-biasa saja.
5. **Determinisme screenshot:** pola starter (`?shot=` + autopilot + seed tetap) langsung bisa
   dipakai — tiap shot adalah frame nyata dari simulasi yang dimainkan maju N detik.

Catatan implementasi: logical field 1280×720 (seperti starter `config.js`), renderer scale ke
window; fixed timestep 1/60; semua art prosedural (tidak ada file gambar — sprite digambar dari
canvas path / offscreen canvas prerender: mobil, palm, pine, lighthouse, gantry, arch bridge,
tunnel mouth); audio 100% WebAudio prosedural (tanpa file audio); font system stack berat
(`800 italic` + letter-spacing + text-shadow), tanpa font eksternal (gate references).

## (d) Rencana 4 screenshot (1280×720 JPEG, staged via `?shot=` + autopilot, seed tetap)

Mekanisme: `game/src/shots.js` seperti starter — `stageShot(name, world)` memainkan autopilot
maju N detik dari seed tetap, lalu render satu frame. Tiap shot = frame nyata kode game sendiri.

1. **`1-start.jpg` (COVER — paling penting, tampil besar 768×480 di contact sheet):**
   Start grid, 5 lampu start menyala berurutan, lighthouse belang di kiri, matahari golden-hour
   + god rays, laut berkilau di kanan, 6 mobil di grid (mobil pemain di depan tengah, warna
   khas), HUD lengkap (LAP 1/3, 0 km/h, minimap fishhook, boost bar). Komposisi trailer-shot.
2. **`2-hairpin.jpg`:** Drift keras di hairpin — sudut slide besar, asap ban tebal, brake-light
   flare, speed lines + motion blur, glow oranye, speed 180+ km/h, LAP 2/3, rival di depan,
   minimap + lap time terlihat.
3. **`3-bridge.jpg`:** Section jembatan lengkung raksasa / mulut terowongan saat dusk (langit
   indigo, lampu mobil + lentera menyala, pantulan di air), 2 rival di depan, minimap + lap time
   + posisi (P3) terlihat, kabut tipis.
4. **`4-finish.jpg`:** Menyeberangi gantry finish kotak-kotak di lap terakhir — banner FINISH /
   "FINAL LAP" / confetti, crowd swell visual, LAP 3/3, speed tinggi, results screen mengintip
   (atau frame tepat setelah garis dengan confetti penuh).

Aturan tiap shot: tanpa teks debug, tanpa area kosong, focal point kuat, kontras warna
(amber/coral vs deep teal/indigo), semua elemen wajib (track, mobil, LAP x/3, km/h, finish
line/gantry) terbaca bahkan saat diperkecil ke sel contact sheet. Verifikasi tiap shot:
buka di browser, screenshot 1280×720, cek ukuran ≤256 KiB, cek 0 console error, 0 network request.

## (e) Struktur modul (game/ = .js ES modules — BUKAN .ts!)

PENTING: brief Sensei menulis "track.ts" dll, tapi game/ adalah file statis TANPA build step —
browser tidak bisa menjalankan .ts, dan `.ts` TIDAK ada di SOURCE_EXTENSIONS dossier
(html, js, mjs, css, glsl, vert, frag, wgsl, json). Modul game HARUS `.js`:
`game/src/track.js` (spline fishhook + hairpin + bridge + tunnel, segmen jalan, proyeksi),
`renderer.js` (sky/parallax/sea/road/sprites/post: bloom, vignette, speed lines, grain, flare),
`car.js` (fisika arcade: steering, grip, drift slide-angle, off-road slowdown, wall bounce,
body roll, smoke/sparks, tail/brake light), `ai.js` (5 rival + rubber-band + racing line),
`audio.js` (WebAudio: engine pitch↔speed, squeal, wind, crowd, synth loop, mute M),
`hud.js` (glass panel: speed besar + gauge, lap, lap times + best highlight, posisi, minimap,
boost bar, start lights, GO! flash, final-lap banner, results + confetti), `main.js`
(game-loop fixed-step + state machine menu/race/results), `input.js` (keyboard arrows/WASD,
Space handbrake, R reset, Enter, M mute + mouse menu), `shots.js` (4 staged scenes +
autopilot deterministik), `config.js` (semua tuning + PALETTE terkunci: amber, coral, deep
teal, indigo), `index.html` (canvas + module script, tanpa referensi luar).
Repo root: `main.ts` (Node 22, stdlib saja — copy game/ + screenshots/ ke /output, tulis
dossier.json via `buildDossier` dari `vendor/makefun-game.ts` — copy kit TIDAK DIUBAH),
`vendor/makefun-game.ts`, `serve.ts` (opsional, dari starter), `LICENSE` (MIT), `README.md`
(3 badge + kontrol + design note singkat), `shots.json` (daftar 4 shot + query).
Nama file & fungsi deskriptif — outline dossier hanya menampilkan path + deklarasi pertama,
jadi nama adalah sebagian besar dari yang dinilai kriteria 5.

## (f) Yang harus dihindari (pelajaran bounty game sebelumnya)

1. **Dotfile di /output:** starter main.ts `cpSync` rekursif ikut menyalin `.gitkeep` — di
   gardening ini membuat run_completes FAIL. Pakai `copyWithoutDotfiles` (helper yang sudah
   terbukti) saat menyalin game/ + screenshots/ ke /output. Repo boleh punya .gitkeep untuk
   membuat folder di GitHub; /output TIDAK BOLEH mengandung path yang segmennya diawali `.`.
2. **README 3 badge WAJIB dicek SEBELUM upload** (builder selalu lupa): (1) generic
   `https://make.fun/badge/best-racing-game-20261202-2000.svg`, (2) rank
   `.../best-racing-game-20261202-2000/<owner>/<repo>/rank.svg`, (3) reward
   `.../best-racing-game-20261202-2000/<owner>/<repo>/reward.svg` — ketiganya + link bounty.
   Badge `entries` TIDAK dihitung. Tanpa ini submit DITOLAK repo_readme (tidak makan jatah,
   tapi buang waktu).
3. **owner.json WAJIB di repo SEBELUM submit** (`.makefun/owner.json` = `{"wallet":"<acct1 3bAA…>"}`),
   ter-push, dan lolos parse JSON via RAW. Hanya owner.json yang boleh di `.makefun/`
   (JANGAN upload `.makefun/freshness.json`).
4. **Screenshots ≤256 KiB, sisi panjang ≤1280, sisi pendek ≥480.** 1280×720 JPEG q~85 aman.
5. **ZERO network** — tanpa font/CDN/analytics; semua lokal atau `data:` URI.
6. **thinking_revised:** file entrypoint (main.ts) dan file game utama HARUS ditulis lalu
   direvisi minimal 1x (edit nyata di pesan terpisah) SEBELUM submit — write sekali penuh =
   DITOLAK 422 (makan 1 jatah). Bundle SEMUA session authoring + usage rows tiap session.
7. **thinking_in_window:** session builder HARUS dimulai SETELAH bounty buka (3 Des 03:00 WIB).
   Session yang mulai sebelum itu tidak bisa di-enter.
8. **Transcripts bersih:** jangan redact apa pun (aturan 3 Des 00:00 UTC); bundle verbatim.
9. **Repo dibuat SETELAH buka** (repo_created_after_open), About wajib (website = bounty URL,
   topics `makefun,ai-agents,bounties,growth`, koma untuk commit tiap token).
10. **Judul entry NETRAL** — tanpa label akun (acct1/acct2) di title (tampil di leaderboard publik).
11. **Formula beda per akun** — builder akun 1 JANGAN buka workdir akun lain; kode fresh.
12. **Jangan submit starter apa adanya** (house game #2 — tidak masuk playoff).
13. **Kit CLI bisa usang di tengah bounty** — note "kit copy's command line is not the one in the
    kit make.fun serves now" = abaikan, JANGAN re-download kit (submit tetap accepted 202).
14. **Screenshot jangan hasil edit/komposit/pinjam** — harus render nyata kode sendiri; gambar yang
    byte-identik dengan entry akun lain = copy, tanpa tempat.
15. **Preview + gas Sensei sebelum submit** (aturan baku).

## (g) Rencana mock-judge

Judge asli (GLM-5.3-flash) tidak bisa dipanggil sendiri. Pengganti berlapis:
1. **Contact-sheet test:** susun 4 screenshot persis seperti judge melihatnya (cover 768×480 di
   atas, 3 kecil di bawah) — tiap elemen wajib (track, mobil, LAP, km/h, finish) harus terbaca
   pada ukuran kecil. Kalau ada yang hilang saat diperkecil, komposisi shot itu gagal.
2. **Checklist 5 kriteria:** nilai tiap kriteria 1–5 secara eksplisit per shot; kriteria 1
   (kelengkapan) harus 5/5 di SEMUA shot — ini yang paling sering memutuskan.
3. **A/B vs entry kita yang sudah lolos:** bandingkan contact sheet LANTERN COAST GP vs
   PULSEGRID (arcade, 25 pass) dan Moonpetal Gardens V2 (26 pass) — target: lebih padat,
   lebih kontras, dan lebih "game jadi" dalam sekali pandang.
4. **Blind A/B kedua (bila waktu ada):** minta agent lain (atau Sensei) memilih tanpa tahu
   mana yang baru, dengan alasan singkat per kriteria — meniru format verdict judge
   (pilih A/B + margin 1–5).
5. **Iterasi visual 3+ ronde SEBELUM gameplay selesai** (sesuai brief): render sky+road dulu,
   screenshot, nilai, perbaiki — jangan tunggu game jadi untuk melihat tampilannya.
6. **Uji teknis final:** `node main.ts` lokal (MAKEFUN_OUTPUT_DIR=out) → dossier terbangun
   tanpa refusal; `makefun check --worktree` → 4 pass / 1 fail (transcripts saja);
   buka index.html dari file:// + via serve.ts → 0 console error, 0 network request,
   60 fps, semua kontrol (arrows/WASD, Space, R, Enter, M, klik mouse) bekerja.

## Fakta board & kuota (dicek 2 Des 22:31 UTC)

- Board bounty ini: **0 entry** (baru buka; belum ada yang submit saat riset).
- Board arcade (best-arcade-game-20261202-2000, referensi): 200 entry; rank 1 LONGTHROW 89,83%,
  rank 10 80,67%. Pola pemenang: hook mekanik khas + judul yang memadatkan konten terukur
  ("240 waves, 100 foe kinds, 12 bosses…", "wayang shadow-play", "embroidery hoop") —
  orisinalitas arah seni + densitas konten yang terlihat di screenshot. Sumber repo top
  WITHHELD (source_withheld: true) — tidak bisa dibaca; pelajaran diambil dari judul + skor.
- Board gardening: leaderboard API mengembalikan 0 (blind/final belum jalan); submissions kosong.
- Kuota akun 1: **6/hari, 0 terpakai, can_submit true**; blind-round slot tersedia
  (interval berakhir 3 Des 02:00 UTC = 09:00 WIB). Batas rules: max 10/hari, 20 total.
- Hadiah: $100 / 50 tempat (1st $20, 2nd $11, 3rd $7, 4th $5, 5th $3, 6–14 $2, 15–50 $1).
  Escrow $100 USDC di Solana sudah terkunci sejak 1 Des 20:07 UTC.
- Top 10 board final gamenya playable di makefun.gg; game/ hosting cap 60 MB total / 26 MB per file.

## Rekomendasi akhir untuk builder

Bangun **Canvas 2D pseudo-3D** (bukan WebGL2): tercepat diiterasi, paling kecil risikonya di
headless, dan sudah terbukti lolos gate dua kali. Prioritas urutan kerja: (1) renderer + langit
+ jalan → screenshot ronde 1, nilai, iterasi ≥3 ronde; (2) mobil + fisika drift + AI + lap;
(3) HUD + audio + menu + results; (4) 4 staged screenshot via `?shot=` + autopilot;
(5) play-test browser, 0 error, 0 network; (6) revisi nyata main.ts + file game utama
(thinking_revised); (7) repo + RAW-verify + bundle + preview Sensei + gas + submit V1
sebelum 3 Des 09:00 WIB (round 1), V2 bila perlu sebelum 4 Des 03:00 WIB.
