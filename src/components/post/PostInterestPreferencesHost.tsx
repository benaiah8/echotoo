/**
 * Phase 4E.4–5 — Load/save host around PostInterestPreferencesOverlay.
 * Owns RPC get/save; overlay remains draft-only until onSave.
 */
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import BottomDrawer from "../ui/BottomDrawer";
import { glassPeoplePanelClass } from "../../lib/glassActionSheetStyles";
import {
  getMyInterestPreferences,
  saveMyInterestPreferences,
} from "../../api/services/interestPreferences";
import type { InterestPreferences } from "../../lib/interestPreferences";
import { emitInterestPreferencesCommitted } from "../../lib/interestPreferencesEvents";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import PostInterestPreferencesOverlay from "./PostInterestPreferencesOverlay";

type Props = {
  open: boolean;
  postTags: readonly string[] | null | undefined;
  onClose: () => void;
};

type Phase = "idle" | "loading" | "ready" | "error";

const shellBtnClass =
  "flex h-10 min-h-10 flex-1 items-center justify-center rounded-full border border-[var(--border)]/80 bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--text)]/85 transition active:scale-[0.99]";

const primaryShellBtnClass =
  "flex h-10 min-h-10 flex-1 items-center justify-center rounded-full bg-amber-400/90 px-3 text-[13px] font-semibold text-neutral-900 transition active:scale-[0.99] disabled:opacity-45";

export default function PostInterestPreferencesHost({
  open,
  postTags,
  onClose,
}: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [savedPreferences, setSavedPreferences] =
    useState<InterestPreferences | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadGeneration, setLoadGeneration] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savingRef = useRef(false);

  // Pause video during load/error shells (overlay registers its own claim when ready).
  usePublishedVideoObscuringOverlay(
    open && (phase === "loading" || phase === "error"),
    "post-interest-preferences-host"
  );

  useEffect(() => {
    if (!open) {
      setPhase("idle");
      setSavedPreferences(null);
      setLoadError(null);
      setSaving(false);
      setSaveError(null);
      return;
    }

    let cancelled = false;
    setPhase("loading");
    setLoadError(null);
    setSaveError(null);
    setSavedPreferences(null);

    (async () => {
      try {
        const prefs = await getMyInterestPreferences();
        if (cancelled) return;
        setSavedPreferences(prefs);
        setPhase("ready");
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Could not load your interests. Try again.";
        setLoadError(message);
        setSavedPreferences(null);
        setPhase("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, loadGeneration]);

  const handleRetryLoad = () => {
    setLoadGeneration((n) => n + 1);
  };

  const handleSave = async (draft: InterestPreferences) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveMyInterestPreferences({
        home_interested_tags: draft.home_interested_tags,
        home_excluded_tags: draft.home_excluded_tags,
        home_include_untagged: draft.home_include_untagged,
      });
      emitInterestPreferencesCommitted(saved);
      toast.success("Interests updated");
      onClose();
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Could not save interests. Try again.";
      setSaveError(message);
      toast.error(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!open) return null;

  if (phase === "loading") {
    return (
      <BottomDrawer
        open
        onClose={onClose}
        transparentSheet
        backdropVariant="strong"
        portalClassName="z-[130]"
        maxHeight="88vh"
        shrinkSheetToContent
        bodyScrollable={false}
        showCloseButton={false}
        contentClassName="px-3 pt-0 pb-0"
      >
        <div
          className={[
            glassPeoplePanelClass,
            "mx-auto flex w-full max-w-lg flex-col px-4 py-5",
          ].join(" ")}
          role="status"
          data-post-interest-preferences-host="loading"
        >
          <p className="text-[14px] font-medium text-[var(--text)]">
            Loading your interests…
          </p>
          <p className="mt-1 text-[12px] text-[var(--text)]/55">
            Fetching saved preferences.
          </p>
        </div>
      </BottomDrawer>
    );
  }

  if (phase === "error") {
    return (
      <BottomDrawer
        open
        onClose={onClose}
        transparentSheet
        backdropVariant="strong"
        portalClassName="z-[130]"
        maxHeight="88vh"
        shrinkSheetToContent
        bodyScrollable={false}
        showCloseButton={false}
        contentClassName="px-3 pt-0 pb-0"
      >
        <div
          className={[
            glassPeoplePanelClass,
            "mx-auto flex w-full max-w-lg flex-col gap-3 px-4 py-5",
          ].join(" ")}
          role="alert"
          data-post-interest-preferences-host="error"
        >
          <p className="text-[14px] font-semibold text-[var(--text)]">
            Couldn’t load interests
          </p>
          <p className="text-[12px] leading-snug text-[var(--text)]/65">
            {loadError ?? "Something went wrong."}
          </p>
          <div className="flex gap-2 pt-1">
            <button type="button" className={shellBtnClass} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={primaryShellBtnClass}
              data-post-interest-preferences-retry="true"
              onClick={handleRetryLoad}
            >
              Retry
            </button>
          </div>
        </div>
      </BottomDrawer>
    );
  }

  if (phase !== "ready" || !savedPreferences) return null;

  return (
    <>
      <PostInterestPreferencesOverlay
        open
        postTags={postTags}
        savedPreferences={savedPreferences}
        onClose={onClose}
        onSave={(draft) => {
          void handleSave(draft);
        }}
      />
      {saveError ? (
        <p className="sr-only" role="alert" data-post-interest-preferences-save-error="true">
          {saveError}
        </p>
      ) : null}
      {saving ? (
        <span
          className="sr-only"
          role="status"
          data-post-interest-preferences-saving="true"
        >
          Saving
        </span>
      ) : null}
    </>
  );
}
