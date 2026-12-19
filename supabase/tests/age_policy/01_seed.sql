-- Accounts that exist BEFORE the migration, like the live project.
insert into auth.users (id, email, raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111111','adult@test','{"full_name":"Adult","date_of_birth":"1995-05-05","gender":"male"}'),
 ('22222222-2222-2222-2222-222222222222','minor@test','{"full_name":"Minor","date_of_birth":"2010-01-01","gender":"female"}'),
 ('33333333-3333-3333-3333-333333333333','nodob@test','{"full_name":"No Dob"}'),
 ('44444444-4444-4444-4444-444444444444','baddob@test','{"date_of_birth":"2020-02-31"}');
insert into public.platform_admins (user_id, role) values ('11111111-1111-1111-1111-111111111111','owner');
insert into public.scheduler_config (id, secret_hash) values (1, encode(extensions.digest(convert_to('s3cret-s3cret-s3cret-s3cret-0000', 'utf8'), 'sha256'), 'hex'));
insert into public.characters (id, owner_id, name, visibility) values
 ('c1111111-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','AdultOwn','private'),
 ('c1111111-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','AdultPublic','public');
insert into public.sessions (id,user_id,character_id) values ('51111111-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','c1111111-0000-0000-0000-000000000001');
