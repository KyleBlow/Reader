# Reader

A lightweight desktop PDF reader (Tauri 2 + Angular + PDF.js) with two modes: page view (the PDF as-is) and reader view (extracted text, reflowed like an e-book).

## Conventions

- TypeScript class members always get an explicit access modifier: `public` for APIs and lifecycle hooks, `protected` for members used only by a component's template, `private` for internals. Interface fields and unexported file-level helpers are exempt.
