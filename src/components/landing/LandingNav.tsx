"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { LogoMark } from "@/components/shell/LogoMark";
import { ButtonLink } from "@/ui/ButtonLink";
import { Icon } from "@/ui/Icon";

const k = t.landing;
const LINKS = [
  { href: "#how", label: k.nav.how },
  { href: "#seal", label: k.nav.seal },
  { href: "#privacy", label: k.nav.privacy },
  { href: "#faq", label: k.nav.faq },
] as const;

/**
 * The landing's nav on the petrol field (landing.py `nav`): the reverse mark and wordmark, the four section links, "Try
 * the sample case" and the white "I just got scammed". On a phone the links fold into a menu button that opens them as a
 * panel under the bar; Escape or a chosen link closes it. Sticky, as in the mockup.
 */
export function LandingNav() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="nav" data-open={open || undefined}>
      <a href="#main" className="skip-link sr-only focus:not-sr-only">
        {t.app.skipLink}
      </a>
      <div className="hs-wrap">
        <Link href="/" aria-label={t.app.homeLink} className="brand">
          <LogoMark tone="reverse" />
          <span className="wordmark">{t.app.name}</span>
        </Link>
        <nav id="landing-nav" className="nav-links" aria-label={k.nav.label}>
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="nav-right">
          <Link className="textlink" href="/demo">
            {k.sample}
          </Link>
          <ButtonLink href="/start" size="sm">
            {k.cta}
          </ButtonLink>
          <button
            ref={button}
            type="button"
            className="iconbtn nav-menu"
            aria-label={k.nav.menu}
            aria-expanded={open}
            aria-controls="landing-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name={open ? "close" : "menu"} />
          </button>
        </div>
      </div>
    </header>
  );
}
