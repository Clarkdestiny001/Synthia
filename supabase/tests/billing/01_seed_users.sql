-- Invented accounts for the billing tests. Run AFTER the age-policy seed and BEFORE the migrations, like real accounts.
-- alice, bob, carol: ordinary adults. dave, erin, frank, grace, heidi: extra accounts used by the concurrency stage.
insert into auth.users (id, email, raw_user_meta_data) values
 ('a1111111-1111-1111-1111-111111111111','alice@test','{"full_name":"Alice","date_of_birth":"1990-03-03"}'),
 ('b2222222-2222-2222-2222-222222222222','bob@test','{"full_name":"Bob","date_of_birth":"1992-04-04"}'),
 ('c3333333-3333-3333-3333-333333333333','carol@test','{"full_name":"Carol","date_of_birth":"1991-05-05"}'),
 ('d4444444-4444-4444-4444-444444444444','dave@test','{"full_name":"Dave","date_of_birth":"1989-06-06"}'),
 ('e5555555-5555-5555-5555-555555555555','erin@test','{"full_name":"Erin","date_of_birth":"1988-07-07"}'),
 ('f6666666-6666-6666-6666-666666666666','frank@test','{"full_name":"Frank","date_of_birth":"1987-08-08"}'),
 ('96666666-6666-6666-6666-666666666666','grace@test','{"full_name":"Grace","date_of_birth":"1986-09-09"}'),
 ('11111110-0000-0000-0000-000000000001','heidi@test','{"full_name":"Heidi","date_of_birth":"1985-10-10"}');
