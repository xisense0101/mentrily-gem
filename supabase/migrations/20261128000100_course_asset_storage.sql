-- Private course assets are delivered through short-lived signed URLs from the app.
-- Object names intentionally begin with <organization_id>/<course_id>/.
insert into storage.buckets (id, name, public, file_size_limit)
values ('mentrily-assets', 'mentrily-assets', false, 262144000)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

drop policy if exists mentrily_assets_author_select on storage.objects;
create policy mentrily_assets_author_select on storage.objects
for select to authenticated
using (
  bucket_id = 'mentrily-assets'
  and exists (
    select 1
    from public.courses c
    where c.organization_id::text = (storage.foldername(name))[1]
      and private.is_organization_author(c.organization_id)
  )
);

drop policy if exists mentrily_assets_author_insert on storage.objects;
create policy mentrily_assets_author_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'mentrily-assets'
  and exists (
    select 1
    from public.courses c
    where c.organization_id::text = (storage.foldername(name))[1]
      and c.id::text = (storage.foldername(name))[2]
      and private.is_organization_author(c.organization_id)
  )
);

drop policy if exists mentrily_assets_author_update on storage.objects;
create policy mentrily_assets_author_update on storage.objects
for update to authenticated
using (
  bucket_id = 'mentrily-assets'
  and exists (
    select 1 from public.courses c
    where c.organization_id::text = (storage.foldername(name))[1]
      and private.is_organization_author(c.organization_id)
  )
)
with check (
  bucket_id = 'mentrily-assets'
  and exists (
    select 1 from public.courses c
    where c.organization_id::text = (storage.foldername(name))[1]
      and c.id::text = (storage.foldername(name))[2]
      and private.is_organization_author(c.organization_id)
  )
);

drop policy if exists mentrily_assets_author_delete on storage.objects;
create policy mentrily_assets_author_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'mentrily-assets'
  and exists (
    select 1 from public.courses c
    where c.organization_id::text = (storage.foldername(name))[1]
      and private.is_organization_author(c.organization_id)
  )
);
