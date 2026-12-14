// Per-language rules for scripts/translate-locale.mjs.
//
// Sources (researched 2026-12-14):
// - WCA Regulations translations, github.com/thewca/wca-regulations-translations
//   (<language>/wca-regulations.md). No translation exists for ms, hi, fil, cs, ro.
// - Community usage: Google autocomplete for cube searches in each country
//   (suggestqueries.google.com, hl/gl per language) and the words the local cubing
//   scene uses. Where the community keeps the English word, so do we.
// - `seo` lists the phrases people in that country actually type, from the same
//   autocomplete run. They go into seo.*_title, _description and _keywords.

export const GLOSSARIES = {
	de: {
		name: 'German',
		register: 'Address the user with informal "du" (lowercase). Short, plain app language.',
		terms: `Rubik's Cube -> Zauberwürfel (also "Cube" in cubing context); speedcubing -> Speedcubing; cuber -> Cuber
scramble -> Scramble (WCA de keeps it); solve -> Solve; attempt -> Versuch; inspection -> Inspektion
average -> Average (Ao5/Ao12 stay as-is); mean -> Mean; single -> Single; session -> Session; PB -> PB
algorithm -> Algorithmus (pl. Algorithmen); trainer -> Trainer; timer -> Timer; smart cube -> Smart Cube
competition -> Wettbewerb; round -> Runde; penalty -> Strafe; judge -> Judge; competitor -> Teilnehmer`,
		seo: 'Zauberwürfel Timer, Zauberwürfel Stoppuhr, Speedcube Timer, Zauberwürfel Algorithmen',
	},
	fr: {
		name: 'French',
		register: 'Address the user with informal "tu". Short, plain app language.',
		terms: `Rubik's Cube -> Rubik's Cube / cube; speedcubing -> speedcubing; cuber -> cubeur
scramble -> mélange; solve -> résolution; attempt -> essai; inspection -> inspection
average -> moyenne (Ao5/Ao12 stay as-is); mean -> moyenne; single -> single; session -> session; PB -> PB (record personnel)
algorithm -> algorithme; trainer -> entraîneur (feature name "Trainer" may stay); timer -> chrono / chronomètre; smart cube -> smart cube
competition -> compétition; round -> tour; penalty -> pénalité; judge -> juge; competitor -> compétiteur`,
		seo: "chronomètre Rubik's Cube, chrono Rubik's Cube, timer Rubik's Cube, algorithme Rubik's Cube",
	},
	it: {
		name: 'Italian',
		register: 'Address the user with informal "tu". Short, plain app language.',
		terms: `Rubik's Cube -> cubo di Rubik; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble (WCA it keeps it); solve -> risoluzione; attempt -> tentativo; inspection -> ispezione
average -> media (Ao5/Ao12 stay as-is); mean -> media; single -> singolo; session -> sessione; PB -> PB
algorithm -> algoritmo; trainer -> trainer; timer -> timer; smart cube -> smart cube
competition -> gara / competizione; round -> round; penalty -> penalità; judge -> giudice; competitor -> partecipante`,
		seo: 'cronometro cubo di Rubik, timer cubo di Rubik, algoritmi cubo di Rubik',
	},
	pt: {
		name: 'Brazilian Portuguese (pt-BR)',
		register: 'Brazilian Portuguese, address the user as "você", friendly and short. Never European Portuguese forms.',
		terms: `Rubik's Cube -> cubo mágico; speedcubing -> speedcubing; cuber -> cuber
scramble -> embaralhamento (WCA pt-BR; "scramble" is also understood); solve -> resolução; attempt -> tentativa; inspection -> inspeção
average -> média (Ao5/Ao12 stay as-is); mean -> média; single -> single; session -> sessão; PB -> PB (recorde pessoal)
algorithm -> algoritmo; trainer -> treinador (feature name "Trainer" may stay); timer -> timer / cronômetro; smart cube -> cubo inteligente
competition -> competição; round -> rodada; penalty -> penalidade; judge -> juiz; competitor -> competidor`,
		seo: 'cronômetro cubo mágico, timer cubo mágico, algoritmos cubo mágico',
	},
	pl: {
		name: 'Polish',
		register: 'Address the user informally ("ty", 2nd person singular verbs). Short, plain app language.',
		terms: `Rubik's Cube -> kostka Rubika; speedcubing -> speedcubing; cuber -> kostkarz / cuber
scramble -> scramble (community word; WCA pl: sekwencja mieszająca); solve -> ułożenie; attempt -> próba; inspection -> inspekcja
average -> średnia (Ao5/Ao12 stay as-is); mean -> średnia; single -> single; session -> sesja; PB -> PB (rekord życiowy)
algorithm -> algorytm; trainer -> trener (feature name "Trainer" may stay); timer -> timer; smart cube -> smart cube
competition -> zawody; round -> runda; penalty -> kara; judge -> sędzia; competitor -> zawodnik`,
		seo: 'timer do kostki Rubika, stoper kostka Rubika, algorytmy kostka Rubika',
	},
	nl: {
		name: 'Dutch',
		register: 'Address the user informally with "je/jij". Short, plain app language.',
		terms: `Rubik's Cube -> Rubik's kubus / kubus; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble; solve -> solve / oplossing; attempt -> poging; inspection -> inspectie
average -> gemiddelde (Ao5/Ao12 stay as-is); mean -> gemiddelde; single -> single; session -> sessie; PB -> PB
algorithm -> algoritme; trainer -> trainer; timer -> timer; smart cube -> smart cube
competition -> wedstrijd; round -> ronde; penalty -> straf; judge -> judge; competitor -> deelnemer`,
		seo: "Rubik's kubus timer, speedcube timer, cube timer, algoritmes Rubik's kubus",
	},
	uk: {
		name: 'Ukrainian',
		register: 'Address the user informally with "ти". Short, plain app language. Ukrainian only, never Russian words or spelling.',
		terms: `Rubik's Cube -> кубик Рубіка; speedcubing -> спідкубінг; cuber -> кубер
scramble -> скрамбл (WCA uk); solve -> збірка; attempt -> спроба; inspection -> інспекція
average -> середнє (Ao5/Ao12 stay as-is); mean -> середнє; single -> сингл; session -> сесія; PB -> PB (особистий рекорд)
algorithm -> алгоритм; trainer -> тренажер; timer -> таймер; smart cube -> смарт-куб
competition -> змагання; round -> раунд; penalty -> штраф; judge -> суддя; competitor -> учасник`,
		seo: 'таймер для кубика Рубіка, таймер кубик Рубіка онлайн, алгоритми кубика Рубіка',
	},
	vi: {
		name: 'Vietnamese',
		register: 'Address the user as "bạn". Friendly, short app language.',
		terms: `Rubik's Cube -> Rubik / khối Rubik; speedcubing -> speedcubing / giải Rubik tốc độ; cuber -> cuber
scramble -> scramble (community; WCA vi: công thức tráo); solve -> lượt giải / giải; attempt -> lượt; inspection -> thời gian quan sát
average -> trung bình (Ao5/Ao12 stay as-is); mean -> trung bình; single -> single; session -> phiên; PB -> PB (kỷ lục cá nhân)
algorithm -> công thức (community word; never "thuật toán"); trainer -> trình luyện tập; timer -> timer / đồng hồ bấm giờ; smart cube -> Rubik thông minh (smart cube)
competition -> giải đấu; round -> vòng; penalty -> phạt; judge -> trọng tài; competitor -> thí sinh`,
		seo: 'timer rubik, bấm giờ rubik, đồng hồ rubik, công thức rubik',
	},
	id: {
		name: 'Indonesian',
		register: 'Address the user as "kamu". Friendly, short app language.',
		terms: `Rubik's Cube -> rubik / kubus Rubik; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble / acakan; solve -> solve / penyelesaian; attempt -> percobaan; inspection -> inspeksi
average -> rata-rata (Ao5/Ao12 stay as-is); mean -> rata-rata; single -> single; session -> sesi; PB -> PB (rekor pribadi)
algorithm -> rumus (community word; "algoritma" only in technical text); trainer -> trainer; timer -> timer; smart cube -> smart cube
competition -> kompetisi; round -> babak; penalty -> penalti; judge -> juri; competitor -> peserta`,
		seo: 'timer rubik, stopwatch rubik, rubik timer online, rumus rubik',
	},
	ms: {
		name: 'Malay (Malaysia)',
		register: 'Malaysian Malay (not Indonesian), address the user as "anda" in a relaxed everyday tone. Short app language.',
		terms: `Rubik's Cube -> kiub Rubik / rubik; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble; solve -> solve / penyelesaian; attempt -> cubaan; inspection -> pemeriksaan (inspection)
average -> purata (Ao5/Ao12 stay as-is); mean -> purata; single -> single; session -> sesi; PB -> PB (rekod peribadi)
algorithm -> formula (community word; "algoritma" only in technical text); trainer -> trainer; timer -> timer / pemasa; smart cube -> smart cube
competition -> pertandingan; round -> pusingan; penalty -> penalti; judge -> hakim; competitor -> peserta`,
		seo: 'timer rubik, rubik timer online, formula rubik',
	},
	th: {
		name: 'Thai',
		register: 'Friendly, short Thai app language. Avoid pronouns where Thai allows; no ครับ/ค่ะ particles on buttons or labels.',
		terms: `Rubik's Cube -> รูบิค; speedcubing -> สปีดคิวบ์; cuber -> นักรูบิค
scramble -> สแครมเบิล (WCA th: โจทย์, use that when the meaning is "the puzzle to solve"); solve -> การแก้ / แก้; attempt -> ครั้ง; inspection -> เวลาสำรวจ (การสำรวจลูก)
average -> ค่าเฉลี่ย (Ao5/Ao12 stay as-is); mean -> ค่าเฉลี่ย; single -> single (เวลาเดี่ยว); session -> เซสชัน; PB -> PB (สถิติส่วนตัว)
algorithm -> สูตร (community word); trainer -> ตัวฝึก; timer -> ตัวจับเวลา; smart cube -> สมาร์ทคิวบ์
competition -> การแข่งขัน; round -> รอบ; penalty -> บทลงโทษ; judge -> กรรมการ; competitor -> ผู้เข้าแข่งขัน`,
		seo: 'จับเวลารูบิค, จับเวลารูบิคออนไลน์, สูตรรูบิค',
	},
	ja: {
		name: 'Japanese',
		register: 'Natural polite です/ます app style, never あなた. Buttons and labels as short nouns or plain verbs. Use katakana loanwords the community uses.',
		terms: `Rubik's Cube -> ルービックキューブ; speedcubing -> スピードキューブ; cuber -> キューバー
scramble -> スクランブル; solve -> ソルブ; attempt -> 試技; inspection -> インスペクション
average -> 平均 (Ao5/Ao12 stay as-is); mean -> 平均; single -> シングル; session -> セッション; PB -> PB (自己ベスト)
algorithm -> 手順 (community word); trainer -> トレーナー; timer -> タイマー; smart cube -> スマートキューブ
competition -> 大会; round -> ラウンド; penalty -> ペナルティ; judge -> ジャッジ; competitor -> 競技者`,
		seo: 'ルービックキューブ タイマー, キューブタイマー, スピードキューブ タイマー, ルービックキューブ 手順',
	},
	ko: {
		name: 'Korean',
		register: 'Friendly polite 해요체, never 당신. Buttons and labels short.',
		terms: `Rubik's Cube -> 큐브 / 루빅스 큐브; speedcubing -> 스피드큐브; cuber -> 큐버
scramble -> 스크램블; solve -> 솔빙 / 풀이; attempt -> 시도; inspection -> 인스펙션 (WCA ko: 미리보기)
average -> 평균 (Ao5/Ao12 stay as-is); mean -> 평균; single -> 싱글; session -> 세션; PB -> PB (개인 기록)
algorithm -> 공식 (community word); trainer -> 트레이너; timer -> 타이머; smart cube -> 스마트 큐브
competition -> 대회; round -> 라운드; penalty -> 페널티; judge -> 심판; competitor -> 선수`,
		seo: '큐브 타이머, 루빅스 큐브 타이머, 큐브 공식',
	},
	hi: {
		name: 'Hindi',
		register: 'Everyday spoken Hindi in Devanagari, friendly "आप". Keep English tech and cubing words in Devanagari transliteration the way Indian cubers say them; avoid heavy Sanskritised words.',
		terms: `Rubik's Cube -> रूबिक क्यूब; speedcubing -> स्पीडक्यूबिंग; cuber -> क्यूबर
scramble -> स्क्रैम्बल; solve -> सॉल्व; attempt -> अटेम्प्ट / प्रयास; inspection -> इंस्पेक्शन
average -> एवरेज (Ao5/Ao12 stay as-is); mean -> मीन; single -> सिंगल; session -> सेशन; PB -> PB
algorithm -> एल्गोरिदम (people also say फार्मूला); trainer -> ट्रेनर; timer -> टाइमर; smart cube -> स्मार्ट क्यूब
competition -> प्रतियोगिता / कॉम्पिटिशन; round -> राउंड; penalty -> पेनल्टी; judge -> जज; competitor -> प्रतियोगी`,
		seo: "रूबिक क्यूब टाइमर, rubik's cube timer, cube timer online, रूबिक क्यूब फार्मूला",
	},
	fil: {
		name: 'Filipino',
		register: 'Natural Filipino as used in Philippine apps: Taglish is fine, address the user with "mo/ka" informally. Keep English cubing and tech words in English. Keep it short; Filipino tends to run long.',
		terms: `Rubik's Cube -> Rubik's cube; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble; solve -> solve; attempt -> attempt; inspection -> inspection
average -> average (Ao5/Ao12 stay as-is); mean -> mean; single -> single; session -> session; PB -> PB
algorithm -> algorithm; trainer -> trainer; timer -> timer; smart cube -> smart cube
competition -> competition; round -> round; penalty -> penalty; judge -> judge; competitor -> competitor`,
		seo: "rubik timer, cube timer, rubik's cube timer online, speed cube timer",
	},
	cs: {
		name: 'Czech',
		register: 'Address the user informally ("ty", 2nd person singular). Short, plain app language.',
		terms: `Rubik's Cube -> Rubikova kostka; speedcubing -> speedcubing; cuber -> kostkař / cuber
scramble -> scramble (community); solve -> složení; attempt -> pokus; inspection -> inspekce
average -> průměr (Ao5/Ao12 stay as-is); mean -> průměr; single -> single; session -> session; PB -> PB (osobní rekord)
algorithm -> algoritmus; trainer -> trenažér (feature name "Trainer" may stay); timer -> časovač / timer; smart cube -> smart kostka
competition -> soutěž; round -> kolo; penalty -> penalizace; judge -> rozhodčí; competitor -> soutěžící`,
		seo: 'časovač Rubikova kostka, stopky Rubikova kostka, Rubikova kostka algoritmy',
	},
	ro: {
		name: 'Romanian',
		register: 'Address the user informally with "tu". Short, plain app language, with correct diacritics (ș, ț).',
		terms: `Rubik's Cube -> cubul Rubik; speedcubing -> speedcubing; cuber -> cuber
scramble -> scramble / amestecare; solve -> rezolvare; attempt -> încercare; inspection -> inspecție
average -> medie (Ao5/Ao12 stay as-is); mean -> medie; single -> single; session -> sesiune; PB -> PB (record personal)
algorithm -> algoritm; trainer -> trainer; timer -> cronometru / timer; smart cube -> smart cube
competition -> competiție; round -> rundă; penalty -> penalizare; judge -> arbitru; competitor -> concurent`,
		seo: 'cronometru cub Rubik, timer cub Rubik, algoritmi cub Rubik',
	},
	hu: {
		name: 'Hungarian',
		register: 'Address the user informally ("te", tegeződés). Short, plain app language; Hungarian runs long, prefer the shortest natural wording.',
		terms: `Rubik's Cube -> Rubik-kocka; speedcubing -> speedcubing; cuber -> kockás / cuber
scramble -> keverés; solve -> kirakás; attempt -> próbálkozás; inspection -> megtekintés
average -> átlag (Ao5/Ao12 stay as-is); mean -> átlag; single -> single; session -> munkamenet; PB -> PB (egyéni csúcs)
algorithm -> algoritmus; trainer -> gyakorló (feature name "Trainer" may stay); timer -> időmérő / timer; smart cube -> okoskocka
competition -> verseny; round -> forduló; penalty -> büntetés; judge -> bíró; competitor -> versenyző`,
		seo: 'Rubik-kocka időmérő, Rubik kocka timer, Rubik-kocka algoritmusok',
	},
};
