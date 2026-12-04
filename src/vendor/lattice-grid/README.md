# Vendored: lattice-grid

Copied unchanged from https://github.com/michaelinman28/lattice-grid (version 1.7.0). The
library is plain JavaScript with no build step and defines a global `LatticeGrid` class.
`lattice-grid.d.ts` is ours (minimal types for the app).

To update, copy `lattice-grid.js` and `lattice-grid.css` from that repo over these files.
Use it in React through `src/components/LatticeGrid.tsx`.

## No local changes

The app's former local patches (tree column field/filter, `filterSplit`, `setValues`,
`serverSide`, tree-aware paging, `totalValue`, `treeCellStart`/`treeCellEnd`, toolbar buttons,
`inputMode`, child tables inside row details, and so on) are now part of lattice-grid itself and
documented in its README. Don't patch these files here: change lattice-grid, then copy it over,
so the two copies stay identical. Check with `diff` against the repo before copying.
