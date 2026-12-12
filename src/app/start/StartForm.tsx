"use client";
import { leadBold } from "@/components/case/step";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowClockwise, CaretDown, WarningOctagon, WifiSlash } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { isValidTimeZone, resolvePaidAt, wallTimeNow, zoneForCountry, type PaidDay } from "@/lib/case/clock";
import { zoneOffsetMs } from "@/lib/checks/crossChecks";
import { saveCase, type LocalCase } from "@/lib/store/db";
import { OpenCaseError, openServerCase } from "@/lib/supabase/openCase";
import { useHydrated, useNow } from "@/components/case/hooks";
import { Button } from "@/ui/Button";
import { Choice, ChoiceGroup } from "@/ui/Choice";
import { Field, inputClass } from "@/ui/Field";
import { cn } from "@/ui/cn";

const s = t.start;
const OTHER = "__other";
const ZONES = Object.keys(s.tz.zones);
const INDONESIA_ZONES = ["Asia/Jakarta", "Asia/Pontianak", "Asia/Makassar", "Asia/Jayapura"];
const INDIA_ZONES = ["Asia/Kolkata"];

// Old names some browsers still report for the same zones.
const ALIASES: Record<string, string> = { "Asia/Calcutta": "Asia/Kolkata", "Asia/Ujung_Pandang": "Asia/Makassar" };
const detectedZone = () => {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    return ALIASES[z] ?? z;
  } catch {
    return "UTC";
  }
};
const countryFromZone = (tz: string): LocalCase["country"] | null =>
  INDIA_ZONES.includes(tz) ? "in" : INDONESIA_ZONES.includes(tz) ? "id" : null;

type Errors = { country?: string; time?: string; tz?: string };
type Fail = "offline" | "server" | "storage";

export function StartForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const created = useRef<{ id: string; country: LocalCase["country"] } | null>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const otherRef = useRef<HTMLInputElement>(null);

  const detected = hydrated ? detectedZone() : "";
  const [countryChoice, setCountry] = useState<LocalCase["country"] | null>(null);
  const [role, setRole] = useState<LocalCase["role"]>("victim");
  const [tzSelect, setTzSelect] = useState<string | null>(null); // null: the detected zone
  const [tzOther, setTzOther] = useState("");
  const [timeChoice, setTime] = useState<string | null>(null); // null: "now"
  const [day, setDay] = useState<PaidDay>("today");
  const [date, setDate] = useState("");
  const [tzOpen, setTzOpen] = useState(false);
  const [unsure, setUnsure] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Fail | null>(null);

  // a phone set to an Indian or Indonesian zone suggests the country (the user can still change it)
  const country = countryChoice ?? (detected ? countryFromZone(detected) : null);
  // a phone on another zone than the chosen country's: default to the country's zone, and say so
  const auto = detected ? zoneForCountry(country, detected) : { tz: detected, switched: false };
  const selectValue = tzSelect ?? auto.tz;
  const zoneSwitched = tzSelect === null && auto.switched && country !== null;
  const tz = selectValue === OTHER ? tzOther.trim() : selectValue;
  const tzOk = isValidTimeZone(tz);
  // the default is "now", kept current by a minute ticker; what is shown is exactly what is stored
  const tick = useNow(60_000);
  const timeValue = timeChoice ?? (tick && tzOk ? wallTimeNow(tz, new Date(tick)) : "");
  const paid = !unsure && tick && tzOk && timeValue ? resolvePaidAt({ day, time: timeValue, date }, tz, new Date(tick)) : null;
  const resolved = paid && "iso" in paid ? paid : null;
  const dayId = useId();
  // the user said when: their own time (or day), not the default "now"
  const userSetTime = timeChoice !== null || day !== "today";

  function validate(): Errors {
    const e: Errors = {};
    if (!country) e.country = s.country.error;
    if (!tzOk) e.tz = s.tz.otherError;
    if (!unsure && tzOk && timeValue) {
      const r = resolvePaidAt({ day, time: timeValue, date }, tz);
      if ("error" in r) e.time = s.when.errors[r.error];
    }
    return e;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    if (e.country || e.tz || e.time) {
      if (e.country) document.getElementById("country-in")?.focus();
      else if (e.time) timeRef.current?.focus();
      else {
        setTzOpen(true);
        otherRef.current?.focus();
      }
      return;
    }
    setBusy(true);
    setFailed(null);
    const now = new Date();
    const r = unsure || !timeValue ? null : resolvePaidAt({ day, time: timeValue, date }, tz, now);
    const scamAt = r && "iso" in r ? r.iso : undefined;

    let id: string;
    try {
      // a retry after a storage failure reuses the row already created for this country
      id = created.current?.country === country ? created.current.id : await openServerCase(country!);
      created.current = { id, country: country! };
    } catch (err) {
      setFailed(err instanceof OpenCaseError ? err.kind : "server");
      setBusy(false);
      return;
    }
    try {
      await saveCase({
        id,
        country: country!,
        role,
        tz,
        openedAt: now.toISOString(),
        ...(scamAt ? { scamAt, scamAtSource: userSetTime ? ("user" as const) : ("default" as const) } : {}),
        isDemo: false,
        status: "evidence",
      });
    } catch {
      setFailed("storage");
      setBusy(false);
      return;
    }
    router.push(`/case/${id}`);
  }

  const zoneLabel = (z: string) => s.tz.zones[z] ?? z;

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="flex flex-col gap-10">
      <ChoiceGroup legend={s.country.legend} error={errors.country} errorId="country-error">
        {(["in", "id"] as const).map((c) => (
          <Choice
            key={c}
            id={`country-${c}`}
            name="country"
            value={c}
            checked={country === c}
            onChange={() => {
              setCountry(c);
              setErrors((x) => ({ ...x, country: undefined }));
            }}
            hint={s.country[c].channel}
            invalid={Boolean(errors.country)}
            aria-describedby={errors.country ? "country-error" : undefined}
          >
            {s.country[c].name}
          </Choice>
        ))}
      </ChoiceGroup>

      <ChoiceGroup legend={s.role.legend}>
        {(["victim", "family"] as const).map((r) => (
          <Choice key={r} id={`role-${r}`} name="role" value={r} checked={role === r} onChange={() => setRole(r)} hint={s.role[r].hint}>
            {s.role[r].name}
          </Choice>
        ))}
      </ChoiceGroup>

      <Field label={s.when.label} help={s.when.help} error={errors.time} question>
        {(p) => (
          <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label={s.when.dayLabel} className="choices choices-inline">
              {(["today", "yesterday", "earlier"] as const).map((d) => (
                <Choice
                  key={d}
                  name="paid-day"
                  value={d}
                  checked={day === d}
                  disabled={unsure || !hydrated}
                  onChange={() => {
                    setDay(d);
                    setErrors((x) => ({ ...x, time: undefined }));
                  }}
                >
                  {s.when.days[d]}
                </Choice>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              {day === "earlier" && (
                <input
                  type="date"
                  aria-label={s.when.dateLabel}
                  value={unsure ? "" : date}
                  max={tick && tzOk ? new Date(tick + zoneOffsetMs(tick, tz)).toISOString().slice(0, 10) : undefined}
                  disabled={unsure || !hydrated}
                  aria-invalid={errors.time ? true : undefined}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setErrors((x) => ({ ...x, time: undefined }));
                  }}
                  className={cn(inputClass, "tabular-nums sm:w-52")}
                />
              )}
              <input
                {...p}
                aria-describedby={[p["aria-describedby"], resolved ? dayId : ""].filter(Boolean).join(" ") || undefined}
                ref={timeRef}
                type="time"
                value={unsure ? "" : timeValue}
                disabled={unsure || !hydrated}
                onChange={(e) => {
                  setTime(e.target.value);
                  setErrors((x) => ({ ...x, time: undefined }));
                }}
                className={cn(inputClass, "tabular-nums sm:w-44")}
              />
              {resolved && (
                <p id={dayId} className="text-small font-medium text-ink sm:ml-2">
                  {resolved.label}
                </p>
              )}
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={unsure}
                onChange={(e) => {
                  setUnsure(e.target.checked);
                  setErrors((x) => ({ ...x, time: undefined }));
                }}
              />
              {s.when.unsure}
            </label>
          </div>
        )}
      </Field>

      <div className="-mt-6 flex flex-col gap-2">
        <p className="text-small text-ink-2">
          {fmt(s.tz.collapsed, { zone: s.tz.short[tz] ?? tz })}.{" "}
          <button type="button" aria-expanded={tzOpen} aria-controls="tz-fields" onClick={() => setTzOpen((o) => !o)} className="link inline-flex min-h-12 items-center font-medium">
            {tzOpen ? s.tz.done : s.tz.change}
            <span className="sr-only"> {s.tz.changeLabel}</span>
          </button>
        </p>
        {zoneSwitched && country && <p className="text-small text-ink-2">{s.tz.countryZone[country]}</p>}
        <div id="tz-fields" hidden={!tzOpen} className="flex flex-col gap-4">
          <Field label={s.tz.label} help={s.tz.help}>
            {(p) => (
              <div className="relative">
                <select
                  {...p}
                  value={selectValue}
                  disabled={!hydrated}
                  onChange={(e) => {
                    setTzSelect(e.target.value);
                    setErrors((x) => ({ ...x, tz: undefined }));
                  }}
                  className={cn(inputClass, "appearance-none pr-12")}
                >
                  {detected && !ZONES.includes(detected) && <option value={detected}>{fmt(s.tz.detected, { zone: detected })}</option>}
                  {ZONES.map((z) => (
                    <option key={z} value={z}>
                      {z === detected ? fmt(s.tz.detected, { zone: zoneLabel(z) }) : zoneLabel(z)}
                    </option>
                  ))}
                  <option value={OTHER}>{s.tz.other}</option>
                </select>
                <CaretDown size={20} aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-2" />
              </div>
            )}
          </Field>
          {selectValue === OTHER && (
            <Field label={s.tz.otherLabel} help={s.tz.otherHelp} error={errors.tz}>
              {(p) => (
                <input
                  {...p}
                  ref={otherRef}
                  value={tzOther}
                  onChange={(e) => {
                    setTzOther(e.target.value);
                    setErrors((x) => ({ ...x, tz: undefined }));
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  className={inputClass}
                />
              )}
            </Field>
          )}
        </div>
      </div>

      {failed && (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="flex items-start gap-2 text-ink">
            {failed === "offline" ? (
              <WifiSlash size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-red" />
            ) : (
              <WarningOctagon size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-red" />
            )}
            <span>{leadBold(s.errors[failed])}</span>
          </p>
          <Button variant="secondary" onClick={() => formRef.current?.requestSubmit()} disabled={busy}>
            <ArrowClockwise size={20} aria-hidden="true" />
            {s.errors.retry}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-line pt-6">
        <Button type="submit" size="lg" loading={busy} disabled={!hydrated} className="w-full sm:w-auto sm:self-start">
          {s.submit}
        </Button>
        <p className="text-small text-ink-2">{s.privacy}</p>
      </div>
    </form>
  );
}
