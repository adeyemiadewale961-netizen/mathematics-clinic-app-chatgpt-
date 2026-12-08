import { useEffect, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import {
  checkYoutubeSubscriptionForLesson,
  connectYoutubeSubscriptionAccount,
  dismissYoutubeInvite,
  getYoutubeInviteStatus,
} from "@/lib/clinic/youtube";
import { supabase } from "@/lib/auth/supabase-client";

export function YoutubeSubscriptionInvite({ clinicUserId }: { clinicUserId: string }) {
  const [open, setOpen] = useState(false);
  const [openedYoutube, setOpenedYoutube] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");

  useEffect(() => {
    let active = true;
    void getYoutubeInviteStatus()
      .then((responded) => { if (active && !responded) setOpen(true); })
      .catch(() => { if (active) setOpen(true); });
    void supabase?.auth.getSession().then(({ data }) => {
      if (!active || !data.session?.provider_token) return;
      void checkYoutubeSubscriptionForLesson()
        .then((result) => {
          if (!active) return;
          setVerificationMessage(result.subscribed
            ? "Your YouTube subscription is verified. Thank you!"
            : "Your Google account is connected. We could not find an active subscription to Mathematics Clinic Nigeria yet.");
        })
        .catch(() => undefined);
    });
    return () => { active = false; };
  }, [clinicUserId]);

  const skip = async () => {
    setBusy(true);
    setError("");
    try { await dismissYoutubeInvite(); setOpen(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save your choice. Please try again."); }
    finally { setBusy(false); }
  };

  if (!open && !verificationMessage) return null;
  return (
    <>
      {verificationMessage ? (
        <div className="fixed inset-x-3 top-3 z-[70] mx-auto max-w-lg rounded-2xl border border-line bg-card p-3 text-sm font-semibold shadow-xl" role="status">
          {verificationMessage}
          <button className="ml-2 underline" onClick={() => setVerificationMessage("")}>Close</button>
        </div>
      ) : null}
      {open ? (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="youtube-invite-title">
          <Card>
            <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Mathematics Clinic Nigeria</p>
            <h2 id="youtube-invite-title" className="mt-1 font-display text-2xl text-navy">Stay connected on YouTube</h2>
            <p className="mt-2 text-sm text-muted">Subscribe to our YouTube channel for new mathematics lessons and Clinic updates. This is optional; you can continue using the app without subscribing.</p>
            <div className="mt-4 space-y-2">
              <a className="flex min-h-11 w-full items-center justify-center rounded-2xl bg-clinic px-4 text-sm font-semibold text-paper" href="https://www.youtube.com/@mathematicsclinicnigeria" target="_blank" rel="noreferrer" onClick={() => setOpenedYoutube(true)}>Open Mathematics Clinic on YouTube</a>
              {openedYoutube ? (
                <Btn className="w-full" disabled={busy} onClick={() => {
                  setBusy(true); setError("");
                  void connectYoutubeSubscriptionAccount().catch((reason: unknown) => {
                    setError(reason instanceof Error ? reason.message : "Google connection could not be started.");
                    setBusy(false);
                  });
                }}>{busy ? "Connecting…" : "I've subscribed — verify my subscription"}</Btn>
              ) : null}
              <Btn tone="ghost" className="w-full" disabled={busy} onClick={() => void skip()}>Not now — continue to the app</Btn>
            </div>
            {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
          </Card>
        </div>
      ) : null}
    </>
  );
}
