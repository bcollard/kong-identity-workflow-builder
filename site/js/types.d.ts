// Shapes shared by the modules. Used by JSDoc comments and `npm run typecheck` only: never loaded by the page.

declare global { interface Window { /** Google tag, defined in <head>. */ gtag?: (...args: unknown[]) => void } }

export type Product = "api" | "ai" | "ai1";
export type Deploy = "konnect" | "self";
export type Version = "3.15" | "3.16" | "3.17" | "2.2" | "2.3" | "2.4";
export type Caller = "employees" | "apps" | "agents" | "portal";
export type Target = "models" | "a2a" | "mcp";
export type Cred = "oidc" | "cc" | "apikey";
export type IdpId = "okta" | "entra" | "keycloak" | "adfs" | "ki";
export type IdentityRecord = "claims" | "principals" | "consumers" | "portalapp";
export type Access = "none" | "subcg" | "meta" | "claimacl" | "portal" | "rules";
export type Plan = "none" | "tier-cg" | "tier-meta" | "bu-cg" | "bu-meta" | "llm" | "pkg" | "app-cond" | "mcp-hits";
export type Analytics = "konnect" | "bu" | "cost" | "agentan" | "prom" | "otel";
export type Upstream = "none" | "vault-user" | "vault-shared";
export type VaultProvider = "github" | "slack" | "atlassian-rovo" | "google" | "datadog" | "custom-oauth" | "static_secret";

/** The answers of one wizard session. null: not answered, or the step doesn't apply. */
export interface Answers {
  product: Product | null;
  deploy: Deploy | null;
  version: Version | null;
  caller: Caller | null;
  target: Target | null;
  cred: Cred | null;
  idp: IdpId | null;
  record: IdentityRecord | null;
  access: Access | null;
  plans: Plan[];
  analytics: Analytics[];
  upstream: Upstream | null;
  provider: VaultProvider | null;
  provision: "jit" | "pipeline" | null;
  actor: "none" | "client" | "chain" | null;
}
export type StepId = keyof Answers;
/** One value of a step; for a multi-choice step, one of the selected values. */
export type AnswerOf<K extends StepId> = Answers[K] extends (infer V)[] ? V : NonNullable<Answers[K]>;
/** Scenario ID codes: every value of every step, in a permanent order. */
export type Codes = { [K in StepId]: AnswerOf<K>[] };

export interface Option {
  v: string;
  label: string;
  /** One-line description. */
  s?: string;
  /** Example, in small print. */
  ex?: string;
  tag?: string;
  tagText?: string;
  /** Why to think twice; the option stays selectable. */
  why?: string | null;
  /** Why it can't be selected. */
  disabled?: string | null | false;
}
export interface Step {
  id: StepId;
  title: string;
  ask: string;
  help?: (s: Answers) => string;
  options: (s: Answers) => Option[];
  visible?: (s: Answers) => boolean;
  multi?: boolean;
  optional?: boolean;
}

export interface Idp {
  label: string;
  ex: string;
  issuer: string;
  /** Claim naming the person, the application and the groups. */
  user: string | null;
  app: string;
  groups: string;
  note: string;
}
export interface Who { name: string; label: string; sub: string; bu: string }
export interface VaultTemplate { label: string; tpl: string; auth: "client" | "dcr" | "static" | "custom"; slug: string }

export interface Group {
  name: string;
  /** sub: subscription, tier: plan, bu: analytics only. */
  kind: "sub" | "tier" | "bu";
  owner: string;
  carries: string;
  /** Where membership comes from. */
  memb: string;
}
export interface PrincipalMeta { subscriptions?: string[]; rl_per_5s?: number; bu_rl_minute?: number; bu?: string; consumer_groups?: string[] }
/** What the trusted IdP writes on the principal it creates: field → token claim. */
export interface JitMapping {
  identifier?: string;
  display_name?: string;
  email?: string;
  groups?: string;
  metadata?: { bu?: string; consumer_groups?: string; subscriptions?: string };
}
export interface Vault {
  mode: "user" | "shared";
  prov: VaultProvider;
  tpl: string;
  auth: VaultTemplate["auth"];
  label: string;
  /** Enrollment protection: callers sign in before they authorize an upstream account. */
  protect: boolean;
  name: string;
  subject: "api_key" | "access_token";
}

/** What derive() works out from the answers: the input of the diagrams, the generators and the summary. */
export interface Blueprint {
  /** AI Gateway 2.x, AI Gateway 1.x, either. */
  ai: boolean;
  ai1: boolean;
  aiAny: boolean;
  portal?: boolean;
  /** Identity record: principals, token claims, Consumers. */
  pr: boolean;
  cl: boolean;
  co: boolean;
  who: Who;
  /** undefined until an IdP is picked, and always with API keys. */
  idp: Idp | undefined;
  tgt: { kind: string; name: string; sub: string | null; pkg?: string };
  /** Token claim that identifies the caller. */
  credClaim: string | null;
  groups: Group[];
  meta: PrincipalMeta;
  warns: string[];
  notes: string[];
  auth: { plugin: string; mode: string | null };
  authStrategy: boolean;
  an: { tool: string; where: string; dims: string }[];
  plans: Plan[];
  vault?: Vault | null;
  /** principal_claim, when it isn't the default (sub). */
  princClaim?: string | null;
  jit?: { emp: boolean; mapping: JitMapping; claims: string[] } | null;
  /** The agent behind the employee. claim: null when it comes from the act chain. */
  actor?: { name: string; claim: string | null; id: string } | null;
  /** CEL for the business unit as a custom analytics dimension. */
  buExpr?: string | null;
}

export interface Lane { id: string; label: string; sub: string; kind: "actor" | "idp" | "plugin" | "upstream" | "store" }
/** Request context rows a step changes. */
export interface ContextChange { claims?: string; credential?: string; principal?: string; consumer?: string; groups?: string; decision?: string; analytics?: string }
export interface SeqStep {
  /** Lane IDs: from, to. */
  f: string;
  t: string;
  /** Label on the arrow, heading and text of the caption. */
  l: string;
  h: string;
  p?: string;
  set?: ContextChange;
}
export interface Sequence { lanes: Lane[]; steps: SeqStep[]; band: string }

export type TabId = "decl" | "kid" | "api" | "tf";
export interface Output { lang: "yaml" | "hcl" | "bash"; title: string; text: string }
export type Outputs = Record<TabId, Output>;
export interface PlanStep { title: string; items: { tab: TabId; role: "required" | "recommended" | "choice" | "partial"; text: string }[]; note: string }

/** One recorded end-to-end run (e2e/results/*.json). */
export interface RunResult {
  date: string; builder: string; environment: string; raw_generated_file: string;
  passed: number; failed: number;
  hashes?: Partial<Record<TabId, string>>;
  changes: { kind: string; what: string }[];
  checks: { step: string; check: string; expected: string; actual: string; pass: boolean }[];
  [more: string]: unknown;
}
export type ParsedId =
  | { error: string; version?: string; state?: undefined; unknown?: undefined }
  | { error?: undefined; version: string; state: Answers; unknown: string[] };
