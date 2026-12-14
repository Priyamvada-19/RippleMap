import api, { route } from '@forge/api';
import type { ConfluencePageMatch, IntegrationStatus } from '../../models/index';
import { safeErrorMessage, sanitizeText } from '../../utils/validation';

export interface ConfluenceSearchResult {
  status: IntegrationStatus;
  pages: ConfluencePageMatch[];
}

function buildSearchTerms(issueKey: string, summary: string, components: string[], labels: string[]): string[] {
  const stopWords = new Set([
    'update',
    'change',
    'issue',
    'task',
    'story',
    'bug',
    'with',
    'from',
    'that',
    'this',
    'flow',
    'the',
    'and',
    'for',
  ]);
  const words = summary
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !stopWords.has(w.toLowerCase()));

  const unique = new Set<string>([issueKey, ...components, ...labels, ...words.slice(0, 4)]);
  return Array.from(unique).filter(Boolean).slice(0, 6);
}

export async function checkConfluenceHealth(): Promise<IntegrationStatus> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/rest/api/search?cql=type=page&limit=1`, {
        headers: { Accept: 'application/json' },
      });

    if (res.ok) {
      return {
        id: 'confluence',
        name: 'Confluence Cloud REST API',
        status: 'connected',
        detail: 'Confluence search and page metadata access verified.',
        lastCheckedAt: checkedAt,
        scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        id: 'confluence',
        name: 'Confluence Cloud REST API',
        status: 'awaiting_authorization',
        detail: `Confluence permissions not granted or user lacks product access (HTTP ${res.status}).`,
        lastCheckedAt: checkedAt,
        scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
      };
    }

    return {
      id: 'confluence',
      name: 'Confluence Cloud REST API',
      status: 'unavailable',
      detail: `Confluence returned HTTP ${res.status}. Confluence may not be installed on this site.`,
      lastCheckedAt: checkedAt,
      scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
    };
  } catch (err) {
    return {
      id: 'confluence',
      name: 'Confluence Cloud REST API',
      status: 'unavailable',
      detail: safeErrorMessage(err, 'Confluence API unavailable in current runtime'),
      lastCheckedAt: checkedAt,
      scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
    };
  }
}

export async function searchRelatedConfluenceDocs(params: {
  issueKey: string;
  summary: string;
  components: string[];
  labels: string[];
  limit?: number;
  siteBaseUrl?: string;
  authMode?: 'user' | 'app';
}): Promise<ConfluenceSearchResult> {
  const checkedAt = new Date().toISOString();
  const limit = Math.max(1, Math.min(12, params.limit ?? 6));
  const terms = buildSearchTerms(params.issueKey, params.summary, params.components, params.labels);

  if (terms.length === 0) {
    return {
      status: {
        id: 'confluence',
        name: 'Confluence Cloud REST API',
        status: 'connected',
        detail: 'No search terms derived from issue metadata.',
        lastCheckedAt: checkedAt,
        scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
      },
      pages: [],
    };
  }

  const textClauses = terms
    .map((term) => `text ~ "${sanitizeText(term, 40).replace(/"/g, '')}"`)
    .join(' OR ');
  const cql = `type = page AND (${textClauses})`;

  try {
    const client = params.authMode === 'app' ? api.asApp() : api.asUser();
    const res = await client.requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=${limit}`,
      {
        headers: { Accept: 'application/json' },
      }
    );

    if (res.status === 401 || res.status === 403) {
      return {
        status: {
          id: 'confluence',
          name: 'Confluence Cloud REST API',
          status: 'awaiting_authorization',
          detail: `Confluence access requires consent or product access (HTTP ${res.status}).`,
          lastCheckedAt: checkedAt,
          scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
        },
        pages: [],
      };
    }

    if (!res.ok) {
      return {
        status: {
          id: 'confluence',
          name: 'Confluence Cloud REST API',
          status: 'unavailable',
          detail: `Confluence search returned HTTP ${res.status}.`,
          lastCheckedAt: checkedAt,
          scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
        },
        pages: [],
      };
    }

    const payload = (await res.json()) as {
      _links?: { base?: string };
      results?: Array<{
        title?: string;
        excerpt?: string;
        url?: string;
        lastModified?: string;
        content?: {
          id?: string;
          title?: string;
          _links?: { webui?: string };
          space?: { key?: string; name?: string };
          version?: { by?: { displayName?: string }; when?: string };
        };
      }>;
    };

    const baseUrl =
      payload._links?.base ||
      (params.siteBaseUrl ? `${params.siteBaseUrl.replace(/\/$/, '')}/wiki` : undefined);
    const pages: ConfluencePageMatch[] = (payload.results ?? []).map((item, idx) => {
      const webui = item.content?._links?.webui || item.url;
      const resolvedUrl =
        webui && webui.startsWith('http')
          ? webui
          : webui && baseUrl
            ? `${baseUrl.replace(/\/$/, '')}${webui.startsWith('/') ? '' : '/'}${webui}`
            : undefined;

      return {
        id: item.content?.id || `conf-${idx}`,
        title: sanitizeText(item.content?.title || item.title || 'Untitled Confluence Page', 180),
        spaceKey: item.content?.space?.key,
        spaceName: item.content?.space?.name,
        url: resolvedUrl,
        excerpt: sanitizeText((item.excerpt || '').replace(/<[^>]+>/g, ''), 260),
        lastModified: item.lastModified || item.content?.version?.when,
        ownerName: item.content?.version?.by?.displayName,
      };
    });

    return {
      status: {
        id: 'confluence',
        name: 'Confluence Cloud REST API',
        status: 'connected',
        detail: `Retrieved ${pages.length} related Confluence page(s).`,
        lastCheckedAt: checkedAt,
        scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
      },
      pages,
    };
  } catch (err) {
    return {
      status: {
        id: 'confluence',
        name: 'Confluence Cloud REST API',
        status: 'unavailable',
        detail: safeErrorMessage(err, 'Confluence API unreachable'),
        lastCheckedAt: checkedAt,
        scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
      },
      pages: [],
    };
  }
}
