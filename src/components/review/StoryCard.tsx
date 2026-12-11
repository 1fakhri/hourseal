"use client";
// The report step's story card (F4): the AI's story, the chronology and the scam type, collapsed, read in one tap
// ("I've read it") or edited. Letters use the story only once it is read (render.ts filters unread AI text).
// In the AI fallback the story is the user's own words, started from a sentence starter.
import { useState } from "react";
import { BookOpenText, PencilSimple } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { REMOVED_NOTE } from "@/lib/ai/sanitize";
import { SCAM_TYPE_REASON, type ReviewField } from "@/lib/review/buildFields";
import type { StoryFlag } from "@/lib/review/storyCheck";
import { Notice } from "@/components/case/step";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { InlineEdit } from "./FieldEdit";
import { DoneLine } from "./Beats";

const s = t.report.story;

export function StoryCard({
  fields,
  country = "in",
  rules,
  pending,
  amountNote,
  paidTo = [],
  onRead,
  onLeaveOut,
  onEdit,
}: {
  fields: ReviewField[];
  /** an Indonesian case: the story and chronology are in Indonesian, because the IASC form and the police need it */
  country?: "in" | "id";
  rules: boolean;
  pending: ReviewField[];
  amountNote: string | null;
  /** the story or the chronology says the money went somewhere no confirmed receipt shows (U8 item 2): it waits for an
   *  edit or "Keep it as written" before it can be marked read */
  paidTo?: StoryFlag[];
  onRead: () => void;
  /** "Leave the story out for now": the letters go without it; nothing else waits on it */
  onLeaveOut: () => void;
  onEdit: (f: ReviewField, raw: string) => string | null;
}) {
  const type = fields.find((f) => f.key === "scam.type");
  const story = fields.find((f) => f.key === "scam.narrative");
  const timeline = fields.find((f) => f.key === "scam.timeline");
  const [expanded, setExpanded] = useState(false);
  const needs = pending.length > 0;
  // the story is the user's own words: the rules fallback, or an AI story an Indonesian form cannot use (U4 item 4)
  const own = rules || !!story?.ownWords;
  const writeStory = own && !!story && !story.confirmed;
  const id = country === "id";
  const starter = id ? s.starterId : s.starter;
  const storyHelp = id ? s.storyHelpId : s.storyHelp;
  const leftOut = !!story && story.confirmed && !story.value.trim();
  const [writing, setWriting] = useState(false);
  // the flags the user chose to keep as written: a new or different flag (a receipt corrected later) shows again
  const [kept, setKept] = useState<string[]>([]);
  const flagId = (f: StoryFlag) => `${f.key}|${f.said}|${f.paid.join("|")}`;
  // a note goes once its text is read or edited (both confirm it), or the user keeps the text as written
  const paidNotes = paidTo.filter((f) => !kept.includes(flagId(f)) && fields.some((x) => x.key === f.key && !x.confirmed));
  const minLength = (raw: string) => raw.trim().length <= starter.trim().length + 10;
  if (!story && !timeline) return null;
  const removed = [story, timeline].some((f) => f?.notes?.includes(REMOVED_NOTE));
  const timelinePending = !!timeline && !timeline.confirmed;
  return (
    <section
      id="story"
      aria-labelledby="story-title"
      className={cn("flex scroll-mt-28 flex-col gap-4 rounded-panel border bg-surface p-4 md:p-6", needs ? "border-check/40" : "border-line")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="story-title" className="flex items-center gap-2">
          <BookOpenText size={24} aria-hidden="true" className="shrink-0 text-accent-ink" />
          {s.title}
        </h2>
        {needs && <span className="rounded-full bg-check-wash px-3 py-1 text-small font-semibold text-check">{s.needs}</span>}
      </div>

      {!needs && !expanded ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <DoneLine>{leftOut ? s.doneLeftOut : s.done}</DoneLine>
          <Button variant="ghost" className="-mr-2 px-3" onClick={() => setExpanded(true)}>
            <PencilSimple size={20} aria-hidden="true" />
            {s.edit}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-small text-ink-secondary">
            {writeStory ? (rules ? (id ? s.leadRulesId : s.leadRules) : id ? s.leadOwnId : s.leadOwn) : id ? s.leadId : s.lead}
          </p>
          {type && (
            <TextBlock
              f={type}
              country={country}
              title={s.type}
              // the Indonesian forms' name for it first (U4 item 4)
              display={id && type.code && s.scamTypesId[type.code] ? fmt(s.typeId, { id: s.scamTypesId[type.code], en: type.value }) : undefined}
              help={s.typeHelp}
              editValue={type.code ?? "other"}
              onEdit={onEdit}
              // the AI and the rules disagreed (gate 2, H-1): said plainly until the user reads or changes it
              reason={!type.confirmed && type.reason === SCAM_TYPE_REASON ? s.typeCheck : undefined}
            />
          )}
          {story &&
            (writeStory || writing ? (
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <InlineEdit
                  f={story}
                  initial={starter}
                  country={country}
                  label={s.story}
                  help={storyHelp}
                  saveText={s.saveStory}
                  focus={writing}
                  rows={5}
                  onSave={(raw) => {
                    const err = minLength(raw) ? s.writeMore : onEdit(story, raw);
                    if (!err) setWriting(false);
                    return err;
                  }}
                  onCancel={writing ? () => setWriting(false) : undefined}
                />
              </div>
            ) : leftOut ? (
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <h3 className="text-small font-semibold text-ink-secondary">{s.story}</h3>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <p className="text-small text-ink-secondary">{s.leftOut}</p>
                  <Button variant="ghost" className="-mr-2 px-3" onClick={() => setWriting(true)}>
                    <PencilSimple size={20} aria-hidden="true" />
                    {s.write}
                  </Button>
                </div>
              </div>
            ) : (
              <TextBlock f={story} country={country} title={s.story} help={storyHelp} onEdit={onEdit} long />
            ))}
          {timeline && <TextBlock f={timeline} country={country} title={s.chronology} help={s.chronologyHelp} onEdit={onEdit} long lines />}
          {removed && <p className="text-small text-ink-secondary">{s.removed}</p>}
          {amountNote && <Notice tone="check">{amountNote}</Notice>}
          {paidNotes.length > 0 && (
            <Notice
              tone="check"
              action={
                <Button variant="ghost" className="shrink-0 self-start px-3" onClick={() => setKept((k) => [...k, ...paidNotes.map(flagId)])}>
                  {s.keep}
                </Button>
              }
            >
              {paidNotes.map((f) => (
                <p key={f.key + f.said}>
                  {fmt(f.paid.length > 1 ? s.paidToMany : s.paidTo, { where: s.paidWhere[f.key], said: f.said, paid: f.paid.join(s.paidAnd) })}
                </p>
              ))}
            </Notice>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {needs && (!writeStory || timelinePending) && paidNotes.length === 0 && (
              <Button variant="secondary" size="lg" className="w-full border-accent-ink/40 sm:w-auto" onClick={onRead}>
                {pending.every((f) => f.key === "scam.type") ? s.read : writeStory || story?.confirmed ? s.readChronology : s.read}
              </Button>
            )}
            {/* the story is never required: the letters can go without it */}
            {story && !story.confirmed && (
              <Button variant="ghost" className="w-full sm:w-auto" onClick={onLeaveOut}>
                {s.leaveOut}
              </Button>
            )}
            {!needs && (
              <Button variant="ghost" className="-ml-3 self-start px-3" onClick={() => setExpanded(false)}>
                {s.showLess}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** One text, collapsed to a few lines, with Show all and Edit. */
function TextBlock({
  f,
  title,
  help,
  editValue,
  display,
  onEdit,
  long = false,
  lines = false,
  reason,
  country,
}: {
  f: ReviewField;
  title: string;
  help: string;
  /** shown instead of the value (the value is still what is edited) */
  display?: string;
  /** a question to answer before it goes in the report (shown in the check colour) */
  reason?: string;
  editValue?: string;
  onEdit: (f: ReviewField, raw: string) => string | null;
  long?: boolean;
  lines?: boolean;
  country: "in" | "id";
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const rows = lines ? f.value.split("\n").filter(Boolean) : [];
  const cut = long && (lines ? rows.length > 3 : f.value.length > 260);
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 className="text-small font-semibold text-ink-secondary">{title}</h3>
        {!editing && (
          <Button variant="ghost" className="-mr-2 px-3" aria-label={fmt(s.editLabel, { title })} onClick={() => setEditing(true)}>
            <PencilSimple size={20} aria-hidden="true" />
            {s.edit}
          </Button>
        )}
      </div>
      {editing ? (
        <InlineEdit
          f={f}
          initial={editValue ?? f.value}
          country={country}
          label={title}
          help={help}
          rows={lines ? 8 : 6}
          onSave={(raw) => {
            const err = onEdit(f, raw);
            if (!err) setEditing(false);
            return err;
          }}
          onCancel={() => setEditing(false)}
        />
      ) : lines ? (
        <ol className="flex flex-col gap-2">
          {(open || !cut ? rows : rows.slice(0, 3)).map((l, i) => {
            const at = l.indexOf(": ");
            return (
              <li key={i} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                {at > 0 && <span className="num shrink-0 text-caption text-ink-secondary sm:w-44 sm:pt-0.5">{l.slice(0, at)}</span>}
                <span className="text-small text-ink">{at > 0 ? l.slice(at + 2) : l}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className={cn("whitespace-pre-line text-ink", long ? "text-small" : "font-medium", cut && !open && "line-clamp-4")}>{display ?? (f.value || s.empty)}</p>
      )}
      {reason && !editing && <p className="text-small font-medium text-check">{reason}</p>}
      {cut && !editing && (
        <Button variant="ghost" className="-ml-3 self-start px-3" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? s.showLess : s.showAll}
        </Button>
      )}
    </div>
  );
}
