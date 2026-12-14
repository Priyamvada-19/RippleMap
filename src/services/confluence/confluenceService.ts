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

export const CONFLUENCE_PUBLISH_REQUIRED_SCOPES = [
  'write:page:confluence',
  'read:space:confluence',
];

export const CONFLUENCE_PUBLISH_MANIFEST_SNIPPET = `permissions:
  scopes:
    # Existing scopes preserved...
    - write:page:confluence
    - read:space:confluence`;

export function getConfluencePublishReadiness(
  configuredScopes: string[] = ['search:confluence', 'read:confluence-content.summary']
): {
  scopeConfiguredInManifest: boolean;
  requiredScopes: string[];
  missingScopes: string[];
  manifestYamlSnippet: string;
  redeploymentNotice: string;
} {
  const scopeSet = new Set(configuredScopes);
  const missingScopes = CONFLUENCE_PUBLISH_REQUIRED_SCOPES.filter((s) => !scopeSet.has(s));
  const scopeConfiguredInManifest = missingScopes.length === 0;
  return {
    scopeConfiguredInManifest,
    requiredScopes: [...CONFLUENCE_PUBLISH_REQUIRED_SCOPES],
    missingScopes,
    manifestYamlSnippet: CONFLUENCE_PUBLISH_MANIFEST_SNIPPET,
    redeploymentNotice: scopeConfiguredInManifest
      ? 'Required Confluence publish scopes are configured.'
      : 'Publishing to Confluence requires adding write:page:confluence (and read:space:confluence for space lookup) to manifest.yml, running forge deploy, and upgrading the installation via forge install --upgrade.',
  };
}

export interface ConfluenceSpaceSummary {
  id: string;
  key: string;
  name: string;
  type?: string;
}

export async function listConfluenceSpaces(limit = 25): Promise<{
  spaces: ConfluenceSpaceSummary[];
  statusCode?: number;
  scopeMissing?: boolean;
  error?: string;
}> {
  const safeLimit = Math.max(1, Math.min(50, limit));
  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/spaces?limit=${safeLimit}&status=current`, {
        headers: { Accept: 'application/json' },
      });

    if (res.status === 401 || res.status === 403) {
      return {
        spaces: [],
        statusCode: res.status,
        scopeMissing: true,
        error: `Confluence space listing denied (HTTP ${res.status}). Confirm read:space:confluence scope is configured in manifest.yml and user has Confluence access.`,
      };
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        spaces: [],
        statusCode: res.status,
        error: `Confluence returned HTTP ${res.status} when listing spaces: ${sanitizeText(txt, 180)}`,
      };
    }

    const payload = (await res.json()) as {
      results?: Array<{ id?: string; key?: string; name?: string; type?: string }>;
    };

    const spaces: ConfluenceSpaceSummary[] = (payload.results ?? [])
      .filter((s) => Boolean(s.id && s.key))
      .map((s) => ({
        id: String(s.id),
        key: sanitizeText(s.key, 40),
        name: sanitizeText(s.name || s.key, 120),
        type: sanitizeText(s.type, 40) || undefined,
      }));

    return { spaces, statusCode: res.status };
  } catch (err) {
    return {
      spaces: [],
      error: safeErrorMessage(err, 'Confluence v2 spaces endpoint unavailable.'),
    };
  }
}

export interface PublishConfluencePageResult {
  success: boolean;
  status: 'published' | 'scope_missing' | 'failed';
  pageId?: string;
  pageTitle?: string;
  pageUrl?: string;
  spaceId?: string;
  errorMessage?: string;
  requiredManifestScopes?: string[];
  remediationNote?: string;
}

export async function publishConfluencePageV2(params: {
  spaceId: string;
  title: string;
  xhtmlBody: string;
  siteBaseUrl?: string;
}): Promise<PublishConfluencePageResult> {
  const cleanSpaceId = sanitizeText(params.spaceId, 40);
  const cleanTitle = sanitizeText(params.title, 220);

  if (!cleanSpaceId) {
    return {
      success: false,
      status: 'failed',
      errorMessage: 'Target Confluence spaceId is required.',
    };
  }
  if (!cleanTitle) {
    return {
      success: false,
      status: 'failed',
      errorMessage: 'Confluence page title cannot be empty.',
    };
  }

  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        spaceId: cleanSpaceId,
        status: 'current',
        title: cleanTitle,
        body: {
          representation: 'storage',
          value: params.xhtmlBody,
        },
      }),
    });

    if (res.status === 401 || res.status === 403) {
      const readiness = getConfluencePublishReadiness();
      return {
        success: false,
        status: 'scope_missing',
        spaceId: cleanSpaceId,
        errorMessage: `Confluence rejected page creation (HTTP ${res.status}). write:page:confluence permission is missing or user lacks space write access.`,
        requiredManifestScopes: readiness.requiredScopes,
        remediationNote: readiness.redeploymentNotice,
      };
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        success: false,
        status: 'failed',
        spaceId: cleanSpaceId,
        errorMessage: `Confluence API v2 returned HTTP ${res.status}: ${sanitizeText(txt, 220)}`,
      };
    }

    const created = (await res.json()) as {
      id?: string;
      title?: string;
      spaceId?: string;
      _links?: { base?: string; webui?: string };
    };

    const base =
      created._links?.base ||
      (params.siteBaseUrl ? `${params.siteBaseUrl.replace(/\/$/, '')}/wiki` : undefined);
    const webui = created._links?.webui;
    const pageUrl =
      webui && webui.startsWith('http')
        ? webui
        : webui && base
          ? `${base.replace(/\/$/, '')}${webui.startsWith('/') ? '' : '/'}${webui}`
          : undefined;

    return {
      success: true,
      status: 'published',
      pageId: created.id ? String(created.id) : undefined,
      pageTitle: sanitizeText(created.title || cleanTitle, 220),
      pageUrl,
      spaceId: created.spaceId ? String(created.spaceId) : cleanSpaceId,
    };
  } catch (err) {
    return {
      success: false,
      status: 'failed',
      spaceId: cleanSpaceId,
      errorMessage: safeErrorMessage(err, 'Failed to call Confluence v2 pages endpoint.'),
    };
  }
}

