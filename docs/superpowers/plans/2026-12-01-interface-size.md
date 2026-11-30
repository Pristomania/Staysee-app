# Interface size — approved design and implementation

Nastya approved three sizes (100%, 115%, 130%) and − Аа + next to themes, including messages and answers. Persist on this device. Existing browser accessibility zoom remains available.

1. Add validated size preference with safe storage fallback, initialize in ThemeProvider, set root font size in percent. Test invalid storage and boundaries.
2. Convert CSS pixel typography to rem at build time (including Tailwind arbitrary text sizes); leave borders, viewport dimensions and browser zoom unchanged. Test actual PostCSS output.
3. Add accessible size controls alongside themes; wrap header on narrow screens instead of overflowing. Check mobile preview at all sizes, keyboard controls, persistence, typecheck/lint/build.

Local implementation only. Unpublished Dynamics security changes already present in this worktree must remain intact.
