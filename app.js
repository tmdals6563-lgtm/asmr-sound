/* ASMR 소리 모음 — 앱 로직 */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const KEY = {
    theme: "asmr.theme",
    vols: "asmr.vols",
    master: "asmr.master",
    mode: "asmr.mode",
    presets: "asmr.presets",
    fx: "asmr.fx_v1",
    stats: "asmr.stats_v1",
    favs: "asmr.favs_v1",
    sort: "asmr.sort_v1",
  };

  const store = {
    get(k, fb) {
      try { const v = localStorage.getItem(k); return v === null ? fb : JSON.parse(v); }
      catch { return fb; }
    },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  /* ── 상태 ───────────────────────────────────────────── */
  const state = {
    mode: store.get(KEY.mode, "mixer") === "single" ? "single" : "mixer",
    cat: "all",
    q: "",
    sort: readSort(),            // default | popular | favs
    favs: readFavs(),            // Set<sound_id> — 이 브라우저에만 저장
    active: new Map(),           // id -> { paused: bool }
    vols: store.get(KEY.vols, {}), // id -> 0..100
    fx: store.get(KEY.fx, {}),     // id -> { pan: -100..100, rev: 0..100 }
    master: clamp(Number(store.get(KEY.master, 85)), 0, 100),
    focusId: null,
    loop: true,
    meander: false,              // 자연 흔들림 (볼륨 드리프트)
    fade: 1,                     // 수면 타이머 페이드 계수
    timerEnd: null,
    timerTotal: 0,
    tick: null,
  };

  SOUNDS.forEach((s) => {
    if (!(s.id in state.vols)) state.vols[s.id] = 60;
    state.vols[s.id] = clamp(Math.round(state.vols[s.id]), 0, 100);
  });

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo)); }

  /* ── 정렬 · 즐겨찾기 상태 읽기 ──────────────────────── */
  function readSort() {
    const v = store.get(KEY.sort, "default");
    return v === "popular" || v === "favs" ? v : "default";
  }

  function readFavs() {
    const raw = store.get(KEY.favs, []);
    const set = new Set();
    if (Array.isArray(raw)) {
      raw.forEach((id) => {
        if (typeof id === "string" && SOUNDS.some((s) => s.id === id)) set.add(id);
      });
    }
    return set;
  }

  function saveFavs() { store.set(KEY.favs, Array.from(state.favs)); }

  const SOUND_INDEX = new Map(SOUNDS.map((s, i) => [s.id, i]));

  /* 좋아요 수는 social.js(Supabase)가 들고 있다 — 없으면 0 */
  function likesOf(id) {
    const soc = window.__asmrSocial;
    return soc && typeof soc.likes === "function" ? Number(soc.likes(id)) || 0 : 0;
  }

  if (!state.fx || typeof state.fx !== "object" || Array.isArray(state.fx)) state.fx = {};

  /* ── 오디오 ─────────────────────────────────────────── */
  const players = new Map();

  function player(id) {
    if (players.has(id)) return players.get(id);
    const snd = SOUNDS.find((s) => s.id === id);
    const a = new Audio();
    a.src = snd.file;
    a.loop = state.loop;
    a.preload = "metadata";
    a.crossOrigin = "";
    a.addEventListener("error", () => {
      console.error("[ASMR] 오디오 로드 실패:", id, a.error && a.error.code);
      toast(`‘${snd.name}’ 소리를 불러오지 못했습니다`);
    });
    a.addEventListener("ended", () => {
      // 반복이 꺼진 소리가 끝까지 재생된 경우 — 재생 중 표시를 정리한다
      if (!a.loop && state.active.has(id)) {
        state.active.delete(id);
        if (!state.active.size) markActivePreset(null);
        statsFlush();
        render();
        updateMediaSession();
      }
    });
    a.addEventListener("timeupdate", () => {
      if (state.mode === "single" && state.focusId === id) paintFocusProgress(a);
    });
    players.set(id, a);
    return a;
  }

  const gainFor = (vol) => Math.pow(clamp(vol, 0, 100) / 100, 1.7);
  const masterGain = () => Math.pow(state.master / 100, 1.2) * state.fade;

  /* ── 웹 오디오: 좌우 패닝 · 잔향 ──────────────────────
     MediaElementAudioSourceNode → sourceGain → (dry ｜ wet→Convolver) → StereoPanner → masterBus → destination
     라우팅된 소리는 audio.volume 을 1로 두고 GainNode 로 개별 볼륨 × 흔들림 × 전체 볼륨 × 타이머 페이드를
     한 번씩만 적용한다(이중 감쇠 방지). 웹 오디오를 쓸 수 없으면 예전처럼 audio.volume 으로 되돌아간다. */
  const audio = { ctx: null, master: null, ir: null, failed: false };
  const fxChains = new Map();   // id → { source, srcGain, dry, wet, conv, panner }

  /* 1.4초짜리 따뜻한 방 울림 — 저역 위주로 다듬은 노이즈에 지수 감쇠 포락선을 씌운 스테레오 IR */
  function makeRoomIR(ctx) {
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * 1.4));
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let s = (ch + 1) * 2654435761 >>> 0;
      let lp = 0;
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const white = (s / 4294967296) * 2 - 1;
        lp = lp * 0.74 + white * 0.26;
        const t = i / len;
        const attack = 1 - Math.exp(-i / (rate * 0.006));
        d[i] = lp * Math.pow(1 - t, 3.1) * attack * 1.7;
      }
    }
    return buf;
  }

  function ensureAudio() {
    if (audio.failed) return null;
    if (!audio.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { audio.failed = true; return null; }
      try {
        audio.ctx = new AC();
        audio.master = audio.ctx.createGain();
        audio.master.gain.value = clamp(masterGain(), 0, 1);
        audio.master.connect(audio.ctx.destination);
        audio.ir = makeRoomIR(audio.ctx);
        // 자동 재생 정책으로 잠깐 멈춰 있다가 풀리면 그때 그래프에 연결한다
        audio.ctx.onstatechange = () => {
          if (audio.ctx && audio.ctx.state === "running") routeAll();
        };
      } catch (err) {
        console.warn("[ASMR] 웹 오디오를 쓸 수 없어 기본 볼륨으로 재생합니다:", err && err.message);
        audio.failed = true;
        audio.ctx = null;
        audio.master = null;
        return null;
      }
    }
    if (audio.ctx.state === "suspended" && audio.ctx.resume) audio.ctx.resume().catch(() => {});
    return audio.ctx;
  }

  function chainFor(id) {
    if (fxChains.has(id)) return fxChains.get(id);
    const ctx = audio.ctx;
    const a = players.get(id);
    if (!ctx || !a) return null;
    try {
      const source = ctx.createMediaElementSource(a);
      const srcGain = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const conv = ctx.createConvolver();
      conv.buffer = audio.ir;
      const sum = ctx.createGain();
      source.connect(srcGain);
      srcGain.connect(dry);
      dry.connect(sum);
      srcGain.connect(wet);
      wet.connect(conv);
      conv.connect(sum);
      let panner = null;
      if (typeof ctx.createStereoPanner === "function") {
        panner = ctx.createStereoPanner();
        sum.connect(panner);
        panner.connect(audio.master);
      } else {
        sum.connect(audio.master);
      }
      const chain = { source, srcGain, dry, wet, conv, panner };
      fxChains.set(id, chain);
      a.volume = 1;              // 볼륨은 이제 GainNode 가 맡는다
      applyFxNodes(id);
      return chain;
    } catch (err) {
      console.warn("[ASMR] 웹 오디오 연결 실패:", id, err && err.message);
      return null;
    }
  }

  /* 사용자 제스처에서 오디오 컨텍스트를 깨우고, 이미 만든 모든 플레이어를 그래프에 연결한다 */
  function routeAll() {
    const ctx = ensureAudio();
    if (!ctx) return false;
    if (ctx.state !== "running") return false;
    for (const id of players.keys()) chainFor(id);
    applyAllVolumes();
    return true;
  }

  /* ── 소리별 음향 효과 값 ─────────────────────────────── */
  function fxOf(id) {
    const raw = state.fx && typeof state.fx === "object" ? state.fx[id] : null;
    return {
      pan: raw ? clamp(Math.round(Number(raw.pan) || 0), -100, 100) : 0,
      rev: raw ? clamp(Math.round(Number(raw.rev) || 0), 0, 100) : 0,
    };
  }

  function setFx(id, patch) {
    const cur = fxOf(id);
    const next = {
      pan: patch.pan === undefined ? cur.pan : clamp(Math.round(Number(patch.pan) || 0), -100, 100),
      rev: patch.rev === undefined ? cur.rev : clamp(Math.round(Number(patch.rev) || 0), 0, 100),
    };
    if (next.pan === 0 && next.rev === 0) delete state.fx[id];
    else state.fx[id] = next;
    store.set(KEY.fx, state.fx);
    applyFxNodes(id);
    updateFxUI(id);
    return next;
  }

  function applyFxNodes(id) {
    const chain = fxChains.get(id);
    if (!chain) return;
    const fx = fxOf(id);
    if (chain.panner) chain.panner.pan.value = clamp(fx.pan / 100, -1, 1);
    chain.wet.gain.value = (fx.rev / 100) * 0.9;
    chain.dry.gain.value = 1 - (fx.rev / 100) * 0.45;
  }

  const fmtPan = (v) => (v === 0 ? "중앙" : v < 0 ? `L ${Math.abs(v)}` : `R ${v}`);
  function fxSummary(fx) {
    if (fx.pan === 0) return `잔향 ${fx.rev}%`;
    if (fx.rev === 0) return fmtPan(fx.pan);
    return `${fmtPan(fx.pan)} · 잔향 ${fx.rev}%`;
  }
  const fxIsOn = (fx) => fx.pan !== 0 || fx.rev !== 0;

  /* ── 자연 흔들림 (Meander) ────────────────────────────
     슬라이더 값(state.vols)은 건드리지 않고, 재생 순간의 유효 볼륨만
     소리마다 다른 느린 사인 곡선으로 ±16% 흔든다. 끄면 정확히 복원. */
  let meanderTick = null;
  let meanderStart = 0;
  const meanderSpecs = new Map();

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function meanderSpec(id) {
    let spec = meanderSpecs.get(id);
    if (spec) return spec;
    const h = hashStr(id);
    const r = (shift) => ((h >>> shift) % 1000) / 1000;
    spec = {
      p1: 9 + r(1) * 7,               // 9~16초
      p2: 12 + r(7) * 6,              // 12~18초
      ph1: r(13) * Math.PI * 2,
      ph2: r(19) * Math.PI * 2,
    };
    meanderSpecs.set(id, spec);
    return spec;
  }
  function meanderFactor(id) {
    const s = meanderSpec(id);
    const t = (performance.now() - meanderStart) / 1000;
    const w = 0.62 * Math.sin((2 * Math.PI * t) / s.p1 + s.ph1)
            + 0.38 * Math.sin((2 * Math.PI * t) / s.p2 + s.ph2);
    return clamp(1 + 0.16 * w, 0.8, 1.2);
  }
  function effectiveVol(id) {
    const base = state.vols[id];
    return state.meander ? clamp(base * meanderFactor(id), 0, 100) : base;
  }

  function setMeander(on, { silent = false } = {}) {
    const next = !!on;
    if (next === state.meander && (next ? !!meanderTick : !meanderTick)) { syncMeanderUI(); return; }
    state.meander = next;
    if (next) {
      meanderStart = performance.now();
      if (!meanderTick) meanderTick = setInterval(() => { if (state.active.size) applyAllVolumes(); }, 60);
    } else if (meanderTick) {
      clearInterval(meanderTick);
      meanderTick = null;
    }
    applyAllVolumes();
    syncMeanderUI();
    if (!silent) {
      toast(next
        ? "자연 흔들림 켜짐 — 볼륨이 천천히 오르내립니다"
        : "자연 흔들림 꺼짐 — 볼륨을 원래대로 되돌렸어요");
    }
  }

  function syncMeanderUI() {
    ["#meanderBtn", "#meanderDock"].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      el.classList.toggle("is-on", state.meander);
      el.setAttribute("aria-pressed", String(state.meander));
    });
  }

  function applyVolume(id) {
    const a = player(id);
    const gain = gainFor(effectiveVol(id));
    const chain = fxChains.get(id);
    if (chain) {
      // 전체 볼륨·타이머 페이드는 masterBus 가 맡는다
      if (a.volume !== 1) a.volume = 1;
      chain.srcGain.gain.value = clamp(gain, 0, 1);
    } else {
      a.volume = clamp(gain * masterGain(), 0, 1);
    }
  }
  function applyMasterBus() {
    if (audio.master && audio.ctx) audio.master.gain.value = clamp(masterGain(), 0, 1);
  }
  function applyAllVolumes() {
    applyMasterBus();
    for (const id of players.keys()) applyVolume(id);
  }

  /* ── 청취 통계 (📊 내 기록) ───────────────────────────
     재생 중인 구간의 길이를 5초마다(LocalStorage: asmr.stats_v1) 날짜별·소리별로 더한다.
     같은 순간에 여러 소리를 켰다면 그 구간은 켜둔 소리 수대로 나눠 담아, 날짜 합계 = 실제 들은 시간이 된다. */
  const STATS_TICK_MS = 5000;
  const stats = loadStats();
  let statsOpen = null;       // 지금 열려 있는 재생 구간 시작 시각(ms)
  let statsOpenIds = [];      // 그 구간에 켜져 있던 소리
  let statsTimer = null;

  function dayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function loadStats() {
    const out = { total: 0, days: {}, bySound: {} };
    const raw = store.get(KEY.stats, null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    out.total = Math.max(0, Math.round(Number(raw.total) || 0));
    if (raw.days && typeof raw.days === "object") {
      for (const k of Object.keys(raw.days)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
        out.days[k] = Math.max(0, Number(raw.days[k]) || 0);
      }
    }
    if (raw.bySound && typeof raw.bySound === "object") {
      for (const k of Object.keys(raw.bySound)) {
        if (!SOUNDS.some((s) => s.id === k)) continue;
        out.bySound[k] = Math.max(0, Number(raw.bySound[k]) || 0);
      }
    }
    return out;
  }

  function saveStats() { store.set(KEY.stats, stats); }

  function playingIds() {
    const out = [];
    for (const [id, entry] of state.active) {
      const a = players.get(id);
      if (!entry.paused && a && !a.paused) out.push(id);
    }
    return out;
  }

  function statsFlush() {
    const now = Date.now();
    let added = 0;
    if (statsOpen !== null) {
      const secs = Math.round((now - statsOpen) / 1000);
      if (secs > 0) {
        const s = Math.min(secs, 12 * 3600);   // 시계가 건너뛴 경우를 막는 상한
        const key = dayKey();
        stats.total += s;
        stats.days[key] = (stats.days[key] || 0) + s;
        if (statsOpenIds.length) {
          const per = s / statsOpenIds.length;
          statsOpenIds.forEach((id) => { stats.bySound[id] = (stats.bySound[id] || 0) + per; });
        }
        added = s;
        saveStats();
        const sheet = $("#statsSheet");
        if (added && sheet && !sheet.hidden) renderStats();
      }
    }
    const ids = playingIds();
    statsOpen = ids.length ? now : null;
    statsOpenIds = ids;
  }

  function resetStats() {
    const ids = playingIds();
    stats.total = 0;
    stats.days = {};
    stats.bySound = {};
    saveStats();
    statsOpen = ids.length ? Date.now() : null;
    statsOpenIds = ids;
    renderStats();
    toast("청취 기록을 지웠습니다");
  }

  /* ── 재생 제어 ──────────────────────────────────────── */
  async function startSound(id, { silent = false } = {}) {
    const snd = SOUNDS.find((s) => s.id === id);
    if (!snd) return;
    hideShareBanner();
    if (state.mode === "single") {
      // 단일 모드: 이전 소리는 반드시 멈춘다
      for (const other of Array.from(state.active.keys())) {
        if (other !== id) stopSound(other);
      }
      state.focusId = id;
    }
    const a = player(id);
    a.loop = state.loop;   // 반복 설정은 새로 고른 소리에도 그대로 적용
    routeAll();            // 첫 제스처에서 AudioContext 를 깨우고 모든 소리를 웹 오디오 그래프에 연결
    applyVolume(id);
    try {
      await a.play();
    } catch (err) {
      console.warn("[ASMR] 재생 차단:", id, err && err.message);
      state.active.set(id, { paused: true });
      statsFlush();
      render();
      return;
    }
    state.active.set(id, { paused: false });
    statsFlush();
    if (!silent) pulseCard(id);
    render();
    updateMediaSession();
  }

  function pauseSound(id) {
    const a = players.get(id);
    if (a) a.pause();
    if (state.active.has(id)) state.active.set(id, { paused: true });
    statsFlush();
    render();
    updateMediaSession();
  }

  function stopSound(id) {
    const a = players.get(id);
    if (a) { a.pause(); try { a.currentTime = 0; } catch {} }
    state.active.delete(id);
    if (state.focusId === id && state.mode === "single") { /* 패널은 유지, 정지 상태 표시 */ }
    statsFlush();
    render();
    updateMediaSession();
  }

  function toggleSound(id) {
    const entry = state.active.get(id);
    if (!entry) return startSound(id);
    const a = player(id);
    if (entry.paused || a.paused) {
      state.focusId = state.mode === "single" ? id : state.focusId;
      startSound(id);
    } else {
      pauseSound(id);
    }
  }

  function anyPlaying() {
    for (const [id, e] of state.active) {
      const a = players.get(id);
      if (!e.paused && a && !a.paused) return true;
    }
    return false;
  }

  function pauseAll() {
    for (const [id, e] of state.active) {
      const a = players.get(id);
      if (a && !a.paused) a.pause();
      state.active.set(id, { paused: true });
    }
    statsFlush();
    render();
    updateMediaSession();
    toast("모든 소리를 일시정지했습니다");
  }

  async function resumeAll() {
    const ids = Array.from(state.active.keys());
    if (!ids.length) { toast("재생할 소리가 없습니다"); return; }
    hideShareBanner();
    routeAll();
    for (const id of ids) {
      const a = player(id);
      applyVolume(id);
      try { await a.play(); state.active.set(id, { paused: false }); } catch {}
    }
    statsFlush();
    render();
    updateMediaSession();
  }

  function stopAll({ fadeOut = false } = {}) {
    for (const id of Array.from(players.keys())) {
      const a = players.get(id);
      a.pause();
      try { a.currentTime = 0; } catch {}
    }
    state.active.clear();
    state.fade = 1;
    applyAllVolumes();
    statsFlush();
    markActivePreset(null);   // 타이머 종료·정지 후 추천 프리셋 하이라이트 잔상 제거
    render();
    updateMediaSession();
  }

  function setVolume(id, val) {
    state.vols[id] = clamp(Math.round(val), 0, 100);
    store.set(KEY.vols, state.vols);
    applyVolume(id);
    const card = $(`.card[data-id="${id}"]`);
    if (card) {
      const out = $(".vol output", card);
      const slider = $("input[type=range]", card);
      if (out) out.textContent = state.vols[id] + "%";
      if (slider) slider.style.setProperty("--p", state.vols[id] + "%");
    }
    if (state.mode === "single" && state.focusId === id) {
      const fo = $("#focusVolOut"), fs = $("#focusVol");
      if (fo) fo.textContent = state.vols[id] + "%";
      if (fs) fs.style.setProperty("--p", state.vols[id] + "%");
    }
  }

  function setMaster(val) {
    state.master = clamp(Math.round(val), 0, 100);
    store.set(KEY.master, state.master);
    applyAllVolumes();
    $("#masterVol").value = state.master;
    $("#masterVol").style.setProperty("--p", state.master + "%");
    $("#masterVal").textContent = state.master + "%";
    renderDock();   // 독 하단 문구의 ‘전체 볼륨 n%’ 도 즉시 갱신
  }

  /* ── 렌더링 ─────────────────────────────────────────── */
  const PLAY_ICON = '<svg viewBox="0 0 24 24"><path d="M8 5.14v-2.1l13 8.96-13 8.96v-2.1l10.6-6.86L8 5.14Z" transform="translate(0 2)"/></svg>';
  const PLAY_TRI = '<svg viewBox="0 0 24 24"><path d="M7 4l14 8-14 8z"/></svg>';
  const PAUSE_ICO = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

  function catName(cat) {
    const c = CATEGORIES.find((x) => x.id === cat);
    return c ? c.name.split(" ").slice(1).join(" ") || c.name : cat;
  }

  function fmtDur(sec) {
    sec = Math.round(sec);
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  function visibleSounds() {
    const q = state.q.trim().toLowerCase();
    const list = SOUNDS.filter((s) => {
      if (state.cat !== "all" && s.cat !== state.cat) return false;
      if (state.sort === "favs" && !state.favs.has(s.id)) return false;
      if (!q) return true;
      const hay = (s.name + " " + s.desc + " " + catName(s.cat) + " " + s.id).toLowerCase();
      return hay.includes(q);
    });
    if (state.sort === "popular") {
      // 좋아요 내림차순, 같으면 기본(카탈로그) 순서
      return list.slice().sort((a, b) =>
        (likesOf(b.id) - likesOf(a.id)) || (SOUND_INDEX.get(a.id) - SOUND_INDEX.get(b.id)));
    }
    return list;
  }

  /* ── 정렬 칩 · 즐겨찾기 ─────────────────────────────── */
  function paintSortUI() {
    $$("[data-sort]").forEach((b) => {
      const on = b.dataset.sort === state.sort;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    const c = $("#favCount");
    if (c) c.textContent = String(state.favs.size);
    const fb = $('[data-sort="favs"]');
    if (fb) fb.classList.toggle("has-favs", state.favs.size > 0);
  }

  function paintFavs() {
    $$("[data-fav]").forEach((btn) => {
      const id = btn.dataset.fav;
      const on = state.favs.has(id);
      const snd = SOUNDS.find((s) => s.id === id);
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", String(on));
      btn.setAttribute("aria-label", (snd ? snd.name : "이 소리") + " 즐겨찾기" + (on ? " 해제" : " 추가"));
      const txt = $(".soc-txt", btn);
      if (txt) txt.textContent = on ? "즐겨찾기됨" : "즐겨찾기";
    });
    paintSortUI();
  }

  function toggleFav(id) {
    const snd = SOUNDS.find((s) => s.id === id);
    if (!snd) return;
    const on = !state.favs.has(id);
    if (on) state.favs.add(id); else state.favs.delete(id);
    saveFavs();
    paintFavs();
    if (state.sort === "favs") renderGrid();
    toast(on ? `‘${snd.name}’를 즐겨찾기에 담았어요` : `‘${snd.name}’를 즐겨찾기에서 뺐어요`);
  }

  function setSort(mode) {
    const next = mode === "popular" || mode === "favs" ? mode : "default";
    state.sort = next;
    store.set(KEY.sort, next);
    paintSortUI();
    renderGrid();
    if (next === "popular") toast("❤️ 좋아요가 많은 순서로 정렬했습니다");
    else if (next === "favs") {
      toast(state.favs.size
        ? `⭐ 즐겨찾기한 ${state.favs.size}개만 보여줍니다`
        : "⭐ 즐겨찾기한 소리가 없습니다 — 카드의 ⭐를 눌러 담아 보세요");
    } else toast("기본 순서로 되돌렸습니다");
  }

  function buildTabs() {
    const tabs = [{ id: "all", name: "전체" }, ...CATEGORIES];
    $("#tabs").innerHTML = tabs.map((t) => `
      <button class="tab${state.cat === t.id ? " is-on" : ""}" type="button" data-cat="${t.id}">${t.name}</button>
    `).join("");
  }

  const openFx = new Set();   // 접기형 🎛️ 음향 패널이 열려 있는 소리 id

  function fxMarkup(id, { wide = false } = {}) {
    const snd = SOUNDS.find((x) => x.id === id);
    const fx = fxOf(id);
    const on = fxIsOn(fx);
    const open = openFx.has(id);
    const bodyId = `fx-${wide ? "focus-" : ""}${id}`;
    return `
        <div class="fx${wide ? " fx-wide" : ""}" data-fxwrap="${id}">
          <button class="fx-toggle${on ? " is-on" : ""}" type="button" data-fxtoggle="${id}"
                  aria-expanded="${open}" aria-controls="${bodyId}" title="이 소리만의 좌우 위치와 잔향">
            <span class="fx-ico" aria-hidden="true">🎛️</span>
            <span class="fx-label">${wide ? "음향 효과" : "음향"}</span>
            <span class="fx-state">${on ? fxSummary(fx) : ""}</span>
          </button>
          <div class="fx-body" id="${bodyId}" data-fxbody="${id}" ${open ? "" : "hidden"}>
            <div class="fx-row">
              <span>패닝</span>
              <input type="range" min="-100" max="100" step="1" value="${fx.pan}" data-pan="${id}"
                     style="--p:${((fx.pan + 100) / 2).toFixed(1)}%"
                     aria-label="${snd ? snd.name : id} 좌우 패닝 — 왼쪽 -100, 중앙 0, 오른쪽 100">
              <output data-panout="${id}">${fmtPan(fx.pan)}</output>
            </div>
            <div class="fx-row">
              <span>잔향</span>
              <input type="range" min="0" max="100" step="1" value="${fx.rev}" data-rev="${id}"
                     style="--p:${fx.rev}%" aria-label="${snd ? snd.name : id} 잔향 (에코)">
              <output data-revout="${id}">${fx.rev}%</output>
            </div>
            <div class="fx-foot">
              <span class="fx-hint">이 소리에만 적용돼요</span>
              <button class="fx-reset" type="button" data-fxreset="${id}">초기화</button>
            </div>
          </div>
        </div>`;
  }

  function updateFxUI(id) {
    const fx = fxOf(id);
    const on = fxIsOn(fx);
    $$(`[data-fxtoggle="${id}"]`).forEach((btn) => {
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-expanded", String(openFx.has(id)));
      const st = $(".fx-state", btn);
      if (st) st.textContent = on ? fxSummary(fx) : "";
    });
    $$(`[data-fxbody="${id}"]`).forEach((body) => { body.hidden = !openFx.has(id); });
    $$(`input[data-pan="${id}"]`).forEach((sl) => {
      sl.value = String(fx.pan);
      sl.style.setProperty("--p", ((fx.pan + 100) / 2).toFixed(1) + "%");
    });
    $$(`[data-panout="${id}"]`).forEach((o) => { o.textContent = fmtPan(fx.pan); });
    $$(`input[data-rev="${id}"]`).forEach((sl) => {
      sl.value = String(fx.rev);
      sl.style.setProperty("--p", fx.rev + "%");
    });
    $$(`[data-revout="${id}"]`).forEach((o) => { o.textContent = fx.rev + "%"; });
  }

  function toggleFxPanel(id) {
    if (openFx.has(id)) openFx.delete(id);
    else openFx.add(id);
    updateFxUI(id);
  }

  function cardHTML(s) {
    const on = state.active.has(s.id) && !state.active.get(s.id).paused;
    const isActive = state.active.has(s.id);
    return `
      <article class="card${isActive ? " is-on" : ""}${on ? " is-playing" : ""}" data-id="${s.id}" id="sound-${s.id}" tabindex="0" role="button"
               aria-pressed="${isActive}" aria-label="${s.name} ${isActive ? "끄기" : "켜기"}">
        <div class="card-top">
          <span class="emoji">${s.emoji}</span>
          <button class="play-dot" type="button" tabindex="-1" aria-hidden="true">${on ? PAUSE_ICO : PLAY_TRI}</button>
        </div>
        <h3>${s.name}</h3>
        <p class="desc">${s.desc}</p>
        <div class="card-foot">
          <span class="tag">${catName(s.cat)}</span>
          <span>${fmtDur(s.dur)}</span>
        </div>
        <div class="social" data-social="${s.id}">
          <button class="soc-btn soc-like" type="button" data-like="${s.id}" aria-pressed="false"
                  aria-label="${s.name} 좋아요">
            <span class="soc-ico" aria-hidden="true">❤️</span><span class="soc-num" data-like-count="${s.id}">0</span>
          </button>
          <button class="soc-btn" type="button" data-comments="${s.id}" aria-label="${s.name} 댓글 보기">
            <span class="soc-ico" aria-hidden="true">💬</span><span class="soc-num" data-comment-count="${s.id}">0</span>
          </button>
          <button class="soc-btn soc-fav${state.favs.has(s.id) ? " is-on" : ""}" type="button"
                  data-fav="${s.id}" aria-pressed="${state.favs.has(s.id)}"
                  title="즐겨찾기 — 이 브라우저에만 저장됩니다"
                  aria-label="${s.name} 즐겨찾기${state.favs.has(s.id) ? " 해제" : " 추가"}">
            <span class="soc-ico" aria-hidden="true">⭐</span>
          </button>
        </div>
        <div class="vol">
          <span class="vol-label">볼륨</span>
          <input type="range" min="0" max="100" value="${state.vols[s.id]}" style="--p:${state.vols[s.id]}%"
                 data-vol="${s.id}" aria-label="${s.name} 볼륨">
          <output>${state.vols[s.id]}%</output>
        </div>
        ${fxMarkup(s.id)}
        <div class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      </article>`;
  }

  // 소리 목록 중간 쿠팡 배너가 두 그리드(#grid · #grid2) 사이에 놓이므로 카드 목록을
  // 반으로 나눠 그린다. 배너 앞 그리드의 마지막 줄이 비지 않도록 열 수의 배수 지점에서 자른다.
  function gridColumns() {
    const cols = getComputedStyle($("#grid")).gridTemplateColumns;
    const n = cols && cols !== "none" ? cols.trim().split(/\s+/).filter(Boolean).length : 1;
    return Math.max(1, n);
  }

  function midSplitIndex(total) {
    const cols = gridColumns();
    let mid = Math.round(total / 2 / cols) * cols;
    if (mid < cols) mid = cols;
    if (mid > total) mid = total;
    return mid;
  }

  function renderGrid() {
    const list = visibleSounds();
    const mid = midSplitIndex(list.length);
    $("#grid").innerHTML = list.slice(0, mid).map(cardHTML).join("");
    const grid2 = $("#grid2");
    if (grid2) grid2.innerHTML = list.slice(mid).map(cardHTML).join("");
    const midSponsor = $("#midSponsor");
    if (midSponsor) midSponsor.hidden = list.length === 0;
    if (window.__asmrCoupangFit) window.__asmrCoupangFit();
    $("#listCount").textContent = list.length + "개";
    $("#listTitle").firstChild.nodeValue = (state.cat === "all" ? "전체 소리 " : catName(state.cat) + " ");
    $("#emptyNote").hidden = list.length > 0;
    $("#emptyNote").textContent = state.sort === "favs"
      ? "⭐ 즐겨찾기한 소리가 없습니다. 카드의 ⭐를 눌러 담아 보세요."
      : "조건에 맞는 소리가 없습니다. 검색어를 바꿔보세요.";
    $("#listHint").textContent = state.mode === "single"
      ? "카드를 누르면 그 소리만 재생되고, 이전 소리는 자동으로 멈춥니다"
      : "카드를 누르면 재생, 아래 슬라이더로 소리마다 볼륨을 조절하세요";
    paintFavs();
  }

  function renderPresets() {
    const avail = new Set(SOUNDS.map((s) => s.id));
    $("#presetRow").innerHTML = PRESET_RECIPES.map((p) => {
      const items = p.items.filter((i) => avail.has(i.id));
      if (!items.length) return "";
      const names = items.slice(0, 3).map((i) => SOUNDS.find((s) => s.id === i.id).name).join(" · ");
      return `
        <button class="preset" type="button" data-preset="${p.key}">
          <span class="preset-emoji">${p.emoji}</span>
          <span class="preset-name">${p.key}</span>
          <span class="preset-sub">${names}</span>
        </button>`;
    }).join("");
  }

  function renderSaved() {
    const saved = store.get(KEY.presets, []);
    if (!saved.length) {
      $("#savedList").innerHTML = "";
      return;
    }
    $("#savedList").innerHTML = saved.map((p, i) => `
      <div class="saved">
        <button class="saved-name" type="button" data-load="${i}">${escapeHTML(p.name)}<small>${p.items.length}개</small></button>
        <button class="saved-del" type="button" data-del="${i}" aria-label="${escapeHTML(p.name)} 삭제">✕</button>
      </div>`).join("");
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  let lastAnnounced = "";
  function announceDock(text) {
    if (text === lastAnnounced) return;
    lastAnnounced = text;
    const live = $("#dockLive");
    if (live) live.textContent = text;
  }

  function renderDock() {
    const ids = Array.from(state.active.keys());
    const playing = ids.filter((id) => !state.active.get(id).paused);
    const pulse = $("#dockPulse");
    pulse.classList.toggle("is-live", playing.length > 0);
    if (!ids.length) {
      $("#dockTitle").textContent = "재생 중인 소리 없음";
      $("#dockSub").textContent = "카드를 눌러 소리를 켜보세요";
      $("#pauseAll").textContent = "모두 일시정지";
      $("#pauseAll").disabled = false;
      announceDock(anyPlaying() ? "" : "재생 중인 소리 없음");
    } else {
      const names = ids.slice(0, 3).map((id) => SOUNDS.find((s) => s.id === id).name);
      $("#dockTitle").textContent = names.join(" · ") + (ids.length > 3 ? ` 외 ${ids.length - 3}개` : "");
      $("#dockSub").textContent = playing.length
        ? `${playing.length}개 재생 중 · 전체 볼륨 ${state.master}%`
        : `${ids.length}개 선택됨 · 일시정지 상태`;
      $("#pauseAll").textContent = playing.length ? "모두 일시정지" : "모두 재생";
      announceDock(
        (playing.length ? `${names.join(", ")} 재생 시작` : "일시정지") +
        (ids.length > 3 ? ` 외 ${ids.length - 3}개` : "")
      );
    }
    $("#masterVol").value = state.master;
    $("#masterVol").style.setProperty("--p", state.master + "%");
    $("#masterVal").textContent = state.master + "%";
  }

  function renderFocus() {
    const panel = $("#focusPanel");
    if (state.mode !== "single") { panel.hidden = true; return; }
    panel.hidden = false;
    const id = state.focusId;
    if (!id) {
      panel.innerHTML = `<div class="focus-empty">
        <span class="focus-empty-emoji">🎧</span>
        <p>아래에서 소리를 하나 고르면<br>이 자리에 집중 플레이어가 나타납니다</p>
      </div>`;
      return;
    }
    const s = SOUNDS.find((x) => x.id === id);
    const a = player(id);
    const entry = state.active.get(id);
    const playing = entry && !entry.paused && !a.paused;
    panel.innerHTML = `
      <div class="focus-card">
        <div class="focus-head">
          <div class="focus-emoji">${s.emoji}</div>
          <div class="focus-meta">
            <h3>${s.name}</h3>
            <p>${s.desc}</p>
            <span class="focus-tag">${catName(s.cat)}</span>
          </div>
        </div>
        <div class="focus-body">
          <div class="focus-progress"><i id="focusBar"></i></div>
          <div class="focus-times">
            <span id="focusCur">0:00</span>
            <span id="focusTotal">${fmtDur(s.dur)}</span>
          </div>
          <div class="focus-controls">
            <button class="big-play" id="focusPlay" type="button" aria-label="${playing ? "일시정지" : "재생"}">
              ${playing ? PAUSE_ICO : PLAY_TRI}
            </button>
            <div class="focus-vol">
              <span>볼륨</span>
              <input id="focusVol" type="range" min="0" max="100" value="${state.vols[id]}"
                     style="--p:${state.vols[id]}%" aria-label="${s.name} 볼륨">
              <output id="focusVolOut">${state.vols[id]}%</output>
            </div>
            <button class="loop-toggle${state.loop ? " is-on" : ""}" id="loopToggle" type="button" aria-pressed="${state.loop}">
              <svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5a2 2 0 0 0-2 2v6h2V7Zm10 10H7v-3l-4 4 4 4v-3h12a2 2 0 0 0 2-2V9h-2v8Z"/></svg>
              반복 ${state.loop ? "켜짐" : "꺼짐"}
            </button>
            <button class="btn btn-ghost" id="focusStop" type="button">정지</button>
          </div>
          <div class="social focus-social" data-social="${id}">
            <button class="soc-btn soc-like" type="button" data-like="${id}" aria-pressed="false"
                    aria-label="${s.name} 좋아요">
              <span class="soc-ico" aria-hidden="true">❤️</span><span class="soc-num" data-like-count="${id}">0</span>
            </button>
            <button class="soc-btn" type="button" data-comments="${id}" aria-label="${s.name} 댓글 보기">
              <span class="soc-ico" aria-hidden="true">💬</span><span class="soc-num" data-comment-count="${id}">0</span>
            </button>
            <button class="soc-btn soc-fav${state.favs.has(id) ? " is-on" : ""}" type="button"
                    data-fav="${id}" aria-pressed="${state.favs.has(id)}"
                    title="즐겨찾기 — 이 브라우저에만 저장됩니다">
              <span class="soc-ico" aria-hidden="true">⭐</span>
              <span class="soc-txt">${state.favs.has(id) ? "즐겨찾기됨" : "즐겨찾기"}</span>
            </button>
          </div>
          ${fxMarkup(id, { wide: true })}
        </div>
      </div>`;
    paintFocusProgress(a);
  }

  function paintFocusProgress(a) {
    const bar = $("#focusBar"), cur = $("#focusCur"), total = $("#focusTotal");
    if (!bar || !a) return;
    const d = a.duration || 0;
    const p = d ? (a.currentTime % d) / d : 0;
    bar.style.width = (p * 100).toFixed(2) + "%";
    if (cur) cur.textContent = fmtDur(a.currentTime || 0);
    if (total && d) total.textContent = fmtDur(d);
  }

  /* ── 청취 통계 화면 (📊 내 기록) ────────────────────── */
  function fmtSpan(sec) {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}시간 ${m}분`;
    if (m > 0) return `${m}분`;
    return `${s}초`;
  }

  function renderStats() {
    const heroToday = $("#statToday");
    if (!heroToday) return;
    heroToday.textContent = fmtSpan(stats.days[dayKey()] || 0);
    $("#statTotal").textContent = fmtSpan(stats.total);

    const top = Object.keys(stats.bySound)
      .map((id) => ({ id, sec: Number(stats.bySound[id]) || 0, snd: SOUNDS.find((s) => s.id === id) }))
      .filter((x) => x.snd && x.sec >= 1)
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 5);
    $("#statTop").innerHTML = top.length
      ? top.map((x, i) => `
        <li class="stat-row">
          <span class="stat-rank">${i + 1}</span>
          <span class="stat-emoji" aria-hidden="true">${x.snd.emoji}</span>
          <span class="stat-name">${x.snd.name}<small>${fmtSpan(x.sec)}</small></span>
          <button class="stat-play" type="button" data-stats-play="${x.id}" aria-label="${x.snd.name} 바로 재생">${PLAY_TRI}</button>
        </li>`).join("")
      : `<li class="stat-empty">아직 기록이 없어요. 소리를 몇 초만 들어보세요.</li>`;

    const bars = [];
    const now = new Date();
    const wd = "일월화수목금토";
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(d);
      bars.push({ label: wd[d.getDay()], sec: stats.days[key] || 0, today: i === 0 });
    }
    const max = Math.max(1, ...bars.map((b) => b.sec));
    $("#statBars").innerHTML = bars.map((b) => {
      const h = b.sec > 0 ? Math.max(8, Math.round((b.sec / max) * 100)) : 3;
      return `<div class="stat-bar${b.today ? " is-today" : ""}" title="${b.label}요일 · ${fmtSpan(b.sec)}">
        <i style="height:${h}%"></i>
        <span>${b.label}</span>
      </div>`;
    }).join("");
  }

  let statsArmed = false;
  function disarmStatsReset() {
    statsArmed = false;
    const b = $("#statReset");
    if (b) { b.classList.remove("is-armed"); b.textContent = "기록 초기화"; }
  }
  function onStatsResetClick() {
    const b = $("#statReset");
    if (!b) return;
    if (!statsArmed) {
      statsArmed = true;
      b.classList.add("is-armed");
      b.textContent = "정말 지울까요? 다시 누르면 삭제";
      return;
    }
    disarmStatsReset();
    resetStats();
  }

  function openStats() {
    statsFlush();
    renderStats();
    disarmStatsReset();
    $("#statsSheet").hidden = false;
    setTimeout(() => { const b = $("#statReset"); if (b) b.focus({ preventScroll: true }); }, 120);
  }
  function closeStats() {
    $("#statsSheet").hidden = true;
    disarmStatsReset();
  }

  function render() {
    renderGrid();
    renderDock();
    renderFocus();
    renderSaved();
    paintFavs();
    $("#modeLabel") && ($("#modeLabel").textContent = state.mode === "single" ? "단일 집중" : "믹서");
  }

  /* ── 프리셋 ─────────────────────────────────────────── */
  function applyMix(items, { name = "" } = {}) {
    const avail = new Set(SOUNDS.map((s) => s.id));
    const list = items.filter((i) => avail.has(i.id) && i.vol !== 0);
    if (!list.length) { toast("재생할 소리가 없습니다"); return; }
    if (state.mode === "single") setMode("mixer", { silent: true });
    // 기존 재생 정리
    for (const id of Array.from(state.active.keys())) {
      if (!list.find((i) => i.id === id)) stopSound(id);
    }
    list.forEach((i) => { state.vols[i.id] = clamp(i.vol, 0, 100); });
    store.set(KEY.vols, state.vols);
    list.forEach((i) => startSound(i.id, { silent: true }));
    render();
    markActivePreset(name);
    toast(name ? `‘${name}’ 조합을 재생합니다` : "조합을 재생합니다");
  }

  let activePresetKey = null;
  function markActivePreset(key) {
    activePresetKey = key;
    $$(".preset").forEach((el) => el.classList.toggle("is-on", !!key && el.dataset.preset === key));
  }

  function saveCurrentPreset() {
    if (!state.active.size) { toast("먼저 소리를 하나 이상 켜주세요"); $("#presetName").focus(); return; }
    const raw = $("#presetName").value.trim();
    const saved = store.get(KEY.presets, []);
    const name = raw || `내 조합 ${saved.length + 1}`;
    const items = Array.from(state.active.keys()).map((id) => ({ id, vol: state.vols[id] }));
    saved.unshift({ name, items, at: Date.now() });
    store.set(KEY.presets, saved.slice(0, 20));
    $("#presetName").value = "";
    renderSaved();
    toast(`‘${name}’ 조합을 저장했습니다`);
  }

  function loadSaved(i) {
    const saved = store.get(KEY.presets, []);
    const p = saved[i];
    if (!p) return;
    applyMix(p.items, { name: p.name });
  }

  function deleteSaved(i) {
    const saved = store.get(KEY.presets, []);
    const p = saved[i];
    if (!p) return;
    saved.splice(i, 1);
    store.set(KEY.presets, saved);
    renderSaved();
    toast(`‘${p.name}’ 조합을 삭제했습니다`);
  }

  /* ── 조합 공유 (URL) ────────────────────────────────── */
  const MIX_MAX = 16;

  function mixString() {
    const ids = Array.from(state.active.keys());
    if (!ids.length) return "";
    return ids.map((id) => `${id}:${Math.round(clamp(state.vols[id], 0, 100))}`).join(",");
  }

  function mixURL() {
    const mix = mixString();
    if (!mix) return null;
    const u = new URL(location.href);
    u.hash = "";
    u.search = "";
    u.searchParams.set("mix", mix);
    if (Math.round(state.master) !== 85) u.searchParams.set("mv", String(Math.round(state.master)));
    if (state.meander) u.searchParams.set("meander", "1");
    return u.toString();
  }

  function parseMix(raw) {
    if (!raw) return [];
    const seen = new Set();
    const out = [];
    raw.split(",").slice(0, MIX_MAX).forEach((tok) => {
      const [rawId, rawVol] = String(tok).split(":");
      const id = (rawId || "").trim();
      const snd = SOUNDS.find((s) => s.id === id);
      if (!snd || seen.has(snd.id)) return;
      const n = Number(rawVol);
      const vol = rawVol === undefined || rawVol === "" || !Number.isFinite(n) ? 60 : clamp(Math.round(n), 0, 100);
      seen.add(snd.id);
      out.push({ id: snd.id, vol });
    });
    return out;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error("copy blocked"));
      } catch (e) { reject(e); }
    });
  }

  async function shareMix() {
    const url = mixURL();
    if (!url) { toast("먼저 소리를 하나 이상 켜주세요"); return; }
    try {
      await copyText(url);
      try { history.replaceState({}, "", url); } catch {}
      toast("공유 링크를 복사했어요!");
    } catch {
      toast("복사가 막혀 있어요 — 주소창의 링크를 복사해 주세요");
    }
  }

  /* 공유받은 ?mix= 조합을 미리 선택하고(자동 재생은 막혀 있으므로) 배너로 알린다 */
  function applySharedMix(items, { meander = false, master = null } = {}) {
    if (!items.length) return false;
    if (items.length > 1 && state.mode !== "mixer") setMode("mixer", { silent: true });
    items.forEach((i) => {
      state.vols[i.id] = clamp(i.vol, 0, 100);
      state.active.set(i.id, { paused: true });
      player(i.id);
    });
    if (items.length === 1 && state.mode === "single") state.focusId = items[0].id;
    store.set(KEY.vols, state.vols);
    if (master !== null && Number.isFinite(master)) setMaster(clamp(Math.round(master), 0, 100));
    if (meander) setMeander(true, { silent: true });
    render();
    return true;
  }

  function showShareBanner(items) {
    const names = items.slice(0, 3).map((i) => SOUNDS.find((s) => s.id === i.id).name);
    const more = items.length > 3 ? ` 외 ${items.length - 3}개` : "";
    $("#shareBannerSub").textContent =
      `${names.join(" · ")}${more} — 소리 ${items.length}개, 누르면 바로 재생됩니다`;
    $("#shareBanner").hidden = false;
  }

  function hideShareBanner() { $("#shareBanner").hidden = true; }

  async function playSharedMix() {
    hideShareBanner();
    if (!state.active.size) { toast("재생할 소리가 없습니다"); return; }
    await resumeAll();
    toast("공유받은 조합을 재생합니다");
  }

  function readSharedMix() {
    let params;
    try { params = new URLSearchParams(location.search); } catch { return; }
    const raw = params.get("mix");
    if (!raw) return;
    const items = parseMix(raw);
    if (!items.length) {
      toast("공유 링크에서 소리를 찾지 못했어요");
      return;
    }
    const meander = /^(1|true|on)$/i.test(params.get("meander") || "");
    const mv = params.get("mv");
    const master = mv === null ? null : Number(mv);
    applySharedMix(items, { meander, master });
    showShareBanner(items);
  }

  /* ── 테마 ───────────────────────────────────────────── */
  function setTheme(theme, persist = true) {
    document.documentElement.dataset.theme = theme;
    $(".theme-icon").textContent = theme === "dark" ? "🌙" : "☀️";
    $("#themeToggle").setAttribute("aria-label", theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환");
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#14110f" : "#f7f1e8");
    if (persist) store.set(KEY.theme, theme);
  }

  /* ── 모드 ───────────────────────────────────────────── */
  function setMode(mode, { silent = false } = {}) {
    if (mode === state.mode) { render(); return; }
    const prev = state.mode;
    state.mode = mode;
    store.set(KEY.mode, mode);
    $$(".mode-btn").forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", String(on));
    });
    if (mode === "single") {
      // 믹서에서 여러 개 켜져 있었다면 가장 최근 것만 남긴다
      const ids = Array.from(state.active.keys());
      if (ids.length > 1) {
        const keep = state.focusId && state.active.has(state.focusId) ? state.focusId : ids[ids.length - 1];
        ids.forEach((id) => { if (id !== keep) stopSound(id); });
        state.focusId = keep;
      } else if (ids.length === 1) {
        state.focusId = ids[0];
      }
      $$(".card").forEach((c) => { c.style.display = ""; });
      render();
      if (!silent) toast("단일 집중 모드 — 한 번에 한 소리만 재생됩니다");
      state.focusId && requestAnimationFrame(() => $("#focusPanel").scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } else {
      render();
      if (!silent) toast("믹서 모드 — 여러 소리를 겹쳐 들을 수 있습니다");
    }
    updateMediaSession();
  }

  /* ── 수면 타이머 ────────────────────────────────────── */
  const FADE_MS = 15000;

  function openTimer() {
    $("#timerSheet").hidden = false;
    if (state.timerEnd) {
      $("#timerNow").hidden = false;
    } else {
      $("#timerNow").hidden = true;
    }
    setTimeout(() => $("#customMin").focus({ preventScroll: true }), 120);
  }
  function closeTimer() { $("#timerSheet").hidden = true; }

  function startTimer(min) {
    min = Math.round(clamp(min, 1, 600));
    state.timerEnd = Date.now() + min * 60000;
    state.timerTotal = min * 60000;
    state.fade = 1;
    $("#timerNow").hidden = false;
    $("#timerLive").hidden = false;
    $("#timerBtn").classList.add("is-on");
    closeTimer();
    toast(`${min}분 수면 타이머를 시작합니다`);
    if (state.tick) clearInterval(state.tick);
    state.tick = setInterval(tickTimer, 250);
    tickTimer();
  }

  function cancelTimer() {
    if (state.tick) clearInterval(state.tick);
    state.tick = null;
    state.timerEnd = null;
    state.fade = 1;
    applyAllVolumes();
    $("#timerLive").hidden = true;
    $("#timerBtn").classList.remove("is-on");
    $("#timerBtnText").textContent = "수면 타이머";
    $("#timerNow").hidden = true;
    renderDock();
  }

  function fmtClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function tickTimer() {
    if (!state.timerEnd) return;
    const left = state.timerEnd - Date.now();
    const label = fmtClock(left);
    $("#timerLiveText").textContent = `${label} 남음`;
    $("#timerBtnText").textContent = label;
    if (!$("#timerNow").hidden) $("#timerNowTime").textContent = label;
    if (left <= FADE_MS) {
      state.fade = Math.max(0, left / FADE_MS);
      applyAllVolumes();
    }
    if (left <= 0) {
      const had = state.active.size > 0;
      stopAll();
      cancelTimer();
      toast(had ? "타이머 종료 — 모든 소리를 멈췄습니다" : "타이머가 끝났습니다");
    }
  }

  /* ── 미디어 세션 ────────────────────────────────────── */
  function updateMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      const ids = Array.from(state.active.keys());
      if (!ids.length) {
        navigator.mediaSession.playbackState = "none";
        navigator.mediaSession.metadata = null;
        return;
      }
      const names = ids.map((id) => SOUNDS.find((s) => s.id === id).name);
      const title = names.length > 2 ? `${names.slice(0, 2).join(" · ")} 외 ${names.length - 2}개` : names.join(" · ");
      const art = makeArtwork(ids[0]);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title,
        artist: "ASMR 소리 모음",
        album: state.mode === "single" ? "단일 집중 모드" : "믹서 모드",
        artwork: art ? [{ src: art, sizes: "512x512", type: "image/png" }] : [],
      });
      navigator.mediaSession.playbackState = anyPlaying() ? "playing" : "paused";
    } catch (e) { /* 미지원 브라우저 */ }
  }

  function makeArtwork(id) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const g = c.getContext("2d");
      g.fillStyle = "#1b1613"; g.fillRect(0, 0, 512, 512);
      const grad = g.createRadialGradient(180, 120, 30, 200, 200, 420);
      grad.addColorStop(0, "#e8b06a"); grad.addColorStop(1, "#241c16");
      g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
      g.font = "220px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const s = SOUNDS.find((x) => x.id === id);
      g.fillText(s ? s.emoji : "🎧", 256, 276);
      return c.toDataURL("image/png");
    } catch { return null; }
  }

  function wireMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch {} };
    set("play", () => { resumeAll(); });
    set("pause", () => { pauseAll(); });
    set("stop", () => { stopAll(); });
    set("previoustrack", () => cycleFocus(-1));
    set("nexttrack", () => cycleFocus(1));
  }

  function cycleFocus(dir) {
    if (state.mode !== "single") return;
    const list = visibleSounds();
    if (!list.length) return;
    const i = list.findIndex((s) => s.id === state.focusId);
    const next = list[(i + dir + list.length) % list.length];
    if (!next) return;
    startSound(next.id);
    $("#focusPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ── 토스트 ─────────────────────────────────────────── */
  let toastTimer = null;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-on"), 2400);
  }

  function pulseCard(id) {
    const card = $(`.card[data-id="${id}"]`);
    if (card) card.classList.add("is-playing");
  }

  /* ── 이벤트 ─────────────────────────────────────────── */
  function wire() {
    $("#themeToggle").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      setTheme(next);
      toast(next === "dark" ? "코지 다크 모드" : "라이트 모드");
    });

    $$(".mode-btn").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

    // 📊 내 기록
    $("#statsBtn").addEventListener("click", openStats);
    $("#statsSheet").addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) { closeStats(); return; }
      const p = e.target.closest("[data-stats-play]");
      if (p) { startSound(p.dataset.statsPlay); closeStats(); return; }
      if (e.target.closest("#statReset")) onStatsResetClick();
    });

    // 정렬 · 즐겨찾기 필터 칩
    const sortBar = $("#sortBar");
    if (sortBar) {
      sortBar.addEventListener("click", (e) => {
        const b = e.target.closest("[data-sort]");
        if (b) { e.preventDefault(); e.stopPropagation(); setSort(b.dataset.sort); }
      });
    }

    // ⭐ 즐겨찾기 — 카드 재생 토글보다 먼저 잡아야 하므로 capture 단계에서 처리한다
    document.addEventListener("click", (e) => {
      const f = e.target.closest("[data-fav]");
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      toggleFav(f.dataset.fav);
    }, true);

    // 🎛️ 음향 효과 — 카드·집중 플레이어 공통. 캐처에서 처리해 카드 재생 토글과 겹치지 않게 한다
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-fxtoggle]");
      if (t) {
        e.preventDefault();
        e.stopPropagation();
        toggleFxPanel(t.dataset.fxtoggle);
        return;
      }
      const r = e.target.closest("[data-fxreset]");
      if (r) {
        e.preventDefault();
        e.stopPropagation();
        setFx(r.dataset.fxreset, { pan: 0, rev: 0 });
        toast("음향 효과를 초기화했습니다");
      }
    }, true);
    document.addEventListener("input", (e) => {
      const el = e.target;
      if (!el || !el.matches) return;
      if (el.matches("input[data-pan]")) {
        routeAll();
        setFx(el.dataset.pan, { pan: Number(el.value) });
      } else if (el.matches("input[data-rev]")) {
        routeAll();
        setFx(el.dataset.rev, { rev: Number(el.value) });
      }
    });

    // 조합 공유 · 자연 흔들림
    $("#shareBtn").addEventListener("click", shareMix);
    $("#shareDock").addEventListener("click", shareMix);
    ["#meanderBtn", "#meanderDock"].forEach((sel) => {
      const el = $(sel);
      if (el) el.addEventListener("click", () => setMeander(!state.meander));
    });
    $("#shareBannerPlay").addEventListener("click", playSharedMix);
    $("#shareBannerClose").addEventListener("click", hideShareBanner);

    $("#search").addEventListener("input", (e) => {
      state.q = e.target.value;
      $("#searchClear").hidden = !state.q;
      renderGrid();
    });
    $("#searchClear").addEventListener("click", () => {
      $("#search").value = ""; state.q = ""; $("#searchClear").hidden = true; renderGrid();
    });

    $("#tabs").addEventListener("click", (e) => {
      const b = e.target.closest(".tab");
      if (!b) return;
      state.cat = b.dataset.cat;
      $$(".tab").forEach((t) => t.classList.toggle("is-on", t.dataset.cat === state.cat));
      renderGrid();
    });

    // 중간 쿠팡 배너 때문에 그리드가 둘로 나뉜다 — 두 그리드에 같은 처리를 건다
    [$("#grid"), $("#grid2")].filter(Boolean).forEach((gridEl) => {
      gridEl.addEventListener("click", (e) => {
        const card = e.target.closest(".card");
        if (!card) return;
        if (e.target.closest(".vol, .fx, .social")) return;
        toggleSound(card.dataset.id);
      });
      gridEl.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const card = e.target.closest(".card");
        if (!card) return;
        if (e.target.closest(".vol, .fx, .social")) return;
        e.preventDefault();
        toggleSound(card.dataset.id);
      });
      gridEl.addEventListener("input", (e) => {
        const slider = e.target.closest("input[data-vol]");
        if (!slider) return;
        setVolume(slider.dataset.vol, slider.value);
        slider.style.setProperty("--p", slider.value + "%");
      });
      // 슬라이더 위에서 카드 토글이 일어나지 않도록
      gridEl.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".vol, .fx, .social")) e.stopPropagation();
      });
    });

    $("#presetRow").addEventListener("click", (e) => {
      const b = e.target.closest(".preset");
      if (!b) return;
      const p = PRESET_RECIPES.find((x) => x.key === b.dataset.preset);
      if (!p) return;
      const isOn = b.classList.contains("is-on");
      if (isOn) { stopAll(); markActivePreset(null); toast(`‘${p.key}’ 정지`); return; }
      applyMix(p.items, { name: p.key });
    });

    $("#savePreset").addEventListener("click", saveCurrentPreset);
    $("#presetName").addEventListener("keydown", (e) => { if (e.key === "Enter") saveCurrentPreset(); });
    $("#savedList").addEventListener("click", (e) => {
      const load = e.target.closest("[data-load]");
      const del = e.target.closest("[data-del]");
      if (load) loadSaved(Number(load.dataset.load));
      if (del) deleteSaved(Number(del.dataset.del));
    });

    $("#masterVol").addEventListener("input", (e) => setMaster(e.target.value));
    $("#pauseAll").addEventListener("click", () => {
      if (anyPlaying()) pauseAll();
      else if (state.active.size) resumeAll();
      else toast("카드를 눌러 소리를 켜보세요");
    });

    $("#timerBtn").addEventListener("click", () => {
      if (state.timerEnd) { openTimer(); } else { openTimer(); }
    });
    $("#timerSheet").addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) closeTimer();
    });
    $$(".timer-chip").forEach((c) => c.addEventListener("click", () => startTimer(Number(c.dataset.min))));
    $("#startTimer").addEventListener("click", () => {
      const v = Number($("#customMin").value);
      if (!v || v < 1) { toast("1분 이상 입력해 주세요"); $("#customMin").focus(); return; }
      startTimer(v);
    });
    $("#customMin").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#startTimer").click(); });
    $("#cancelTimer").addEventListener("click", () => { cancelTimer(); closeTimer(); toast("수면 타이머를 취소했습니다"); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#timerSheet").hidden) closeTimer();
      if (e.key === "Escape" && !$("#statsSheet").hidden) closeStats();
      if (e.key === " " && e.target === document.body) {
        e.preventDefault();
        if (anyPlaying()) pauseAll(); else if (state.active.size) resumeAll();
      }
    });

    // 단일 집중 모드 패널 이벤트 (동적)
    $("#focusPanel").addEventListener("click", (e) => {
      const id = state.focusId;
      if (!id) return;
      if (e.target.closest("#focusPlay")) toggleSound(id);
      if (e.target.closest("#focusStop")) { stopSound(id); state.focusId = id; render(); }
      if (e.target.closest("#loopToggle")) {
        state.loop = !state.loop;
        const a = player(id); a.loop = state.loop;
        render();
        toast(`반복 ${state.loop ? "켜짐" : "꺼짐"}`);
      }
    });
    $("#focusPanel").addEventListener("input", (e) => {
      if (e.target.id === "focusVol") setVolume(state.focusId, e.target.value);
    });

    // 볼륨 슬라이더 채움 표시 초기화
    $$('input[type="range"]').forEach((r) => r.style.setProperty("--p", r.value + "%"));
  }

  /* ── 크레딧 ─────────────────────────────────────────── */
  function renderCredits() {
    $("#creditList").innerHTML = SOUNDS.map((s) => {
      if (s.generated) {
        return `<li>${s.name} — 이 사이트에서 합성한 30초 노이즈 루프 · CC0</li>`;
      }
      const lic = /^CC0/i.test(s.license) ? "CC0" : (/public/i.test(s.license) ? "퍼블릭 도메인" : s.license);
      const author = s.author && s.author !== "기록 없음" ? s.author : "익명";
      return `<li>${s.name} — ${author} · ${lic} · <a href="${s.page}" target="_blank" rel="noopener">원본</a></li>`;
    }).join("");
  }

  /* ── 하단 독 높이 동기화 ─────────────────────────────
     독은 폭에 따라 2~4줄로 감기고, 타이머가 돌면 한 줄이 더 늘어난다.
     실제 높이를 재서 --dock-real 에 넣어야 푸터가 가려지지 않는다. */
  function syncDockHeight() {
    const dock = $("#dock");
    if (!dock) return;
    const h = dock.getBoundingClientRect().height;
    if (h > 0) document.documentElement.style.setProperty("--dock-real", Math.round(h) + "px");
  }

  function watchDockHeight() {
    syncDockHeight();
    const dock = $("#dock");
    if (!dock) return;
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(syncDockHeight).observe(dock);
    }
    window.addEventListener("resize", syncDockHeight);
    window.addEventListener("orientationchange", () => setTimeout(syncDockHeight, 250));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncDockHeight).catch(() => {});

    // 화면 폭이 바뀌어 그리드 열 수가 달라지면 중간 배너 위치를 다시 잡는다
    let cols = gridColumns();
    let colsTimer;
    window.addEventListener("resize", () => {
      clearTimeout(colsTimer);
      colsTimer = setTimeout(() => {
        const next = gridColumns();
        if (next !== cols) { cols = next; renderGrid(); }
      }, 250);
    });
  }

  /* ── 시작 ───────────────────────────────────────────── */
  function init() {
    const savedTheme = store.get(KEY.theme, "dark");
    setTheme(savedTheme === "light" ? "light" : "dark", false);
    buildTabs();
    renderPresets();
    renderCredits();
    $$(".mode-btn").forEach((b) => {
      const on = b.dataset.mode === state.mode;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", String(on));
    });
    wire();
    wireMediaSession();
    watchDockHeight();
    setMaster(state.master);
    syncMeanderUI();
    renderStats();
    paintSortUI();
    paintFavs();
    // 인기순으로 보고 있는 중에 좋아요 수가 도착·변경되면 순서를 다시 그린다
    document.addEventListener("asmr:counts", () => { if (state.sort === "popular") renderGrid(); });
    statsTimer = setInterval(statsFlush, STATS_TICK_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) statsFlush();
      else if (audio.ctx && audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
    });
    window.addEventListener("pagehide", () => statsFlush());
    render();
    readSharedMix();
    updateMediaSession();
  }

  document.addEventListener("DOMContentLoaded", init);

  // 검증용 핸들 (브라우저 테스트에서 사용)
  window.__asmr = {
    state, players, player, SOUNDS, startSound, stopAll, setMode, startTimer, applyMix,
    setSort, toggleFav, paintFavs, visibleSounds, likesOf,
    setMeander, shareMix, mixURL, parseMix, applySharedMix, readSharedMix, effectiveVol,
    audio, fxChains, fxOf, setFx, routeAll, stats, statsFlush, renderStats,
    openStats, closeStats, resetStats,
  };
})();
