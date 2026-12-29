// Copyright © 2026 Christopher Snow.
// One configuration object per course. defineShell copies appId and appName
// into each section, so every storage key, cache name, event name and download
// ID is derived from appId unless a section overrides it explicitly.
import {preferenceKeys} from './code-runner-settings.mjs';
import {callReference, manualSetOptions, referencesFor} from './manuals.mjs';

const appIdPattern = /^[a-z0-9][a-z0-9-]*$/;

export function defineShell({appId, appName, runner = {}, appStatus = {}, restart = {}, offline = {}, header = {}, manuals} = {}) {
  if (typeof appId !== 'string' || !appIdPattern.test(appId)) throw new Error('appId must be lowercase letters, digits and hyphens.');
  if (typeof appName !== 'string' || !appName.trim()) throw new Error('appName is required.');
  // Manuals is optional; a reference map is validated here so a bad entry fails
  // the build rather than a lesson. A function is validated when it is called.
  if (manuals != null) {
    if (typeof manuals !== 'object' || !manuals.references && !manuals.reference && !manuals.set) throw new Error('manuals needs references (a map or a function), a reference of calls, or a manual set.');
    manualSetOptions(manuals.set);
    if (manuals.reference && manuals.references) throw new Error('manuals takes references or a reference, not both.');
    if (manuals.reference) callReference(manuals.reference);
    else if (manuals.references && typeof manuals.references !== 'function') for (const route of Object.keys(manuals.references)) referencesFor(manuals.references, route);
  }
  return {
    appId, appName,
    manuals: manuals == null ? null : {appId, ...manuals},
    runner: {appId, ...runner},
    appStatus: {appId, appName, header, ...appStatus},
    restart: {appId, ...restart},
    // The recovery page reads the theme under the same key as Settings.
    offline: {appId, appName, ...offline, ...(header.themeKey ? {recoveryPage: {themeKey: header.themeKey, ...offline.recoveryPage}} : {})},
  };
}

const camel = appId => appId.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

// Every browser-storage name a configured course uses. baseHref is the app's
// registration scope (its base URL). Used by tests and for migration reviews.
export function storageNames(config, baseHref) {
  const {appId} = config;
  const keys = config.runner.keys ?? preferenceKeys({appId, introVersion: config.runner.introVersion ?? 1});
  return {
    localStorage: [keys.idle, keys.intro],
    sessionStoragePrefix: `${appId}:restart:`,
    cachePrefix: `${appId}:${baseHref}:`,
    downloadIdPrefix: `${appId}-`,
    events: ['runner-ready', 'lesson-changed', 'before-restart'].map(name => `${appId}:${name}`),
    globalName: config.runner.globalName ?? camel(appId) + 'CodeRunner',
  };
}
