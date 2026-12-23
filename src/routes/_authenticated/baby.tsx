import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { TempUnitToggle } from "@/hooks/use-temp-unit";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { WardrobeIcon, SettingsIcon, HeartIcon } from "@/components/icons";
import {
  getCurrentLocation,
  locationErrorMessage,
  canOpenAppSettings,
  openAppSettings,
  shouldOfferAppSettings,
  type LocationFailureStatus,
} from "@/lib/location-service";
import { CitySearch } from "@/components/city-search";
import { reverseGeocodeLabel, coordinateLabel } from "@/lib/reverse-geocode";
import { SiteFooter } from "@/components/site-footer";
import { lightHaptic, successHaptic, warningHaptic } from "@/lib/haptics";
import { isNativeApp } from "@/lib/platform";
import { useLocationPermissionRecovery } from "@/hooks/use-location-permission-recovery";
import { TemperaturePreference } from "@/components/temperature-preference";
import { ChildPreferencesFields } from "@/components/child-preferences-fields";
import { DEFAULT_CHILD_PREFERENCES, normalizeChildPreferences } from "@/lib/child-preferences";
import { toddlerSupportEnabled } from "@/lib/feature-flags";
import { childWording } from "@/lib/child-wording";
import { ageInMonths } from "@/lib/baby-age";

export const Route = createFileRoute("/_authenticated/baby")({
  head: () => ({
    meta: [
      { title: "Baby profile — Layerly" },
      {
        name: "description",
        content:
          "Update your baby's name, birth date, temperature preference, and location so Layerly can dress them right.",
      },
      { property: "og:title", content: "Baby profile — Layerly" },
      { property: "og:url", content: "https://layerly.online/baby" },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: "https://layerly.online/baby" }],
  }),
  component: BabyPage,
});

// Only this account can see the Insights link; the page itself is gated
// server-side as well (and independently, on both id and email — see
// funnel.functions.ts), so this is purely about not showing a dead entry.
const OWNER_USER_ID = "ac24b320-61a2-4904-9651-5d6ff5e31e1f";
const OWNER_EMAIL = "nastasija.r@proton.me";

function BabyPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = Route.useRouteContext();
  const isOwner = user?.id === OWNER_USER_ID && user?.email?.toLowerCase() === OWNER_EMAIL;

  const babyQ = useQuery({
    queryKey: ["baby"],
    queryFn: async () => {
      const { data, error } = await supabase.from("babies").select("*").limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [pref, setPref] = useState(3);
  const [locLabel, setLocLabel] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lon, setLon] = useState<number | null>(null);
  const [prefs, setPrefs] = useState(DEFAULT_CHILD_PREFERENCES);
  const showPrefs = toddlerSupportEnabled();
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<LocationFailureStatus | null>(null);

  // If the user enables location in iPhone Settings and comes back, drop the denied state.
  useLocationPermissionRecovery(
    locError === "permission-denied" || locError === "location-disabled",
    useCallback(() => setLocError(null), []),
  );

  // Seed the form once. React Query refetches on window focus, and phones
  // background apps constantly — re-seeding on every refetch threw away
  // whatever the parent had typed but not yet saved.
  const seededForm = useRef(false);
  useEffect(() => {
    if (!babyQ.data || seededForm.current) return;
    seededForm.current = true;
    setName(babyQ.data.name);
    setDob(babyQ.data.dob);
    setPref(babyQ.data.temperature_pref);
    setLocLabel(babyQ.data.location_label ?? "");
    setLat(babyQ.data.latitude);
    setLon(babyQ.data.longitude);
    setPrefs(normalizeChildPreferences(babyQ.data));
  }, [babyQ.data]);

  const useGPS = async () => {
    if (locating) return;
    lightHaptic();
    setLocating(true);
    setLocError(null);
    // Explicit tap: always force a fresh GPS read, even if a location is saved.
    const result = await getCurrentLocation({ force: true });

    setLocating(false);

    if (result.status !== "success") {
      warningHaptic();
      setLocError(result.status);
      return;
    }

    const { latitude, longitude } = result;
    setLat(latitude);
    setLon(longitude);
    const label = await reverseGeocodeLabel(latitude, longitude);
    setLocLabel(label ?? coordinateLabel(latitude, longitude));
    successHaptic();
    // Nothing is written until the form is saved, so don't claim otherwise.
    toast.success("Location found — tap Save to keep it");
  };

  const save = useMutation({
    mutationFn: async () => {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user!.id;
      const payload = {
        user_id: uid,
        name: name.trim(),
        dob,
        temperature_pref: pref,
        location_label: locLabel || null,
        latitude: lat,
        longitude: lon,
        // Hidden controls leave the saved preferences exactly as they were.
        ...(showPrefs ? prefs : {}),
        updated_at: new Date().toISOString(),
      };
      if (babyQ.data) {
        const { error } = await supabase.from("babies").update(payload).eq("id", babyQ.data.id);
        if (error) throw error;
        return { isNew: false as const };
      } else {
        const { error } = await supabase.from("babies").insert(payload).select().single();
        if (error) throw error;
        return { isNew: true as const };
      }
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["baby"] });
      qc.invalidateQueries({ queryKey: ["wardrobe"] });
      successHaptic();
      toast.success("Saved");
      navigate({ to: result?.isNew ? "/onboarding/wardrobe" : "/today" });
    },
    onError: (e: Error) => {
      warningHaptic();
      toast.error(e.message ?? "Save failed");
    },
  });

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <div className="mx-auto max-w-md px-6 py-8">
        <Link to="/today" className="text-sm text-ink/60">
          ← Today
        </Link>
        <h1 className="mt-6 text-3xl font-serif font-semibold">
          {childWording(ageInMonths(dob)).Noun} profile
        </h1>

        <form
          className="mt-8 space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Name">
            <input
              className="input"
              required
              autoComplete="given-name"
              autoCapitalize="words"
              enterKeyHint="next"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Leo"
            />
          </Field>

          <Field label="Date of birth">
            <input
              type="date"
              className="input"
              required
              value={dob}
              onChange={(e) => setDob(e.target.value)}
            />
          </Field>

          <TemperaturePreference
            value={pref}
            onChange={setPref}
            noun={childWording(ageInMonths(dob)).noun}
          />

          {showPrefs && <ChildPreferencesFields value={prefs} onChange={setPrefs} />}

          <Field label="Location">
            <CitySearch
              value={locLabel}
              onChange={setLocLabel}
              placeholder="Start typing a city"
              inputClassName="input w-full"
              onSelect={(place) => {
                setLat(place.latitude);
                setLon(place.longitude);
                setLocLabel(place.label);
              }}
            />
            <button
              type="button"
              onClick={useGPS}
              disabled={locating}
              className="mt-2 text-sm text-primary font-medium disabled:opacity-60"
            >
              {locating ? "Finding your location…" : "Use my current location"}
            </button>
            {locError && (
              <div className="mt-2 rounded-2xl border border-black/10 bg-surface p-3">
                <p className="text-xs text-ink/70">{locationErrorMessage(locError)}</p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs font-medium text-primary">
                  <button
                    type="button"
                    onClick={() => {
                      setLocError(null);
                      document
                        .querySelector<HTMLInputElement>('input[placeholder="Start typing a city"]')
                        ?.focus();
                    }}
                  >
                    Choose location manually
                  </button>
                  {(locError === "timeout" ||
                    locError === "unavailable" ||
                    locError === "error") && (
                    <button type="button" onClick={useGPS}>
                      Retry
                    </button>
                  )}
                  {canOpenAppSettings() && shouldOfferAppSettings(locError) && (
                    <button type="button" onClick={() => void openAppSettings()}>
                      Open Settings
                    </button>
                  )}
                </div>
              </div>
            )}
            {lat !== null && lon !== null && (
              <p className="text-[11px] text-ink/40 mt-1">
                {lat.toFixed(3)}, {lon.toFixed(3)}
              </p>
            )}
          </Field>

          {save.isError && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/25 bg-surface p-3 text-sm text-destructive"
            >
              Your changes weren't saved. They're still here — please try again.
            </p>
          )}

          <button
            type="submit"
            disabled={save.isPending}
            className="w-full rounded-2xl bg-primary text-primary-foreground py-3 font-medium shadow-md shadow-primary/20 disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </form>

        {babyQ.data && (
          <div className="mt-8 pt-6 border-t border-black/5 space-y-2">
            <TempUnitToggle />
            <NavCard
              to="/wardrobe"
              title="Wardrobe"
              desc="Update what you own"
              icon={
                <span className="w-10 h-10 rounded-full bg-primary/15 inline-flex items-center justify-center text-primary">
                  <WardrobeIcon size={22} />
                </span>
              }
            />
            <NavCard
              to="/account"
              title="Account & data"
              desc="Sign out, export, delete"
              icon={
                <span className="w-10 h-10 rounded-full bg-primary/15 inline-flex items-center justify-center text-primary">
                  <SettingsIcon size={22} />
                </span>
              }
            />
            {isOwner && (
              <NavCard
                to="/insights"
                title="Insights"
                desc="Funnel and sign-in analytics"
                icon={
                  <span className="w-10 h-10 rounded-full bg-primary/15 inline-flex items-center justify-center text-primary">
                    <SettingsIcon size={22} />
                  </span>
                }
              />
            )}
            {/* Apple requires In-App Purchase for any donation reachable from
                inside the iOS app (guideline 3.1.1), so this stays web-only —
                Android and browser users keep it, the iOS binary doesn't
                carry an external payment link at all. */}
            {!isNativeApp() && (
              <NavCard
                href="https://buymeacoffee.com/nastasija"
                title="Support Layerly"
                desc="Help support independent development"
                icon={
                  <span className="w-10 h-10 rounded-full bg-primary/15 inline-flex items-center justify-center text-primary">
                    <HeartIcon size={22} />
                  </span>
                }
              />
            )}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-ink/40">Not sure? You can change this later.</p>

        <SiteFooter className="mt-14" />
      </div>

      <style>{`.input { width:100%; min-width:0; max-width:100%; box-sizing:border-box; border:1px solid rgba(0,0,0,0.1); background: color-mix(in oklab, var(--canvas) 60%, transparent); padding: .75rem 1rem; border-radius: 1rem; font-size: .875rem; outline: none; }
      .input:focus { border-color: color-mix(in oklab, var(--primary) 40%, transparent); }`}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-widest text-primary/60 block mb-2">
        {label}
      </span>
      {children}
    </label>
  );
}

function NavCard({
  to,
  href,
  title,
  desc,
  icon,
}: {
  to?: "/wardrobe" | "/account" | "/insights";
  href?: string;
  title: string;
  desc: string;
  icon: React.ReactNode;
}) {
  const className =
    "flex items-center gap-3 p-4 rounded-2xl bg-surface border border-black/5 hover:border-primary/30 transition-colors";
  const children = (
    <>
      <span className="inline-flex items-center justify-center" aria-hidden>
        {icon}
      </span>
      <div className="flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-ink/50">{desc}</p>
      </div>
      <span className="text-primary">→</span>
    </>
  );

  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }

  return (
    <Link to={to!} className={className}>
      {children}
    </Link>
  );
}
