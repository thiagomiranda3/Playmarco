# Contributing

## Translations

Every file in `locales/` is one language. `en.json` is the source: every other file must have
exactly the same keys.

**Improve an existing language** — edit the values in its file and open a pull request.

**Add a language**

1. Copy `locales/en.json` to `locales/<code>.json`, using a BCP 47 code such as `it` or `pt-PT`.
2. Set `_name` to the language's own name ("Italiano").
3. Translate every value. Keep the `{placeholders}` exactly as they are, and keep `app.title`
   and product names (Steam, Steam Deck, AppID…) untranslated.
4. Add the language to `STEAM_LANGUAGES` in `src/core/steam.js`, listing the Steam language keys
   achievement texts should come from, in order of preference (for example `it: ['italian', 'english']`).
5. Run `npm test`. The locale test fails if a key is missing, empty, or has different placeholders.
6. Run `npm start -- --idioma <code>` and look at each tab: tab names and buttons live in narrow
   controls, so prefer short words there.

Keys ending in `.one` and `.other` are the singular and plural of the same text. The app picks
`.one` only when the number is exactly 1; if your language has more plural forms, word `.other`
so that it reads well with any number (for example by putting the number after a colon).

## Code

```sh
npm install
npm test           # core tests on a generated fake Steam installation
npm run test:ui    # opens the app on the fake installation and walks through every screen
```

Neither test talks to Steam. Anything that calls the real Steam client has to be tried by hand,
on your own account.
