// HourSeal's own 19 icons (design-direction-v3 §6), drawn for it on a 24 px grid: stroke 1.75, round caps and joins,
// currentColor. Shapes verbatim from build/mockups-v3/src/parts.py `ICONS`. Icon.tsx draws them.

export type IconName =
  | "phone"
  | "upload"
  | "chat"
  | "image"
  | "check"
  | "copy"
  | "external"
  | "close"
  | "down"
  | "left"
  | "download"
  | "doc"
  | "no"
  | "seal"
  | "eye"
  | "plus"
  | "menu"
  | "alert"
  | "trash";

export type IconShape =
  | { el: "path"; d: string }
  | { el: "rect"; x: number; y: number; width: number; height: number; rx: number }
  | { el: "circle"; cx: number; cy: number; r: number };

const p = (d: string): IconShape => ({ el: "path", d });

export const ICONS: Record<IconName, IconShape[]> = {
  phone: [p("M7.2 3.5h2.1l1.6 4.2-2.2 1.5a11 11 0 0 0 6.1 6.1l1.5-2.2 4.2 1.6v2.1a2 2 0 0 1-2.1 2A15.5 15.5 0 0 1 5.2 5.6a2 2 0 0 1 2-2.1Z")],
  upload: [p("M12 15V4.5M7.5 9 12 4.5 16.5 9"), p("M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3")],
  chat: [p("M4.5 18.8 5.6 15A7.5 7.5 0 1 1 9 18.4Z"), p("M9 11h6M9 13.8h3.5")],
  image: [
    { el: "rect", x: 4, y: 4, width: 16, height: 16, rx: 3 },
    p("m4.5 16.5 4.2-4.2a1.5 1.5 0 0 1 2.1 0l5.7 5.7"),
    { el: "circle", cx: 15.5, cy: 8.8, r: 1.6 },
  ],
  check: [p("m5 12.5 4.3 4.3L19 7.2")],
  copy: [{ el: "rect", x: 8.5, y: 8.5, width: 11, height: 11, rx: 2.5 }, p("M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2")],
  external: [p("M13.5 4.5h6v6M19.5 4.5 11 13"), p("M17.5 14v3.5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2H10")],
  close: [p("M6 6l12 12M18 6 6 18")],
  down: [p("m6.5 9.5 5.5 5.5 5.5-5.5")],
  left: [p("M14.5 6.5 9 12l5.5 5.5")],
  download: [p("M12 4.5V15M7.5 10.5 12 15l4.5-4.5"), p("M4.5 19.5h15")],
  doc: [p("M7 3.5h6.5l4.5 4.5v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"), p("M13 3.5V8h5M8.5 12.5h7M8.5 16h5")],
  no: [{ el: "circle", cx: 12, cy: 12, r: 8 }, p("M6.4 6.4l11.2 11.2")],
  seal: [{ el: "circle", cx: 12, cy: 12, r: 3.2 }, p("M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6")],
  eye: [p("M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12Z"), { el: "circle", cx: 12, cy: 12, r: 2.8 }],
  plus: [p("M12 5v14M5 12h14")],
  menu: [p("M4.5 8h15M4.5 16h15")],
  alert: [{ el: "circle", cx: 12, cy: 12, r: 8.5 }, p("M12 7.5v5.5M12 16.4v.1")],
  trash: [p("M5 7h14M10 7V5h4v2M7 7l.8 11.2a2 2 0 0 0 2 1.8h4.4a2 2 0 0 0 2-1.8L17 7")],
};
