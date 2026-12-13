begin;
select plan(12);

select lives_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[
      {"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"},
      {"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","name":"Player B"}
    ],"sessions":[{
      "id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active",
      "playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
      "waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,
        "teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"name":"Team 1","playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],"createdAt":"2026-11-29T00:00:00.000Z"}]}
    }],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'a valid fixed doubles team passes full operational snapshot validation'
);

select lives_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":1,"lifecycle":"registration"}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'legacy Prompt 02A tournament registration remains valid'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"}],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]}]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament players must have unique valid IDs across teams.','self-pairing is rejected by database validation'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"},{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","name":"Player B"},{"id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee","name":"Player C"}],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":3,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]},{"id":"ffffffff-ffff-4fff-8fff-ffffffffffff","teamNumber":2,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"]}]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament players must have unique valid IDs across teams.','a player cannot join two tournament teams'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"}],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]}]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament team references a player outside this venue snapshot.','teams cannot reference players outside the venue snapshot'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"},{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","name":"Player B"},{"id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee","name":"Player C"},{"id":"99999999-9999-4999-8999-999999999999","name":"Player D"}],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":3,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]},{"id":"ffffffff-ffff-4fff-8fff-ffffffffffff","teamNumber":1,"playerIds":["eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee","99999999-9999-4999-8999-999999999999"]}]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament team IDs and numbers must be unique.','team numbers cannot be duplicated'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"Player A"},{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","name":"Player B"}],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":1,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"playerIds":["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]}]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Next tournament team number must be greater than registered team numbers.','team counter cannot reuse an assigned number'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":3,"lifecycle":"registration","nextTeamNumber":1,"teams":[]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament team registration state is invalid.','unknown tournament schema versions are rejected'
);

select throws_ok(
  $$select private.validate_wrenque_snapshot(
    '{"players":[],"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","status":"active","playerIds":[],"waitingQueue":[],"tournament":{"schemaVersion":2,"lifecycle":"playing","nextTeamNumber":1,"teams":[]}}],"activeSessionId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}'::jsonb
  )$$,
  'P0001','Tournament state is invalid.','mutations outside Tournament Registration are rejected'
);

select lives_ok(
  $$select private.assert_tournament_team_identity_stable(
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1}]}}]}'::jsonb,
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1,"name":"Edited"}]}}]}'::jsonb
  )$$,
  'editing team details preserves its stable ID and team number'
);

select throws_ok(
  $$select private.assert_tournament_team_identity_stable(
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1}]}}]}'::jsonb,
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"ffffffff-ffff-4fff-8fff-ffffffffffff","teamNumber":1}]}}]}'::jsonb
  )$$,
  'P0001','A removed tournament team number cannot be reused.','removed team numbers cannot be reused for another team'
);

select throws_ok(
  $$select private.assert_tournament_team_identity_stable(
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":1}]}}]}'::jsonb,
    '{"sessions":[{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","tournament":{"schemaVersion":2,"lifecycle":"registration","nextTeamNumber":2,"teams":[{"id":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","teamNumber":3}]}}]}'::jsonb
  )$$,
  'P0001','An existing tournament team ID and number cannot be changed.','an edit cannot change the stable team number'
);

select * from finish();
rollback;
