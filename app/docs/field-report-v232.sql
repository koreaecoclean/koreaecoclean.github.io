-- ============================================================
-- v2.32.0 — 현장 보고서 사진 → 전용 사진방 자동 등록 (2026-12-08)
--   실행 위치: Supabase 대시보드 → SQL Editor → RUN (여러 번 실행해도 안전)
--
--   · 기존 ecoclean_items(48행) · 기존 테이블/정책/함수는 **하나도 건드리지 않습니다.**
--   · 사진방 표(photo_room_items)에 kind='photo' 한 종류만 더합니다.
--       - 'record'   : 사진방 앱의 시작/종료 기록 (그대로)
--       - 'schedule' : 익일 일정 (그대로)
--       - 'photo'    : v2.32.0 — 현장 보고서 사진 1장 = 1건 (업체명 · 작업일 · 공정명 · 태그)
--   · 등록은 로그인한 관리 인원(kec_members, active)만 — 익명 접근 차단 원칙 그대로.
--   · 사진 파일은 이미 ecoclean-files 공개 버킷에 있으므로 업로드 권한(kec_grant_upload)과
--     충돌하지 않습니다. 여기서는 주소와 메타데이터만 표에 넣습니다.
-- ============================================================

-- 1) kind 제약에 'photo' 추가
alter table public.photo_room_items drop constraint if exists photo_room_items_kind_check;
alter table public.photo_room_items
  add constraint photo_room_items_kind_check check (kind in ('record', 'schedule', 'photo'));

-- 2) 사진방 앱의 저장 함수도 'photo' 를 받도록 (사용 표시 · 삭제에 씁니다)
create or replace function public.kec_photo_room_put(
  p_token text, p_kind text, p_id text, p_data jsonb
) returns jsonb language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
begin
  if not public.kec_photo_room_token(p_token) then
    raise exception 'photo room: unauthorized' using errcode = '28000';
  end if;
  if p_kind not in ('record', 'schedule', 'photo') then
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

-- 3) 보고서 사진 등록 — 로그인한 관리 인원만. 같은 사진(rp-보고서-사진id)은 덮어써 중복이 없습니다.
create or replace function public.kec_photo_room_push_report(p_records jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
declare
  v_uid uuid := auth.uid();
  v_ok boolean;
  v_item jsonb;
  v_id text;
  v_hash text;
  v_saved int := 0;
  v_skipped int := 0;
begin
  if v_uid is null then
    raise exception 'photo room: sign-in required' using errcode = '28000';
  end if;
  select exists (
    select 1 from public.kec_members m where m.user_id = v_uid and m.active
  ) into v_ok;
  if not coalesce(v_ok, false) then
    raise exception 'photo room: staff only' using errcode = '28000';
  end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception 'photo room: bad payload';
  end if;

  for v_item in select * from jsonb_array_elements(p_records) loop
    v_id := btrim(coalesce(v_item ->> 'id', ''));
    if v_id = '' or length(v_id) > 90 then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if jsonb_typeof(v_item -> 'data') <> 'object' then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_hash := btrim(coalesce(v_item ->> 'hash', ''));
    -- 같은 파일이 이미 다른 칸에 올라가 있으면 건너뜁니다(중복 등록 방지).
    if v_hash <> '' and exists (
      select 1 from public.photo_room_items p
       where p.kind = 'photo' and p.id <> v_id and p.data ->> 'hash' = v_hash
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    insert into public.photo_room_items (kind, id, data, updated_at)
    values ('photo', v_id, (v_item -> 'data') || jsonb_build_object('hash', v_hash), now())
    on conflict (kind, id) do update set data = excluded.data, updated_at = now();
    v_saved := v_saved + 1;
  end loop;

  return jsonb_build_object('ok', true, 'saved', v_saved, 'skipped', v_skipped);
end $fn$;

grant execute on function public.kec_photo_room_push_report(jsonb) to authenticated;

-- 확인용
-- select kind, count(*) from public.photo_room_items group by kind;
