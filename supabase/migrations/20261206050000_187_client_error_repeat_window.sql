-- 187: a window that keeps sending the signs of a blank screen no longer calls the owner by itself (06.12.2026).
-- Three alerts «белый экран у людей», then three, then two came from two windows that were open but never shown: they sent the same signs
-- every ten minutes for three days. A blank screen of one device still calls the owner at once; the same window repeating (ten blank-screen
-- reports in 24 hours) is stored as before and alerts only when three different devices meet the same error, like any other error.

CREATE OR REPLACE FUNCTION public.report_client_error(p_report jsonb, p_device jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_kind text := p_report->>'kind';
  v_fingerprint text := p_report->>'fingerprint';
  v_install text;
  v_platform text;
  v_browser text;
  v_device text;
  v_installs integer;
  v_reports integer;
  v_platforms jsonb;
  v_threshold integer;
  v_alert boolean := false;
  v_repeat boolean := false;
  v_inserted boolean;
BEGIN
  IF p_report IS NULL OR jsonb_typeof(p_report) <> 'object' THEN
    RAISE EXCEPTION 'invalid_report';
  END IF;
  IF v_kind IS NULL OR v_kind NOT IN (
    'js_error', 'unhandled_rejection', 'render_error', 'resource_failed',
    'preload_failed', 'request_failed', 'startup_slow', 'long_task'
  ) THEN
    RAISE EXCEPTION 'invalid_kind';
  END IF;

  v_install := CASE
    WHEN p_report->>'installId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN p_report->>'installId'
    ELSE NULL
  END;
  v_platform := CASE WHEN p_device->>'platform' IN ('android', 'ios', 'windows', 'macos', 'chromeos', 'linux') THEN p_device->>'platform' ELSE 'other' END;
  v_browser := CASE WHEN p_device->>'browser' IN ('chrome', 'safari', 'firefox', 'edge', 'opera', 'samsung', 'yandex', 'webview') THEN p_device->>'browser' ELSE 'other' END;
  v_device := CASE WHEN p_device->>'device' IN ('phone', 'tablet') THEN p_device->>'device' ELSE 'desktop' END;

  -- One device cannot flood the table, and neither can the whole day.
  IF v_install IS NOT NULL AND (
    SELECT count(*) FROM public.client_error_reports WHERE install_id = v_install AND created_at > now() - interval '1 hour'
  ) >= 30 THEN
    RETURN jsonb_build_object('stored', false, 'reason', 'device_limit');
  END IF;
  IF (SELECT count(*) FROM public.client_error_reports WHERE created_at > now() - interval '24 hours') >= 20000 THEN
    RETURN jsonb_build_object('stored', false, 'reason', 'day_limit');
  END IF;

  -- A window that sends the signs of a blank screen again and again (a window of a test that is open but not shown sent them every ten
  -- minutes for three days, owner, 06.12.2026) is not a new person with a blank screen: its reports are kept, but it no longer calls the
  -- owner by itself. One incident is up to four reports; ten in a day means the same window keeps repeating.
  IF v_kind = 'render_error' AND v_install IS NOT NULL THEN
    SELECT count(*) >= 10 INTO v_repeat FROM public.client_error_reports
    WHERE install_id = v_install AND kind = 'render_error' AND created_at > now() - interval '24 hours';
  END IF;

  INSERT INTO public.client_error_reports (
    kind, fingerprint, message, stack, route, build, platform, browser, device, viewport, online, effective_type, signed_in, install_id, details
  ) VALUES (
    v_kind,
    v_fingerprint,
    left(coalesce(p_report->>'message', ''), 300),
    left(coalesce(p_report->>'stack', ''), 1500),
    left(coalesce(p_report->>'route', ''), 60),
    left(coalesce(p_report->>'build', ''), 40),
    v_platform,
    v_browser,
    v_device,
    left(coalesce(p_report->>'viewport', ''), 12),
    CASE WHEN p_report->>'online' IN ('true', 'false') THEN (p_report->>'online')::boolean ELSE NULL END,
    CASE WHEN p_report->>'effectiveType' IN ('slow-2g', '2g', '3g', '4g') THEN p_report->>'effectiveType' ELSE NULL END,
    coalesce(p_report->>'signedIn' = 'true', false),
    v_install,
    CASE
      WHEN jsonb_typeof(p_report->'details') = 'object' AND length((p_report->'details')::text) <= 1500 THEN p_report->'details'
      ELSE '{}'::jsonb
    END
  );

  SELECT count(DISTINCT install_id), count(*), coalesce(jsonb_agg(platform), '[]'::jsonb)
    INTO v_installs, v_reports, v_platforms
  FROM public.client_error_reports
  WHERE fingerprint = v_fingerprint AND created_at > now() - interval '10 minutes';

  v_threshold := CASE WHEN v_kind = 'render_error' AND NOT v_repeat THEN 1 ELSE 3 END;
  IF v_installs >= v_threshold THEN
    DELETE FROM public.client_error_alert_windows WHERE window_start < now() - interval '14 days';
    INSERT INTO public.client_error_alert_windows (fingerprint, window_start)
    VALUES (v_fingerprint, date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
    ON CONFLICT (fingerprint, window_start) DO NOTHING
    RETURNING true INTO v_inserted;
    v_alert := coalesce(v_inserted, false);
  END IF;

  RETURN jsonb_build_object('stored', true, 'alert', v_alert, 'installs', v_installs, 'reports', v_reports, 'platforms', v_platforms);
END;
$function$;

REVOKE ALL ON FUNCTION public.report_client_error(jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_client_error(jsonb, jsonb) TO service_role;
