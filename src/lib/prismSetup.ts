/**
 * Prism scans the page for `language-*` code blocks as soon as it loads. This
 * app only tokenizes strings itself (and renders them as React nodes), so the
 * automatic pass is turned off before the core module runs. Import order
 * matters: this file must be evaluated before `prism-core`.
 */
type PrismGlobal = { manual?: boolean };

if (typeof window !== "undefined") {
  (window as Window & { Prism?: PrismGlobal }).Prism = { manual: true };
}

export {};
