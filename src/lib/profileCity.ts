/**
 * Optional public city. The database resolves the label from geo_places.
 * Development does not write a real profile location.
 */
import { supabase } from "./supabaseClient";

export type PublicProfileCity = {
  placeId: number | null;
  city: string | null;
  countryCode: string | null;
};

export async function setMyProfileCity(placeId: number | null): Promise<PublicProfileCity> {
  if (import.meta.env.DEV) {
    throw new Error("profile city is not saved from the development server");
  }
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
