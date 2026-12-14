import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/ui/cn";

/**
 * The chat artefact (handoff "Chat column"): a phone-width WhatsApp-like column in the platform face, bubbles straight
 * on the chat ground, no shadow, no rounding. `name` is the chat's title; `note` the small line under it ("The
 * scammer, posing as police"). `crop`: the phone pair's tighter padding.
 */
export function ChatColumn({
  name,
  note,
  crop = false,
  className,
  children,
  ...rest
}: { name: ReactNode; note?: ReactNode; crop?: boolean; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-artefact="" className={cn("chatcol", crop && "chat-crop", className)} {...rest}>
      <p className="chat-h">
        {name}
        {note && <small>{note}</small>}
      </p>
      <div className="chat-b">{children}</div>
    </div>
  );
}

/** One message: `in` (white, from the other side) or `out` (green, the user's), with its time and, outgoing, read ticks. */
export function Bubble({ dir, time, read = false, children, className }: { dir: "in" | "out"; time?: ReactNode; read?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={cn("bub", dir === "in" ? "bub-in" : "bub-out", className)} data-bubble="">
      <p>{children}</p>
      {time && (
        <p className="bub-meta">
          {time}
          {read && dir === "out" && (
            <svg viewBox="0 0 16 11" role="img" aria-label="Read">
              <path d="M11.1.6 5.3 7.9 2.6 5.4l-.9 1 3.7 3.4L12.1 1.4zM14.6.6 8.8 7.9l-.6-.5-.9 1 1.6 1.4L15.6 1.4z" fill="#53BDEB" />
            </svg>
          )}
        </p>
      )}
    </div>
  );
}

/** The day chip ("Today"), as WhatsApp sets it between messages. */
export function ChatDay({ children }: { children: ReactNode }) {
  return <p className="chat-day">{children}</p>;
}
