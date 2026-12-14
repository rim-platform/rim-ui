import { useRef, type KeyboardEvent, type ReactNode } from "react";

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
const AUTOMATIC = "Automatic (follows this computer)";
const CLOCKS: { value: ClockFormat; example: string; name: string }[] = [
  { value: "24h", example: "21:05", name: "· 24-hour" },
  { value: "12h", example: "9:05 PM", name: "· 12-hour" },
  { value: "auto", example: "", name: "" },
];

interface RadioCardsProps<T extends string> {
  labelledBy: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode }[];
}

/** A group of option cards that works as one radio group: arrow keys move and choose. */
function RadioCards<T extends string>({
  labelledBy,
  value,
  onChange,
  options,
}: RadioCardsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowDown" || event.key === "ArrowRight")
      next = (index + 1) % options.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
      next = (index - 1 + options.length) % options.length;
    else return;
    event.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="mt-2 space-y-2">
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(node) => {
            refs.current[index] = node;
          }}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className={cn(
            "block w-full rounded-lg border px-4 py-2 text-left text-sm transition",
            value === option.value
              ? "border-rim-accent bg-rim-accent/10"
              : "border-rim-line hover:bg-white/5",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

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
        <RadioCards
          labelledBy="date-format-heading"
          value={dateFormat}
          onChange={setDateFormat}
          options={DATE_FORMATS.map((format: DateFormat) => {
            const example = formatDateAs(EXAMPLE_DATE, format);
            return {
              value: format,
              label:
                format === "auto" ? (
                  <>
                    <span className="text-rim-text">{AUTOMATIC}</span>{" "}
                    <span className="text-rim-text-muted">{example}</span>
                  </>
                ) : (
                  <>
                    <span className="text-rim-text">{example}</span>{" "}
                    <span className="text-rim-text-muted">{format}</span>
                  </>
                ),
            };
          })}
        />
      </section>
      <section aria-labelledby="clock-heading">
        <h3
          data-settings-anchor="language.clock"
          id="clock-heading"
          className="text-sm font-semibold text-rim-text"
        >
          Clock
        </h3>
        <RadioCards
          labelledBy="clock-heading"
          value={clockFormat}
          onChange={setClockFormat}
          options={CLOCKS.map(({ value, example, name }) => ({
            value,
            label: example ? (
              <>
                <span className="text-rim-text">{example}</span>{" "}
                <span className="text-rim-text-muted">{name}</span>
              </>
            ) : (
              <span className="text-rim-text">{AUTOMATIC}</span>
            ),
          }))}
        />
        <div className="mt-2">
          <MoreInfo>
            <p>
              Words are always English. Automatic only takes the order of day and month and the
              12-hour or 24-hour clock from this computer.
            </p>
          </MoreInfo>
        </div>
      </section>
    </div>
  );
}
