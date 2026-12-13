begin;
select plan(6);

select lives_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3","p4"],"waitingQueue":[],"queuedGames":[{"id":"g1","sessionId":"s","teamA":["p1","p2"],"teamB":["p3","p4"]}]}]}'::jsonb) $$,
  'a normal four-player scheduled game remains valid'
);

select lives_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3"],"waitingQueue":[],"queuedGames":[{"id":"g1","sessionId":"s","teamA":["p1","p2"],"teamB":["p3"],"repair":{"status":"incomplete","vacancies":[{"team":"B","index":1}],"removedPlayerIds":["p4"]}}]}]}'::jsonb) $$,
  'an explicitly described incomplete game is valid'
);

select throws_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3"],"waitingQueue":[],"queuedGames":[{"id":"g1","teamA":["p1","p2"],"teamB":["p3"]}]}]}'::jsonb) $$,
  'P0001',
  'A standard scheduled game must contain two players on each team.',
  'an unmarked incomplete game is rejected'
);

select throws_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3"],"waitingQueue":[],"queuedGames":[{"id":"g1","teamA":["p1","p2"],"teamB":["p3"],"repair":{"status":"incomplete","vacancies":[{"team":"A","index":0}],"removedPlayerIds":[]}}]}]}'::jsonb) $$,
  'P0001',
  'Scheduled-game repair does not describe all open positions.',
  'vacancy metadata must account for the missing team position'
);

select throws_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3","p4","p5","p6","p7"],"waitingQueue":[],"queuedGames":[{"id":"g1","teamA":["p1","p2"],"teamB":["p3","p4"]},{"id":"g2","teamA":["p4","p5"],"teamB":["p6","p7"]}]}]}'::jsonb) $$,
  'P0001',
  'A player cannot be reserved by multiple scheduled games.',
  'players cannot be reserved by multiple scheduled games'
);

select throws_ok(
  $$ select private.validate_wrenque_queue_assignments('{"sessions":[{"id":"s","playerIds":["p1","p2","p3","p4"],"waitingQueue":["p1"],"queuedGames":[{"id":"g1","teamA":["p1","p2"],"teamB":["p3","p4"]}]}]}'::jsonb) $$,
  'P0001',
  'A player cannot be in Waiting Queue and a scheduled game at the same time.',
  'Waiting Queue cannot overlap a scheduled assignment'
);

select * from finish();
rollback;
