/**
 * Optional public city. The database resolves the label from geo_places.
 * Ordinary development and production builds persist through the owner RPC.
 */
import { developmentGeographicWriteBlocked } from "./featureFlags";
import { assertDisposableLabReady, geographicLabOptIn } from "./geographicLabGuard";
import { supabase } from "./supabaseClient";

export type PublicProfileCity = {
  placeId: number | null;
  city: string | null;
  countryCode: string | null;
};

export async function setMyProfileCity(placeId: number | null): Promise<PublicProfileCity> {
  if (developmentGeographicWriteBlocked()) {
    throw new Error("Couldn't save that city.");
  }
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const { data, error } = await supabase.rpc("set_my_profile_city", {
    p_place_id: placeId,
  });
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    placeId: row.place_id == null ? null : Number(row.place_id),
    city: row.city == null ? null : String(row.city),
    countryCode: row.country_code == null ? null : String(row.country_code),
  };
}
