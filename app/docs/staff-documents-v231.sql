-- ============================================================
-- v2.31.0 — 직원 개인 서류 보관함 + 익명 업로드 차단
--   실행 위치: Supabase 대시보드 → SQL Editor (2026-12-07 라이브 적용 완료)
--   · 기존 ecoclean_items(45행) · 기존 테이블/정책은 건드리지 않습니다.
--   · 여러 번 실행해도 안전합니다.
-- ============================================================

-- 1) 서류 표 — 한 사람 · 한 종류 = 1행 (교체는 같은 줄을 update)
create table if not exists public.staff_documents (
  id uuid primary key default gen_random_uuid(),
  account_id text not null,
  doc_type text not null check (doc_type in ('business_license', 'id_card', 'bankbook')),
  storage_path text not null,
  file_name text not null default '',
  mime_type text not null default '',
  size_bytes bigint not null default 0,
  uploaded_at timestamptz not null default now(),
  uploaded_by text not null default '',
  unique (account_id, doc_type)
);
alter table public.staff_documents enable row level security;
revoke all on public.staff_documents from anon;
grant select, insert, update, delete on public.staff_documents to authenticated;
drop policy if exists staff_docs_own on public.staff_documents;
create policy staff_docs_own on public.staff_documents for all to authenticated
  using (account_id = public.kec_account_id() or public.kec_role() = 'admin')
  with check (account_id = public.kec_account_id() or public.kec_role() = 'admin');

-- 2) 비공개 버킷 + 폴더 단위 정책 — 경로 첫 칸이 곧 그 사람의 계정 id
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ecoclean-docs', 'ecoclean-docs', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','application/pdf'];

drop policy if exists docs_read on storage.objects;
create policy docs_read on storage.objects for select to authenticated
  using (bucket_id = 'ecoclean-docs'
         and ((storage.foldername(name))[1] = public.kec_account_id() or public.kec_role() = 'admin'));

drop policy if exists docs_insert on storage.objects;
create policy docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ecoclean-docs' and (storage.foldername(name))[1] = public.kec_account_id());

drop policy if exists docs_update on storage.objects;
create policy docs_update on storage.objects for update to authenticated
  using (bucket_id = 'ecoclean-docs' and (storage.foldername(name))[1] = public.kec_account_id())
  with check (bucket_id = 'ecoclean-docs' and (storage.foldername(name))[1] = public.kec_account_id());

drop policy if exists docs_delete on storage.objects;
create policy docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ecoclean-docs'
         and ((storage.foldername(name))[1] = public.kec_account_id() or public.kec_role() = 'admin'));

-- 3) 업로드 권한(사진방) — 사진방 코드로 발급받은 세션에만 12시간 허용
create table if not exists public.kec_upload_grants (
  user_id uuid primary key,
  kind text not null default 'photo-room',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.kec_upload_grants enable row level security;
revoke all on public.kec_upload_grants from anon, authenticated;

create or replace function public.kec_has_upload_grant()
returns boolean language sql stable security definer
set search_path = public, extensions, pg_temp as $fn$
  select exists (select 1 from public.kec_upload_grants g
                  where g.user_id = auth.uid() and g.expires_at > now());
$fn$;
grant execute on function public.kec_has_upload_grant() to anon, authenticated;

create or replace function public.kec_grant_upload(p_token text)
returns boolean language plpgsql security definer
set search_path = public, extensions, pg_temp as $fn$
begin
  if auth.uid() is null then return false; end if;
  if not public.kec_photo_room_token(p_token) then return false; end if;
  insert into public.kec_upload_grants (user_id, kind, expires_at)
  values (auth.uid(), 'photo-room', now() + interval '12 hours')
  on conflict (user_id) do update
     set expires_at = greatest(public.kec_upload_grants.expires_at, now() + interval '12 hours');
  return true;
end $fn$;
grant execute on function public.kec_grant_upload(text) to anon, authenticated;

-- 4) 기존 사진 버킷 — "로그인한 누구나 업로드" → 직원(팀장·관리자) 또는 사진방 코드 확인 기기만
drop policy if exists "ecoclean files upload" on storage.objects;
create policy "ecoclean files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'ecoclean-files'
              and (public.kec_role() in ('admin','manager','leader') or public.kec_has_upload_grant()));

drop policy if exists "ecoclean files update" on storage.objects;
create policy "ecoclean files update" on storage.objects for update to authenticated
  using (bucket_id = 'ecoclean-files'
         and (public.kec_role() in ('admin','manager','leader') or public.kec_has_upload_grant()))
  with check (bucket_id = 'ecoclean-files'
              and (public.kec_role() in ('admin','manager','leader') or public.kec_has_upload_grant()));
