-- ASMR 소리 모음 — 좋아요 · 댓글 · 신고 스키마 (Supabase / Postgres)
-- 2026-11-28 · 새 Supabase 프로젝트에 그대로 붙여넣어 실행하면 됩니다.
-- 이 파일에는 비밀 키가 없습니다(공개 저장소에 올라가도 안전).
--
-- 설계 원칙
--  * 테이블은 anon 에게 직접 열지 않는다(RLS 켜고 정책 없음 + 권한 회수).
--  * 모든 읽기/쓰기는 security definer 함수(RPC)로만 처리해, 기기 토큰 위조로
--    남의 데이터를 지우거나 기기 ID를 훑는 일을 막는다.
--  * 서버 쪽에서 글자 수·빈 입력·연속 작성 쿨다운·신고 중복을 검사한다.

create extension if not exists pgcrypto;

/* ── 테이블 ───────────────────────────────────────────── */

create table if not exists public.asmr_likes (
  sound_id   text        not null,
  device_id  text        not null,
  created_at timestamptz not null default now(),
  primary key (sound_id, device_id)
);

create table if not exists public.asmr_comments (
  id           uuid        primary key default gen_random_uuid(),
  sound_id     text        not null,
  nickname     text        not null default '익명',
  body         text        not null,
  device_id    text        not null,
  created_at   timestamptz not null default now(),
  report_count integer     not null default 0,
  hidden       boolean     not null default false
);

create index if not exists asmr_comments_sound_idx  on public.asmr_comments (sound_id, created_at desc);
create index if not exists asmr_comments_device_idx on public.asmr_comments (device_id, created_at desc);

create table if not exists public.asmr_reports (
  comment_id uuid        not null references public.asmr_comments(id) on delete cascade,
  device_id  text        not null,
  created_at timestamptz not null default now(),
  primary key (comment_id, device_id)
);

alter table public.asmr_likes    enable row level security;
alter table public.asmr_comments enable row level security;
alter table public.asmr_reports  enable row level security;

revoke all on public.asmr_likes    from anon, authenticated;
revoke all on public.asmr_comments from anon, authenticated;
revoke all on public.asmr_reports  from anon, authenticated;

/* ── 공통 검사 ────────────────────────────────────────── */

create or replace function public.asmr_valid_device(p_device text)
returns boolean
language sql immutable
as $$
  select p_device is not null
     and length(p_device) between 8 and 64
     and p_device ~ '^[A-Za-z0-9_-]+$';
$$;

create or replace function public.asmr_valid_sound(p_sound text)
returns boolean
language sql immutable
as $$
  select p_sound is not null
     and length(p_sound) between 2 and 40
     and p_sound ~ '^[a-z0-9-]+$';
$$;

/* ── 집계: 소리별 좋아요·댓글 수 ──────────────────────── */

create or replace function public.asmr_counts()
returns table (sound_id text, likes integer, comments integer)
language sql
security definer
set search_path = public
as $$
  select s.sound_id,
         (select count(*)::int from asmr_likes l where l.sound_id = s.sound_id)      as likes,
         (select count(*)::int from asmr_comments c where c.sound_id = s.sound_id
            and not c.hidden)                                                         as comments
  from (select sound_id from asmr_likes
        union
        select sound_id from asmr_comments where not hidden) s;
$$;

/* ── 내(기기) 좋아요 목록 ─────────────────────────────── */

create or replace function public.asmr_my_likes(p_device text)
returns text[]
language sql
security definer
set search_path = public
as $$
  select coalesce(array_agg(sound_id order by sound_id), '{}')
  from asmr_likes
  where device_id = p_device and asmr_valid_device(p_device);
$$;

/* ── 좋아요 토글 ──────────────────────────────────────── */

create or replace function public.asmr_like_toggle(p_sound text, p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_liked boolean;
  v_count integer;
begin
  if not asmr_valid_device(p_device) then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;
  if not asmr_valid_sound(p_sound) then
    return jsonb_build_object('ok', false, 'error', 'bad_sound');
  end if;

  if exists (select 1 from asmr_likes where sound_id = p_sound and device_id = p_device) then
    delete from asmr_likes where sound_id = p_sound and device_id = p_device;
    v_liked := false;
  else
    -- 한 기기당 좋아요 상한 (스크립트 남용 방지)
    if (select count(*) from asmr_likes where device_id = p_device) >= 200 then
      return jsonb_build_object('ok', false, 'error', 'too_many');
    end if;
    insert into asmr_likes (sound_id, device_id) values (p_sound, p_device)
    on conflict do nothing;
    v_liked := true;
  end if;

  select count(*) into v_count from asmr_likes where sound_id = p_sound;
  return jsonb_build_object('ok', true, 'liked', v_liked, 'likes', v_count);
end;
$$;

/* ── 댓글 목록 (최신 100개, 숨김 제외) ────────────────── */

create or replace function public.asmr_comments_list(p_sound text, p_device text default null)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
           jsonb_agg(jsonb_build_object(
             'id', t.id,
             'nickname', t.nickname,
             'body', t.body,
             'created_at', t.created_at,
             'reports', t.report_count,
             'mine', t.device_id is not distinct from p_device
           ) order by t.created_at),
           '[]'::jsonb)
  from (
    select c.id, c.nickname, c.body, c.created_at, c.report_count, c.device_id
    from asmr_comments c
    where c.sound_id = p_sound and not c.hidden and asmr_valid_sound(p_sound)
    order by c.created_at desc
    limit 100
  ) t;
$$;

/* ── 댓글 작성 ────────────────────────────────────────── */

create or replace function public.asmr_comment_add(
  p_sound text,
  p_device text,
  p_nickname text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nick text;
  v_body text;
  v_row  asmr_comments;
  v_last timestamptz;
  v_cnt  integer;
begin
  if not asmr_valid_device(p_device) then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;
  if not asmr_valid_sound(p_sound) then
    return jsonb_build_object('ok', false, 'error', 'bad_sound');
  end if;

  v_body := btrim(replace(replace(coalesce(p_body, ''), E'\r', ''), E'\t', ' '));
  if v_body = '' then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if length(v_body) > 300 then
    return jsonb_build_object('ok', false, 'error', 'too_long', 'limit', 300);
  end if;

  v_nick := btrim(coalesce(p_nickname, ''));
  if v_nick = '' then v_nick := '익명'; end if;
  if length(v_nick) > 20 then v_nick := left(v_nick, 20); end if;

  -- 도배 방지 1: 같은 기기 10초 쿨다운
  select max(created_at) into v_last from asmr_comments where device_id = p_device;
  if v_last is not null and now() - v_last < interval '10 seconds' then
    return jsonb_build_object(
      'ok', false, 'error', 'cooldown',
      'wait', ceil(extract(epoch from (interval '10 seconds' - (now() - v_last))))::int
    );
  end if;

  -- 도배 방지 2: 기기당 1시간 20건
  select count(*) into v_cnt from asmr_comments
   where device_id = p_device and created_at > now() - interval '1 hour';
  if v_cnt >= 20 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  -- 도배 방지 3: 소리 하나당 1시간 150건 (여러 기기로 몰아치는 경우)
  select count(*) into v_cnt from asmr_comments
   where sound_id = p_sound and created_at > now() - interval '1 hour';
  if v_cnt >= 150 then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;

  insert into asmr_comments (sound_id, nickname, body, device_id)
  values (p_sound, v_nick, v_body, p_device)
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'comment', jsonb_build_object(
      'id', v_row.id,
      'nickname', v_row.nickname,
      'body', v_row.body,
      'created_at', v_row.created_at,
      'reports', 0
    )
  );
end;
$$;

/* ── 신고 (기기당 댓글 1회, 3회 누적 시 자동 숨김) ────── */

create or replace function public.asmr_report(p_comment uuid, p_device text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner  text;
  v_cnt    integer;
  v_hidden boolean;
begin
  if not asmr_valid_device(p_device) then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;

  select device_id into v_owner from asmr_comments where id = p_comment;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_owner = p_device then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;

  insert into asmr_reports (comment_id, device_id) values (p_comment, p_device)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'already');
  end if;

  update asmr_comments
     set report_count = report_count + 1
   where id = p_comment
  returning report_count into v_cnt;

  v_hidden := v_cnt >= 3;
  if v_hidden then
    update asmr_comments set hidden = true where id = p_comment;
  end if;

  return jsonb_build_object('ok', true, 'reports', v_cnt, 'hidden', v_hidden);
end;
$$;

/* ── 내가 신고한 댓글 목록 ────────────────────────────── */

create or replace function public.asmr_my_reports(p_device text)
returns uuid[]
language sql
security definer
set search_path = public
as $$
  select coalesce(array_agg(comment_id), '{}')
  from asmr_reports
  where device_id = p_device and asmr_valid_device(p_device);
$$;

/* ── 실행 권한: anon 은 RPC 만 ────────────────────────── */

grant execute on function public.asmr_counts()                       to anon, authenticated;
grant execute on function public.asmr_my_likes(text)                 to anon, authenticated;
grant execute on function public.asmr_like_toggle(text, text)        to anon, authenticated;
grant execute on function public.asmr_comments_list(text, text)      to anon, authenticated;
grant execute on function public.asmr_comment_add(text, text, text, text) to anon, authenticated;
grant execute on function public.asmr_report(uuid, text)             to anon, authenticated;
grant execute on function public.asmr_my_reports(text)               to anon, authenticated;

revoke execute on function public.asmr_valid_device(text) from anon, authenticated, public;
revoke execute on function public.asmr_valid_sound(text)  from anon, authenticated, public;
