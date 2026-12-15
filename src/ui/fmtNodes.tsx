import { Fragment, type ReactNode } from "react";

/**
 * fmt() for a sentence with parts set apart: each `{name}` becomes the node given for it ("Check, step 2 of 4" with the
 * step's name in bold). Shared by the shell (the phone's step line) and the screens.
 */
export function fmtNodes(template: string, vars: Record<string, ReactNode>): ReactNode {
  return template.split(/\{(\w+)\}/).map((part, i) => <Fragment key={i}>{i % 2 ? (vars[part] ?? `{${part}}`) : part}</Fragment>);
}
