-- ============================================================
-- 코리아 에코크린 — 전용 사진방 저장소 (2026-12-06)
--
--  · 기존 `public.ecoclean_items`(45행)와 그 정책·함수·트리거는 **하나도 건드리지 않습니다.**
--    사진방은 아래 새 테이블 3개만 씁니다. 지워도 기존 앱 데이터는 그대로입니다.
--  · 사진방은 '사진방 코드'를 한 번 넣은 기기만 읽고 씁니다.
--    (security definer 함수 + 세션 토큰 — 테이블 직접 접근은 anon·authenticated 모두 차단)
--  · 실행 위치: Supabase 대시보드 → SQL Editor → RUN. 여러 번 실행해도 안전합니다.
--
--  · 접속 코드는 이 파일에 적지 않습니다. 아래 'access_code' 값은 실행할 때
--    대표가 정한 코드로 바꿔 넣습니다. (코드 변경: update public.photo_room_settings ...)
-- ============================================================

-- 1) 사진방 기록·익일 일정 (한 행 = 기록 1건)
create table if not exists public.photo_room_items (
  kind text not null check (kind in ('record', 'schedule')),
  id text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
create index if not exists photo_room_items_updated_idx
  on public.photo_room_items (updated_at desc);

-- 2) 사진방 세션 (기기 1대 = 토큰 1개)
create table if not exists public.photo_room_sessions (
  token text primary key,
  label text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- 3) 사진방 설정 (접속 코드)
create table if not exists public.photo_room_settings (
  key text primary key,
  value text not null
);

-- 접속 코드: 실행 시 실제 값으로 바꿔 넣습니다.
insert into public.photo_room_settings (key, value)
values ('access_code', 'SET_ME')
on conflict (key) do nothing;

-- 4) 직접 접근 차단 — 모든 읽기·쓰기는 아래 함수로만
alter table public.photo_room_items    enable row level security;
alter table public.photo_room_sessions enable row level security;
alter table public.photo_room_settings enable row level security;
revoke all on public.photo_room_items    from anon, authenticated;
revoke all on public.photo_room_sessions from anon, authenticated;
revoke all on public.photo_room_settings from anon, authenticated;

-- 5) 함수
create or replace function public.kec_photo_room_token(p_token text)
returns boolean language sql stable security definer
set search_path = public, extensions, pg_temp as $fn$
  select exists (
    select 1 from public.photo_room_sessions s
     where s.token = coalesce(p_token, '') and s.expires_at > now()
  );
$fn$;

-- 코드 확인 → 기기 토큰 발급(365일)
create or replace function public.kec_photo_room_enter(p_code text, p_label text default '')
returns text language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
declare
  v_ok boolean;
  v_token text;
begin
  select (value = btrim(coalesce(p_code, ''))) into v_ok
    from public.photo_room_settings where key = 'access_code';
  if not coalesce(v_ok, false) then return ''; end if;

  delete from public.photo_room_sessions where expires_at < now() - interval '30 days';
  v_token := encode(gen_random_bytes(18), 'hex');
  insert into public.photo_room_sessions (token, label, expires_at)
  values (v_token, left(coalesce(p_label, ''), 60), now() + interval '365 days');
  return v_token;
end $fn$;

-- 최근 120일 기록·일정 읽기
create or replace function public.kec_photo_room_read(p_token text, p_days integer default 120)
returns jsonb language plpgsql stable security definer
set search_path = public, extensions, pg_temp as $fn$
begin
  if not public.kec_photo_room_token(p_token) then
    raise exception 'photo room: unauthorized' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', kind, 'id', id, 'data', data, 'updatedAt', updated_at
           ) order by updated_at)
      from public.photo_room_items
     where updated_at > now() - make_interval(days => greatest(1, least(365, coalesce(p_days, 120))))
  ), '[]'::jsonb);
end $fn$;

-- 한 건 저장(있으면 덮어쓰기) — 기록 id · 일정(날짜+담당자) id 라 서로 덮어쓰지 않습니다.
create or replace function public.kec_photo_room_put(
  p_token text, p_kind text, p_id text, p_data jsonb
) returns jsonb language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
begin
  if not public.kec_photo_room_token(p_token) then
    raise exception 'photo room: unauthorized' using errcode = '28000';
  end if;
  if p_kind not in ('record', 'schedule') then
    raise exception 'photo room: bad kind';
  end if;
  if coalesce(btrim(p_id), '') = '' or length(p_id) > 90 then
    raise exception 'photo room: bad id';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 20000 then
    raise exception 'photo room: bad data';
  end if;

  insert into public.photo_room_items (kind, id, data, updated_at)
  values (p_kind, btrim(p_id), p_data, now())
  on conflict (kind, id) do update set data = excluded.data, updated_at = now();

  return jsonb_build_object('ok', true, 'id', btrim(p_id));
end $fn$;

-- 한 건 지우기(잘못 올린 기록 정리)
create or replace function public.kec_photo_room_delete(p_token text, p_kind text, p_id text)
returns jsonb language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
begin
  if not public.kec_photo_room_token(p_token) then
    raise exception 'photo room: unauthorized' using errcode = '28000';
  end if;
  delete from public.photo_room_items where kind = p_kind and id = p_id;
  return jsonb_build_object('ok', true);
end $fn$;

-- 접속 코드 바꾸기(대표가 SQL Editor에서 실행)
-- update public.photo_room_settings set value = '새코드' where key = 'access_code';

grant execute on function public.kec_photo_room_token(text)                    to anon, authenticated;
grant execute on function public.kec_photo_room_enter(text, text)              to anon, authenticated;
grant execute on function public.kec_photo_room_read(text, integer)            to anon, authenticated;
grant execute on function public.kec_photo_room_put(text, text, text, jsonb)   to anon, authenticated;
grant execute on function public.kec_photo_room_delete(text, text, text)       to anon, authenticated;
