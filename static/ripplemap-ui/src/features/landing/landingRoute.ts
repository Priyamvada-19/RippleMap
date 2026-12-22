export type ShellRoute = 'landing' | 'app';

export const APP_ROUTE_HASH = '#/app';

/**
 * Determines whether the main shell should render the Ripple Observatory
 * landing page or go straight into the RippleMap application.
 * Jira Issue Panels always bypass the landing page.
 */
export function resolveShellRoute(hash: string, isIssuePanel: boolean): ShellRoute {
  if (isIssuePanel) {
    return 'app';
  }
  const normalized = hash.trim().toLowerCase();
  if (
    normalized === APP_ROUTE_HASH ||
    normalized === '#app' ||
    normalized.startsWith('#/app/') ||
    normalized.startsWith('#/app?')
  ) {
    return 'app';
  }
  return 'landing';
}

export function isLandingSectionHash(hash: string): boolean {
  const normalized = hash.trim().toLowerCase();
  return (
    normalized === '#overview' ||
    normalized === '#problem' ||
    normalized === '#capabilities' ||
    normalized === '#how-it-thinks' ||
    normalized === '#ecosystem' ||
    normalized === '#final-cta'
  );
}
