# Last recorded run (2026-12-19)

Environment: local Postgres 16, disposable database age_policy_test. Production was not written to.

Regression suites: 155 checks, 0 failures. Scenario matrix: 108 scenarios, 0 failures. Mutation proof: 4 of 4 gate scenarios (X01 to X04) failed as expected when all 13 gate policies were removed from a temporary copy; control X05 passed.
Total: 267 checks (regression 155, scenarios 108, mutation proof 4), 0 failures.
Runner self test: 36 passed, 0 failed (selftest.sh).

| ID | Area | Scenario | Expected | Actual | Result |
|---|---|---|---|---|---|
| S00a | config | shipped mode | off | off | PASS |
| S00b | config | shipped teen tier | false | false | PASS |
| S00c | config | shipped country rows (current versions) | DEFAULT:unreviewed:none,NG:adult_only:pending | DEFAULT:unreviewed:none,NG:adult_only:pending | PASS |
| S00d | config | Vietnam has no policy row (so it is unreviewed) | 0 | 0 | PASS |
| S00e | config | fixture approvals recorded by an admin (not VN) | NG,ZZ | NG,ZZ | PASS |
| R01 | email signup | valid adult (30), Nigeria, terms 1, privacy 1 | created | created | PASS |
| R02 | email signup | under minimum age (15), Nigeria | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R03 | email signup | exactly 16, adult-only country | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R04 | email signup | 17, adult-only country | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R05 | email signup | exactly 18 today, Nigeria | created | created | PASS |
| R06 | email signup | turns 18 tomorrow, Nigeria | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R07 | email signup | missing date of birth | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R08 | email signup | missing country | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R09 | email signup | future date of birth | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R10 | email signup | Vietnam (VN, unreviewed), adult 30 | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R11 | email signup | another unreviewed country (US), adult 30 | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| R12 | email signup | wrong terms version (0) | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R13 | email signup | wrong privacy version (2) | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R14 | email signup | terms version missing | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R15 | email signup | malformed country (NGA) | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R16 | email signup | impossible date (2001-02-30) | rejected:age_policy_incomplete | rejected:age_policy_incomplete | PASS |
| R17 | email signup | lowercase country ng is accepted and stored as NG | created:NG | created:NG | PASS |
| R18 | email signup | open country (ZZ), adult | created | created | PASS |
| R19 | email signup | every rejected registration leaves NO account | 0 | 0 | PASS |
| R20 | email signup | every rejected registration leaves NO age, country or terms record | 0 | 0 | PASS |
| P01 | persistence | stored date of birth equals the submitted date | true | true | PASS |
| P02 | persistence | DOB column type is date | date | date | PASS |
| P03 | persistence | assurance and source | declared/registration | declared/registration | PASS |
| P04 | persistence | country stored | NG | NG | PASS |
| P05 | persistence | terms and privacy acceptances with version 1 | privacy:1,terms:1 | privacy:1,terms:1 | PASS |
| P06 | persistence | exactly one registration audit record for this user: dob_submitted, actor user, reason registration, subject_ref is the sha256 of the user id | 1 | 1 | PASS |
| P07 | persistence | residence history starts with the country | 1 | 1 | PASS |
| P08 | persistence | registered adult resolves to allow, adult tier | allow/adult | allow/adult | PASS |
| P09 | persistence | resolver output never contains a date of birth | false | false | PASS |
| L01 | leap year | born 29 Feb 2008: age on 28 Feb 2026 | 17 | 17 | PASS |
| L02 | leap year | born 29 Feb 2008: age on 1 Mar 2026 (non-leap year, birthday counts from 1 March) | 18 | 18 | PASS |
| L03 | leap year | born 29 Feb 2008: age on 29 Feb 2028 (leap year) | 20 | 20 | PASS |
| L04 | leap year | born 29 Feb 2008, Nigeria, day before the birthday counts: blocked (17) | blocked_age | blocked_age | PASS |
| L05 | leap year | born 29 Feb 2008, Nigeria, 1 Mar 2026: allowed (18) | allow | allow | PASS |
| L06 | leap year | born 29 Feb 2000 (leap century) accepted as a real date | 2000-02-29 | 2000-02-29 | PASS |
| L07 | leap year | born 29 Feb 2100 is not a real date | <null> | <null> | PASS |
| L08 | leap year | born 29 Feb 2010 (not a leap year) is not a real date | <null> | <null> | PASS |
| C01 | country | declared NG, detected NG | allow | allow | PASS |
| C02 | country | declared NG, detected VN (unreviewed): stricter rule applies | needs_country_review | needs_country_review | PASS |
| C03 | country | declared NG, detected ZZ (open): never loosened, adult still allowed | allow | allow | PASS |
| C04 | country | travel to VN did not change the registered residence | NG | NG | PASS |
| C05 | country | back home: allowed again with no manual step | allow | allow | PASS |
| C06 | country | resolver: 17 declared ZZ (open) detected NG (adult only): refused, IP cannot unlock | blocked_age | blocked_age | PASS |
| C07 | country | resolver: 30 declared VN: blocked_region | blocked_region | blocked_region | PASS |
| C08 | country | resolver: missing country | needs_country | needs_country | PASS |
| C09 | country | resolver: missing DOB | needs_dob | needs_dob | PASS |
| C10 | country | a non-admin cannot approve Vietnam | forbidden | forbidden | PASS |
| C11 | country | Vietnam is still not approved after the above | 0 | 0 | PASS |
| O01 | oauth | Google signup is created (pending) | created | created | PASS |
| O02 | oauth | pending account has no age or country records | 0 | 0 | PASS |
| O03 | oauth | pending account resolves to needs_dob, not allowed | needs_dob/false | needs_dob/false | PASS |
| O04 | oauth | pending account has every capability off | 0 | 0 | PASS |
| O05 | oauth | pending account cannot create a character (RLS) | blocked | blocked | PASS |
| O06 | oauth | pending account sees no public characters | 0 | 0 | PASS |
| O07 | oauth | pending account is refused by the user-facing function | blocked | blocked | PASS |
| O08 | oauth | Google user completes the gate: adult NG | allow | allow | PASS |
| O09 | oauth | after the gate the age and country records exist | 1/1 | 1/1 | PASS |
| O10 | oauth | Apple signup | created | created | PASS |
| O11 | oauth | Apple user aged 15: refused and the pending account deleted | blocked_age/0 | blocked_age/0 | PASS |
| O12 | oauth | Google signup 3 | created | created | PASS |
| O13 | oauth | Google user in Vietnam: refused, nothing stored, account kept pending | blocked_region/1/0 | blocked_region/1/0 | PASS |
| O14 | oauth | that pending account is still gated | needs_dob | needs_dob | PASS |
| G01 | legacy | adult with valid DOB but no country yet: asked for the country only | needs_country | needs_country | PASS |
| G02 | legacy | backfilled record is marked legacy, declared, unverified | true/declared/backfill_metadata | true/declared/backfill_metadata | PASS |
| G03 | legacy | account with no DOB must pass the age gate | needs_dob | needs_dob | PASS |
| G04 | legacy | account with an impossible DOB must pass the age gate | needs_dob | needs_dob | PASS |
| G05 | legacy | legacy adult supplies the country: allowed, not asked for terms again | allow | allow | PASS |
| G05b | legacy | legacy adult DOB and assurance untouched by the gate | 1995-05-05/declared/backfill_metadata | 1995-05-05/declared/backfill_metadata | PASS |
| G05c | legacy | legacy 16 year old is evaluated under the new policy: blocked, NOT deleted | blocked_age/1 | blocked_age/1 | PASS |
| G06 | legacy | legacy metadata untouched | 1995-05-05 | 1995-05-05 | PASS |
| G07 | legacy | legacy characters and sessions untouched | 2/1 | 2/1 | PASS |
| A01 | capabilities | eligible adult sees own and public characters | 2 | 2 | PASS |
| A02 | capabilities | eligible adult can create a character | allowed | allowed | PASS |
| A03 | capabilities | blocked 16 year old sees no characters, not even public ones | 0 | 0 | PASS |
| A04 | capabilities | blocked user cannot create a character | blocked | blocked | PASS |
| A05 | capabilities | blocked user cannot open a chat session | blocked | blocked | PASS |
| A06 | capabilities | signed out visitor sees no public characters while enforcement is on | 0 | 0 | PASS |
| A07 | capabilities | user without DOB sees nothing | 0 | 0 | PASS |
| A08 | capabilities | blocked user is refused by proactive function | blocked | blocked | PASS |
| A09 | capabilities | protected tables are not directly readable | blocked | blocked | PASS |
| A10 | capabilities | user cannot edit a stored DOB | blocked | blocked | PASS |
| A11 | capabilities | server API gate: wrong secret is refused | blocked | blocked | PASS |
| A12 | capabilities | server API gate: precheck refuses without the secret | blocked | blocked | PASS |
| A13 | capabilities | server API gate: precheck of Vietnam says blocked_region and enforced | blocked_region/true | blocked_region/true | PASS |
| A14 | capabilities | server API gate: precheck of an adult in Nigeria says allow | allow | allow | PASS |
| X01 | main RLS gate | blocked user cannot read their own feedback row | 0 | 0 | PASS |
| X02 | main RLS gate | blocked user cannot read their own memory settings | 0 | 0 | PASS |
| X03 | main RLS gate | blocked user cannot read their own proactive settings | 0 | 0 | PASS |
| X04 | main RLS gate | blocked user cannot read their own scheduled messages | 0 | 0 | PASS |
| X05 | main RLS gate | control: the eligible adult still reads their own rows in all four tables | 1/1/1/1 | 1/1/1/1 | PASS |
| X06 | main RLS gate | a restrictive age_policy_gate (for all commands, RLS enabled) exists on each of the 13 intended protected tables | character_drafts,character_memories,characters,conversation_summaries,feedback,memory_settings,memory_shares,messages,proactive_character_settings,proactive_settings,reports,scheduled_messages,sessions | character_drafts,character_memories,characters,conversation_summaries,feedback,memory_settings,memory_shares,messages,proactive_character_settings,proactive_settings,reports,scheduled_messages,sessions | PASS |
| V01 | providers | adult providers are those marked allowed for adults | cartesia,gemini,groq | cartesia,gemini,groq | PASS |
| V02 | providers | blocked user gets no provider | 0 | 0 | PASS |
| V03 | providers | shipped provider terms: none confirmed for minors | 0 | 0 | PASS |
| V04 | providers | a country can switch one provider off (NG: gemini) | cartesia,groq | cartesia,groq | PASS |
| M01 | modes | mode off: a Vietnam signup is created exactly like today | created | created | PASS |
| M02 | modes | mode off: nothing persisted for it | 0 | 0 | PASS |
| M03 | modes | mode off: the legacy 16 year old sees the public character exactly like today (nothing enforced) | 1 | 1 | PASS |
| M04 | modes | mode log: an under-age signup is created (log mode never rejects) | created | created | PASS |
| M05 | modes | mode log: and nothing is persisted for it | 0 | 0 | PASS |
| M06 | modes | back to on: the same under-age signup is rejected | rejected:age_policy_rejected | rejected:age_policy_rejected | PASS |
| M07 | modes | non-admin cannot change the mode | blocked | blocked | PASS |
| M08 | modes | mode is off at the end of the run | off | off | PASS |
