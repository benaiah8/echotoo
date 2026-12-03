-- Per-token Android heads-up channel capability.
-- NULL keeps the sender on echo_alerts_v1. No default of echo_alerts_v2.
-- Existing rows stay NULL. Uniqueness and RLS policies are unchanged.
-- A changed token clears the column so another installation cannot inherit v2.
-- A same-token update that omits the column leaves the stored value in place.

ALTER TABLE public.push_devices
  ADD COLUMN IF NOT EXISTS android_alert_channel text;

COMMENT ON COLUMN public.push_devices.android_alert_channel IS
  'Android notification channel confirmed for this exact token. NULL or any value other than echo_alerts_v2 selects echo_alerts_v1. Cleared when the token changes.';

CREATE OR REPLACE FUNCTION public.clear_push_device_alert_channel_on_token_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.token IS DISTINCT FROM OLD.token THEN
    NEW.android_alert_channel := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_clear_push_device_alert_channel_on_token_change
  ON public.push_devices;

CREATE TRIGGER trigger_clear_push_device_alert_channel_on_token_change
  BEFORE UPDATE ON public.push_devices
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_push_device_alert_channel_on_token_change();
