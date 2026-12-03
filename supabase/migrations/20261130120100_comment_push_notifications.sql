-- Post comment / reply push: outbox + notify_comment fan-out (local only).
-- Mirrors open-plan / group-up drain patterns. Does not change comment RLS.
-- Push tray copy is generic (no comment body). Inbox keeps truncated comment_text
-- only for recipients who pass eligibility (can_view_post_as).

-- ---------------------------------------------------------------------------
-- 1) Outbox
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comment_push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL,
  comment_id uuid NOT NULL
    REFERENCES public.comments (id) ON DELETE CASCADE,
  post_id uuid NOT NULL
    REFERENCES public.posts (id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  post_type text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  devices_sent integer NOT NULL DEFAULT 0,
  last_error text,
  processing_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comment_push_outbox_comment_recipient_uniq
    UNIQUE (comment_id, recipient_user_id),
  CONSTRAINT comment_push_outbox_status_check CHECK (
    status IN (
      'pending',
      'processing',
      'sent',
      'failed',
      'skipped_no_tokens',
      'skipped_stale'
    )
  )
);

CREATE INDEX IF NOT EXISTS comment_push_outbox_pending_idx
  ON public.comment_push_outbox (created_at)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS comment_push_outbox_recipient_idx
  ON public.comment_push_outbox (recipient_user_id, created_at DESC);

COMMENT ON TABLE public.comment_push_outbox IS
  'Queue for send-comment-push. One row per (comment_id, recipient). Generic tray body only.';

ALTER TABLE public.comment_push_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.comment_push_outbox
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Recipient eligibility (enqueue + delivery)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comment_notify_recipient_eligible(
  p_recipient_user_id uuid,
  p_actor_user_id uuid,
  p_post_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF p_recipient_user_id IS NULL
     OR p_actor_user_id IS NULL
     OR p_post_id IS NULL
     OR p_recipient_user_id = p_actor_user_id THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.user_id = p_recipient_user_id
      AND pr.deleted_at IS NULL
  ) THEN
    RETURN false;
  END IF;

  IF public.users_are_blocked_pair(p_recipient_user_id, p_actor_user_id) THEN
    RETURN false;
  END IF;

  IF NOT public.can_view_post_as(p_recipient_user_id, p_post_id) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.comment_notify_recipient_eligible(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comment_notify_recipient_eligible(uuid, uuid, uuid)
  TO postgres, service_role;

COMMENT ON FUNCTION public.comment_notify_recipient_eligible(uuid, uuid, uuid) IS
  'Comment notify/push gate: not self, live profile, not blocked, can_view_post_as.';

CREATE OR REPLACE FUNCTION public.comment_push_delivery_state(
  p_comment_id uuid,
  p_recipient_user_id uuid,
  p_actor_user_id uuid,
  p_post_id uuid
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_deleted boolean;
  v_comment_post uuid;
BEGIN
  IF p_comment_id IS NULL
     OR p_recipient_user_id IS NULL
     OR p_actor_user_id IS NULL
     OR p_post_id IS NULL THEN
    RETURN 'stale';
  END IF;

  SELECT
    COALESCE(c.is_deleted, false),
    c.post_id
  INTO
    v_deleted,
    v_comment_post
  FROM public.comments c
  WHERE c.id = p_comment_id;

  IF NOT FOUND THEN
    RETURN 'stale';
  END IF;

  IF v_deleted OR v_comment_post IS DISTINCT FROM p_post_id THEN
    RETURN 'stale';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.posts p
    WHERE p.id = p_post_id
  ) THEN
    RETURN 'stale';
  END IF;

  IF NOT public.comment_notify_recipient_eligible(
    p_recipient_user_id,
    p_actor_user_id,
    p_post_id
  ) THEN
    RETURN 'stale';
  END IF;

  RETURN 'current';
END;
$function$;

REVOKE ALL ON FUNCTION public.comment_push_delivery_state(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comment_push_delivery_state(uuid, uuid, uuid, uuid)
  TO postgres, service_role;

COMMENT ON FUNCTION public.comment_push_delivery_state(uuid, uuid, uuid, uuid) IS
  'Pre-send freshness for comment push. Returns current or stale. Raises on unexpected DB errors.';

-- ---------------------------------------------------------------------------
-- 3) Enqueue helper
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_comment_push(
  p_comment_id uuid,
  p_recipient_user_id uuid,
  p_post_id uuid,
  p_actor_id uuid,
  p_post_type text,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF p_comment_id IS NULL
     OR p_recipient_user_id IS NULL
     OR p_post_id IS NULL
     OR p_actor_id IS NULL
     OR NULLIF(btrim(COALESCE(p_post_type, '')), '') IS NULL
     OR NULLIF(btrim(COALESCE(p_body, '')), '') IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.comment_notify_recipient_eligible(
    p_recipient_user_id,
    p_actor_id,
    p_post_id
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.comment_push_outbox (
    recipient_user_id,
    comment_id,
    post_id,
    actor_id,
    post_type,
    body
  )
  VALUES (
    p_recipient_user_id,
    p_comment_id,
    p_post_id,
    p_actor_id,
    btrim(p_post_type),
    btrim(p_body)
  )
  ON CONFLICT (comment_id, recipient_user_id) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_comment_push(
  uuid, uuid, uuid, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_comment_push(
  uuid, uuid, uuid, uuid, text, text
) TO postgres, service_role;

COMMENT ON FUNCTION public.enqueue_comment_push(uuid, uuid, uuid, uuid, text, text) IS
  'Insert comment_push_outbox row when recipient is eligible. UNIQUE(comment_id, recipient_user_id).';

-- ---------------------------------------------------------------------------
-- 4) Claim / finish
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_comment_push_outbox_batch(
  p_limit integer DEFAULT 25
)
RETURNS SETOF public.comment_push_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT o.id
    FROM public.comment_push_outbox o
    WHERE (
      o.status = 'pending'
      OR (
        o.status = 'processing'
        AND o.processing_at IS NOT NULL
        AND o.processing_at < now() - interval '5 minutes'
      )
    )
    ORDER BY o.created_at ASC
    LIMIT GREATEST(LEAST(COALESCE(p_limit, 25), 100), 1)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.comment_push_outbox o
  SET
    status = 'processing',
    processing_at = now(),
    attempts = o.attempts + 1,
    updated_at = now()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_comment_push_outbox_row(
  p_id uuid,
  p_status text,
  p_devices_sent integer DEFAULT 0,
  p_last_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
BEGIN
  IF p_status NOT IN (
    'sent',
    'failed',
    'skipped_no_tokens',
    'skipped_stale',
    'pending'
  ) THEN
    RAISE EXCEPTION
      'Invalid comment_push_outbox finish status: %',
      p_status;
  END IF;

  UPDATE public.comment_push_outbox o
  SET
    status = p_status,
    devices_sent = GREATEST(COALESCE(p_devices_sent, 0), 0),
    last_error = NULLIF(btrim(COALESCE(p_last_error, '')), ''),
    sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE o.sent_at END,
    processing_at = NULL,
    updated_at = now()
  WHERE o.id = p_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_comment_push_outbox_batch(integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_comment_push_outbox_row(
  uuid, text, integer, text
)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_comment_push_outbox_batch(integer)
  TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.finish_comment_push_outbox_row(
  uuid, text, integer, text
)
  TO postgres, service_role;

COMMENT ON FUNCTION public.claim_comment_push_outbox_batch(integer) IS
  'Service-role drain: claim pending or stale-processing comment_push_outbox rows.';
COMMENT ON FUNCTION public.finish_comment_push_outbox_row(uuid, text, integer, text) IS
  'Service-role drain: terminal or retryable status for a claimed comment push row.';

-- ---------------------------------------------------------------------------
-- 5) notify_comment — inbox + push enqueue (post author + reply parent author)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  post_author_id uuid;
  post_type text;
  parent_author_id uuid;
  recipient uuid;
  recipients uuid[] := ARRAY[]::uuid[];
  additional jsonb;
  v_body text;
  v_push_secret text;
  v_enqueued integer := 0;
BEGIN
  SELECT p.author_id, p.type::text
  INTO post_author_id, post_type
  FROM public.posts p
  WHERE p.id = NEW.post_id;

  IF post_author_id IS NULL OR post_type IS NULL THEN
    RETURN NEW;
  END IF;

  IF post_author_id IS DISTINCT FROM NEW.author_id THEN
    recipients := array_append(recipients, post_author_id);
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT c.author_id
    INTO parent_author_id
    FROM public.comments c
    WHERE c.id = NEW.parent_id
      AND c.post_id = NEW.post_id;

    IF parent_author_id IS NOT NULL
       AND parent_author_id IS DISTINCT FROM NEW.author_id
       AND NOT (parent_author_id = ANY (recipients)) THEN
      recipients := array_append(recipients, parent_author_id);
    END IF;
  END IF;

  IF cardinality(recipients) = 0 THEN
    RETURN NEW;
  END IF;

  additional := jsonb_build_object(
    'post_id', NEW.post_id,
    'post_type', post_type,
    'comment_text', LEFT(NEW.content, 100)
  );

  FOREACH recipient IN ARRAY recipients
  LOOP
    IF NOT public.comment_notify_recipient_eligible(
      recipient,
      NEW.author_id,
      NEW.post_id
    ) THEN
      CONTINUE;
    END IF;

    PERFORM public.create_notification(
      recipient,
      NEW.author_id,
      'comment',
      'comment',
      NEW.id,
      additional
    );

    IF recipient = post_author_id THEN
      v_body := 'Someone commented on your post.';
    ELSE
      v_body := 'Someone replied to your comment.';
    END IF;

    PERFORM public.enqueue_comment_push(
      NEW.id,
      recipient,
      NEW.post_id,
      NEW.author_id,
      post_type,
      v_body
    );
    v_enqueued := v_enqueued + 1;
  END LOOP;

  IF v_enqueued > 0 THEN
    BEGIN
      SELECT ds.decrypted_secret
      INTO v_push_secret
      FROM vault.decrypted_secrets ds
      WHERE ds.name = 'internal_push_secret'
      LIMIT 1;

      IF v_push_secret IS NOT NULL AND btrim(v_push_secret) <> '' THEN
        PERFORM net.http_post(
          url := 'https://otfbgcvxevwtybfltvuf.supabase.co/functions/v1/send-comment-push',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-internal-push-secret', btrim(v_push_secret)
          ),
          body := '{"drain_outbox":true,"limit":25}'::jsonb
        );
      ELSE
        RAISE WARNING
          'comment push drain kick skipped for comment %: internal_push_secret missing',
          NEW.id;
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING
          'comment push drain kick failed for comment %: %',
          NEW.id,
          SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.notify_comment() IS
  'Notify post author and reply parent author (deduped, not self). Inbox + comment_push_outbox. Eligibility via comment_notify_recipient_eligible.';

-- Ensure trigger still exists (idempotent).
DO $$
BEGIN
  IF to_regclass('public.comments') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_trigger
      WHERE tgname = 'trigger_notify_comment'
    ) THEN
      CREATE TRIGGER trigger_notify_comment
        AFTER INSERT ON public.comments
        FOR EACH ROW
        EXECUTE FUNCTION public.notify_comment();
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 6) Scheduled outbox fallback
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule(j.jobid)
  FROM cron.job j
  WHERE j.jobname = 'flush-comment-push-outbox';
EXCEPTION
  WHEN undefined_table THEN
    RAISE NOTICE 'pg_cron.job missing; skip unschedule for flush-comment-push-outbox';
  WHEN OTHERS THEN
    RAISE NOTICE 'cron unschedule skipped for flush-comment-push-outbox: %', SQLERRM;
END $$;

SELECT cron.schedule(
  'flush-comment-push-outbox',
  '*/2 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://otfbgcvxevwtybfltvuf.supabase.co/functions/v1/send-comment-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-internal-push-secret', (
        SELECT btrim(ds.decrypted_secret)
        FROM vault.decrypted_secrets ds
        WHERE ds.name = 'internal_push_secret'
        LIMIT 1
      )
    ),
    body := '{"drain_outbox":true,"limit":25}'::jsonb
  );
  $$
);
