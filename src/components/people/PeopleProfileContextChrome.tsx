/**
 * Back for a profile opened from Duo, Discover, or Groups.
 * Sits above bottom navigation. Hidden when the route is no longer
 * that profile context. Presentation can be restyled by the UI chat.
 */
import { useLocation, useNavigate } from "react-router-dom";
import { PiArrowLeft } from "react-icons/pi";
import {
  peopleProfileNavIsActive,
  readPeopleProfileNavState,
} from "../../lib/people/peopleProfileRoute";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

export default function PeopleProfileContextChrome() {
  const location = useLocation();
  const navigate = useNavigate();
  const nav = readPeopleProfileNavState(location.state);
  const active = peopleProfileNavIsActive(nav, location.pathname);

  if (!active || !nav) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[39] flex justify-center px-4"
      style={{
        bottom: "calc(72px + var(--safe-area-bottom-layout, 0px))",
      }}
      data-people-profile-context="true"
      data-people-profile-context-scope={nav.scope}
      data-people-profile-context-opportunity={nav.opportunityId}
    >
      <button
        type="button"
        data-people-profile-context-back="true"
        onClick={() => {
          if (window.history.length > 1) {
            navigate(-1);
            return;
          }
          navigate(nav.returnTo);
        }}
        className="pointer-events-auto inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3.5 text-[13px] font-semibold text-[var(--text)]"
      >
        <PiArrowLeft className="h-[17px] w-[17px]" aria-hidden />
        <span>{peopleUiCopy.shellBack}</span>
      </button>
    </div>
  );
}
