import { useTempUnit } from "@/hooks/use-temp-unit";
import { formatTemp } from "@/lib/units";
import { type fetchWeather } from "@/lib/weather";
import { DepartureTimeWord, type LeaveIn } from "./departure-picker";

export function WeatherSummary({
  weather,
  isLoading,
  isError,
  hasLocation,
  onRetry,
  onOpenProfile,
  timeSelector,
  forecastUnavailable = false,
  forecastSource,
  requestedDeparture,
  profileLabel = "baby profile",
}: {
  weather: Awaited<ReturnType<typeof fetchWeather>> | undefined;
  isLoading: boolean;
  isError: boolean;
  hasLocation: boolean;
  onRetry: () => void;
  onOpenProfile: () => void;
  /** When set (Walk), the leading time word is tappable to pick a later hour. */
  timeSelector?: { value: LeaveIn; onChange: (v: LeaveIn) => void };
  forecastUnavailable?: boolean;
  forecastSource?: Awaited<ReturnType<typeof fetchWeather>>;
  requestedDeparture?: string;
  /** "child profile" only for toddlers behind the toddler switch. */
  profileLabel?: string;
}) {
  const [unit] = useTempUnit();
  if (weather) {
    return (
      <div>
        <div className="flex items-baseline gap-2 flex-wrap">
          {timeSelector && (
            <DepartureTimeWord value={timeSelector.value} onChange={timeSelector.onChange} />
          )}
          <span className="text-2xl font-serif font-semibold text-ink">
            {formatTemp(weather.tempC, unit)}
          </span>
          <span className="text-sm text-ink/70">{weather.condition}</span>
          <span className="text-sm text-ink/40">
            · Feels like {formatTemp(weather.feelsLikeC, unit)}
          </span>
        </div>
        {timeSelector && timeSelector.value > 0 && (
          <p className="mt-1 text-xs text-ink/60">
            Hourly forecast near{" "}
            {new Intl.DateTimeFormat(undefined, {
              hour: "numeric",
              minute: "2-digit",
              timeZone: forecastSource?.sourceTimezone ?? "UTC",
            }).format(
              new Date(
                requestedDeparture ?? forecastSource?.fetchedAtIso ?? forecastSource?.asOfIso ?? "",
              ),
            )}{" "}
            ({forecastSource?.sourceTimezone ?? "UTC"}).
          </p>
        )}
      </div>
    );
  }

  if (forecastUnavailable) {
    return (
      <div>
        {timeSelector && (
          <DepartureTimeWord value={timeSelector.value} onChange={timeSelector.onChange} />
        )}
        <p className="mt-1 text-sm text-ink/60">No weather reading for this departure.</p>
      </div>
    );
  }

  if (isLoading) {
    return <p className="text-sm text-ink/40">Reading the sky…</p>;
  }

  // A failed fetch used to fall through to the "add a location" message below,
  // telling parents who already have one to go and add it again.
  if (isError || hasLocation) {
    return (
      <p className="text-sm text-ink/60">
        Couldn't read the weather.{" "}
        <button onClick={onRetry} className="text-primary underline">
          Try again
        </button>
      </p>
    );
  }

  return (
    <p className="text-sm text-ink/60">
      Add a location on your{" "}
      <button onClick={onOpenProfile} className="text-primary underline">
        {profileLabel}
      </button>{" "}
      to see the weather.
    </p>
  );
}
