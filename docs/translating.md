# Translating Notebarn

Notebarn ships in English. This page is how to add another language.

## Where the words are

| File | What it holds |
|---|---|
| `apps/desktop/src/locales/en.ts` | Everything the app itself says, one key per message |
| `apps/desktop/src/locales/backend.en.json` | Sentences the Rust side sends: errors, warnings, check results. Generated, do not edit |
| `apps/desktop/src/locales/index.ts` | The list of translations |

## Add a language

1. Copy the entries you want to translate into `apps/desktop/src/locales/<tag>.ts`, where `<tag>` is a language tag such as `fr` or `pt-BR`:

   ```ts
   import type { Catalogue } from '.';

   export const fr: Catalogue = {
     'welcome.title': 'Bienvenue dans Notebarn',
   };
   ```

2. List it in `locales/index.ts`:

   ```ts
   export const LOCALES: Record<string, Catalogue> = { fr };
   ```

3. For backend sentences, add them to `BACKEND_LOCALES` in the same file, English on the left:

   ```ts
   export const BACKEND_LOCALES = {
     fr: { 'A date needs a start.': 'Une date a besoin d’un début.' },
   };
   ```

A translation can be partial. What it leaves out appears in English.

Notebarn picks the language when it starts, from the system's language list. To try one without changing your system, run `localStorage.setItem('notebarn_language', 'fr')` in the developer console and reload.

## Values and plurals

- Words in braces, like `{name}`, are filled in by the app. Keep them, and put them where your sentence needs them.
- A message with a `{count}` can have a form for each plural your language has: `count.pages_one`, `count.pages_few`, `count.pages_other` and so on, using the [CLDR plural categories](https://cldr.unicode.org/index/cldr-spec/plural-rules). A form you leave out falls back to `_other`, then to the plain key.
- Lists such as "a, b, and c" are joined by the system in your language.

## What is not translated

- Names of products, formats, citation styles, models and servers, and the keys on a keyboard.
- Search syntax (`tag:`, `year:`) and formulas, which are typed as written.
- What the person wrote or collected, and the sample library's papers, which are real publications.
- A few entries in `backend.en.json` are instructions sent to an AI model. Translating them has no effect.
- Names stored in the library when it was made, such as the built-in database columns, stay in the language they were made in.

## Checking your work

- Set the language to `en-XA`. Every translated message is then wrapped in ⟦brackets⟧, so anything bare did not come from the catalogue. `apps/desktop/e2e/localisation.spec.ts` does this on the main screens.
- Longer languages need room: look at buttons, tabs and the sidebar.

## For contributors writing code

Put every message in `locales/en.ts` and show it with `t('area.key')`. Two checks run with `pnpm check`:

- `node tools/check-strings.mjs` fails when text is written in the code. Text that is the same in every language goes in `tools/untranslated.json`; a block of data can be marked with `i18n-ignore-start` and `i18n-ignore-end` comments.
- `node tools/backend-messages.mjs --check` fails when the Rust sentences changed. Run it without `--check` to update the list.

Layout for right-to-left languages has not been done or tried.
