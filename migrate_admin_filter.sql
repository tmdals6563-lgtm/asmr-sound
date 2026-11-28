-- ASMR 소리 모음 — 댓글 금칙어 필터 + 관리자 페이지용 RPC (2026-11-28)
-- Supabase SQL Editor 에 그대로 붙여넣어 실행합니다. 여러 번 실행해도 안전합니다.
-- 이 파일에는 비밀 값이 없습니다(관리자 비밀번호 해시는 별도 비공개 SQL 로 넣습니다).

create extension if not exists pgcrypto;

/* ── 1. 금칙어 판정 함수 ────────────────────────────────────────────────
   사용자 입력(댓글 본문·닉네임)을 검사해 문제가 있으면 사유 코드를,
   문제가 없으면 null 을 돌려준다. 사유 코드: link | phone | profanity |
   adult | gambling | spam                                                  */

create or replace function public.asmr_comment_block_reason(p_body text)
returns text
language plpgsql
immutable
as $$
declare
  v        text;
  v_flat   text;   -- 공백·기호를 지운 검사용 본문 (ㅅ ㅂ 같은 우회 표기 대응)
  kw       text;
  v_profane text[] := array[
    '씨발','씨팔','씹할','쌍년','썅년','병신','븅신','빡대가리','지랄','좆','좃',
    '닥쳐','엠창','앰창','느금마','니애미','후장','똥꼬','걸레','창녀','창놈',
    '야동','야설','포르노','섹스','딸딸이','떡치','꼴려','정액','오르가즘','애액','육봉',
    '보지년','자지놈','미친놈','미친년','개같은','꺼져라'
  ];
  v_adult text[] := array[
    '조건만남','조건만남','조건녀','출장안마','룸싸롱','키스방','성인사이트','성인영상',
    '성매매','몸캠','딥페이크','야한영상','야한사진','노출사진','폰섹','섹파','원나잇'
  ];
  v_gamble text[] := array[
    '카지노','바카라','사설토토','스포츠토토','파워볼','먹튀','홀덤','슬롯머신','룰렛',
    '도박','토토사이트','배팅','포커게임','온라인카지노'
  ];
  v_spam text[] := array[
    '대출','카드깡','작업대출','불법광고','마약','필로폰','대마초','총판','오픈채팅',
    '텔레그램','리딩방','주식리딩','코인리딩','선물옵션','수익인증','고수익','원금보장',
    '부업알바','채팅알바','단기알바','고액알바','폰팅'
  ];
begin
  if p_body is null or btrim(p_body) = '' then
    return null;
  end if;

  v := lower(p_body);
  v_flat := regexp_replace(v, '[\s\.\-_·,~\*\|!?\(\)\[\]{}"''<>]+', '', 'g');

  -- ① 링크·도메인·메신저 초대 (스팸 링크)
  if v ~ '(https?:|www\.|://|bit\.ly|t\.me|tinyurl|open\.kakao|forms\.gle|s\.id/)'
     or v ~ '\m[a-z0-9][a-z0-9.\-]{0,40}\.(com|net|org|kr|xyz|top|ru|cn|io|me|link|shop|site|club|live|tv|info|biz|gg|ly|to|cc|us|app)\M' then
    return 'link';
  end if;

  -- ② 전화번호 모양 (광고·연락 유도)
  if v ~ '\m0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}\M'
     or v ~ '\m\d{3,4}[-. ]\d{3,4}[-. ]\d{4}\M' then
    return 'phone';
  end if;

  -- ③ 성인·불법·도박·대출 광고 키워드
  foreach kw in array v_adult loop
    if strpos(v_flat, kw) > 0 then return 'adult'; end if;
  end loop;
  foreach kw in array v_gamble loop
    if strpos(v_flat, kw) > 0 then return 'gambling'; end if;
  end loop;
  foreach kw in array v_spam loop
    if strpos(v_flat, kw) > 0 then return 'spam'; end if;
  end loop;

  -- ④ 한국어 욕설·비속어
  --    '시발'은 '시발점·시발역' 같은 정상 단어가 있어 먼저 걷어낸 뒤 검사한다
  v_flat := replace(v_flat, '시발점', '');
  v_flat := replace(v_flat, '시발역', '');
  v_flat := replace(v_flat, '시발지', '');
  if strpos(v_flat, '시발') > 0 or strpos(v_flat, 'ㅅㅂ') > 0 or strpos(v_flat, 'ㅆㅂ') > 0
     or strpos(v_flat, 'ㅂㅅ') > 0 or strpos(v_flat, 'ㅈㄹ') > 0 or strpos(v_flat, 'ㄲㅈ') > 0 then
    return 'profanity';
  end if;
  foreach kw in array v_profane loop
    if strpos(v_flat, kw) > 0 then return 'profanity'; end if;
  end loop;

  -- ⑤ 영어 욕설·성인 표현 (단어 경계로만 검사)
  if v ~ '\m(fuck|fck|fuk|shit|sh1t|bitch|bastard|asshole|dickhead|dick|cunt|whore|slut|pussy|nigg[a-z]*|faggot|porn|porno|xxx|nsfw|onlyfans|hentai|blowjob|handjob|dildo|escort)\M' then
    return 'profanity';
  end if;
  if v ~ '\m(casino|betting|gambling|bet365|baccarat|poker)\M' then
    return 'gambling';
  end if;

  return null;
end;
$$;

revoke execute on function public.asmr_comment_block_reason(text) from anon, authenticated, public;

/* ── 2. 댓글 작성 RPC — 서버 측 검증에 금칙어 차단 추가 ──────────────── */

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
  v_bad  text;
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

  -- 금칙어·스팸 링크 차단 (본문과 닉네임 모두)
  v_bad := asmr_comment_block_reason(v_body);
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'error', 'blocked', 'reason', v_bad);
  end if;
  v_bad := asmr_comment_block_reason(v_nick);
  if v_bad is not null then
    return jsonb_build_object('ok', false, 'error', 'blocked', 'reason', v_bad, 'field', 'nickname');
  end if;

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

grant execute on function public.asmr_comment_add(text, text, text, text) to anon, authenticated;

/* ── 3. 관리자 비밀 테이블 (RLS + 정책 없음, anon 접근 불가) ─────────────
   비밀번호는 솔트 + SHA-256 해시로만 저장한다. 평문은 어디에도 남기지 않는다. */

create table if not exists public.asmr_admin_secret (
  id         integer     primary key default 1 check (id = 1),
  salt       text        not null,
  hash       text        not null,
  updated_at timestamptz not null default now()
);

alter table public.asmr_admin_secret enable row level security;
revoke all on public.asmr_admin_secret from anon, authenticated;

/* 비밀번호 검증 — 내부 전용(anon 실행 권한 회수) */
create or replace function public.asmr_admin_ok(p_password text)
returns boolean
language sql
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.asmr_admin_secret s
    where s.id = 1
      and s.hash = encode(digest(s.salt || coalesce(p_password, ''), 'sha256'), 'hex')
  );
$$;

revoke execute on function public.asmr_admin_ok(text) from anon, authenticated, public;

/* ── 4. 관리자 RPC ───────────────────────────────────────────────────── */

-- 4-1. 댓글 목록 (recent: 최신순 / reported: 신고 많은 순)
create or replace function public.admin_comments_list(
  p_password text,
  p_mode     text default 'recent',
  p_limit    integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_limit  integer;
  v_rows   jsonb;
  v_sum    jsonb;
  v_mode   text;
begin
  if not asmr_admin_ok(p_password) then
    perform pg_sleep(0.4);   -- 무차별 대입을 느리게
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;

  v_mode  := case when p_mode = 'reported' then 'reported' else 'recent' end;
  v_limit := greatest(1, least(coalesce(p_limit, 100), 300));

  select jsonb_agg(
           jsonb_build_object(
             'id', t.id, 'sound_id', t.sound_id, 'nickname', t.nickname,
             'body', t.body, 'created_at', t.created_at,
             'reports', t.report_count, 'hidden', t.hidden
           ) order by t.ord desc, t.created_at desc)
    into v_rows
  from (
    select c.id, c.sound_id, c.nickname, c.body, c.created_at, c.report_count, c.hidden,
           case when v_mode = 'reported' then c.report_count else 0 end as ord
    from public.asmr_comments c
    where v_mode <> 'reported' or c.report_count > 0
    order by ord desc, c.created_at desc
    limit v_limit
  ) t;

  select jsonb_build_object(
           'total',    (select count(*) from public.asmr_comments),
           'hidden',   (select count(*) from public.asmr_comments where hidden),
           'reported', (select count(*) from public.asmr_comments where report_count > 0)
         )
    into v_sum;

  return jsonb_build_object(
    'ok', true,
    'mode', v_mode,
    'comments', coalesce(v_rows, '[]'::jsonb),
    'summary', v_sum
  );
end;
$$;

-- 4-2. 숨김 / 복구
create or replace function public.admin_comment_set_hidden(
  p_password text,
  p_id       uuid,
  p_hidden   boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hide boolean := coalesce(p_hidden, true);
begin
  if not asmr_admin_ok(p_password) then
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;

  update public.asmr_comments set hidden = v_hide where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'hidden', v_hide);
end;
$$;

-- 4-3. 영구 삭제 (신고 기록도 함께 지워짐 — on delete cascade)
create or replace function public.admin_comment_delete(
  p_password text,
  p_id       uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not asmr_admin_ok(p_password) then
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;

  delete from public.asmr_comments where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 4-4. 신고 초기화 (신고 기록 삭제 + 신고 수 0 + 다시 공개)
create or replace function public.admin_reports_clear(
  p_password text,
  p_id       uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_exists boolean;
begin
  if not asmr_admin_ok(p_password) then
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'error', 'auth');
  end if;

  select exists (select 1 from public.asmr_comments where id = p_id) into v_exists;
  if not v_exists then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  delete from public.asmr_reports where comment_id = p_id;
  update public.asmr_comments
     set report_count = 0, hidden = false
   where id = p_id;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.admin_comments_list(text, text, integer)   to anon, authenticated;
grant execute on function public.admin_comment_set_hidden(text, uuid, boolean) to anon, authenticated;
grant execute on function public.admin_comment_delete(text, uuid)            to anon, authenticated;
grant execute on function public.admin_reports_clear(text, uuid)             to anon, authenticated;
