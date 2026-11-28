/* ASMR 소리 모음 — 좋아요 · 댓글 · 신고 (Supabase RPC 연동, 2026-11-28)
   · 기기마다 익명 토큰(localStorage)을 만들어 좋아요/신고 중복을 막습니다.
   · 사용자가 쓴 글은 textContent 로만 그려 XSS 를 막습니다.
   · 서버(Postgres 함수)가 글자 수·빈 입력·연속 작성·신고 중복을 다시 검사합니다. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const CFG = window.ASMR_DB || null;
  const LKEY = { device: "asmr.device_v1", nick: "asmr.nick_v1", likes: "asmr.likes_v1" };
  const MAX_LEN = 300;
  const COOLDOWN_MS = 10000;

  const store = {
    get(k, fb) {
      try { const v = localStorage.getItem(k); return v === null ? fb : v; }
      catch { return fb; }
    },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  const state = {
    ready: false,          // 서버 연결 성공 여부
    counts: new Map(),     // sound_id -> { likes, comments }
    mine: new Set(),       // 이 기기가 좋아요한 sound_id
    reports: new Set(),    // 이 기기가 신고한 댓글 id
    cur: null,             // 댓글 시트에 열린 sound_id
    busy: false,
    liking: new Set(),
    cooldownUntil: 0,
    toastTimer: null,
  };

  /* ── 기기 토큰 ───────────────────────────────────────── */
  function randToken(n) {
    const a = new Uint8Array(Math.ceil(n / 2));
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, n);
  }

  let deviceCache = "";
  function deviceId() {
    if (deviceCache) return deviceCache;
    let id = store.get(LKEY.device, "");
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(id || ""))) {
      id = "d" + randToken(24);
      store.set(LKEY.device, id);
    }
    deviceCache = id;
    return id;
  }

  /* ── 공통 ────────────────────────────────────────────── */
  function soundOf(id) {
    if (typeof SOUNDS === "undefined") return null;
    return SOUNDS.find((s) => s.id === id) || null;
  }

  function toast(msg) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("is-on"), 2400);
  }

  function nfmt(n) {
    const v = Number(n) || 0;
    return v > 999 ? "999+" : String(v);
  }

  /* app.js(인기순 정렬)에 좋아요 수가 바뀌었음을 알린다 */
  function announceCounts() {
    try { document.dispatchEvent(new CustomEvent("asmr:counts")); } catch (e) {}
  }

  function relTime(iso) {
    const t = Date.parse(iso);
    if (!t) return "";
    const d = Math.max(0, Date.now() - t);
    const m = Math.floor(d / 60000);
    if (m < 1) return "방금 전";
    if (m < 60) return m + "분 전";
    const h = Math.floor(m / 60);
    if (h < 24) return h + "시간 전";
    const day = Math.floor(h / 24);
    if (day < 7) return day + "일 전";
    const dt = new Date(t);
    return (dt.getMonth() + 1) + "월 " + dt.getDate() + "일";
  }

  async function rpc(fn, args) {
    if (!CFG) throw new Error("nodb");
    const res = await fetch(CFG.url + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: JSON.stringify(args || {}),
    });
    if (!res.ok) throw new Error("http_" + res.status);
    return res.json();
  }

  /* ── 카드·플레이어 그리기 ────────────────────────────── */
  function paint() {
    $$("[data-like]").forEach((btn) => {
      const id = btn.dataset.like;
      const c = state.counts.get(id) || { likes: 0, comments: 0 };
      const on = state.mine.has(id);
      const s = soundOf(id);
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", String(on));
      btn.setAttribute("aria-label", (s ? s.name : "이 소리") + " 좋아요" + (on ? " 취소" : "") + " — 현재 " + c.likes + "개");
      const num = $("[data-like-count]", btn);
      if (num && num.textContent !== nfmt(c.likes)) num.textContent = nfmt(c.likes);
      btn.classList.toggle("is-off", !state.ready);
    });
    $$("[data-comments]").forEach((btn) => {
      const id = btn.dataset.comments;
      const c = state.counts.get(id) || { likes: 0, comments: 0 };
      const s = soundOf(id);
      const num = $("[data-comment-count]", btn);
      if (num && num.textContent !== nfmt(c.comments)) num.textContent = nfmt(c.comments);
      btn.setAttribute("aria-label", (s ? s.name : "이 소리") + " 댓글 " + c.comments + "개 보기");
      btn.classList.toggle("is-off", !state.ready);
    });
  }

  function bumpComments(id, delta) {
    const c = state.counts.get(id) || { likes: 0, comments: 0 };
    c.comments = Math.max(0, c.comments + delta);
    state.counts.set(id, c);
    paint();
  }

  /* ── 좋아요 ──────────────────────────────────────────── */
  async function toggleLike(id) {
    if (!state.ready) { toast("좋아요 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요"); return; }
    if (state.liking.has(id)) return;
    state.liking.add(id);

    const prevMine = state.mine.has(id);
    const prev = { ...(state.counts.get(id) || { likes: 0, comments: 0 }) };
    // 먼저 화면부터 바꿔 반응을 즉시 보여 준다
    if (prevMine) state.mine.delete(id); else state.mine.add(id);
    state.counts.set(id, { ...prev, likes: Math.max(0, prev.likes + (prevMine ? -1 : 1)) });
    paint();

    try {
      const r = await rpc("asmr_like_toggle", { p_sound: id, p_device: deviceId() });
      if (!r || !r.ok) throw new Error(r && r.error);
      if (r.liked) state.mine.add(id); else state.mine.delete(id);
      state.counts.set(id, { likes: r.likes, comments: prev.comments });
      paint();
    } catch (e) {
      // 되돌리기
      if (prevMine) state.mine.add(id); else state.mine.delete(id);
      state.counts.set(id, prev);
      paint();
      toast("좋아요를 저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      state.liking.delete(id);
      announceCounts();
    }
  }

  /* ── 댓글 시트 ───────────────────────────────────────── */
  function openComments(id) {
    const s = soundOf(id);
    state.cur = id;
    $("#commentsTitle").textContent = "💬 " + (s ? s.name : "댓글");
    $("#commentsDesc").textContent = s
      ? "‘" + s.name + "’에 남긴 한 줄 생각 · 닉네임을 비우면 익명으로 올라갑니다"
      : "이 소리에 남긴 한 줄 생각 · 닉네임을 비우면 익명으로 올라갑니다";
    $("#commentNick").value = store.get(LKEY.nick, "");
    $("#commentBody").value = "";
    $("#commentMsg").textContent = "";
    $("#commentList").replaceChildren();
    $("#commentEmpty").hidden = true;
    updateCounter();
    $("#commentsSheet").hidden = false;
    loadComments(id);
    setTimeout(() => {
      const f = $("#commentBody");
      if (f) f.focus({ preventScroll: true });
    }, 120);
  }

  function closeComments() {
    $("#commentsSheet").hidden = true;
    state.cur = null;
  }

  function updateCounter() {
    const v = $("#commentBody").value;
    $("#commentCounter").textContent = v.length + " / " + MAX_LEN;
  }

  function msg(text) {
    const el = $("#commentMsg");
    if (el) el.textContent = text || "";
  }

  async function loadComments(id) {
    const list = $("#commentList");
    const empty = $("#commentEmpty");
    empty.hidden = true;
    const loading = document.createElement("li");
    loading.className = "comment-state";
    loading.textContent = state.ready ? "댓글을 불러오는 중…" : "댓글 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
    list.replaceChildren(loading);
    if (!state.ready) return;

    try {
      const rows = await rpc("asmr_comments_list", { p_sound: id, p_device: deviceId() });
      if (state.cur !== id) return;   // 그사이 다른 소리를 열었다
      list.replaceChildren();
      const arr = Array.isArray(rows) ? rows : [];
      arr.forEach((c) => list.appendChild(commentItem(c)));
      empty.hidden = arr.length > 0;
      if (!arr.length) {
        const li = document.createElement("li");
        li.className = "comment-state";
        li.textContent = "아직 댓글이 없어요. 첫 댓글을 남겨 보세요.";
        list.replaceChildren(li);
        empty.hidden = true;
      }
    } catch (e) {
      const li = document.createElement("li");
      li.className = "comment-state";
      li.textContent = "댓글을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
      list.replaceChildren(li);
    }
  }

  function commentItem(c) {
    const li = document.createElement("li");
    li.className = "comment";
    li.dataset.cid = c.id;

    const head = document.createElement("div");
    head.className = "comment-head";

    const nick = document.createElement("strong");
    nick.className = "comment-nick";
    nick.textContent = c.nickname || "익명";

    const time = document.createElement("time");
    time.className = "comment-time";
    time.dateTime = c.created_at || "";
    time.textContent = relTime(c.created_at);

    head.append(nick, time);

    if (!c.mine) {
      const rep = document.createElement("button");
      rep.type = "button";
      rep.className = "comment-report";
      rep.dataset.report = c.id;
      const done = state.reports.has(c.id);
      rep.textContent = done ? "신고됨" : "신고";
      rep.disabled = done;
      head.appendChild(rep);
    }

    const body = document.createElement("p");
    body.className = "comment-body";
    body.textContent = c.body;    // 사용자 입력은 항상 textContent

    li.append(head, body);
    return li;
  }

  async function submitComment(ev) {
    if (ev) ev.preventDefault();
    if (state.busy) return;
    if (!state.ready) { msg("댓글 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."); return; }

    const body = $("#commentBody").value.trim();
    const nick = $("#commentNick").value.trim();
    if (!body) { msg("댓글 내용을 입력해 주세요."); $("#commentBody").focus(); return; }
    if (body.length > MAX_LEN) { msg(MAX_LEN + "자까지 쓸 수 있어요."); return; }
    const wait = state.cooldownUntil - Date.now();
    if (wait > 0) { msg("연속으로 쓰기엔 너무 빨라요. " + Math.ceil(wait / 1000) + "초 뒤에 다시 시도해 주세요."); return; }

    state.busy = true;
    const btn = $("#commentSubmit");
    btn.disabled = true;
    btn.textContent = "올리는 중…";
    msg("");

    try {
      const r = await rpc("asmr_comment_add", {
        p_sound: state.cur,
        p_device: deviceId(),
        p_nickname: nick,
        p_body: body,
      });
      if (!r || !r.ok) {
        if (r && r.error === "blocked") {
          if (r.field === "nickname") {
            msg("닉네임에 쓸 수 없는 표현(링크·광고·욕설 등)이 들어 있어 등록할 수 없어요.");
            return;
          }
          const why = {
            link: "링크(주소)가 들어간 댓글은 등록할 수 없어요. 스팸 방지를 위해 자동으로 막고 있어요.",
            phone: "전화번호로 보이는 숫자가 들어 있어 등록할 수 없어요.",
            profanity: "욕설·비속어가 들어 있어 등록할 수 없어요. 서로 존중하는 말로 남겨 주세요.",
            adult: "성인·불법 광고로 보이는 표현이 있어 등록할 수 없어요.",
            gambling: "도박·대출 같은 광고성 표현이 있어 등록할 수 없어요.",
            spam: "광고성 문구가 들어 있어 등록할 수 없어요.",
          };
          msg(why[r.reason] || "쓸 수 없는 표현이 들어 있어 등록할 수 없어요. 다른 말로 남겨 주세요.");
          return;
        }
        const map = {
          empty: "댓글 내용을 입력해 주세요.",
          too_long: MAX_LEN + "자까지 쓸 수 있어요.",
          cooldown: "연속으로 쓰기엔 너무 빨라요. " + ((r && r.wait) || 10) + "초 뒤에 다시 시도해 주세요.",
          too_many: "오늘 너무 많은 댓글을 남겼어요. 잠시 후 다시 시도해 주세요.",
          busy: "지금 댓글이 많아 잠시 저장이 막혀 있어요. 조금 뒤에 다시 시도해 주세요.",
          bad_device: "브라우저 저장소가 막혀 있어 댓글을 남길 수 없어요. 사이트 데이터를 허용해 주세요.",
        };
        msg(map[(r && r.error) || ""] || "댓글을 올리지 못했어요. 잠시 후 다시 시도해 주세요.");
        if (r && r.error === "cooldown") state.cooldownUntil = Date.now() + ((r.wait || 10) * 1000);
        return;
      }

      store.set(LKEY.nick, nick);
      state.cooldownUntil = Date.now() + COOLDOWN_MS;

      const item = commentItem({ ...r.comment, mine: true });
      const list = $("#commentList");
      const placeholder = $(".comment-state", list);
      if (placeholder) list.replaceChildren();
      list.prepend(item);
      $("#commentEmpty").hidden = true;
      bumpComments(state.cur, 1);
      $("#commentBody").value = "";
      updateCounter();
      toast("댓글을 남겼어요");
    } catch (e) {
      msg("댓글을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.");
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.textContent = "등록";
    }
  }

  async function reportComment(id) {
    if (!state.ready) { toast("신고를 접수하려면 연결이 필요해요"); return; }
    const btn = $('[data-report="' + id + '"]');
    if (btn) btn.disabled = true;
    try {
      const r = await rpc("asmr_report", { p_comment: id, p_device: deviceId() });
      if (r && r.ok) {
        state.reports.add(id);
        if (btn) { btn.textContent = "신고됨"; btn.disabled = true; }
        if (r.hidden) {
          const li = $('[data-cid="' + id + '"]');
          if (li) li.remove();
          if (state.cur) bumpComments(state.cur, -1);
          toast("신고가 쌓여 이 댓글을 가렸어요");
        } else {
          toast("신고했어요. 운영자가 확인합니다");
        }
      } else {
        const map = {
          self: "내 댓글은 신고할 수 없어요",
          already: "이미 신고한 댓글이에요",
          not_found: "이미 지워진 댓글이에요",
        };
        toast(map[(r && r.error) || ""] || "신고를 접수하지 못했어요");
        if (btn) btn.disabled = (r && r.error === "already");
      }
    } catch (e) {
      toast("신고를 접수하지 못했어요. 잠시 후 다시 시도해 주세요");
      if (btn) btn.disabled = false;
    }
  }

  /* ── 이벤트 ──────────────────────────────────────────── */
  function bind() {
    // 카드 클릭(재생 토글)보다 먼저 잡아야 하므로 capture 단계에서 처리한다
    document.addEventListener("click", (e) => {
      const like = e.target.closest("[data-like]");
      if (like) {
        e.preventDefault();
        e.stopPropagation();
        toggleLike(like.dataset.like);
        return;
      }
      const cm = e.target.closest("[data-comments]");
      if (cm) {
        e.preventDefault();
        e.stopPropagation();
        openComments(cm.dataset.comments);
        return;
      }
    }, true);

    document.addEventListener("click", (e) => {
      const rep = e.target.closest("[data-report]");
      if (rep && !rep.disabled) {
        e.preventDefault();
        e.stopPropagation();
        reportComment(rep.dataset.report);
      }
    }, true);

    const sheet = $("#commentsSheet");
    if (sheet) {
      sheet.addEventListener("click", (e) => {
        if (e.target.closest("[data-close]")) closeComments();
      });
      sheet.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { e.stopPropagation(); closeComments(); }
      });
    }

    const form = $("#commentForm");
    if (form) form.addEventListener("submit", submitComment);

    const bodyEl = $("#commentBody");
    if (bodyEl) {
      bodyEl.addEventListener("input", () => { updateCounter(); if ($("#commentMsg").textContent) msg(""); });
      bodyEl.addEventListener("keydown", (e) => {
        // Enter 로 등록, Shift+Enter 는 줄바꿈
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          submitComment();
        }
      });
    }

    // app.js 가 그리드를 다시 그리면 새 버튼에 현재 숫자를 다시 칠한다
    const targets = ["#grid", "#grid2", "#focusPanel"].map((s) => $(s)).filter(Boolean);
    if (typeof MutationObserver === "function") {
      const mo = new MutationObserver(() => paint());
      targets.forEach((t) => mo.observe(t, { childList: true, subtree: true }));
    }
  }

  async function init() {
    bind();
    if (!CFG) { paint(); return; }
    try {
      const dev = deviceId();
      const [counts, mine] = await Promise.all([
        rpc("asmr_counts"),
        rpc("asmr_my_likes", { p_device: dev }),
      ]);
      (Array.isArray(counts) ? counts : []).forEach((r) => {
        state.counts.set(r.sound_id, { likes: r.likes || 0, comments: r.comments || 0 });
      });
      (Array.isArray(mine) ? mine : []).forEach((id) => state.mine.add(id));
      state.ready = true;
    } catch (e) {
      state.ready = false;
    }
    paint();
    announceCounts();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  /* app.js(인기순 정렬)가 좋아요 수를 읽어 갈 수 있게 노출한다 */
  window.__asmrSocial = {
    likes(id) { const c = state.counts.get(id); return c ? Number(c.likes) || 0 : 0; },
    comments(id) { const c = state.counts.get(id); return c ? Number(c.comments) || 0 : 0; },
    isReady() { return state.ready; },
  };
})();
