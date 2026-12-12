"use client";
// The report step's story card (F4): the AI's story, the chronology and the scam type, collapsed, read in one tap
// ("I've read it") or edited. Letters use the story only once it is read (render.ts filters unread AI text).
// In the AI fallback the story is the user's own words, started from a sentence starter.
import { useState } from "react";
import { PencilSimple, Question } from "@phosphor-icons/react/dist/ssr";
import { fmt, t } from "@/i18n";
import { REMOVED_NOTE } from "@/lib/ai/sanitize";
import { SCAM_TYPE_REASON, type ReviewField } from "@/lib/review/buildFields";
import type { StoryFlag } from "@/lib/review/storyCheck";
import { Notice } from "@/components/case/step";
import { Paper } from "@/components/artefacts/Paper";
import { Button } from "@/ui/Button";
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
      className="flex scroll-mt-[calc(var(--case-head)-1px)] flex-col gap-4 border-t border-line pt-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="story-title">{s.title}</h2>
        {/* waiting on the user: said in words in the needs-checking ink, never a pill */}
        {needs && (
          <span className="inline-flex items-center gap-1.5 text-small font-semibold text-needs">
            <Question size={18} aria-hidden="true" />
            {s.needs}
          </span>
        )}
      </div>

      {!needs && !expanded ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <DoneLine>{leftOut ? s.doneLeftOut : s.done}</DoneLine>
          <Button variant="ghost" onClick={() => setExpanded(true)}>
            <PencilSimple size={20} aria-hidden="true" />
            {s.edit}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-ink-2">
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
                <h3>{s.story}</h3>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <p className="text-small text-ink-2">{s.leftOut}</p>
                  <Button variant="ghost" onClick={() => setWriting(true)}>
                    <PencilSimple size={20} aria-hidden="true" />
                    {s.write}
                  </Button>
                </div>
              </div>
            ) : (
              <TextBlock f={story} country={country} title={s.story} help={storyHelp} onEdit={onEdit} long />
            ))}
          {timeline && <TextBlock f={timeline} country={country} title={s.chronology} help={s.chronologyHelp} onEdit={onEdit} long lines />}
          {removed && <p className="text-small text-ink-2">{s.removed}</p>}
          {amountNote && <Notice tone="check">{amountNote}</Notice>}
          {paidNotes.length > 0 && (
            <Notice
              tone="check"
              action={
                <Button variant="ghost" className="shrink-0 self-start" onClick={() => setKept((k) => [...k, ...paidNotes.map(flagId)])}>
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
              <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={onRead}>
                {pending.every((f) => f.key === "scam.type") ? s.read : writeStory || story?.confirmed ? s.readChronology : s.read}
              </Button>
            )}
            {/* the story is never required: the letters can go without it */}
            {story && !story.confirmed && (
              <Button variant="ghost" className="self-start sm:self-auto" onClick={onLeaveOut}>
                {s.leaveOut}
              </Button>
            )}
            {!needs && (
              <Button variant="ghost" className="self-start" onClick={() => setExpanded(false)}>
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
/** The start of a long text that ends at a clean break: its first paragraph, cut back to whole sentences under 260. */
export function firstPart(text: string): string {
  const para = text.split(/\n\s*\n/)[0].trim();
  if (para.length <= 260) return para;
  const head = para.slice(0, 260);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  return end > 60 ? head.slice(0, end + 1) : para;
}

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
        <h3>{title}</h3>
        {!editing && (
          <Button variant="ghost" aria-label={fmt(s.editLabel, { title })} onClick={() => setEditing(true)}>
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
        // the chronology goes to the police: a document, on paper in the serif (taste-5 ruling 1); the times stay in the
        // interface face, so they line up as a column
        <Paper className="max-w-[680px]">
          <ol className="flex flex-col">
            {(open || !cut ? rows : rows.slice(0, 3)).map((l, i) => {
              const at = l.indexOf(": ");
              return (
                <li key={i} className="flex flex-col gap-0.5 border-t border-sheet-rule py-2 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
                  {at > 0 && <span className="num shrink-0 pt-px text-small text-ink-2 sm:w-44">{l.slice(0, at)}</span>}
                  <span className="serif text-ink">{at > 0 ? l.slice(at + 2) : l}</span>
                </li>
              );
            })}
          </ol>
        </Paper>
      ) : (
        long ? (
          // the story is the letters' text: on paper, in the serif (handoff "Paper document")
          <Paper className="max-w-[680px]">
            <div className="serif">
              {/* folded: the first whole paragraph (or whole sentences), never a line cut with an ellipsis (taste-3 ruling 3) */}
              <p className="whitespace-pre-line">{cut && !open ? firstPart(display ?? f.value) : (display ?? (f.value || s.empty))}</p>
            </div>
          </Paper>
        ) : (
          <p className="whitespace-pre-line font-medium text-ink">{display ?? (f.value || s.empty)}</p>
        )
      )}
      {reason && !editing && (
        <p className="flex items-start gap-2 text-small font-medium text-needs">
          <Question size={20} aria-hidden="true" className="mt-px shrink-0" />
          {reason}
        </p>
      )}
      {cut && !editing && (
        <Button variant="ghost" className="self-start" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? s.showLess : s.showAll}
        </Button>
      )}
    </div>
  );
}
