/**
 * Remembers shared Hangout/Experience paths when the auth modal opens.
 * Restores them after in-place sign-in (email / native) without going through
 * AuthCallback. OAuth restore is owned by AuthCallback.finish.
 */
import { useEffect } from "react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import type { RootState } from "../app/store";
import {
  consumeAuthContentReturnPath,
  syncAuthContentReturnPathForAuthStart,
} from "../lib/authContentReturnPath";
import { supabase } from "../lib/supabaseClient";

export default function AuthContentReturnPathCapture() {
  const authModal = useSelector((s: RootState) => s.modal.authModal);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!authModal) return;
    syncAuthContentReturnPathForAuthStart(location.pathname);
  }, [authModal, location.pathname]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN") return;
      // AuthCallback owns restore while on the OAuth callback route.
      if (window.location.pathname.startsWith("/auth/callback")) return;
      const dest = consumeAuthContentReturnPath();
      if (!dest) return;
      if (window.location.pathname === dest) return;
      navigate(dest, { replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);

  return null;
}
