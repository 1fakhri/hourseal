import type { Metadata } from "next";
import { t } from "@/i18n";
import { StartForm } from "./StartForm";

export const metadata: Metadata = { title: t.start.title, description: t.start.lead };

/**
 * Open a case (build/mockups-v3 start.html): the app shell with "New case" in the top bar, three questions, "What
 * happens next" beside them from 1181 px (a disclosure below), and "Open my case" in the action bar. StartForm draws the
 * whole shell, since the action bar's submit follows the form's state.
 */
export default function StartPage() {
  return <StartForm />;
}
