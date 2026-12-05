import { Fragment } from "react";
import type { ReactNode } from "react";
import "./prismSetup";
// Side-effect imports only: prism-core publishes itself on `globalThis.Prism`,
// and the language components extend that instance.
import "prismjs/components/prism-core";
// Core grammars first: most other components extend or reference them.
import "prismjs/components/prism-markup";
import "prismjs/components/prism-css";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-markup-templating";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-json";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-toml";
import "prismjs/components/prism-ini";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-powershell";
import "prismjs/components/prism-python";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-go";
import "prismjs/components/prism-java";
import "prismjs/components/prism-kotlin";
import "prismjs/components/prism-scala";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-csharp";
import "prismjs/components/prism-swift";
import "prismjs/components/prism-php";
import "prismjs/components/prism-ruby";
import "prismjs/components/prism-lua";
import "prismjs/components/prism-dart";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-graphql";
import "prismjs/components/prism-diff";
import "prismjs/components/prism-docker";
import "prismjs/components/prism-makefile";
import "prismjs/components/prism-scss";
import "prismjs/components/prism-less";

/** Extensions mapped to a Grammar that is actually loaded above. */
const EXTENSION_LANGUAGES: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript",
  jsx: "jsx",
  ts: "typescript", mts: "typescript", cts: "typescript",
  tsx: "tsx",
  json: "json", jsonc: "json", json5: "json", webmanifest: "json",
  css: "css", scss: "scss", sass: "scss", less: "less",
  html: "markup", htm: "markup", xhtml: "markup", vue: "markup", svelte: "markup",
  xml: "markup", svg: "markup", xsl: "markup", xslt: "markup", xsd: "markup",
  plist: "markup", csproj: "markup", props: "markup", targets: "markup", resx: "markup",
  py: "python", pyw: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin", kts: "kotlin",
  scala: "scala", sc: "scala",
  swift: "swift",
  c: "c", h: "c",
  cpp: "cpp", cc: "cpp", cxx: "cpp", "c++": "cpp", hpp: "cpp", hxx: "cpp", hh: "cpp",
  cs: "csharp",
  php: "php", phtml: "php",
  rb: "ruby", rake: "ruby",
  lua: "lua",
  dart: "dart",
  sh: "bash", bash: "bash", zsh: "bash", fish: "bash", ksh: "bash",
  ps1: "powershell", psm1: "powershell", psd1: "powershell",
  yml: "yaml", yaml: "yaml",
  toml: "toml",
  ini: "ini", cfg: "ini", conf: "ini", properties: "ini", env: "ini",
  sql: "sql",
  gql: "graphql", graphql: "graphql",
  diff: "diff", patch: "diff",
  mk: "makefile", mak: "makefile",
};

/** Extension-less files (Dockerfile, Makefile, …) recognized by name. */
const NAME_LANGUAGES: Record<string, string> = {
  dockerfile: "docker",
  makefile: "makefile",
  gnumakefile: "makefile",
  gemfile: "ruby",
  rakefile: "ruby",
};

export function syntaxLanguage(ext: string, name: string): string | null {
  const byName = NAME_LANGUAGES[name.toLowerCase()];
  if (byName) return byName;
  return EXTENSION_LANGUAGES[ext.toLowerCase()] ?? null;
}

interface PrismGrammar {
  [key: string]: unknown;
}

interface PrismApi {
  languages: Record<string, PrismGrammar | undefined>;
  tokenize: (code: string, grammar: PrismGrammar) => unknown;
}

function getPrism(): PrismApi | null {
  return (globalThis as typeof globalThis & { Prism?: PrismApi }).Prism ?? null;
}

interface PrismToken {
  type: string;
  content: TokenStream;
  alias?: string | string[];
}

export type TokenStream = string | PrismToken | Array<string | PrismToken>;

/** Tokenizes with a loaded grammar; `null` means "render as plain text". */
export function tokenizeCode(code: string, language: string | null): TokenStream | null {
  const prism = getPrism();
  if (!prism || !language) return null;
  const grammar = prism.languages[language];
  if (!grammar) return null;
  return prism.tokenize(code, grammar) as TokenStream;
}

/** A few Prism aliases carry colour meaning but not their own rule. */
const ALIAS_TYPES: Record<string, string> = {
  "function-variable": "function",
  "maybe-class-name": "class-name",
  "literal-property": "property",
  "property-access": "property",
  "template-string": "string",
  "interpolation": "string",
  "template-punctuation": "string",
  "attr-equals": "operator",
  "parameter": "variable",
};

function tokenClass(token: PrismToken): string {
  const alias = Array.isArray(token.alias) ? token.alias[0] : token.alias;
  const type = alias || token.type;
  return `tok-${ALIAS_TYPES[type] ?? type}`;
}

/** Renders a Prism token stream as spans; never injects HTML. */
export function renderTokens(stream: TokenStream, key = "t"): ReactNode {
  if (typeof stream === "string") return stream;
  if (Array.isArray(stream)) {
    return stream.map((part, index) => (
      <Fragment key={`${key}-${index}`}>{renderTokens(part, `${key}-${index}`)}</Fragment>
    ));
  }
  return (
    <span className={tokenClass(stream)}>{renderTokens(stream.content, `${key}-i`)}</span>
  );
}
