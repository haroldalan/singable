# Store listings: Singable (formerly Spotify Karaoke)

What to paste into each store's dashboard with the next store update. The store ids don't change,
so users, ratings and reviews stay. The positioning behind the words is in
[positioning-checklist.md](positioning-checklist.md): K-pop fans on Spotify's web player first,
J-pop and anime fans second; romanized lyrics inside Spotify, not a lyrics translator.

Every surface says the same thing in the same order: who it is for, what they get, where it happens.

## Chrome Web Store and Edge Add-ons

**Name** (from `public/_locales/en/messages.json`, 53 of 75 characters):

> Singable – K-pop & J-pop Romanized Lyrics for Spotify

**Summary** (same file, 126 of 132 characters):

> Sing along to K-pop and J-pop on Spotify: every line romanized, in its own script and in your language, in time with the song.

**Description:**

> Romanized K-pop lyrics, inside Spotify.
>
> You know the chorus by sound, not by letter. Singable shows every line of a K-pop or J-pop song
> in letters you can sing, with the Hangul or Japanese beneath it, in the web player's own lyrics
> and in time with the song. One switch adds the meaning in your own language: the Hangul, how it
> sounds and what it means, like a Han/Rom/Eng lyric video, without one open in another tab.
>
> ROMANIZED THE WAY IT'S SUNG
> Korean spelled as fans write it: "gachi", not "gati". Japanese read word by word, as it's
> pronounced: は as "wa", not "ha". English lines stay as they are.
>
> HAN/ROM/ENG, ONE SWITCH AWAY
> Turn on All three lines in the popup (Singable's button in the browser's toolbar): the sound,
> the original and the meaning on every line. Or one at a time, with the switcher on the lyrics
> or the O, R and T keys.
>
> IN YOUR LANGUAGE, NOT ONLY ENGLISH
> Each line translated by Google Translate into Indonesian, Spanish, Portuguese, Filipino or any
> of over 130 languages. Into 20 of them an AI writes more natural lines instead: English,
> Spanish, Portuguese, French, German, Italian, Indonesian, Vietnamese, Turkish, Russian, Arabic,
> Japanese, Korean, Chinese (simplified and traditional), Hindi, Tamil, Telugu, Malayalam and
> Kannada.
>
> KEEP SINGING ON TOP OF EVERYTHING
> The mini player keeps the song's lines in a small window on top of your other windows, with
> play, next and the song's place: work, read or game with every line beside you. Any shape, from
> a strip along the edge of the screen to a big window. Open it with the button beside the
> player's full screen button, or Alt+Shift+M.
>
> TAMIL, HINDI AND EVERY OTHER SCRIPT
> Tamil, Hindi, Telugu, Punjabi and the other Indian languages get the same three lines, and an
> Indian song shown in English letters is found in its own script and shown in that instead.
> Chinese pinyin, Thai, Russian, Arabic and more as well.
>
> AND MORE
> • Word by word: on songs timed word by word, each line fills in as it's sung, so you never
>   lose your place in a fast verse.
> • Lyrics for songs that have none, synced and credited.
> • Not this song's lyrics? One click sends a song back to the player's own, with Undo.
> • The player stays as it is: its scrolling, click-to-seek and colours.
>
> HOW TO USE IT
> Open open.spotify.com in this browser (same account, same playlists), play a song and click the
> Lyrics button. Works with Free and Premium. Not for the desktop or mobile apps.
>
> FREE AND PRIVATE
> Free and open source. No account, no analytics, nothing about you sent to the developer. To find
> lyrics and word timing, a song's details (title, artist) go to LRCLIB, YouTube Music and Unison,
> and for a song none of them has, to Singable's server, which asks NetEase Cloud Music. To translate, its lyric
> lines go to Google Translate and, for AI translations, to Singable's server, which keeps the
> translation for the next listener and no IP address. AI translations can be switched off in the
> popup. Every request is listed in the privacy policy.
>
> Questions or ideas? Join the Discord: https://discord.gg/58FpWrA7FK
>
> Formerly Spotify Karaoke: same extension, same settings, updated in place.
>
> Singable is an independent open-source project, not affiliated with or endorsed by Spotify AB.
> Spotify is a trademark of Spotify AB.

Chrome's spam policy asks that no keyword be repeated more than five times. In the name, summary
and description together, "K-pop" appears 4 times and "romanized" 4; "Spotify" appears 8 times, 3
of them in the two legal lines at the end, which is why the body says "the player" where it can.
(Counted again after the user-test revision, 2026-11-27, and after the mini player paragraph,
2026-12-21: unchanged; "lyrics" 5.)

The 20 languages the AI translates into are the translation server's `TARGETS`
(`server/wrangler.jsonc`), named in all four descriptions: when `TARGETS` changes, change them
too.

**Category:** keep the current one (Chrome: Functionality & UI; Edge: Entertainment).

## Firefox Add-ons

**Name** (set on the listing; stay at 45 characters or under; the manifest says just "Singable"):

> Singable – K-pop & J-pop Romanized Lyrics

(41 characters.)

**Summary** (at most 250 characters; 210):

> Sing along to K-pop and J-pop on Spotify's web player. Every line romanized, in its own script and translated into your language, inside Spotify's own lyrics and in time with the song. Formerly Spotify Karaoke.

**Description:** the same as Chrome's.

**Categories:** keep Language Support and Photos, Music & Videos.

## Localized listings

The name and summary come from `public/_locales` and show to visitors whose browser is in that
language. The long description is pasted per language in the Chrome dashboard (Store listing, the
language menu at the top); a language without one shows the English description. Written by Claude,
not checked by native speakers.

### Indonesian (`id`)

> Singable – Lirik Romanisasi K-pop & J-pop untuk Spotify

> Nyanyikan lagu K-pop dan J-pop di Spotify: tiap baris dalam huruf Latin, aksara aslinya, dan bahasamu, seirama dengan lagunya.

> Lirik K-pop dalam huruf Latin, langsung di Spotify.
>
> Kamu hafal reff-nya dari bunyinya, bukan dari hurufnya. Singable menampilkan tiap baris lagu
> K-pop atau J-pop dalam huruf Latin yang bisa kamu nyanyikan, dengan Hangul atau huruf Jepang di
> bawahnya, di tampilan lirik bawaan web player, seirama dengan lagunya. Satu klik
> menambahkan artinya dalam bahasa Indonesia: Han/Rom/Indo (Hangul, romanisasi, Indonesia),
> seperti video lirik, tanpa membuka tab lain.
>
> ROMANISASI SESUAI CARA DINYANYIKAN
> Bahasa Korea ditulis seperti yang biasa dipakai penggemar: "gachi", bukan "gati". Bahasa Jepang
> dibaca kata demi kata, sesuai pengucapannya: は dibaca "wa", bukan "ha".
>
> TIGA BARIS, SATU KLIK
> Klik ikon Singable di pojok kanan atas browser, lalu nyalakan "Tiga baris sekaligus":
> romanisasi, lirik asli, dan terjemahan di setiap baris. Atau satu per satu, lewat tombol mode
> (Asli/Romanisasi/Terjemahan) di atas lirik, atau tekan O (Asli), R, atau T di keyboard. Di lagu
> yang sudah disinkronkan per kata oleh penggemar, baris terisi kata demi kata saat dinyanyikan,
> jadi kamu nggak ketinggalan di bagian rap yang cepat.
>
> DALAM BAHASAMU, BUKAN HANYA INGGRIS
> Tiap baris diterjemahkan Google Terjemahan ke bahasa Indonesia atau lebih dari 130 bahasa lain.
> Untuk 20 bahasa, AI menulis terjemahan yang lebih alami: Indonesia, Inggris, Spanyol, Portugis,
> Prancis, Jerman, Italia, Vietnam, Turki, Rusia, Arab, Jepang, Korea, Mandarin (sederhana dan
> tradisional), Hindi, Tamil, Telugu, Malayalam, dan Kannada.
>
> TETAP BERNYANYI DI ATAS JENDELA LAIN
> Pemutar mini menampilkan lirik di jendela kecil yang selalu berada di atas jendela lain, dengan
> tombol putar, lagu berikutnya, dan posisi lagu: kerja, baca, atau main game sambil liriknya tetap
> terlihat. Bentuknya bebas, dari strip tipis di tepi layar sampai jendela besar. Buka lewat tombol
> di samping tombol layar penuh, atau tekan Alt+Shift+M.
>
> TAMIL, HINDI, DAN AKSARA LAIN
> Tamil, Hindi, Telugu, Punjabi, dan bahasa India lainnya juga tampil dalam tiga baris. Lagu India
> yang tertulis dalam huruf Latin dicari dalam aksara aslinya, lalu ditampilkan dalam aksara itu.
> Juga Pinyin Mandarin, Thai, Rusia, Arab, dan lainnya.
>
> GRATIS DAN MENJAGA PRIVASIMU
> Gratis dan sumber terbuka (open source). Tanpa akun, tanpa analitik, tidak ada data tentang kamu
> yang dikirim ke pengembang. Untuk mencari lirik dan sinkronisasi per kata, info lagu (judul, artis) dikirim ke LRCLIB,
> YouTube Music, dan Unison, dan untuk lagu yang tidak ada di sana, ke server Singable, yang
> menanyakannya ke NetEase Cloud Music. Untuk menerjemahkan, baris liriknya dikirim ke Google Terjemahan dan, untuk
> terjemahan AI, ke server Singable, yang menyimpan terjemahannya untuk pendengar berikutnya, tanpa
> alamat IP. Terjemahan AI bisa dimatikan. Semua permintaan tercantum di kebijakan privasi.
>
> Ada pertanyaan atau ide? Gabung di Discord: https://discord.gg/58FpWrA7FK
>
> CARA PAKAI
> Buka open.spotify.com di browser ini (akun dan playlist yang sama), putar lagu, lalu klik tombol
> Lirik. Bisa untuk akun Free dan Premium. Bukan untuk aplikasi desktop atau ponsel.
>
> Dulu bernama Spotify Karaoke. Singable adalah proyek independen, tidak berafiliasi dengan
> Spotify AB.

### Spanish (`es`, also shown for Latin American Spanish)

> Singable – Letras romanizadas de K-pop y J-pop para Spotify

> Canta K-pop y J-pop en Spotify: cada línea romanizada, en su escritura original y en tu idioma, al ritmo de la canción.

> Canta con Singable: letras de K-pop romanizadas, dentro de Spotify. Y, con un clic, su
> significado en español.
>
> Te sabes el estribillo de oído, no por cómo se escribe. Singable muestra cada línea de una
> canción de K-pop o J-pop en nuestro alfabeto, como se canta, con el coreano (hangul) o el
> japonés debajo, en la propia vista de letras del reproductor web y al ritmo de la canción. Con
> las tres líneas ves el hangul, cómo suena y qué significa, como en un video con la letra
> Han/Rom/Esp, sin abrir otra pestaña.
>
> ROMANIZADO COMO SE CANTA
> El coreano escrito como lo escriben los fans: "gachi", no "gati". El japonés leído palabra por
> palabra, como se pronuncia: は suena "wa", no "ha".
>
> LAS TRES LÍNEAS, CON UN CLIC
> Haz clic en el icono de Singable en la barra del navegador y activa "Las tres líneas":
> romanizada, original y traducida en cada línea. O una por una, con el selector sobre la letra o
> las teclas O, R y T. En las canciones que los fans han sincronizado palabra por palabra, la
> línea se va llenando mientras se canta, para que no te pierdas ni en el rap más rápido.
>
> EN TU IDIOMA, NO SOLO EN INGLÉS
> Cada línea traducida por Google Traductor al español o a cualquiera de más de 130
> idiomas. En 20 de ellos, una IA escribe traducciones más naturales: español, inglés, portugués,
> francés, alemán, italiano, indonesio, vietnamita, turco, ruso, árabe, japonés, coreano, chino
> (simplificado y tradicional), hindi, tamil, telugu, malayalam y kannada.
>
> SIGUE CANTANDO ENCIMA DE TODO
> El minirreproductor pone la letra en una ventana pequeña que queda encima de tus otras ventanas,
> con reproducir, siguiente y el avance de la canción: trabaja, lee o juega con cada línea a la
> vista. De la forma que quieras, desde una franja en el borde de la pantalla hasta una ventana
> grande. Ábrelo con el botón junto al de pantalla completa, o con Alt+Shift+M.
>
> TAMIL, HINDI Y TODAS LAS DEMÁS ESCRITURAS
> El tamil, el hindi, el telugu, el panyabí y las demás lenguas de la India también tienen sus tres
> líneas, y una canción india mostrada en alfabeto latino se busca en su propia escritura y se
> muestra en ella. También pinyin chino, tailandés, ruso, árabe y más.
>
> GRATIS Y PRIVADO
> Gratis y de código abierto. Sin cuenta, sin analíticas, nada sobre ti se envía al desarrollador.
> Para encontrar letras y su sincronización por palabras, los datos de la canción (título, artista) van a LRCLIB, YouTube Music y Unison
> y, para una canción que no tengan, al servidor de Singable, que se la pide a NetEase Cloud Music.
> Para traducir, las líneas de la letra van a Google Traductor y, con las traducciones con IA,
> al servidor de Singable, que guarda la traducción para el siguiente oyente, sin tu dirección IP.
> Las traducciones con IA se pueden desactivar. Cada envío figura en la política de privacidad.
>
> ¿Preguntas o ideas? Únete al Discord: https://discord.gg/58FpWrA7FK
>
> CÓMO USARLO
> Abre open.spotify.com en este navegador (la misma cuenta, las mismas listas), pon una canción y
> haz clic en el botón Letra. Funciona con Free y Premium. No funciona en las apps de escritorio ni
> en las móviles.
>
> Antes se llamaba Spotify Karaoke. Singable es un proyecto independiente, no afiliado a
> Spotify AB.

### Brazilian Portuguese (`pt_BR`)

> Singable – Letras romanizadas de K-pop e J-pop para o Spotify

> Cante K-pop e J-pop no Spotify: cada linha romanizada, na escrita original e no seu idioma, no ritmo da música.

> Letras de K-pop romanizadas, dentro do Spotify. E, com um clique, o significado em português.
>
> Você sabe o refrão de ouvido, não pela escrita. O Singable mostra cada linha de uma música de
> K-pop ou J-pop no nosso alfabeto, do jeito que se canta, com o coreano (hangul) ou o japonês
> embaixo, na própria tela de letra do player web e no ritmo da música. Com as três linhas, você
> vê o hangul, como soa e o que significa, como num vídeo com a letra feito por fãs (o
> "Han/Rom/PT"), sem abrir outra aba.
>
> ROMANIZADO DO JEITO QUE SE CANTA
> O coreano escrito como os fãs escrevem: "gachi", não "gati". O japonês lido palavra por palavra,
> como se pronuncia: は soa "wa", não "ha".
>
> AS TRÊS LINHAS, COM UM CLIQUE
> Clique no ícone do Singable na barra do navegador e ative "As três linhas": romanizada, original
> e traduzida em cada linha. Ou uma de cada vez, com o seletor sobre a letra ou as teclas O, R e T.
> Nas músicas que os fãs sincronizaram palavra por palavra, a linha vai se preenchendo enquanto é
> cantada, para você não se perder nem no rap mais rápido.
>
> NO SEU IDIOMA, NÃO SÓ EM INGLÊS
> Cada linha traduzida pelo Google Tradutor para o português ou para qualquer um de mais de 130
> idiomas. Para 20 deles, uma IA escreve traduções mais naturais: português, inglês, espanhol,
> francês, alemão, italiano, indonésio, vietnamita, turco, russo, árabe, japonês, coreano, chinês
> (simplificado e tradicional), hindi, tâmil, télugo, malaiala e canarim.
>
> CONTINUE CANTANDO POR CIMA DE TUDO
> O miniplayer coloca a letra numa janela pequena que fica por cima das suas outras janelas, com
> tocar, próxima e o andamento da música: trabalhe, leia ou jogue com cada linha à vista. Do
> formato que quiser, de uma faixa na borda da tela a uma janela grande. Abra com o botão ao lado
> do de tela cheia, ou com Alt+Shift+M.
>
> TÂMIL, HINDI E TODAS AS OUTRAS ESCRITAS
> Tâmil, hindi, télugo, panjabi e as outras línguas da Índia também têm as três linhas, e uma
> música indiana que aparece no alfabeto latino é encontrada na escrita original e mostrada nela.
> E também pinyin chinês, tailandês, russo, árabe e mais.
>
> GRÁTIS E PRIVADO
> Grátis e de código aberto. Sem conta, sem análise de uso, nada sobre você é enviado ao
> desenvolvedor. Para achar a letra e a sincronização por palavra, os dados da música (título, artista) vão para o LRCLIB, o
> YouTube Music e o Unison e, para uma música que eles não tenham, para o servidor do Singable,
> que a pede ao NetEase Cloud Music. Para traduzir, as linhas da letra vão para o Google Tradutor e, nas traduções com
> IA, para o servidor do Singable, que guarda a tradução para o próximo ouvinte, sem o seu
> endereço IP. As traduções com IA podem ser desligadas. Cada envio está na política de
> privacidade.
>
> Dúvidas ou ideias? Entre no Discord: https://discord.gg/58FpWrA7FK
>
> COMO USAR
> Abra open.spotify.com neste navegador (a mesma conta, as mesmas playlists), toque uma música e
> clique no botão Letra. Funciona no Free e no Premium. Não funciona nos apps de computador ou de
> celular.
>
> Antes se chamava Spotify Karaoke. O Singable é um projeto independente, sem vínculo com a
> Spotify AB.

The localized descriptions were revised after a user test (2026-11-27): no "sakelar", "pengalih",
"popup" or "privat" in Indonesian (a wall switch, an odd word, an ad window, private tutoring to a
19-year-old in Jakarta); no "letras" for both lyrics and letters, and "linha" throughout as in the
popup, in Portuguese; in each, the meaning in your language near the top, the 20 AI languages
named, and where lyric lines go.

## Images

In `../store-assets-singable/` (beside this repository): `chrome-and-edge/` (1280 × 800
screenshots, of which the Chrome Web Store takes five; `marquee-1400x560.png`,
`small-tile-440x280.png`), `chrome-and-edge/id/`, `es/` and `pt_BR/` (the localized sets, below),
`firefox/` (eight screenshots) and `github-social-preview.png`. Earlier images are in each folder's
`previous/` (the grey set of 2026-11-27 in `previous/2026-11-29/`). Upload the screenshots in this
order, replacing the old ones:

1. **"Sing every word."** How You Like That (BLACKPINK), romanized with the Hangul beneath, the
   line being sung half filled in; a card turns 바닥을 뚫고 into "badageul ttulko". What a new
   install shows. (`screenshot-1-korean-romanized.png`)
2. **"Han/Rom/Eng, one switch away."** Tempo (EXO) with all three lines.
   (`screenshot-2-kpop-three-lines.png`)
3. **"In your language."** SIGNAL (TWICE) translated into Indonesian, the Hangul beneath.
   (`screenshot-3-your-language.png`)
4. **"J-pop and anime, as they're sung."** アイドル (YOASOBI) romanized.
   (`screenshot-4-jpop.png`)
5. **"Tamil, Hindi and every script."** Senjudare (Sai Abhyankkar) with all three lines.
   (`screenshot-5-every-script.png`)
6. **"Your songs in their own script."** Tum Hi Ho (Arijit Singh) restored to Devanagari
   (Firefox only; `screenshot-6-original-script.png`).
7. **"Lyrics Spotify doesn't have."** New Kids (Bear Ghost), found and synced (Firefox only;
   `screenshot-7-found-lyrics.png`).

**The mini player** (4.2.0): **"Keep singing, on top of everything."** The real window in two
shapes, wide and a thin strip, over a page standing for whatever else is open, How You Like That
romanized with the Hangul beneath (`screenshot-mini-player.png`, in every folder). Where it goes:

- **Chrome** takes five, so it replaces screenshot 5 (Tamil, Hindi and every script), the one
  furthest from the K-pop fans the listing speaks to: upload 1, 2, 3, 4 and the mini player, in
  the global set and in each localized set.
- **Edge** takes six: 1 to 5, then the mini player in place of screenshot 6 (Hindi in its own
  script), in each of its four languages.
- **Firefox**: 1 to 4, the mini player, then 5, 6 and 7.

Same song and colours as screenshot 1: of the K-pop songs tried (Supernova, Super Shy, LOVE DIVE,
TT, LEMONADE), only How You Like That has word times, and the line half filled is the point. The
album cover is shown, as the window really shows it (a blank square looked like a loading fault).

Each is a real capture of Singable on Spotify, staged in that song's own colours (the ones
Spotify gives its lyrics view): the capture in a browser window turned towards the reader, the
promise and three things a fan gets on the left, and a card turning the lit line's original into
what Singable shows. The songs are chosen for colours that differ from one image to the next
(magenta, red, navy, purple, amber, teal, orange).

**Localized screenshots** (Chrome Web Store only; Firefox's add-ons site has one set). In the
dashboard's Store listing, pick the language at the top (Indonesian, Spanish, Portuguese
(Brazil)), then drop that folder's five files, in the same order, into **Localized screenshots**.
Visitors in that language see them before the global ones, so each set is a full five with the
hook first. Each has the words in its language, and its translation lines in that language
(screenshots 2, 3 and 5). Words written by Claude, not checked by native speakers.

How they're made: `node tools/brand/capture.mjs` takes each capture in the live harness (a song
in a given view, paused partway through a line, the lyrics view only: never the player bar or the
page's top bar, which show the account's picture and the cover) into `.live/brand/`, with the
song's colours and the lit line's texts beside it. `node tools/brand/capture-mini.mjs "<song>" <seconds>` takes the mini
player's (the window's own page at two shapes, never a region of the screen; it puts back the song
playing, its place, the settings and the window's size afterwards). `node tools/brand/render.mjs`
places them on `tools/brand/hero.html` (and `mini.html`) with headless Chrome, in four languages, and renders the banner, the
marquee and social preview (`banner.html`, made-up lines, never a song's), the tile
(`tile.html`) and the README's pictures (`showcase.html`; `render.mjs readme` for those alone).
The README's GIFs come from `tools/brand/gif.mjs` (a recording of the harness, cropped to the
lyrics view, made with ffmpeg).

## Claims to keep out

- "The only": MusicMax (69 users) romanizes Korean inside Spotify too. The claim is the
  sub-category, not exclusivity.
- "Beats Google" or numbers from the AI tests: they were judged by Claude, not native speakers.
- "Spotify can't translate": Spotify translates on its mobile apps.
- "Karaoke", except in "formerly Spotify Karaoke".
- "Official", "for Spotify users by Spotify", Spotify's green or logo as ours.
