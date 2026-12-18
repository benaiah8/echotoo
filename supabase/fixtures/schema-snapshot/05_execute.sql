CREATE TEMP TABLE rpc_results (name text, detail text);

DO $body$
DECLARE
  n int;
  payload jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.get_feed_with_related_data(
    NULL, NULL, NULL, 12, 0, '11111111-1111-1111-1111-111111111111'::uuid,
    NULL, NULL, false, NULL, NULL, NULL, NULL, true,
    NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('home_feed_legacy', n::text);

  SELECT count(*) INTO n FROM public.get_feed_with_related_data(
    NULL, NULL, 'coffee', 12, 0, '11111111-1111-1111-1111-111111111111'::uuid,
    DATE '2026-12-09', 'Africa/Addis_Ababa', false, NULL, NULL, NULL, NULL, true,
    NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('home_feed_search_date', n::text);

  SELECT count(*) INTO n FROM public.get_feed_with_related_data(
    NULL, NULL, NULL, 1, 0, '11111111-1111-1111-1111-111111111111'::uuid,
    NULL, NULL, false, NULL, NULL, NULL, NULL, true,
    NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('home_feed_page_0', n::text);

  SELECT count(*) INTO n FROM public.get_feed_with_related_data(
    NULL, NULL, NULL, 1, 1, '11111111-1111-1111-1111-111111111111'::uuid,
    NULL, NULL, false, NULL, NULL, NULL, NULL, true,
    NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('home_feed_page_1', n::text);

  SELECT coalesce(sum(event_count), 0) INTO n
  FROM public.get_home_hangout_occurrence_day_counts(
    DATE '2026-12-01', '11111111-1111-1111-1111-111111111111'::uuid, false,
    'Africa/Addis_Ababa', NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('home_calendar_december', n::text);

  SELECT count(*) INTO n FROM public.list_combined_discover_candidates(
    20, NULL, NULL, NULL, NULL, 30, NULL, NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa');
  INSERT INTO rpc_results VALUES ('combined', n::text);

  SELECT count(*) INTO n FROM public.list_discover_pair_up_candidates(
    20, NULL, 'coffee', DATE '2026-12-01', DATE '2026-12-31', 30,
    NULL, NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa');
  INSERT INTO rpc_results VALUES ('duo_search_date', n::text);

  SELECT count(*) INTO n FROM public.list_open_plan_candidates(
    20, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa');
  INSERT INTO rpc_results VALUES ('open_plans', n::text);

  SELECT count(*) INTO n FROM public.list_group_up_candidates(
    20, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa');
  INSERT INTO rpc_results VALUES ('group_up', n::text);

  SELECT coalesce(sum(opportunity_count), 0) INTO n
  FROM public.get_people_opportunity_day_counts(
    DATE '2026-12-01', 'discover_events', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Africa/Addis_Ababa');
  INSERT INTO rpc_results VALUES ('people_calendar_december', n::text);

  SELECT count(*) INTO n FROM public.get_bounded_tag_catalog(NULL, 50, NULL, NULL, NULL, NULL, NULL);
  INSERT INTO rpc_results VALUES ('tag_catalog', n::text);
EXCEPTION WHEN OTHERS THEN
  INSERT INTO rpc_results VALUES ('rpc_batch_error', SQLERRM);
END
$body$;

SELECT * FROM rpc_results ORDER BY name;
