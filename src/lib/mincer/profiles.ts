import type { Confidence, FindingKind, Severity } from './types.js';

export interface DetectorRule {
  confidence: Confidence;
  detector: string;
  kind: FindingKind;
  pattern: RegExp;
  severity: Severity;
  title: string;
}

export interface AnalysisProfile {
  defaultTitle: string;
  kind: FindingKind;
  mergeWindowLines: number;
  rules: DetectorRule[];
  sectionSignalPattern: RegExp;
}

const PROFILES: Record<FindingKind, AnalysisProfile> = {
  traps: {
    defaultTitle: 'Potential trap or caveat',
    kind: 'traps',
    mergeWindowLines: 1,
    rules: [
      { confidence: 'high', detector: 'trap.warning', kind: 'traps', pattern: /\bwarning(?:s)?\b/i, severity: 'warning', title: 'Warning noted in documentation' },
      { confidence: 'high', detector: 'trap.important', kind: 'traps', pattern: /\b(?:important|caveat(?:s)?|important limitation(?:s)?|known limitation(?:s)?)\b/i, severity: 'warning', title: 'Important caveat noted in documentation' },
      { confidence: 'high', detector: 'trap.operational_risk', kind: 'traps', pattern: /\b(?:may fail|less robust|not thread-safe|not safe for concurrent access|modif(?:y|ies) [^.]* globally|only enable if|context leaks?|context leak|monkey-patching|monkey patching|keep an eye on|crippling bugs?|race conditions? (?:can|may|might|could|will)|risk of race conditions?)\b/i, severity: 'warning', title: 'Operational risk noted in documentation' },
      { confidence: 'high', detector: 'trap.do_not', kind: 'traps', pattern: /\bdo not (?:use|call|pass|mutate|rely|assume|expect|forget|mix)\b/i, severity: 'warning', title: 'Explicit do-not guidance detected' },
      { confidence: 'medium', detector: 'trap.avoid', kind: 'traps', pattern: /\bavoid(?: using| calling)?\b/i, severity: 'warning', title: 'Avoidance guidance detected' },
      { confidence: 'medium', detector: 'trap.careful', kind: 'traps', pattern: /\b(?:be careful|careful when|careful with)\b/i, severity: 'warning', title: 'Careful-use guidance detected' },
      { confidence: 'medium', detector: 'trap.pitfall', kind: 'traps', pattern: /\bpitfall(?:s)?\b/i, severity: 'warning', title: 'Pitfall detected in documentation' },
      { confidence: 'medium', detector: 'trap.gotcha', kind: 'traps', pattern: /\bgotcha(?:s)?\b/i, severity: 'warning', title: 'Gotcha detected in documentation' },
    ],
    sectionSignalPattern: /(?:^|\/)(?:warnings?|caveats?|gotchas?|pitfalls?|important|limitations?)(?:$|\/)/i,
  },
  performance: {
    defaultTitle: 'Performance-sensitive behavior',
    kind: 'performance',
    mergeWindowLines: 1,
    rules: [
      { confidence: 'high', detector: 'performance.big_o', kind: 'performance', pattern: /\bO\([^\n]+\)/, severity: 'warning', title: 'Algorithmic complexity mentioned' },
      { confidence: 'high', detector: 'performance.expensive', kind: 'performance', pattern: /\bexpensive\b/i, severity: 'warning', title: 'Expensive operation noted' },
      { confidence: 'medium', detector: 'performance.performance', kind: 'performance', pattern: /\bperformance\b/i, severity: 'info', title: 'Performance-sensitive behavior noted' },
      { confidence: 'medium', detector: 'performance.slow', kind: 'performance', pattern: /\bslow(?:er|ly)?\b/i, severity: 'info', title: 'Slow behavior noted' },
      { confidence: 'medium', detector: 'performance.memory', kind: 'performance', pattern: /\bmemory(?: usage| overhead| leak)?\b/i, severity: 'info', title: 'Memory behavior noted' },
      { confidence: 'medium', detector: 'performance.cache', kind: 'performance', pattern: /\bcach(?:e|ed|ing)\b/i, severity: 'info', title: 'Cache-related behavior noted' },
      { confidence: 'medium', detector: 'performance.hot_path', kind: 'performance', pattern: /\bhot path\b/i, severity: 'warning', title: 'Hot path behavior noted' },
    ],
    sectionSignalPattern: /(?:^|\/)(?:performance|complexity|optimization|optimizations|memory|cache|caching|hot path)(?:$|\/)/i,
  },
  deprecations: {
    defaultTitle: 'Deprecation or replacement guidance',
    kind: 'deprecations',
    mergeWindowLines: 2,
    rules: [
      { confidence: 'high', detector: 'deprecation.deprecated', kind: 'deprecations', pattern: /\bdeprecated\b/i, severity: 'warning', title: 'Deprecated behavior or API noted' },
      { confidence: 'high', detector: 'deprecation.use_instead', kind: 'deprecations', pattern: /\b(?:deprecated|legacy|obsolete|removed)\b.+\buse\b.+\binstead\b|\buse\b.+\binstead\b.+\b(?:deprecated|legacy|obsolete|removed)\b/i, severity: 'warning', title: 'Replacement guidance detected' },
      { confidence: 'high', detector: 'deprecation.removed', kind: 'deprecations', pattern: /\b(?:will be removed|has been removed|was removed in|removed in v?\d|removed from (?:the )?(?:api|public api|surface)|deprecated and removed|no longer available|no longer supported)\b/i, severity: 'warning', title: 'Removal noted in documentation' },
      { confidence: 'medium', detector: 'deprecation.legacy', kind: 'deprecations', pattern: /\blegacy\b/i, severity: 'warning', title: 'Legacy status noted' },
      { confidence: 'medium', detector: 'deprecation.obsolete', kind: 'deprecations', pattern: /\bobsolete\b/i, severity: 'warning', title: 'Obsolete behavior or API noted' },
    ],
    sectionSignalPattern: /(?:^|\/)(?:deprecated|deprecations?|legacy|obsolete|migration|migrating|upgrade|upgrading|breaking changes?)(?:$|\/)/i,
  },
  constraints: {
    defaultTitle: 'Operational constraint',
    kind: 'constraints',
    mergeWindowLines: 1,
    rules: [
      { confidence: 'high', detector: 'constraint.requires', kind: 'constraints', pattern: /\b(?:requires?|required)\b/i, severity: 'info', title: 'Required precondition noted' },
      { confidence: 'high', detector: 'constraint.only_works', kind: 'constraints', pattern: /\bonly works\b/i, severity: 'warning', title: 'Limited support constraint detected' },
      { confidence: 'high', detector: 'constraint.not_supported', kind: 'constraints', pattern: /\bnot supported\b/i, severity: 'warning', title: 'Unsupported scenario detected' },
      { confidence: 'high', detector: 'constraint.must_be_called', kind: 'constraints', pattern: /\bmust be called\b/i, severity: 'warning', title: 'Required call ordering detected' },
      { confidence: 'medium', detector: 'constraint.before_use', kind: 'constraints', pattern: /\bbefore (?:using|calling|invoking|initializing|setup|setup is complete)\b/i, severity: 'info', title: 'Before-ordering constraint noted' },
      { confidence: 'medium', detector: 'constraint.after_setup', kind: 'constraints', pattern: /\bafter (?:setup|initialization|calling|mounting|creation)\b/i, severity: 'info', title: 'After-ordering constraint noted' },
    ],
    sectionSignalPattern: /(?:^|\/)(?:requirements?|constraints?|supported|support|compatibility|prerequisites?|setup|limitations?)(?:$|\/)/i,
  },
  security: {
    defaultTitle: 'Security-sensitive guidance',
    kind: 'security',
    mergeWindowLines: 1,
    rules: [
      { confidence: 'high', detector: 'security.authentication', kind: 'security', pattern: /\bauthentication\b/i, severity: 'warning', title: 'Authentication guidance detected' },
      { confidence: 'high', detector: 'security.authorization', kind: 'security', pattern: /\bauthori[sz]ation\b/i, severity: 'warning', title: 'Authorization guidance detected' },
      { confidence: 'high', detector: 'security.token', kind: 'security', pattern: /\b(?:token|api key|secret|credential|private key|access key)\b/i, severity: 'warning', title: 'Secret or credential guidance detected' },
      { confidence: 'high', detector: 'security.injection', kind: 'security', pattern: /\b(?:sql injection|command injection|code injection|prompt injection|xss|csrf|xsrf)\b/i, severity: 'critical', title: 'Injection or browser attack guidance detected' },
      { confidence: 'medium', detector: 'security.sanitize', kind: 'security', pattern: /\b(?:sanitize|sanitise|escape|escaped|escaping|validate untrusted|untrusted input)\b/i, severity: 'warning', title: 'Input sanitization guidance detected' },
      { confidence: 'medium', detector: 'security.encrypt', kind: 'security', pattern: /\b(?:encrypt|encrypted|encryption|decrypt|hash(?:ing|ed)?|sign(?:ing|ed)?|verify signature)\b/i, severity: 'info', title: 'Cryptographic guidance detected' },
    ],
    sectionSignalPattern: /(?:^|\/)(?:security|authentication|authorization|authorisation|tokens?|secrets?|credentials?|csrf|xss|injection|hardening)(?:$|\/)/i,
  },
};

const PROFILE_ORDER: FindingKind[] = ['traps', 'performance', 'deprecations', 'constraints', 'security'];

export function getProfile(kind: FindingKind): AnalysisProfile {
  return PROFILES[kind];
}

export function listProfiles(): AnalysisProfile[] {
  return PROFILE_ORDER.map((kind) => PROFILES[kind]);
}

export function hasSectionSignal(kind: FindingKind, path: string): boolean {
  return getProfile(kind).sectionSignalPattern.test(path);
}
