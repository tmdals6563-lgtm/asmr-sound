/* 이 파일은 빌드 스크립트가 생성합니다 — 소리 목록과 출처 */
const CATEGORIES = [
  { id: "keyboard", name: "⌨️ 키보드·타이핑" },
  { id: "object", name: "🛍️ 사물·질감" },
  { id: "nature", name: "🔥 자연·불" },
  { id: "space", name: "☕ 공간·생활" },
  { id: "tingle", name: "💧 팅글·바스락" },
];

const SOUNDS = [
  {
    id: "mech-keyboard", name: "기계식 키보드", cat: "keyboard", emoji: "⌨️",
    desc: "또각또각, 묵직한 스프링 타건음", file: "sounds/mech-keyboard.mp3", dur: 12.01,
    license: "CC0", author: "Raymangold22", page: "https://commons.wikimedia.org/wiki/File:Typing_-_Model_M_1986.ogg",
  },
  {
    id: "laptop-typing", name: "노트북 타이핑", cat: "keyboard", emoji: "⌨️",
    desc: "납작한 키캡의 가벼운 소리", file: "sounds/laptop-typing.mp3", dur: 40.0,
    license: "Public domain", author: "russiandoll", page: "https://commons.wikimedia.org/wiki/File:Laptop_keyboard.ogg",
  },
  {
    id: "soft-typing", name: "사무실 키보드", cat: "keyboard", emoji: "⌨️",
    desc: "일상적인 사무용 키보드 타이핑", file: "sounds/soft-typing.mp3", dur: 22.0,
    license: "Public domain", author: "No machine-readable author provided. Yuyudevil assumed (based on copyright claims).", page: "https://commons.wikimedia.org/wiki/File:Keyboard_noise.ogg",
  },
  {
    id: "mouse-click", name: "마우스 클릭", cat: "keyboard", emoji: "⌨️",
    desc: "딸깍, 한 번씩 눌리는 클릭음", file: "sounds/mouse-click.mp3", dur: 6.0,
    license: "CC0", author: "Darklanlan", page: "https://commons.wikimedia.org/wiki/File:Computer_mouse_single_click.ogg",
  },
  {
    id: "switch-silent-red", name: "저소음 적축", cat: "keyboard", emoji: "⌨️",
    desc: "도각도각, 묵직하고 차분한 리니어 타건", file: "sounds/switch-silent-red.mp3", dur: 21.03,
    license: "Public domain", author: "russiandoll", page: "https://commons.wikimedia.org/wiki/File:Computer_keyboard.ogg",
  },
  {
    id: "switch-silent-brown", name: "저소음 갈축", cat: "keyboard", emoji: "⌨️",
    desc: "사각사각, 걸림감이 살짝 살아 있는 조용한 타건", file: "sounds/switch-silent-brown.mp3", dur: 10.45,
    license: "CC0", author: "Raymangold22", page: "https://commons.wikimedia.org/wiki/File:Typing_-_Model_M13_1999.ogg",
  },
  {
    id: "switch-milky", name: "밀키축 (Thocky)", cat: "keyboard", emoji: "⌨️",
    desc: "포근하고 깊은 저음의 도각거림", file: "sounds/switch-milky.mp3", dur: 18.55,
    license: "Public domain", author: "Cpuwhiz13", page: "https://commons.wikimedia.org/wiki/File:Modelm.ogg",
  },
  {
    id: "switch-coral", name: "코랄축", cat: "keyboard", emoji: "⌨️",
    desc: "또렷하고 경쾌하게 울리는 타건", file: "sounds/switch-coral.mp3", dur: 21.03,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Typing_fast.ogg",
  },
  {
    id: "switch-blue", name: "청축 (Clicky)", cat: "keyboard", emoji: "⌨️",
    desc: "찰칵찰칵, 시원한 클릭음", file: "sounds/switch-blue.mp3", dur: 10.95,
    license: "CC0", author: "Raymangold22", page: "https://commons.wikimedia.org/wiki/File:Typing_-_Model_F_122_1984.ogg",
  },
  {
    id: "switch-fast-coding", name: "빠른 코딩 타건", cat: "keyboard", emoji: "⌨️",
    desc: "스페이스바와 엔터가 섞인 리드미컬한 연속 타이핑", file: "sounds/switch-fast-coding.mp3", dur: 21.03,
    license: "Public domain", author: "Cpuwhiz13", page: "https://commons.wikimedia.org/wiki/File:Modelm.ogg",
  },
  {
    id: "plastic-crinkle", name: "비닐 부스럭", cat: "object", emoji: "🛍️",
    desc: "포장지를 구기는 바스락거림", file: "sounds/plastic-crinkle.mp3", dur: 22.0,
    license: "Public domain", author: "stilgar", page: "https://commons.wikimedia.org/wiki/File:Food_wrapper_crumpling.ogg",
  },
  {
    id: "page-turn", name: "책장 넘기기", cat: "object", emoji: "🛍️",
    desc: "오래된 책의 종이 넘어가는 소리", file: "sounds/page-turn.mp3", dur: 45.0,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Book_paper_pages_assorted.ogg",
  },
  {
    id: "pencil-scratch", name: "연필 사각거림", cat: "object", emoji: "🛍️",
    desc: "종이 위에 연필이 미끄러지는 소리", file: "sounds/pencil-scratch.mp3", dur: 45.0,
    license: "Public domain", author: "gypsygirl", page: "https://commons.wikimedia.org/wiki/File:Pencil_scratchings.ogg",
  },
  {
    id: "coin-jingle", name: "동전 쨍그랑", cat: "object", emoji: "🛍️",
    desc: "주머니 속 동전이 부딪히는 소리", file: "sounds/coin-jingle.mp3", dur: 35.0,
    license: "Public domain", author: "cori", page: "https://commons.wikimedia.org/wiki/File:Bag_of_coins.ogg",
  },
  {
    id: "scissors-snip", name: "가위질 사각사각", cat: "object", emoji: "🛍️",
    desc: "가위날이 종이를 사각사각 잘라내는 소리", file: "sounds/scissors-snip.mp3", dur: 11.05,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/scissors-s0008.html",
  },
  {
    id: "wood-carve", name: "나무 깎기 사각거림", cat: "object", emoji: "🛍️",
    desc: "칼로 나무를 얇게 깎아내는 결결한 사각거림", file: "sounds/wood-carve.mp3", dur: 16.04,
    license: "CC0 1.0", author: "craigsmith", page: "https://freesound.org/people/craigsmith/sounds/481889/",
  },
  {
    id: "match-candle", name: "성냥·양초 타닥거림", cat: "object", emoji: "🛍️",
    desc: "성냥이 켜지고, 촛불 심지가 타닥타닥 타는 소리", file: "sounds/match-candle.mp3", dur: 30.04,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/sparkling-candle-1-s1278.html",
  },
  {
    id: "chalk-pen", name: "분필·만년필 필기", cat: "object", emoji: "🛍️",
    desc: "칠판 위 분필과 종이 위 만년필이 오가는 필기 소리", file: "sounds/chalk-pen.mp3", dur: 22.05,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/chalk-on-blackboard-s0541.html",
  },
  {
    id: "eraser-rub", name: "지우개 쓱쓱", cat: "object", emoji: "🛍️",
    desc: "종이 위를 오가는 지우개 사각거림", file: "sounds/eraser-rub.mp3", dur: 4.96,
    license: "CC0", author: "esperri", page: "https://freesound.org/people/esperri/sounds/119143/",
  },
  {
    id: "typewriter", name: "타자기", cat: "object", emoji: "🛍️",
    desc: "찰칵찰칵, 종이를 밀어 올리는 타자기", file: "sounds/typewriter.mp3", dur: 22.86,
    license: "CC0", author: "cabled_mess", page: "https://freesound.org/people/cabled_mess/sounds/360603/",
  },
  {
    id: "rubber-stamp", name: "도장 꾹", cat: "object", emoji: "🛍️",
    desc: "쿵, 종이에 도장을 꾹 찍는 소리", file: "sounds/rubber-stamp.mp3", dur: 20.04,
    license: "CC0", author: "I.fekry", page: "https://freesound.org/people/I.fekry/sounds/470710/",
  },
  {
    id: "pen-click", name: "볼펜 클릭", cat: "object", emoji: "🛍️",
    desc: "딸깍딸깍, 볼펜 끝을 눌러대는 소리", file: "sounds/pen-click.mp3", dur: 24.03,
    license: "CC0", author: "buzzatsea", page: "https://freesound.org/people/buzzatsea/sounds/468036/",
  },
  {
    id: "campfire", name: "장작 타는 불", cat: "nature", emoji: "🔥",
    desc: "타닥타닥, 불꽃이 튀는 소리", file: "sounds/campfire.mp3", dur: 45.0,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Bones_breaking_wood_fire_ice_crackling.ogg",
  },
  {
    id: "rain-window", name: "창가에 내리는 비", cat: "nature", emoji: "🔥",
    desc: "유리에 부딪히는 잔잔한 빗소리", file: "sounds/rain-window.mp3", dur: 45.0,
    license: "Public domain", author: "cori", page: "https://commons.wikimedia.org/wiki/File:Rain_against_the_window.ogg",
  },
  {
    id: "rain-thunder", name: "비와 천둥", cat: "nature", emoji: "🔥",
    desc: "멀리서 울리는 낮은 천둥", file: "sounds/rain-thunder.mp3", dur: 18.9,
    license: "Public domain", author: "User:Caesar", page: "https://commons.wikimedia.org/wiki/File:Rain_and_thunder.ogg",
  },
  {
    id: "ocean-waves", name: "파도", cat: "nature", emoji: "🔥",
    desc: "밀려왔다 빠져나가는 느린 파도", file: "sounds/ocean-waves.mp3", dur: 45.0,
    license: "CC0", author: "Jarrod stanley", page: "https://commons.wikimedia.org/wiki/File:Ocean_Waves_on_a_Tropical_Beach.ogg",
  },
  {
    id: "night-wind", name: "밤바람", cat: "nature", emoji: "🔥",
    desc: "낮게 부는 바람 소리", file: "sounds/night-wind.mp3", dur: 45.0,
    license: "CC0", author: "Tvabutzku1234", page: "https://commons.wikimedia.org/wiki/File:Howling_wind.ogg",
  },
  {
    id: "crickets", name: "귀뚜라미와 개구리", cat: "nature", emoji: "🔥",
    desc: "여름밤 풀숲의 반복되는 울음", file: "sounds/crickets.mp3", dur: 23.0,
    license: "CC0 1.0", author: "cl0udn0te", page: "https://archive.org/details/frogs-toads-spring-peepers-crickets-sound-effects",
  },
  {
    id: "rain-umbrella", name: "우산 위 빗소리", cat: "nature", emoji: "🔥",
    desc: "우산 천을 두드리는 촘촘한 빗방울", file: "sounds/rain-umbrella.mp3", dur: 28.03,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/rain-under-an-umbrella-s2679.html",
  },
  {
    id: "snow-steps", name: "뽀드득 눈 밟기", cat: "nature", emoji: "🔥",
    desc: "눈을 밟을 때마다 뽀드득, 뽀드득", file: "sounds/snow-steps.mp3", dur: 26.04,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/steps-in-the-snow-3-s3363.html",
  },
  {
    id: "forest-stream", name: "숲속 시냇물", cat: "nature", emoji: "🔥",
    desc: "작은 시냇물이 돌 사이로 흐르는 숲속 소리", file: "sounds/forest-stream.mp3", dur: 30.04,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/forest-and-stream-1-s2713.html",
  },
  {
    id: "rain-window-drops", name: "창문 빗방울", cat: "nature", emoji: "🔥",
    desc: "유리창을 톡톡 두드리는 잔 빗방울", file: "sounds/rain-window-drops.mp3", dur: 44.04,
    license: "CC0", author: "bassimat", page: "https://freesound.org/people/bassimat/sounds/833924/",
  },
  {
    id: "rain-downpour", name: "소나기", cat: "nature", emoji: "🔥",
    desc: "지붕에서 쏟아져 내리는 장대비", file: "sounds/rain-downpour.mp3", dur: 37.8,
    license: "CC0", author: "barkenov", page: "https://freesound.org/people/barkenov/sounds/640651/",
  },
  {
    id: "rain-roof", name: "지붕 위 빗소리", cat: "nature", emoji: "🔥",
    desc: "슬레이트 지붕을 두드리는 빗줄기", file: "sounds/rain-roof.mp3", dur: 44.04,
    license: "CC0", author: "timothyd4y", page: "https://freesound.org/people/timothyd4y/sounds/527499/",
  },
  {
    id: "leaves-wind", name: "나뭇잎 바람", cat: "nature", emoji: "🔥",
    desc: "바람에 서걱서걱 흔들리는 마른 잎", file: "sounds/leaves-wind.mp3", dur: 13.98,
    license: "CC0", author: "SpinOpel", page: "https://freesound.org/people/SpinOpel/sounds/771130/",
  },
  {
    id: "cafe-murmur", name: "카페 소란", cat: "space", emoji: "☕",
    desc: "낮은 대화와 잔잔한 웅성거림", file: "sounds/cafe-murmur.mp3", dur: 45.0,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Restaurant_ambience.ogg",
  },
  {
    id: "fan-hum", name: "선풍기 바람", cat: "space", emoji: "☕",
    desc: "하루 종일 돌아가는 팬의 고른 소리", file: "sounds/fan-hum.mp3", dur: 45.0,
    license: "Public Domain Mark 1.0", author: "Frequenzverschiebung", page: "https://archive.org/details/aporee_19027_22069",
  },
  {
    id: "clock-tick", name: "시계 초침", cat: "space", emoji: "☕",
    desc: "똑딱, 조용한 방의 초침", file: "sounds/clock-tick.mp3", dur: 18.36,
    license: "CC0", author: "Saaabaaato", page: "https://commons.wikimedia.org/wiki/File:Clock_(tic_tac).ogg",
  },
  {
    id: "washing-machine", name: "세탁기", cat: "space", emoji: "☕",
    desc: "마지막 탈수, 낮게 도는 모터음", file: "sounds/washing-machine.mp3", dur: 40.0,
    license: "Public domain", author: "ezwa", page: "https://commons.wikimedia.org/wiki/File:Washing_machine_last_spin.ogg",
  },
  {
    id: "train-ride", name: "기차 안", cat: "space", emoji: "☕",
    desc: "철로 위를 달리는 규칙적인 진동", file: "sounds/train-ride.mp3", dur: 45.0,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Complete_train_ride_4_minutes.ogg",
  },
  {
    id: "library-quiet", name: "도서관 공간음", cat: "space", emoji: "☕",
    desc: "펜 소리와 책장 넘기는 소리뿐인 조용한 열람실", file: "sounds/library-quiet.mp3", dur: 27.04,
    license: "CC0 1.0", author: "xkeril", page: "https://freesound.org/people/xkeril/sounds/620683/",
  },
  {
    id: "cat-purr", name: "고양이 골골송", cat: "space", emoji: "☕",
    desc: "무릎 위에서 울리는 낮은 골골골", file: "sounds/cat-purr.mp3", dur: 9.04,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/cat-purr-s0436.html",
  },
  {
    id: "cooking-sizzle", name: "요리 지글지글", cat: "space", emoji: "☕",
    desc: "달군 팬 위에서 지글지글 튀는 기름 소리", file: "sounds/cooking-sizzle.mp3", dur: 16.04,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/frying-in-the-pan-1-s0143.html",
  },
  {
    id: "brown-noise", name: "브라운 노이즈", cat: "space", emoji: "🤎",
    desc: "깊고 묵직한 저음의 노이즈 — 소음 차단과 수면에", file: "sounds/brown-noise.mp3", dur: 30.04,
    license: "CC0 (자체 생성)", author: "노이즈 합성 (이 사이트)", page: "",
    generated: true,
  },
  {
    id: "pink-noise", name: "핑크 노이즈", cat: "space", emoji: "🩷",
    desc: "자연음에 가까운 부드러운 노이즈 — 집중과 휴식에", file: "sounds/pink-noise.mp3", dur: 30.04,
    license: "CC0 (자체 생성)", author: "노이즈 합성 (이 사이트)", page: "",
    generated: true,
  },
  {
    id: "white-noise", name: "화이트 노이즈", cat: "space", emoji: "🤍",
    desc: "모든 대역이 고른 노이즈 — 주변 소리를 가려줘요", file: "sounds/white-noise.mp3", dur: 30.04,
    license: "CC0 (자체 생성)", author: "노이즈 합성 (이 사이트)", page: "",
    generated: true,
  },
  {
    id: "ice-cubes", name: "얼음 달그락", cat: "space", emoji: "☕",
    desc: "유리잔 안에서 부딪히는 얼음 조각", file: "sounds/ice-cubes.mp3", dur: 40.05,
    license: "CC0", author: "krakenkraft", page: "https://freesound.org/people/krakenkraft/sounds/784031/",
  },
  {
    id: "espresso-steam", name: "에스프레소 스팀", cat: "space", emoji: "☕",
    desc: "쉬이익, 우유를 데우는 스팀 노즐", file: "sounds/espresso-steam.mp3", dur: 23.8,
    license: "CC0", author: "vanoosbree", page: "https://freesound.org/people/vanoosbree/sounds/267626/",
  },
  {
    id: "water-pour", name: "물 따르는 소리", cat: "space", emoji: "☕",
    desc: "유리잔으로 조르르 따라지는 물", file: "sounds/water-pour.mp3", dur: 6.69,
    license: "CC0", author: "ahamirikia", page: "https://freesound.org/people/ahamirikia/sounds/710550/",
  },
  {
    id: "can-open", name: "캔 따는 소리", cat: "space", emoji: "☕",
    desc: "철컥, 탄산 캔을 따는 소리", file: "sounds/can-open.mp3", dur: 3.92,
    license: "CC0", author: "WavJunction.com", page: "https://freesound.org/people/WavJunction.com/sounds/512682/",
  },
  {
    id: "water-drop", name: "물방울", cat: "tingle", emoji: "💧",
    desc: "똑, 똑, 떨어지는 물방울", file: "sounds/water-drop.mp3", dur: 9.25,
    license: "CC0", author: "Speaker: Knites Recorder: Knites", page: "https://commons.wikimedia.org/wiki/File:LL-Q1860_(eng)-Knites-Water_dripping.wav",
  },
  {
    id: "ice-clink", name: "얼음 소리", cat: "tingle", emoji: "💧",
    desc: "얼음이 유리잔에 부딪히는 소리", file: "sounds/ice-clink.mp3", dur: 10.37,
    license: "Public domain", author: "chocoholic", page: "https://commons.wikimedia.org/wiki/File:Pouring_iced_tea.ogg",
  },
  {
    id: "brush-scrub", name: "브러시", cat: "tingle", emoji: "💧",
    desc: "작은 솔이 사각사각 문지르는 소리", file: "sounds/brush-scrub.mp3", dur: 29.0,
    license: "Public domain", author: "stephan", page: "https://commons.wikimedia.org/wiki/File:Scrubbing_with_small_metal_bristled_brush.ogg",
  },
  {
    id: "tapping", name: "탭핑", cat: "tingle", emoji: "💧",
    desc: "손끝으로 톡톡 두드리는 소리", file: "sounds/tapping.mp3", dur: 12.4,
    license: "Public domain", author: "Meanos", page: "https://commons.wikimedia.org/wiki/File:Clean_tapping_sample.ogg",
  },
  {
    id: "shower", name: "샤워 물줄기", cat: "tingle", emoji: "💧",
    desc: "쏟아지는 물줄기", file: "sounds/shower.mp3", dur: 24.89,
    license: "Public domain", author: "natalie", page: "https://commons.wikimedia.org/wiki/File:Shower.ogg",
  },
  {
    id: "ear-swab", name: "면봉·귀이개 사각거림", cat: "tingle", emoji: "💧",
    desc: "면봉이 귓속을 사각사각 훑고 지나가는 소리", file: "sounds/ear-swab.mp3", dur: 14.03,
    license: "CC0 1.0", author: "Elias79", page: "https://freesound.org/people/Elias79/sounds/690078/",
  },
  {
    id: "mic-brush", name: "마이크 브러싱", cat: "tingle", emoji: "💧",
    desc: "부드러운 솔이 마이크 쇠망을 쓸어내는 소리", file: "sounds/mic-brush.mp3", dur: 11.05,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/brush-on-wood-s1106.html",
  },
  {
    id: "wood-tap", name: "나무 탭핑", cat: "tingle", emoji: "💧",
    desc: "나무 블록을 손끝으로 톡톡 두드리는 소리", file: "sounds/wood-tap.mp3", dur: 15.05,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/block-meinl-in-wood-s0466.html",
  },
  {
    id: "sparkling-water", name: "탄산수 기포", cat: "tingle", emoji: "💧",
    desc: "잔 안에서 톡톡 올라오는 탄산수 기포", file: "sounds/sparkling-water.mp3", dur: 11.05,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/sparkling-water-s0230.html",
  },
  {
    id: "sponge-squish", name: "슬라임·스펀지 꾹꾹이", cat: "tingle", emoji: "💧",
    desc: "손안에서 꾹꾹 눌리는 폼 스펀지", file: "sounds/sponge-squish.mp3", dur: 8.54,
    license: "CC0 1.0", author: "Joseph SARDIN", page: "https://bigsoundbank.com/sponge-and-foam-s0778.html",
  },
  {
    id: "sand-play", name: "모래 부스럭", cat: "tingle", emoji: "💧",
    desc: "모래알이 서로 부딪히는 갈갈한 소리", file: "sounds/sand-play.mp3", dur: 9.25,
    license: "CC0", author: "LinaManjarrez", page: "https://freesound.org/people/LinaManjarrez/sounds/562840/",
  },
  {
    id: "glass-tap", name: "유리잔 탭핑", cat: "tingle", emoji: "💧",
    desc: "나이프로 와인잔을 톡톡 두드리는 소리", file: "sounds/glass-tap.mp3", dur: 6.74,
    license: "CC0", author: "BogumilaMerc", page: "https://freesound.org/people/BogumilaMerc/sounds/835810/",
  },
  {
    id: "foil-crinkle", name: "호일 바스락", cat: "tingle", emoji: "💧",
    desc: "알루미늄 호일을 구기는 바스락거림", file: "sounds/foil-crinkle.mp3", dur: 44.04,
    license: "CC0", author: "Jedimichael", page: "https://freesound.org/people/Jedimichael/sounds/491214/",
  },
  {
    id: "hair-brush", name: "빗질", cat: "tingle", emoji: "💧",
    desc: "머리카락 사이로 빗이 지나가는 소리", file: "sounds/hair-brush.mp3", dur: 21.39,
    license: "CC0", author: "elricadavis", page: "https://freesound.org/people/elricadavis/sounds/764582/",
  },
];

const PRESET_RECIPES = [
  { key: "비 오는 날 카페", emoji: "☔", items: [{ id: "rain-window", vol: 62 }, { id: "cafe-murmur", vol: 42 }, { id: "clock-tick", vol: 26 }, { id: "pencil-scratch", vol: 20 }] },
  { key: "도각도각 타건샵", emoji: "⌨️", items: [{ id: "switch-milky", vol: 68 }, { id: "rain-window", vol: 34 }, { id: "clock-tick", vol: 12 }] },
  { key: "밤샘 코딩", emoji: "💻", items: [{ id: "switch-silent-red", vol: 72 }, { id: "cafe-murmur", vol: 32 }, { id: "switch-fast-coding", vol: 16 }] },
  { key: "새벽 집중", emoji: "🌙", items: [{ id: "soft-typing", vol: 45 }, { id: "rain-window", vol: 30 }, { id: "night-wind", vol: 22 }] },
  { key: "캠프파이어 밤", emoji: "🔥", items: [{ id: "campfire", vol: 70 }, { id: "night-wind", vol: 34 }, { id: "crickets", vol: 28 }] },
  { key: "아날로그 서재", emoji: "📚", items: [{ id: "page-turn", vol: 45 }, { id: "pencil-scratch", vol: 38 }, { id: "clock-tick", vol: 34 }, { id: "rain-window", vol: 24 }] },
  { key: "장마철 창가", emoji: "🌧️", items: [{ id: "rain-window", vol: 70 }, { id: "rain-thunder", vol: 44 }, { id: "cafe-murmur", vol: 24 }, { id: "water-drop", vol: 18 }] },
  { key: "밤바다 산책", emoji: "🌊", items: [{ id: "ocean-waves", vol: 66 }, { id: "night-wind", vol: 30 }, { id: "crickets", vol: 22 }] },
  { key: "집사의 밤", emoji: "🐱", items: [{ id: "cat-purr", vol: 70 }, { id: "rain-umbrella", vol: 32 }, { id: "clock-tick", vol: 14 }] },
  { key: "고요한 도서관", emoji: "📚", items: [{ id: "library-quiet", vol: 62 }, { id: "page-turn", vol: 34 }, { id: "pencil-scratch", vol: 18 }, { id: "clock-tick", vol: 10 }] },
  { key: "빗속 산책", emoji: "☂️", items: [{ id: "rain-umbrella", vol: 68 }, { id: "forest-stream", vol: 30 }, { id: "water-drop", vol: 14 }] },
  { key: "깊은 잠 노이즈", emoji: "🌙", items: [{ id: "brown-noise", vol: 62 }, { id: "rain-window", vol: 28 }, { id: "pink-noise", vol: 22 }] },
];
