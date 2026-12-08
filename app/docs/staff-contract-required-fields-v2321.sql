-- ============================================================
-- v2.32.1 — 직원 도급계약서 “필수 항목 없이 체결” 서버 차단
--   실행 위치: Supabase 대시보드 → SQL Editor (한 번만 실행)
--   ⚠️ 2026-12-08 라이브 확인: 아직 실행되지 않았습니다.
--      (빈 값 + status=signed INSERT 가 201로 통과 — 앱 저장 경로만 막혀 있음)
--      v2.33 의 [무효 처리] 흐름과 함께 써도 됩니다(무효 = signed 가 아닌 상태로 바뀌는 UPDATE 라 통과).
--   · 앱 화면(quote-contract.js)에 들어간 검증을 **서버에서 한 번 더** 막습니다.
--     구버전 캐시 · 다른 기기 · 대기열 재전송처럼 화면을 우회하는 경로까지 막힙니다.
--   · 기존 ecoclean_items 행(48행)은 건드리지 않습니다.
--     트리거는 “앞으로 새로 체결(status='signed')되는 순간”에만 검사합니다.
--     이미 체결된 계약서를 고치는 UPDATE 는 막지 않습니다(값을 채우는 정정 허용).
--   · 여러 번 실행해도 안전합니다(create or replace / drop trigger if exists).
--
--   필수 항목
--     공통        : 성명 · 연락처 · 주소 · 서명
--     사업자(business) : 상호 · 사업자등록번호 10자리 · 사업장 주소
--     그 외(프리랜서 3.3% · 도급) : 주민등록번호 13자리 · 주소(사업장이 없으면 자택)
--
--   되돌리기:
--     drop trigger if exists kec_guard_staff_contract on public.ecoclean_items;
--     drop function if exists public.kec_guard_staff_contract();
-- ============================================================

create or replace function public.kec_guard_staff_contract()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp as $fn$
declare
  d        jsonb;
  business boolean;
  missing  text[] := array[]::text[];
  digits   text;
begin
  if new.collection is distinct from 'staffContracts' then
    return new;
  end if;

  -- 앞으로 체결되는 순간에만 검사합니다.
  if coalesce(new.data->>'status', '') <> 'signed' then
    return new;
  end if;
  if tg_op = 'UPDATE' and coalesce(old.data->>'status', '') = 'signed' then
    return new; -- 이미 체결된 계약서의 수정(정정)은 막지 않습니다.
  end if;

  d := new.data;
  business := coalesce(d->>'settlementType', '') = 'business';

  if coalesce(btrim(d->>'name'), '') = '' then
    missing := missing || '성명'::text;
  end if;

  digits := regexp_replace(coalesce(d->>'phone', ''), '[^0-9]', '', 'g');
  if length(digits) < 9 then
    missing := missing || '연락처'::text;
  end if;

  if coalesce(btrim(d->>'address'), '') = '' then
    missing := missing || (case when business then '사업장 주소' else '주소(사업장이 없으면 자택)' end);
  end if;

  if coalesce(d->>'signature', '') = '' then
    missing := missing || '서명'::text;
  end if;

  if business then
    if coalesce(btrim(d->>'companyName'), '') = '' then
      missing := missing || '상호'::text;
    end if;
    digits := regexp_replace(coalesce(d->>'bizNumber', ''), '[^0-9]', '', 'g');
    if length(digits) <> 10 then
      missing := missing || '사업자등록번호(10자리)'::text;
    end if;
  else
    digits := regexp_replace(coalesce(d->>'residentId', ''), '[^0-9]', '', 'g');
    if length(digits) <> 13 then
      missing := missing || '주민등록번호(13자리)'::text;
    end if;
  end if;

  if array_length(missing, 1) is not null then
    raise exception '계약 필수 항목이 비어 있어 체결할 수 없습니다: %', array_to_string(missing, ', ')
      using errcode = '23514',
            hint = '직원 화면에서 해당 항목을 입력하고 동의에 체크한 뒤 다시 서명해 주세요.';
  end if;

  return new;
end $fn$;

drop trigger if exists kec_guard_staff_contract on public.ecoclean_items;
create trigger kec_guard_staff_contract
  before insert or update on public.ecoclean_items
  for each row execute function public.kec_guard_staff_contract();

-- ============================================================
-- 자체 점검 — 이 블록을 실행하면 결과 창에 ok/FAIL 이 찍힙니다.
--   모두 ok 여야 정상입니다. (아래 블록은 전부 rollback 되어 데이터에 남지 않습니다)
-- ============================================================
begin;

do $t$
declare
  blocked boolean;
  passed  boolean;
begin
  ------------------------------------------------------------------
  -- 1) 빈 값으로 체결 시도 → 반드시 차단
  ------------------------------------------------------------------
  blocked := false;
  begin
    insert into public.ecoclean_items (collection, id, data)
    values ('staffContracts', 'zz_selftest_empty', jsonb_build_object(
      'no', 'S-TEST-EMPTY', 'name', '점검용', 'phone', '01000000000',
      'employmentType', 'contract', 'settlementType', 'freelance',
      'address', '', 'residentId', '', 'signature', '', 'status', 'signed'));
  exception when others then
    blocked := true;
    raise notice '1) 빈 값 체결 시도 → ok (차단됨: %)', sqlerrm;
  end;
  if not blocked then
    raise notice '1) 빈 값 체결 시도 → FAIL (막지 못했습니다!)';
  end if;

  ------------------------------------------------------------------
  -- 2) 주민등록번호만 빠진 채 체결 시도 → 반드시 차단
  ------------------------------------------------------------------
  blocked := false;
  begin
    insert into public.ecoclean_items (collection, id, data)
    values ('staffContracts', 'zz_selftest_nores', jsonb_build_object(
      'no', 'S-TEST-NORES', 'name', '점검용', 'phone', '01000000000',
      'employmentType', 'contract', 'settlementType', 'freelance',
      'address', '서울특별시 양천구 남부순환로36길 30', 'signature', 'data:image/png;base64,AAAA',
      'status', 'signed'));
  exception when others then
    blocked := true;
    raise notice '2) 주민등록번호 없이 체결 시도 → ok (차단됨: %)', sqlerrm;
  end;
  if not blocked then
    raise notice '2) 주민등록번호 없이 체결 시도 → FAIL (막지 못했습니다!)';
  end if;

  ------------------------------------------------------------------
  -- 3) 필수 항목을 모두 채운 체결 → 반드시 통과
  ------------------------------------------------------------------
  passed := false;
  begin
    insert into public.ecoclean_items (collection, id, data)
    values ('staffContracts', 'zz_selftest_ok', jsonb_build_object(
      'no', 'S-TEST-OK', 'name', '점검용', 'phone', '01000000000',
      'employmentType', 'contract', 'settlementType', 'freelance',
      'address', '서울특별시 양천구 남부순환로36길 30', 'residentId', '900101-1234567',
      'signature', 'data:image/png;base64,AAAA', 'status', 'signed'));
    passed := true;
    raise notice '3) 필수 항목을 채운 체결 → ok (통과)';
  exception when others then
    raise notice '3) 필수 항목을 채운 체결 → FAIL (정상 계약서가 막혔습니다: %)', sqlerrm;
  end;

  ------------------------------------------------------------------
  -- 4) 사업자 정산인데 사업자등록번호가 없는 체결 → 반드시 차단
  ------------------------------------------------------------------
  blocked := false;
  begin
    insert into public.ecoclean_items (collection, id, data)
    values ('staffContracts', 'zz_selftest_biz', jsonb_build_object(
      'no', 'S-TEST-BIZ', 'name', '점검용', 'phone', '01000000000',
      'employmentType', 'contract', 'settlementType', 'business', 'companyName', '점검상사',
      'address', '서울특별시 양천구 남부순환로36길 30', 'bizNumber', '123-45-6789',
      'signature', 'data:image/png;base64,AAAA', 'status', 'signed'));
  exception when others then
    blocked := true;
    raise notice '4) 사업자등록번호 자릿수 미달 체결 시도 → ok (차단됨: %)', sqlerrm;
  end;
  if not blocked then
    raise notice '4) 사업자등록번호 자릿수 미달 체결 시도 → FAIL (막지 못했습니다!)';
  end if;
end $t$;

rollback;

-- ============================================================
-- 현재 “필수 항목이 빈 채로 체결된” 계약서 목록 (읽기 전용 확인용)
-- ============================================================
select
  id,
  data->>'no'                     as 계약번호,
  data->>'name'                   as 직원명,
  data->>'settlementType'         as 정산방식,
  nullif(btrim(coalesce(data->>'companyName','')), '')          as 상호,
  nullif(btrim(coalesce(data->>'address','')), '')              as 주소,
  length(regexp_replace(coalesce(data->>'residentId',''), '[^0-9]', '', 'g')) as 주민번호_자릿수,
  length(regexp_replace(coalesce(data->>'bizNumber',''),  '[^0-9]', '', 'g')) as 사업자번호_자릿수,
  data->>'signedDate'             as 체결일
from public.ecoclean_items
where collection = 'staffContracts'
  and coalesce(data->>'status','') = 'signed'
  and (
       coalesce(btrim(data->>'name'), '') = ''
    or coalesce(btrim(data->>'address'), '') = ''
    or coalesce(data->>'signature', '') = ''
    or (coalesce(data->>'settlementType','') = 'business'
        and (coalesce(btrim(data->>'companyName'), '') = ''
             or length(regexp_replace(coalesce(data->>'bizNumber',''), '[^0-9]', '', 'g')) <> 10))
    or (coalesce(data->>'settlementType','') <> 'business'
        and length(regexp_replace(coalesce(data->>'residentId',''), '[^0-9]', '', 'g')) <> 13)
  )
order by id;
