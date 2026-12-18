import { PiMapPin } from "react-icons/pi";
import {
  PROFILE_OVERVIEW_IDENTITY_CLASS,
  PROFILE_OVERVIEW_NAME_CLASS,
  PROFILE_OVERVIEW_USERNAME_CLASS,
} from "../../lib/profileOverviewPresentation";
import { profileCountryName } from "../../lib/profileLocation";

type ProfileIdentityRowProps = {
  displayName: string;
  username?: string | null;
  nameMuted?: boolean;
};

export function ProfilePublicLocationPill({
  city,
  countryCode,
}: {
  city?: string | null;
  countryCode?: string | null;
}) {
  const place = [city?.trim(), profileCountryName(countryCode)].filter(Boolean).join(", ");
  if (!place) return null;
  return (
    <p className="mb-2 flex max-w-full justify-center">
      <span
        className="inline-flex max-w-full items-center gap-1 rounded-full bg-[color-mix(in_oklab,#7c6bf2_22%,transparent)] px-2.5 py-1 text-center text-[12px] font-medium leading-snug text-[#ddd6ff] app-light:bg-[color-mix(in_oklab,#7c6bf2_14%,white)] app-light:text-[#3f2f9a]"
        title={place}
      >
        <PiMapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0">{place}</span>
      </span>
    </p>
  );
}

export default function ProfileIdentityRow({
  displayName,
  username,
  nameMuted = false,
}: ProfileIdentityRowProps) {
  const handle = username?.trim() ? `@${username.trim()}` : "";

  return (
    <div className={PROFILE_OVERVIEW_IDENTITY_CLASS}>
      <span
        className={[
          PROFILE_OVERVIEW_NAME_CLASS,
          nameMuted ? "text-[var(--text)]/45" : "",
        ].join(" ")}
        title={displayName}
      >
        {displayName}
      </span>
      {handle ? (
        <span className={PROFILE_OVERVIEW_USERNAME_CLASS} title={handle}>
          {handle}
        </span>
      ) : null}
    </div>
  );
}
