import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/ui/cn";

/**
 * The chat artefact (build/mockups-v3 `chat_in_pair()`, `.chat`): a WhatsApp-like column, the chat's other side named
 * in its head over a small note ("From the chat you added"), the bubbles on the chat ground. The depicted app's colours
 * are its own (data-artefact).
 */
export function ChatColumn({ name, note, className, children, ...rest }: { name: ReactNode; note?: ReactNode; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-artefact="" className={cn("chat", className)} {...rest}>
      <div className="chat-head">
        <div>
          <b>{name}</b>
          {note && <span>{note}</span>}
        </div>
      </div>
      <div className="chat-body">{children}</div>
    </div>
  );
}

/** One message: from the other side (white) or the user's own (`out`), with its time. `id` lets the pen find it. */
export function Bubble({ dir, time, id, children, className }: { dir: "in" | "out"; time?: ReactNode; id?: string; children: ReactNode; className?: string }) {
  return (
    <div id={id} className={cn("bub", dir === "out" ? "out" : "them", className)} data-bubble="">
      <span className="bub-text">{children}</span>
      {time && <time>{time}</time>}
    </div>
  );
}
