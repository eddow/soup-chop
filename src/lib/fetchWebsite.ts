import { posix } from 'node:path';
import TurndownService from 'turndown';
import type { DiscoveryMethod, SearchSource } from './types.js';

const DEFAULT_MAX_WEBSITE_PAGES = 50;
const WEBSITE_ORIGIN_PREFIX = 'website/';
const DOCS_PATH_HINTS = ['/docs', '/documentation', '/guide', '/guides', '/api', '/reference'];
const DOC_LABEL_PATTERN = /\b(docs?|documentation|guide|guides|api|reference|learn|tutorial|get started)\b/i;
const EXCLUDED_DOC_HOST_PATTERN = /(^|\.)(github\.com|npmjs\.com|www\.npmjs\.com|unpkg\.com)$/i;
const EXCLUDED_FILE_EXTENSION_PATTERN = /\.(?:png|jpe?g|gif|svg|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|eot|mp4|webm|mov|mp3|wav)$/i;

function discoveryMethodRank(discoveryMethod: DiscoveryMethod): number {
  switch (discoveryMethod) {
    case 'explicit':
      return 0;
    case 'readme_link':
      return 1;
    case 'homepage':
      return 2;
    case 'derived_pages':
      return 3;
  }
}

const turndown = new TurndownService({
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  headingStyle: 'atx',
});

turndown.remove(['script', 'style', 'noscript']);

export interface CrawlDocsSiteOptions {
  fetchImpl?: typeof fetch;
  maxPages?: number;
}

export interface ProbeDocsCandidateOptions {
  fetchImpl?: typeof fetch;
}

interface MarkdownLinkCandidate {
  label: string;
  url: string;
}

export interface DocsCandidate {
  url: string;
  discoveryMethod: DiscoveryMethod;
  score: number;
}

interface PackageJsonLike {
  homepage?: unknown;
  repository?: unknown;
}

function normalizeUrl(url: URL): string {
  const normalized = new URL(url.toString());
  normalized.hash = '';
  normalized.search = '';
  normalized.pathname = normalizePathname(normalized.pathname);
  return normalized.toString();
}

function normalizePathname(pathname: string): string {
  if (pathname.length === 0 || pathname === '/') {
    return '/';
  }
  const trimmed = pathname.replace(/\/+$|\/+$/g, '').replace(/\/+/g, '/');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function scoreDocsCandidate(candidate: MarkdownLinkCandidate): number {
  let score = 0;
  const url = new URL(candidate.url);
  const label = candidate.label.trim();
  const host = url.hostname.toLowerCase();
  const path = normalizePathname(url.pathname).toLowerCase();

  if (url.protocol === 'https:') {
    score += 1;
  }
  if (DOC_LABEL_PATTERN.test(label)) {
    score += 6;
  }
  if (DOC_LABEL_PATTERN.test(path)) {
    score += 4;
  }
  if (path === '/' && DOC_LABEL_PATTERN.test(label)) {
    score += 2;
  }
  if (EXCLUDED_DOC_HOST_PATTERN.test(host)) {
    score -= 10;
  }

  return score;
}

function extractMarkdownLinks(markdown: string): MarkdownLinkCandidate[] {
  const links: MarkdownLinkCandidate[] = [];
  const markdownLinkPattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const autoLinkPattern = /<((?:https?:\/\/)[^>]+)>/g;
  let match: RegExpExecArray | null;

  while ((match = markdownLinkPattern.exec(markdown)) !== null) {
    links.push({ label: match[1] ?? '', url: match[2] ?? '' });
  }
  while ((match = autoLinkPattern.exec(markdown)) !== null) {
    links.push({ label: '', url: match[1] ?? '' });
  }

  return links;
}

function createDocsCandidate(url: string, discoveryMethod: DiscoveryMethod, score: number): DocsCandidate {
  return {
    url,
    discoveryMethod,
    score,
  };
}

function dedupeDocsCandidates(candidates: DocsCandidate[]): DocsCandidate[] {
  const deduped = new Map<string, DocsCandidate>();
  for (const candidate of candidates) {
    const existing = deduped.get(candidate.url);
    if (
      existing === undefined
      || discoveryMethodRank(candidate.discoveryMethod) < discoveryMethodRank(existing.discoveryMethod)
      || (
        discoveryMethodRank(candidate.discoveryMethod) === discoveryMethodRank(existing.discoveryMethod)
        && candidate.score > existing.score
      )
    ) {
      deduped.set(candidate.url, candidate);
    }
  }
  return [...deduped.values()].sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score;
    }
    if (left.discoveryMethod !== right.discoveryMethod) {
      return discoveryMethodRank(left.discoveryMethod) - discoveryMethodRank(right.discoveryMethod);
    }
    return left.url.localeCompare(right.url);
  });
}

export function detectDocsUrls(readmeContent: string): DocsCandidate[] {
  return dedupeDocsCandidates(extractMarkdownLinks(readmeContent)
    .filter((candidate) => {
      try {
        const url = new URL(candidate.url);
        return url.protocol === 'http:' || url.protocol === 'https:';
      } catch {
        return false;
      }
    })
    .map((candidate) => ({ candidate, score: scoreDocsCandidate(candidate) }))
    .filter((entry) => entry.score > 0)
    .map((entry) => createDocsCandidate(normalizeUrl(new URL(entry.candidate.url)), 'readme_link', entry.score)));
}

export function detectDocsUrl(readmeContent: string): string | null {
  const best = detectDocsUrls(readmeContent)[0];

  if (best === undefined) {
    return null;
  }

  return best.url;
}

function readRepositoryUrl(repository: unknown): string | null {
  if (typeof repository === 'string' && repository.trim().length > 0) {
    return repository.trim();
  }
  if (typeof repository === 'object' && repository !== null && 'url' in repository && typeof repository.url === 'string' && repository.url.trim().length > 0) {
    return repository.url.trim();
  }
  return null;
}

function normalizeRepositoryUrl(raw: string): URL | null {
  const trimmed = raw.trim().replace(/^git\+/, '').replace(/\.git$/i, '');
  const scpMatch = trimmed.match(/^git@([^:]+):(.+)$/);
  if (scpMatch) {
    return new URL(`https://${scpMatch[1]}/${scpMatch[2]}`);
  }
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

export function detectPagesUrl(packageJson: PackageJsonLike): string | null {
  if (typeof packageJson.homepage === 'string' && packageJson.homepage.trim().length > 0) {
    try {
      const homepage = new URL(packageJson.homepage.trim());
      if (/\.github\.io$/i.test(homepage.hostname) || /\.gitlab\.io$/i.test(homepage.hostname)) {
        homepage.hash = '';
        homepage.search = '';
        return homepage.toString();
      }
    } catch {
    }
  }

  const repositoryUrl = readRepositoryUrl(packageJson.repository);
  if (repositoryUrl === null) {
    return null;
  }
  const normalized = normalizeRepositoryUrl(repositoryUrl);
  if (normalized === null) {
    return null;
  }

  const segments = normalized.pathname.replace(/^\/+/,'').split('/').filter((segment) => segment.length > 0);
  if (segments.length < 2) {
    return null;
  }
  const owner = segments[0]!;
  const repo = segments[1]!;

  if (/github\.com$/i.test(normalized.hostname)) {
    return `https://${owner}.github.io/${repo}/`;
  }
  if (/gitlab\.com$/i.test(normalized.hostname)) {
    return `https://${owner}.gitlab.io/${repo}/`;
  }
  return null;
}

function scoreHomepageCandidate(homepage: URL): number {
  const host = homepage.hostname.toLowerCase();
  const path = normalizePathname(homepage.pathname).toLowerCase();
  let score = homepage.protocol === 'https:' ? 1 : 0;
  if (DOC_LABEL_PATTERN.test(path)) {
    score += 6;
  }
  if (DOCS_PATH_HINTS.some((hint) => path === hint || path.startsWith(`${hint}/`))) {
    score += 3;
  }
  if (EXCLUDED_DOC_HOST_PATTERN.test(host)) {
    score -= 10;
  }
  return score;
}

export function collectDocsCandidates(packageJson: PackageJsonLike, readmeContent: string, explicitDocsUrl?: string): DocsCandidate[] {
  const candidates: DocsCandidate[] = [];

  if (explicitDocsUrl !== undefined) {
    try {
      candidates.push(createDocsCandidate(normalizeUrl(new URL(explicitDocsUrl)), 'explicit', 100));
    } catch {
    }
  }

  candidates.push(...detectDocsUrls(readmeContent));

  if (typeof packageJson.homepage === 'string' && packageJson.homepage.trim().length > 0) {
    try {
      const homepage = new URL(packageJson.homepage.trim());
      if (!/\.github\.io$/i.test(homepage.hostname) && !/\.gitlab\.io$/i.test(homepage.hostname)) {
        const score = scoreHomepageCandidate(homepage);
        if (score > 0) {
          candidates.push(createDocsCandidate(normalizeUrl(homepage), 'homepage', score));
        }
      }
    } catch {
    }
  }

  const pagesUrl = detectPagesUrl(packageJson);
  if (pagesUrl !== null) {
    candidates.push(createDocsCandidate(pagesUrl, 'derived_pages', 1));
  }

  return dedupeDocsCandidates(candidates);
}

export function isLikelySpaShell(html: string): boolean {
  const markdown = convertHtmlToMarkdown(html);
  if (markdown.replace(/\s+/g, ' ').trim().length >= 200) {
    return false;
  }
  return /<div\b[^>]+id=["'](?:app|root|__next)["']/i.test(html);
}

function extractPrimaryHtml(html: string): string {
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch?.[1]) {
    return mainMatch[1];
  }

  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch?.[1]) {
    return articleMatch[1];
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch?.[1]) {
    return bodyMatch[1];
  }

  return html;
}

function extractTitle(html: string, pageUrl: URL): string {
  const titleMatch = html.match(/<title\b[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]) {
    const title = titleMatch[1].trim();
    if (title.length > 0) {
      return title;
    }
  }

  const pathname = normalizePathname(pageUrl.pathname);
  if (pathname === '/') {
    return pageUrl.hostname;
  }

  return posix.basename(pathname) || pageUrl.hostname;
}

export function convertHtmlToMarkdown(html: string): string {
  const primaryHtml = extractPrimaryHtml(html)
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '');
  return turndown.turndown(primaryHtml).trim();
}

function extractHtmlLinks(html: string, pageUrl: URL): URL[] {
  const links: URL[] = [];
  const hrefPattern = /href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  let match: RegExpExecArray | null;

  while ((match = hrefPattern.exec(html)) !== null) {
    const rawHref = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (rawHref.length === 0 || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('javascript:')) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, pageUrl);
      resolved.hash = '';
      resolved.search = '';
      if (EXCLUDED_FILE_EXTENSION_PATTERN.test(resolved.pathname)) {
        continue;
      }
      links.push(resolved);
    } catch {
    }
  }

  return links;
}

function deriveDocsPrefix(entryUrl: URL, links: URL[]): string {
  const entryPath = normalizePathname(entryUrl.pathname);
  if (entryPath !== '/') {
    return entryPath;
  }

  const sameOriginPaths = links
    .filter((link) => link.origin === entryUrl.origin)
    .map((link) => normalizePathname(link.pathname));

  for (const hint of DOCS_PATH_HINTS) {
    if (sameOriginPaths.some((path) => path === hint || path.startsWith(`${hint}/`))) {
      return hint;
    }
  }

  return '/';
}

function matchesDocsScope(url: URL, entryUrl: URL, docsPrefix: string): boolean {
  if (url.origin !== entryUrl.origin) {
    return false;
  }

  const pathname = normalizePathname(url.pathname);
  if (docsPrefix === '/') {
    return pathname === '/' || DOCS_PATH_HINTS.some((hint) => pathname === hint || pathname.startsWith(`${hint}/`));
  }

  return pathname === docsPrefix || pathname.startsWith(`${docsPrefix}/`);
}

function websiteOriginFromUrl(url: URL): string {
  const pathname = normalizePathname(url.pathname);
  if (pathname === '/') {
    return `${WEBSITE_ORIGIN_PREFIX}${url.hostname}`;
  }
  return `${WEBSITE_ORIGIN_PREFIX}${url.hostname}${pathname}`;
}

export function isWebsiteOrigin(origin: string): boolean {
  return origin.startsWith(WEBSITE_ORIGIN_PREFIX);
}

async function fetchHtmlPage(fetchImpl: typeof fetch, url: string): Promise<{ html: string; pageUrl: URL } | null> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    return null;
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    return null;
  }
  const responseUrl = response.url.length > 0 ? response.url : url;
  return {
    html: await response.text(),
    pageUrl: new URL(responseUrl),
  };
}

function createWebsiteSource(html: string, pageUrl: URL): SearchSource | null {
  const markdown = convertHtmlToMarkdown(html);
  const normalizedMarkdown = markdown.replace(/\s+/g, ' ').trim();
  if (normalizedMarkdown.length === 0) {
    return null;
  }

  const origin = websiteOriginFromUrl(pageUrl);
  return {
    content: markdown,
    origin,
    sourceId: origin.replace(/[^a-zA-Z0-9]+/g, '__').replace(/^__+|__+$/g, '').toLowerCase(),
    sourceKind: 'website_doc',
    title: extractTitle(html, pageUrl),
  };
}

function looksLikeVitePress(html: string): boolean {
  return /vitepress/i.test(html) || /<meta[^>]+name=["']generator["'][^>]+vitepress/i.test(html);
}

function looksLikeDocusaurus(html: string): boolean {
  return /docusaurus/i.test(html) || /__docusaurus/i.test(html);
}

function parseSitemapUrls(xml: string, entryUrl: URL): string[] {
  const matches = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gi)];
  return [...new Set(matches
    .map((match) => match[1]?.trim() ?? '')
    .filter((value) => value.length > 0)
    .map((value) => {
      try {
        return normalizeUrl(new URL(value));
      } catch {
        return null;
      }
    })
    .filter((value): value is string => value !== null)
    .filter((value) => new URL(value).origin === entryUrl.origin))].sort((left, right) => left.localeCompare(right));
}

function parseVitePressRoutes(raw: string, entryUrl: URL): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  const routeCandidates = (() => {
    if (Array.isArray(parsed)) {
      return parsed;
    }
    if (typeof parsed === 'object' && parsed !== null) {
      return Object.keys(parsed as Record<string, unknown>);
    }
    return [] as unknown[];
  })();

  return [...new Set(routeCandidates
    .flatMap((value) => typeof value === 'string' ? [value] : [])
    .filter((value) => value.startsWith('/'))
    .filter((value) => !EXCLUDED_FILE_EXTENSION_PATTERN.test(value))
    .map((value) => normalizeUrl(new URL(value, entryUrl))))].sort((left, right) => left.localeCompare(right));
}

async function discoverStructuredRouteUrls(fetchImpl: typeof fetch, initialUrl: URL, initialHtml: string): Promise<string[]> {
  if (looksLikeVitePress(initialHtml)) {
    const hashmapUrl = new URL('/hashmap.json', initialUrl);
    const response = await fetchImpl(hashmapUrl.toString());
    if (response.ok) {
      const routes = parseVitePressRoutes(await response.text(), initialUrl);
      if (routes.length > 0) {
        return routes;
      }
    }
  }

  if (looksLikeDocusaurus(initialHtml)) {
    const sitemapUrl = new URL('/sitemap.xml', initialUrl);
    const response = await fetchImpl(sitemapUrl.toString());
    if (response.ok) {
      const routes = parseSitemapUrls(await response.text(), initialUrl);
      if (routes.length > 0) {
        return routes;
      }
    }
  }

  return [];
}

export async function probeDocsCandidate(candidate: DocsCandidate, options: ProbeDocsCandidateOptions = {}): Promise<DocsCandidate | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const page = await fetchHtmlPage(fetchImpl, candidate.url);
  if (page === null) {
    return null;
  }

  const structuredRouteUrls = await discoverStructuredRouteUrls(fetchImpl, page.pageUrl, page.html);
  if (isLikelySpaShell(page.html) && structuredRouteUrls.length === 0) {
    return null;
  }

  const links = extractHtmlLinks(page.html, page.pageUrl);
  const docsPrefix = deriveDocsPrefix(page.pageUrl, links);
  const docsScopedLinks = links.filter((link) => matchesDocsScope(link, page.pageUrl, docsPrefix));
  const markdown = convertHtmlToMarkdown(page.html).replace(/\s+/g, ' ').trim();

  let score = candidate.score;
  if (structuredRouteUrls.length > 0) {
    score += 6;
  }
  if (docsScopedLinks.length > 0) {
    score += 4;
  }
  if (markdown.length >= 200) {
    score += 2;
  }

  return {
    ...candidate,
    url: normalizeUrl(page.pageUrl),
    score,
  };
}

export async function probeDocsCandidates(candidates: DocsCandidate[], options: ProbeDocsCandidateOptions = {}): Promise<DocsCandidate[]> {
  const probed = await Promise.all(candidates.map(async (candidate) => {
    try {
      return await probeDocsCandidate(candidate, options);
    } catch {
      return null;
    }
  }));
  return dedupeDocsCandidates(probed.filter((candidate): candidate is DocsCandidate => candidate !== null));
}

export async function crawlDocsSite(entryUrl: string, options: CrawlDocsSiteOptions = {}): Promise<SearchSource[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxPages = options.maxPages ?? DEFAULT_MAX_WEBSITE_PAGES;
  const initialUrl = new URL(entryUrl);
  initialUrl.hash = '';
  initialUrl.search = '';

  const initialPage = await fetchHtmlPage(fetchImpl, normalizeUrl(initialUrl));
  if (initialPage === null) {
    throw new Error(`Failed to fetch website docs entry ${normalizeUrl(initialUrl)}: unsupported or missing HTML content`);
  }

  const initialLinks = extractHtmlLinks(initialPage.html, initialPage.pageUrl);
  const initialDocsPrefix = deriveDocsPrefix(initialUrl, initialLinks);
  const structuredRouteUrls = await discoverStructuredRouteUrls(fetchImpl, initialPage.pageUrl, initialPage.html);
  if (structuredRouteUrls.length > 0) {
    const seenContent = new Set<string>();
    const sources: SearchSource[] = [];
    for (const routeUrl of structuredRouteUrls) {
      if (sources.length >= maxPages) {
        break;
      }
      const pageUrl = new URL(routeUrl);
      if (!matchesDocsScope(pageUrl, initialUrl, initialDocsPrefix)) {
        continue;
      }
      const page = await fetchHtmlPage(fetchImpl, routeUrl);
      if (page === null) {
        continue;
      }
      const source = createWebsiteSource(page.html, page.pageUrl);
      if (source === null) {
        continue;
      }
      const normalizedMarkdown = source.content.replace(/\s+/g, ' ').trim();
      if (seenContent.has(normalizedMarkdown)) {
        continue;
      }
      seenContent.add(normalizedMarkdown);
      sources.push(source);
    }
    if (sources.length > 0) {
      return sources;
    }
  }

  const queue = [normalizeUrl(initialUrl)];
  const visited = new Set<string>();
  const seenContent = new Set<string>();
  const sources: SearchSource[] = [];
  let docsPrefix: string | null = initialDocsPrefix;

  while (queue.length > 0 && sources.length < maxPages) {
    const current = queue.shift();
    if (current === undefined || visited.has(current)) {
      continue;
    }
    visited.add(current);

    const page = await fetchHtmlPage(fetchImpl, current);
    if (page === null) {
      if (sources.length === 0) {
        throw new Error(`Failed to fetch website docs entry ${current}: unsupported or missing HTML content`);
      }
      continue;
    }

    const html = page.html;
    const links = extractHtmlLinks(html, page.pageUrl);
    docsPrefix ??= deriveDocsPrefix(initialUrl, links);

    for (const link of links) {
      const normalized = normalizeUrl(link);
      if (visited.has(normalized)) {
        continue;
      }
      if (!matchesDocsScope(link, initialUrl, docsPrefix)) {
        continue;
      }
      if (!queue.includes(normalized)) {
        queue.push(normalized);
      }
    }

    if (!matchesDocsScope(page.pageUrl, initialUrl, docsPrefix)) {
      continue;
    }

    const source = createWebsiteSource(html, page.pageUrl);
    if (source === null) {
      continue;
    }
    const normalizedMarkdown = source.content.replace(/\s+/g, ' ').trim();
    if (seenContent.has(normalizedMarkdown)) {
      continue;
    }
    seenContent.add(normalizedMarkdown);
    sources.push(source);
  }

  return sources;
}
