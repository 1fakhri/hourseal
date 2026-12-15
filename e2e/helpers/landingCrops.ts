// The landing's product crops (plan-v3 Task 2 step 3, Task 9 step 3): pure data, shared by e2e/landing-crops.spec.ts
// and the unit test that checks every landing image has a crop and declares its size (src/t9b.test.ts).
export type Clip = { x: number; y: number; width: number; height: number };
/**
 * The union of the visible elements' boxes, `pad` CSS px around them (one number, or top, right, bottom, left). `until`
 * ends it `pad` px under that element instead; `height` fixes the height from the top edge.
 */
export type Around = { around: string[]; pad: number | [number, number, number, number]; until?: string; height?: number };
/** The app walk's screens (landing-crops.spec.ts): the India sample case (sealed once, locally) and Indonesia's report. */
export type AppScreen = "in-home" | "in-evidence" | "in-check-mismatch" | "in-report" | "in-sealed" | "in-verify-green" | "in-verify-red" | "id-report";
export type LandingCrop =
  | {
      name: string;
      source: "mock";
      /** a path under build/mockups-v3/ (file URL) */
      url: string;
      viewport: [number, number];
      /** a selector (the element's own box) or a page rectangle in CSS px */
      clip: string | Clip;
    }
  | {
      name: string;
      source: "app";
      screen: AppScreen;
      viewport: [number, number];
      clip: Clip | Around;
      /** a viewport crop: the page scrolled so this element's top sits 16 px under the sticky top bar and step line */
      scroll?: string;
    };

export const PHONE: Clip = { x: 0, y: 0, width: 390, height: 844 };
// the rectangles are measured on the 1440 mockups: the app column starts at x 312 (48 + 200 rail + 64), 704 wide
export const LANDING_CROPS: LandingCrop[] = [
  { name: "hero-case-home", source: "mock", url: "color/c/case-home.html", viewport: [1440, 880], clip: { x: 0, y: 0, width: 1440, height: 880 } },
  { name: "phone-case-home", source: "mock", url: "color/c/case-home.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-evidence", source: "mock", url: "color/c/evidence.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-check-mismatch", source: "mock", url: "color/c/check-mismatch.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-report-in", source: "mock", url: "color/c/report-in.html", viewport: [390, 844], clip: PHONE },
  { name: "phone-sealed", source: "mock", url: "color/c/sealed.html", viewport: [390, 844], clip: PHONE },
  // the check column and the case file, under the top bar
  { name: "catch-check", source: "mock", url: "color/c/check-mismatch.html", viewport: [1440, 900], clip: { x: 272, y: 64, width: 1168, height: 720 } },
  // "What the AI sees" (#ai), 32 px around it
  { name: "ai-sees", source: "mock", url: "color/c/evidence.html", viewport: [1440, 900], clip: { x: 280, y: 894, width: 768, height: 780 } },
  // the cybercrime.gov.in answers (#portal), 40 px around it
  { name: "report-portal", source: "mock", url: "color/c/report-in.html", viewport: [1440, 900], clip: { x: 272, y: 827, width: 784, height: 760 } },
  // the IASC answers: the form tabs and the first form steps, the portal crop's size so the country tabs don't jump
  { name: "report-iasc", source: "mock", url: "report-id.html", viewport: [1440, 900], clip: { x: 272, y: 312, width: 784, height: 760 } },
  // the sealed record and the verdict, 32 px around the record
  { name: "verify-green", source: "mock", url: "color/c/verify-green.html", viewport: [1440, 900], clip: { x: 240, y: 255, width: 960, height: 603 } },
  { name: "verify-red", source: "mock", url: "color/c/verify-red.html", viewport: [1440, 900], clip: { x: 240, y: 255, width: 960, height: 631 } },

  // CROPS=app (Task 9 step 3): the same 12 pictures from the live app, in the order the walk reaches them. The phone
  // crops are the screen as a phone shows it (top bar, step line, action bar); the desktop ones are anchored on the
  // app's own sections, so a layout change moves the frame with it.
  { name: "hero-case-home", source: "app", screen: "in-home", viewport: [1440, 880], clip: { x: 0, y: 0, width: 1440, height: 880 } },
  { name: "phone-case-home", source: "app", screen: "in-home", viewport: [390, 844], clip: PHONE },
  // from the drop zone, so the two sample files are listed above the action bar
  { name: "phone-evidence", source: "app", screen: "in-evidence", viewport: [390, 844], clip: PHONE, scroll: "main .drop" },
  // the heading and the two chat panes (the receipt rows and the notes under them are left out, as the mock's crop did)
  { name: "ai-sees", source: "app", screen: "in-evidence", viewport: [1440, 900], clip: { around: ['[aria-labelledby="ai-sees-title"]'], pad: [32, 32, 8, 32], until: '[data-testid="ai-sent"] [data-testid="ai-chat"]' } },
  { name: "phone-check-mismatch", source: "app", screen: "in-check-mismatch", viewport: [390, 844], clip: PHONE },
  // the check column and the case file, under the top bar, to the foot of the second answer (Neither starts below)
  { name: "catch-check", source: "app", screen: "in-check-mismatch", viewport: [1440, 900], clip: { x: 272, y: 64, width: 1168, height: 668 } },
  { name: "phone-report-in", source: "app", screen: "in-report", viewport: [390, 844], clip: PHONE },
  // the portal's heading and its transaction details, ending under their last row
  { name: "report-portal", source: "app", screen: "in-report", viewport: [1440, 900], clip: { around: ["#portal"], pad: 40, height: 640 } },
  { name: "phone-sealed", source: "app", screen: "in-sealed", viewport: [390, 844], clip: PHONE },
  { name: "verify-green", source: "app", screen: "in-verify-green", viewport: [1440, 900], clip: { around: [".verify-hero", '[data-testid="verdict"]'], pad: 32 } },
  { name: "verify-red", source: "app", screen: "in-verify-red", viewport: [1440, 900], clip: { around: [".verify-hero", '[data-testid="verdict"]'], pad: 32 } },
  // the IASC answers: the form tabs and the first form steps, the portal crop's size so the country tabs don't jump
  // (24 px above the tabs: the IASC card ends 35 px over them)
  { name: "report-iasc", source: "app", screen: "id-report", viewport: [1440, 900], clip: { around: [".iasc-forms"], pad: [24, 40, 40, 40], height: 640 } },
];
