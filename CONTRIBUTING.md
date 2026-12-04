# Contributing

Thanks for helping. Copperleaf's guiding rule: **keep it simple**. A new feature should be learnable in a few seconds, without reading documentation.

- Run `npm run dev` for the browser version with hot reload, or `npm start` for the desktop app.
- Add or update tests in `tests/` for anything touching geometry, DRC or file output, then run `npm test`.
- Only add dependencies with permissive licences (MIT, BSD, ISC, Apache-2.0). `npm run licenses` checks this.
- New footprints go in `src/model/footprints.ts`. Cite the datasheet or IPC dimensions in the pull request.
- Keep the file format backwards compatible. `parseDoc` in `src/ui/app.ts` fills in defaults for older files.
