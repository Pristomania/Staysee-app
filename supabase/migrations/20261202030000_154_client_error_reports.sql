-- 154: error reports from the person's phone or computer (02.12.2026).
-- The app tells the server when it cannot draw a screen, when a file or a request fails, when it opens too slowly or stands still. A report is a
-- technical picture (what, which screen, which build, which kind of device, how long): the app and the function clean the texts, and no
-- message of a conversation is ever part of it. Kept 30 days. Closed to people; the edge function client-error-report writes through the
-- service key and sends the owner an alert when one error is met by several devices (or when one device sees a blank screen).

CREATE TABLE public.client_error_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN (
    'js_error', 'unhandled_rejection', 'render_error', 'resource_failed',
    'preload_failed', 'request_failed', 'startup_slow', 'long_task'
  )),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-z0-9]{4,16}$'),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 300),
  stack text NOT NULL DEFAULT '' CHECK (length(stack) <= 1500),
  route text NOT NULL DEFAULT '' CHECK (length(route) <= 60),
  build text NOT NULL DEFAULT '' CHECK (length(build) <= 40),
  platform text NOT NULL DEFAULT 'other',
  browser text NOT NULL DEFAULT 'other',
  device text NOT NULL DEFAULT 'desktop',
  viewport text NOT NULL DEFAULT '' CHECK (length(viewport) <= 12),
  online boolean,
  effective_type text CHECK (effective_type IS NULL OR effective_type IN ('slow-2g', '2g', '3g', '4g')),
  signed_in boolean NOT NULL DEFAULT false,
  -- A random id the browser makes for itself and keeps; it is not tied to an account.
  install_id text CHECK (install_id IS NULL OR install_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object' AND length(details::text) <= 1500)
);

CREATE INDEX client_error_reports_created_idx ON public.client_error_reports (created_at);
CREATE INDEX client_error_reports_fingerprint_idx ON public.client_error_reports (fingerprint, created_at);
CREATE INDEX client_error_reports_install_idx ON public.client_error_reports (install_id, created_at);

-- One alert for one error in an hour.
CREATE TABLE public.client_error_alert_windows (
  fingerprint text NOT NULL,
  window_start timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fingerprint, window_start)
);

ALTER TABLE public.client_error_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_error_alert_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_error_reports FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.client_error_alert_windows FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, DELETE ON public.client_error_reports TO service_role;
GRANT SELECT, DELETE ON public.client_error_alert_windows TO service_role;

-- Keeps one report. p_report is what the function cleaned, p_device what the server read from the User-Agent.
-- Returns {stored, reason?} and, when stored, {alert, installs, reports, platforms}: alert is true once an hour for an error that
-- 3 different devices met in the last 10 minutes, or at once for a blank screen (render_error) from a single device.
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

  v_threshold := CASE WHEN v_kind = 'render_error' THEN 1 ELSE 3 END;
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

-- Reports are kept 30 days, the alert marks 14. Scheduled daily by the server (pg_cron, see deploy/supabase-selfhost/after-restore.sql).
CREATE OR REPLACE FUNCTION public.purge_client_error_reports()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.client_error_reports WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  DELETE FROM public.client_error_alert_windows WHERE window_start < now() - interval '14 days';
  RETURN v_deleted;
END;
$function$;

REVOKE ALL ON FUNCTION public.report_client_error(jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.purge_client_error_reports() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.report_client_error(jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_client_error_reports() TO service_role;
