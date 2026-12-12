// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

// Every claim the privacy page makes, each with the place in the code or the setting that makes it
// true. The privacy page and docs/legal/privacy-claims.md are both written from this list, and
// `pnpm build:site` stops if a file named here is missing or no longer contains the text named
// as `needle`. So a claim cannot stay on the page after the code that backs it is gone.
//
//   id        P-nn, shown on the page as a small tag
//   html      what the page says (HTML)
//   evidence  [{ file, needle, what }]: where it is true. `needle` is text that must be in the file.
//   setting   where a person can see or change it in the app, if they can

const APP = 'apps/desktop/src-tauri';

export const CLAIMS = [
  {
    id: 'P-01',
    html: 'Notebarn does not collect anything about you or your work. It has no account, no analytics, no crash reports and no usage statistics, and the project runs no server for the app.',
    evidence: [
      {
        file: `${APP}/tests/network_capture_tests.rs`,
        needle: 'Nothing else: no Notebarn server, no analytics, no crash reports',
        what: 'The network audit test reads all the code that can make a request and fails on anything outside the list on this page.',
      },
      {
        file: `${APP}/tests/network_capture_tests.rs`,
        needle: 'fn no_dependency_adds_a_way_to_reach_the_network_that_the_audit_has_not_allowed',
        what: 'The same test fails if a dependency that reports usage or crashes is added.',
      },
    ],
  },
  {
    id: 'P-02',
    html: 'The list of internet hosts below is generated from the list in the app’s source code, the same list that Settings, Online lookups shows. A test fails if the code names a host that is not on it.',
    evidence: [
      { file: `${APP}/src/net_hosts.rs`, needle: 'pub const HOSTS', what: 'The one list of hosts.' },
      {
        file: `${APP}/tests/net_hosts_tests.rs`,
        needle: 'net_hosts',
        what: 'Tests that every host has wording in Settings and that the list is complete.',
      },
      {
        file: `${APP}/tests/network_capture_tests.rs`,
        needle: 'fn only_the_listed_modules_make_requests_and_every_host_they_name_is_listed',
        what: 'Only the listed modules make requests, and every host they name is in the list.',
      },
    ],
    setting: 'Settings, Online lookups',
  },
  {
    id: 'P-03',
    html: 'The part of the app that shows pages cannot reach the internet at all. Only the app’s own program code makes requests, and only to the hosts listed.',
    evidence: [
      {
        file: `${APP}/tauri.conf.json`,
        needle: "connect-src 'self' ipc: http://ipc.localhost",
        what: 'The content security policy allows only the app itself and its internal channel.',
      },
      {
        file: `${APP}/tests/network_capture_tests.rs`,
        needle: 'fn the_webview_can_reach_only_the_app_and_no_plugin_grants_it_the_network',
        what: 'A test that no capability gives the page the network, a shell or an updater.',
      },
    ],
  },
  {
    id: 'P-04',
    html: 'A request goes out only when you press a button that needs one, or when you turn on one of three automatic checks: your follows, the retraction list, and update checks. All three are off until you turn them on.',
    evidence: [
      {
        file: `${APP}/src/net_hosts.rs`,
        needle: 'When::OnActionOrAutomatic',
        what: 'Each host says whether it is only on a button press or also on an automatic check, and which one.',
      },
      {
        file: `${APP}/src/update/settings.rs`,
        needle: 'fn checks_are_off_until_the_person_turns_them_on',
        what: 'Update checks are off by default.',
      },
    ],
    setting:
      'Settings, Online lookups (follows and retraction list) and Settings, About (updates)',
  },
  {
    id: 'P-05',
    html: 'Each scholarly service has its own switch. With a switch off, Notebarn does not contact that service.',
    evidence: [
      {
        file: `${APP}/src/resolvers/mod.rs`,
        needle: 'is_enabled(provider)',
        what: 'A lookup returns before any request when the service is switched off.',
      },
      {
        file: `${APP}/src/resolvers/types.rs`,
        needle: 'pub provider_enabled',
        what: 'The saved switches.',
      },
    ],
    setting: 'Settings, Online lookups',
  },
  {
    id: 'P-06',
    html: 'A lookup sends an identifier (a DOI, an arXiv, PubMed or ISBN number) or a title and the first author’s surname, and nothing else about your library. The table says what each host receives.',
    evidence: [
      {
        file: 'apps/desktop/src/locales/en.ts',
        needle: "'net.host.crossref.sent'",
        what: 'The wording per host, which the table below shows. Settings shows the same words.',
      },
    ],
    setting: 'Settings, Online lookups',
  },
  {
    id: 'P-07',
    html: 'Unpaywall refuses a request without an email address. If you have not typed your own, Notebarn sends a shared project address, unpaywall@notebarn.in, so that nothing about you is sent. Typing your own address in Settings replaces it. Every other service works with no address.',
    evidence: [
      {
        file: `${APP}/src/resolvers/types.rs`,
        needle: 'pub const UNPAYWALL_FALLBACK_EMAIL: &str = "unpaywall@notebarn.in"',
        what: 'The shared address used when you have entered none.',
      },
      {
        file: `${APP}/src/resolvers/types.rs`,
        needle: 'Optional. Empty by default: nothing is sent unless the person types an address.',
        what: 'Your own address is empty by default.',
      },
    ],
    setting: 'Settings, Online lookups',
  },
  {
    id: 'P-08',
    html: 'The update check is off until you turn it on. When on, it makes one request to GitHub that carries the name “Notebarn” and the usual network information of any web request (such as your network address). It does not send your version, your operating system or anything about your library. A new version is installed only when you choose to.',
    evidence: [
      {
        file: `${APP}/src/update/mod.rs`,
        needle: 'const USER_AGENT: &str = "Notebarn"',
        what: 'The one header the check adds.',
      },
      {
        file: 'docs/updater-design.md',
        needle: 'Opt-in.',
        what: 'The design: opt-in, signed with the project’s update key, never silent.',
      },
      {
        file: 'apps/desktop/src/lib/updates.ts',
        needle: 'const EVERY_MS = 24 * 60 * 60 * 1000',
        what: 'When switched on, the check repeats once a day while the app is open.',
      },
    ],
    setting: 'Settings, About, Check for new versions',
  },
  {
    id: 'P-09',
    html: 'AI is optional and uses your own OpenAI key. Notebarn talks directly to OpenAI, at api.openai.com, and to no other AI host. There is no Notebarn proxy. Without a key, AI is off and the rest of the app works the same.',
    evidence: [
      {
        file: `${APP}/src/ai/provider/openai.rs`,
        needle: 'const HOST: &str = "api.openai.com"',
        what: 'The one AI host.',
      },
      {
        file: `${APP}/src/net_hosts.rs`,
        needle: 'switch: Switch::AiSettings',
        what: 'The AI host is called only when AI is configured.',
      },
    ],
    setting: 'Settings, AI',
  },
  {
    id: 'P-10',
    html: 'Your OpenAI key is kept in your computer’s password store (Windows Credential Manager or the macOS Keychain). It is not written to the library, to backups or to exports, and the part of the app that shows pages never receives it.',
    evidence: [
      {
        file: `${APP}/src/secrets.rs`,
        needle: 'keyring::Entry::new',
        what: 'Secrets are stored through the operating system’s keychain.',
      },
      {
        file: 'docs/threat-model.md',
        needle: 'T-18',
        what: 'The threat model entry for key theft, and why backups and exports cannot hold it.',
      },
    ],
    setting: 'Settings, AI',
  },
  {
    id: 'P-11',
    html: 'Before any document text, highlight, note or PDF passage goes to an AI provider, Notebarn shows you what will be sent. You can choose “don’t ask again” for a workspace. A workspace switch and a per-document “no AI” flag always win, and a test proves each blocks the request before anything leaves the computer.',
    evidence: [
      {
        file: `${APP}/src/ai/gateway/tests.rs`,
        needle: 'async fn the_workspace_switch_off_stops_the_request',
        what: 'The workspace switch stops the request.',
      },
      {
        file: `${APP}/src/ai/gateway/tests.rs`,
        needle: 'async fn a_flagged_target_of_every_kind_stops_the_action',
        what: 'The no-AI flag stops the request, for every kind of item.',
      },
      {
        file: `${APP}/src/ai/gateway/tests.rs`,
        needle: 'async fn the_flag_and_switches_still_apply_with_dont_ask_again',
        what: '“Don’t ask again” does not override either.',
      },
    ],
    setting: 'Settings, AI, and the preview shown before each AI action',
  },
  {
    id: 'P-12',
    html: 'Your library, notes, highlights, PDFs and backups stay on your computer. Notebarn has no sync and no cloud copy. Backups are on the same disk, so copy them elsewhere from time to time.',
    evidence: [
      {
        file: 'docs/threat-model.md',
        needle: 'There are none. There is no account, no sync and no telemetry.',
        what: 'Stated in the threat model and backed by the network audit (P-01).',
      },
      {
        file: `${APP}/src/backups`,
        needle: '',
        what: 'Backups are written to the app data folder on the same computer.',
        directory: true,
      },
    ],
    setting: 'Settings, Library & Storage and Settings, Backups',
  },
  {
    id: 'P-13',
    html: 'The app loads its fonts from its own files and makes no request to any font, analytics or advertising service.',
    evidence: [
      {
        file: `${APP}/tauri.conf.json`,
        needle: "font-src 'self' data:",
        what: 'Fonts are allowed only from the app itself.',
      },
      {
        file: `${APP}/tests/network_capture_tests.rs`,
        needle: 'fn the_front_end_makes_no_request_of_its_own_and_names_no_unlisted_address',
        what: 'The page code makes no request of its own.',
      },
    ],
  },
  {
    id: 'P-14',
    html: 'The optional browser connector listens only on your own computer (127.0.0.1) and answers only browser extensions that hold a pairing token, which is kept in the password store.',
    evidence: [
      {
        file: `${APP}/src/connector/mod.rs`,
        needle: 'Server::http("127.0.0.1:0")',
        what: 'The bridge binds the loopback address only.',
      },
      {
        file: 'docs/threat-model.md',
        needle: 'T-16',
        what: 'Threat model entry for web pages calling the bridge.',
      },
    ],
    setting: 'Settings, Connector',
  },
  {
    id: 'P-15',
    html: 'The retraction list is one public file that Notebarn downloads. The request carries no titles, no DOIs and nothing from your library; the comparison happens on your computer.',
    evidence: [
      {
        file: 'apps/desktop/src/locales/en.ts',
        needle: "'net.host.retraction_list.sent'",
        what: 'The wording shown in Settings.',
      },
    ],
    setting: 'Settings, Online lookups, Retraction notices',
  },
  {
    id: 'P-16',
    html: 'This website sets no cookies, runs no analytics and loads nothing from another site: its fonts, scripts, pictures and search are served from the same address. The theme you choose is remembered in your own browser only.',
    evidence: [
      {
        file: 'tools/site/check.mjs',
        needle: 'loads something from another site',
        what: 'The site check fails the build if a page loads a script, style, font or picture from another host.',
      },
      {
        file: 'apps/landing/assets/js/theme.js',
        needle: 'localStorage',
        what: 'The theme choice is kept in localStorage in your browser.',
      },
    ],
  },
  {
    id: 'P-17',
    html: 'The site is hosted on Cloudflare Pages, and mail to the project’s addresses is forwarded by Cloudflare Email Routing. Like any web host, Cloudflare handles the network address of each visit to serve the page and may keep ordinary server logs under its own policy.',
    evidence: [
      {
        file: 'docs/deploy-site.md',
        needle: 'Cloudflare Pages',
        what: 'How the site is deployed.',
      },
    ],
  },
];
