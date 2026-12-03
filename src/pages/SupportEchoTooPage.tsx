/**
 * Public support page linked from /links.
 * No payment processing. Account details render only from SUPPORT_ECHOTOO.
 * Document SEO is owned by PublicDocumentSeo (Phase 2C).
 */
import { useState } from "react";
import { PiCopy } from "react-icons/pi";
import { getOwlLogoPath } from "../lib/assets";
import { Paths } from "../router/Paths";
import {
  canCopySupportAccount,
  GREY_RECEIVING_DETAILS,
  SUPPORT_ECHOTOO,
} from "../lib/supportEchoToo";

const GLASS =
  "border border-white/15 bg-[#16161a]/85 shadow-[0_10px_28px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md supports-[backdrop-filter]:bg-[#121214]/58";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7D047]";

async function writeAccountNumber(accountNumber: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(accountNumber);
      return true;
    }
  } catch {
    // Some in-app browsers reject the async clipboard API.
  }
  try {
    const area = document.createElement("textarea");
    area.value = accountNumber;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

function CopyValueButton({
  value,
  idleLabel,
}: {
  value: string;
  idleLabel: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const label =
    status === "copied"
      ? "Copied"
      : status === "failed"
        ? "Copy unavailable"
        : idleLabel;

  return (
    <button
      type="button"
      className={[
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4",
        "border border-[#F7D047]/35 bg-[#F7D047]/10 text-[14px] font-semibold text-[#F7D047]",
        "touch-manipulation motion-reduce:transition-none",
        FOCUS,
      ].join(" ")}
      onClick={() => {
        void writeAccountNumber(value).then((copied) => {
          setStatus(copied ? "copied" : "failed");
        });
      }}
    >
      <PiCopy className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

export default function SupportEchoTooPage() {
  const ethiopia = SUPPORT_ECHOTOO.ethiopia;
  const showAccount = canCopySupportAccount(ethiopia);

  return (
    <div
      className="relative min-h-dvh overflow-x-hidden bg-[#0b0b0c] text-white"
      data-echotoo-support-page="true"
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div
          className="absolute left-1/2 top-0 h-64 w-[36rem] -translate-x-1/2"
          style={{
            background:
              "radial-gradient(ellipse at 50% 0%, rgba(247,208,71,0.16), transparent 68%)",
          }}
        />
        <svg
          className="absolute left-1/2 top-[-4%] h-[140%] w-[140%] max-w-none -translate-x-1/2"
          viewBox="0 0 800 1100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <ellipse cx="400" cy="210" rx="250" ry="96" stroke="rgba(247,208,71,0.16)" strokeWidth="1" />
          <ellipse cx="400" cy="210" rx="340" ry="150" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <ellipse cx="400" cy="210" rx="430" ry="214" stroke="rgba(247,208,71,0.08)" strokeWidth="1" />
          <path d="M-20 620C120 540 220 700 400 640C580 580 680 760 840 680" stroke="rgba(247,208,71,0.09)" strokeWidth="1.25" />
          <path d="M-40 760C140 680 250 860 420 790C590 720 690 900 860 820" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
        </svg>
      </div>

      <main
        className="relative mx-auto flex w-full max-w-[26rem] flex-col px-4 sm:max-w-md sm:px-6 lg:max-w-lg"
        style={{
          paddingTop: "max(1.25rem, env(safe-area-inset-top))",
          paddingBottom: "max(1.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <header className="flex flex-col items-center px-2 text-center">
          <img
            src={getOwlLogoPath()}
            alt="EchoToo"
            width={72}
            height={85}
            className="h-[4.5rem] w-auto"
            draggable={false}
          />
          <p className="mt-3 text-[13px] font-semibold uppercase tracking-[0.34em] text-[#F7D047]">
            EchoToo
          </p>
          <h1 className="mt-2.5 text-[1.35rem] font-medium leading-snug tracking-tight text-white">
            Support EchoToo
          </h1>
          <p className="mt-2 max-w-[18rem] text-[14px] leading-snug text-white/70">
            Help EchoToo connect more people.
          </p>
        </header>

        <section className={`mt-8 rounded-2xl px-4 py-4 ${GLASS}`} aria-labelledby="support-ethiopia">
          <h2 id="support-ethiopia" className="text-[15px] font-semibold text-white">
            Support from Ethiopia
          </h2>
          <p className="mt-3 text-[14px] leading-snug text-white/80">{ethiopia.bank}</p>
          {showAccount ? (
            <dl className="mt-3 space-y-2 text-[14px]">
              <div>
                <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                  Account holder
                </dt>
                <dd className="mt-1 text-white">{ethiopia.accountHolderName.trim()}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                  Account number
                </dt>
                <dd className="mt-1 break-all font-medium text-white">
                  {ethiopia.accountNumber.trim()}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                  Currency
                </dt>
                <dd className="mt-1 text-white">{ethiopia.currency}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-[14px] leading-relaxed text-white/60">
              Account holder and account number will be published here when they
              are supplied.
            </p>
          )}
          {showAccount ? (
            <div className="mt-4">
              <CopyValueButton
                value={ethiopia.accountNumber.trim()}
                idleLabel="Copy account number"
              />
            </div>
          ) : null}
        </section>

        <section className={`mt-8 rounded-2xl px-4 py-4 ${GLASS}`} aria-labelledby="support-grey">
          <h2 id="support-grey" className="text-[15px] font-semibold text-white">
            {SUPPORT_ECHOTOO.grey.title}
          </h2>
          <dl className="mt-3 space-y-2 text-[14px]">
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                Account holder
              </dt>
              <dd className="mt-1 text-white">{GREY_RECEIVING_DETAILS.accountHolderName}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">Bank</dt>
              <dd className="mt-1 text-white">{GREY_RECEIVING_DETAILS.bank}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                Account number
              </dt>
              <dd className="mt-1 break-all font-medium text-white">
                {GREY_RECEIVING_DETAILS.accountNumber}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                ACH routing
              </dt>
              <dd className="mt-1 text-white">{GREY_RECEIVING_DETAILS.achRouting}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                Account type
              </dt>
              <dd className="mt-1 text-white">{GREY_RECEIVING_DETAILS.accountType}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                Currency
              </dt>
              <dd className="mt-1 text-white">{GREY_RECEIVING_DETAILS.currency}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <CopyValueButton
              value={GREY_RECEIVING_DETAILS.accountNumber}
              idleLabel="Copy account number"
            />
            <CopyValueButton
              value={GREY_RECEIVING_DETAILS.achRouting}
              idleLabel="Copy ACH routing"
            />
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-white/55">
            {SUPPORT_ECHOTOO.grey.note}
          </p>
          <details className="mt-4 rounded-xl border border-white/10 px-3 py-2">
            <summary className="cursor-pointer text-[13px] font-medium text-white/70">
              Wire routing and bank address
            </summary>
            <p className="mt-2 text-[13px] leading-relaxed text-white/70">
              Wire routing {GREY_RECEIVING_DETAILS.wireRouting}.
              {GREY_RECEIVING_DETAILS.wireRouting === GREY_RECEIVING_DETAILS.achRouting
                ? " This is the same routing number as ACH."
                : ""}
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-white/70">
              {GREY_RECEIVING_DETAILS.bankAddress}
            </p>
          </details>
        </section>

        <p className="mt-10 text-center text-[13px] leading-relaxed text-white/55">
          Every contribution is voluntary. Thank you for the support.
        </p>

        <a
          href={Paths.links}
          className={`mt-6 inline-flex min-h-11 items-center justify-center text-[14px] font-medium text-[#F7D047] ${FOCUS} rounded-xl`}
        >
          Back to EchoToo links
        </a>
      </main>
    </div>
  );
}
