import { messages } from "./messages.ts";

type Values = Record<string, number | string>;
export type CopyFn = (key: string, values?: Values) => string;

// Format only UI-owned strings. Substitution runs once, so product names and
// other external values cannot introduce a new placeholder or lookup key.
export function translator(locale: string): CopyFn {
  const index = /^tr($|-)/i.test(locale)
    ? 0
    : /^zh($|-CN$|-Hans)/i.test(locale)
      ? 1
      : null;
  return (key: string, values?: Values): string => {
    const label =
      index === null || !Object.prototype.hasOwnProperty.call(messages, key)
        ? key
        : (messages[key][index] ?? key);
    if (!values) return label;
    return label.replace(/\{(\w+)\}/g, (field, name: string) =>
      Object.prototype.hasOwnProperty.call(values, name)
        ? String(values[name])
        : field,
    );
  };
}
