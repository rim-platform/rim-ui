import {
  DATE_FORMATS,
  useDateFormatStore,
  type DateFormat,
} from "../../../shared/state/useDateFormatStore";
import { useClockFormatStore, type ClockFormat } from "../../../shared/state/useClockFormatStore";
import { cn } from "../../../shared/ui/cn";
import { formatDateAs } from "../../../shared/utils/formatTime";
import { MoreInfo } from "../../../shared/ui/MoreInfo";

const EXAMPLE_DATE = new Date(2026, 2, 31);

/** Settings of the language, how dates look and the clock of this device. */
export function LanguageTimeSettings() {
  const dateFormat = useDateFormatStore((s) => s.dateFormat);
  const setDateFormat = useDateFormatStore((s) => s.setDateFormat);
  const clockFormat = useClockFormatStore((s) => s.clockFormat);
  const setClockFormat = useClockFormatStore((s) => s.setClockFormat);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-rim-text">Language &amp; time</h2>
        <p className="mt-1 text-sm text-rim-text-muted">
          The language, the dates and the clock this device shows.
        </p>
      </div>
      <section aria-labelledby="language-heading">
        <h3
          id="language-heading"
          data-settings-anchor="language.language"
          className="text-sm font-semibold text-rim-text"
        >
          Language
        </h3>
        <div className="mt-2 rounded-lg border border-rim-line bg-rim-panel px-4 py-3 text-sm text-rim-text">
          English
        </div>
      </section>
      <section aria-labelledby="date-format-heading">
        <h3
          data-settings-anchor="language.date-format"
          id="date-format-heading"
          className="text-sm font-semibold text-rim-text"
        >
          Dates look like
        </h3>
        <div role="radiogroup" aria-labelledby="date-format-heading" className="mt-2 space-y-2">
          {DATE_FORMATS.map((format: DateFormat) => {
            const example = formatDateAs(EXAMPLE_DATE, format);
            return (
              <button
                key={format}
                type="button"
                role="radio"
                aria-checked={dateFormat === format}
                onClick={() => setDateFormat(format)}
                className={cn(
                  "block w-full rounded-lg border px-4 py-2 text-left text-sm transition",
                  dateFormat === format
                    ? "border-rim-accent bg-rim-accent/10"
                    : "border-rim-line hover:bg-white/5",
                )}
              >
                {format === "auto" ? (
                  <span className="text-rim-text">
                    Automatic — follows your computer ({example})
                  </span>
                ) : (
                  <>
                    <span className="text-rim-text">{example}</span>{" "}
                    <span className="text-rim-text-muted">{format}</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="clock-heading">
        <h3
          data-settings-anchor="language.clock"
          id="clock-heading"
          className="text-sm font-semibold text-rim-text"
        >
          Clock
        </h3>
        <div className="mt-2 rounded-lg border border-rim-line bg-rim-panel px-4">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-sm font-medium text-rim-text">Clock</div>
              <div className="text-xs text-rim-text-muted">
                How times of day are shown on this device.
              </div>
            </div>
            <select
              aria-label="Clock"
              value={clockFormat}
              onChange={(e) => setClockFormat(e.target.value as ClockFormat)}
              className="rounded-md border border-rim-line bg-rim-void px-3 py-2 text-sm text-rim-text outline-none focus:border-rim-accent/40"
            >
              <option value="auto">Automatic</option>
              <option value="12h">12-hour (9:05 PM)</option>
              <option value="24h">24-hour (21:05)</option>
            </select>
          </div>
        </div>
        <div className="mt-2">
          <MoreInfo>
            <p>Automatic follows the browser&apos;s language.</p>
          </MoreInfo>
        </div>
      </section>
    </div>
  );
}
