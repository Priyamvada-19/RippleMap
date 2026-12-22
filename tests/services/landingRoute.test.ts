import { describe, expect, it } from 'vitest';
import {
  APP_ROUTE_HASH,
  isLandingSectionHash,
  resolveShellRoute,
} from '../../static/ripplemap-ui/src/features/landing/landingRoute';

describe('Ripple Observatory landing route resolver', () => {
  it('defaults to the landing page when hash is empty or points to a landing section', () => {
    expect(resolveShellRoute('', false)).toBe('landing');
    expect(resolveShellRoute('#', false)).toBe('landing');
    expect(resolveShellRoute('#/', false)).toBe('landing');
    expect(resolveShellRoute('#overview', false)).toBe('landing');
    expect(resolveShellRoute('#capabilities', false)).toBe('landing');
    expect(isLandingSectionHash('#capabilities')).toBe(true);
    expect(isLandingSectionHash('#how-it-thinks')).toBe(true);
    expect(isLandingSectionHash(APP_ROUTE_HASH)).toBe(false);
  });

  it('opens the RippleMap application directly for app hashes', () => {
    expect(resolveShellRoute(APP_ROUTE_HASH, false)).toBe('app');
    expect(resolveShellRoute('#app', false)).toBe('app');
    expect(resolveShellRoute('#/app/explorer', false)).toBe('app');
    expect(resolveShellRoute('#/app?mode=demo', false)).toBe('app');
  });

  it('always bypasses the landing page inside the Jira Issue Panel', () => {
    expect(resolveShellRoute('', true)).toBe('app');
    expect(resolveShellRoute('#overview', true)).toBe('app');
    expect(resolveShellRoute('#capabilities', true)).toBe('app');
  });
});
