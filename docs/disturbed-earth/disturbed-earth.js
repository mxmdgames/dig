/*
 * BREAKING GROUND — Disturbed-Earth Generation Module
 * ---------------------------------------------------
 * Standalone, dependency-free. Operates on a simple 2D voxel grid
 * (a side-view cross-section of the dig site: x = horizontal, y = depth,
 * y = 0 is the surface, y increases downward).
 *
 * Geological ground truth: geology/stratigraphy.md. The rules enforced
 * here, in short:
 *   - FAULT: one plane, ONE consistent throw for every layer it cuts.
 *     Layers step cleanly; they never bend; nothing is duplicated.
 *   - DIKE:  near-vertical igneous sheet cutting ACROSS layers, younger
 *     than everything it cuts, with a baked (contact-metamorphic) margin
 *     on BOTH sides. Zero fossils inside — it was molten rock.
 *   - SILL:  the one allowed layer-parallel igneous body; it must carry
 *     baked margins on BOTH its top and bottom contacts.
 *   - FISSURES: fracture paths only. Some stay open (air), some are
 *     healed with quartz/calcite veins that follow the fracture exactly.
 *     Fossils near fissures spawn broken/displaced (damage zones).
 *
 * Determinism: every random choice flows from a seeded PRNG
 * (mulberry32). Same seed + same parameters = same output, always.
 *
 * Loading: works as a plain browser script (window.DisturbedEarth),
 * a CommonJS module (module.exports), or an ES-module-ish global.
 * `node --check` clean; no imports, no dependencies.
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Materials
   * ------------------------------------------------------------------ */

  var MATERIALS = {
    TOPSOIL:   { id: 0, name: 'Topsoil',            color: '#6b4a2b', fossilBearing: false, igneous: false },
    SEDIMENT:  { id: 1, name: 'Hell Creek mudstone', color: '#a98f5f', fossilBearing: true,  igneous: false },
    SANDSTONE: { id: 2, name: 'Hell Creek sandstone', color: '#dec488', fossilBearing: true,  igneous: false },
    SHALE:     { id: 3, name: 'Djadochta shale',     color: '#787d84', fossilBearing: true,  igneous: false },
    LIMESTONE: { id: 4, name: 'Niobrara limestone',  color: '#e7e1cb', fossilBearing: true,  igneous: false },
    DEEP:      { id: 5, name: 'Morrison deep deposits', color: '#7e3b26', fossilBearing: true, igneous: false },
    // Disturbance materials:
    GOUGE:     { id: 6, name: 'Fault gouge/breccia', color: '#453b31', fossilBearing: false, igneous: false },
    DIKE:      { id: 7, name: 'Igneous dike/sill rock', color: '#17171c', fossilBearing: false, igneous: true },
    BAKED:     { id: 8, name: 'Baked margin (contact metamorphism)', color: '#c96f3a', fossilBearing: false, igneous: false },
    VEIN_QUARTZ: { id: 9,  name: 'Quartz vein',  color: '#f4f6f8', fossilBearing: false, igneous: false },
    VEIN_CALCITE:{ id: 10, name: 'Calcite vein', color: '#efe0ae', fossilBearing: false, igneous: false },
    AIR:       { id: 11, name: 'Open fissure (air)', color: '#050505', fossilBearing: false, igneous: false }
  };

  // Reverse lookup: numeric id -> material key.
  var MATERIAL_BY_ID = {};
  Object.keys(MATERIALS).forEach(function (k) { MATERIAL_BY_ID[MATERIALS[k].id] = k; });

  /** True if a fossil may legitimately occur in this material key.
   *  Igneous rock (DIKE) is hard-coded false forever: it was molten. */
  function isFossilBearing(matKey) {
    var m = MATERIALS[matKey];
    return !!m && m.fossilBearing === true;
  }

  /* ------------------------------------------------------------------ *
   * Seeded PRNG (mulberry32)
   * ------------------------------------------------------------------ */

  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------ *
   * Grid abstraction
   *
   * A grid is any object exposing:
   *   width, height          — dimensions in cells
   *   get(x, y)              — material key string at cell (x, y)
   *   set(x, y, matKey)      — write a material key
   * Coordinates: x in [0, width), y in [0, height); y = 0 is the surface.
   * VoxelGrid below is the reference implementation; the generator
   * functions accept ANY duck-typed object with that interface.
   * ------------------------------------------------------------------ */

  function VoxelGrid(width, height, fill) {
    this.width = width;
    this.height = height;
    this.cells = new Array(width * height);
    var f = fill || 'TOPSOIL';
    for (var i = 0; i < this.cells.length; i++) this.cells[i] = f;
  }
  VoxelGrid.prototype.inBounds = function (x, y) {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  };
  VoxelGrid.prototype.get = function (x, y) {
    if (!this.inBounds(x, y)) return null;
    return this.cells[y * this.width + x];
  };
  VoxelGrid.prototype.set = function (x, y, matKey) {
    if (!this.inBounds(x, y)) return;
    if (!MATERIALS[matKey]) throw new Error('Unknown material: ' + matKey);
    this.cells[y * this.width + x] = matKey;
  };
  VoxelGrid.prototype.clone = function () {
    var g = new VoxelGrid(this.width, this.height);
    g.cells = this.cells.slice();
    return g;
  };
  /** Snapshot rows (array of arrays of material keys), top row first. */
  VoxelGrid.prototype.toRows = function () {
    var rows = [];
    for (var y = 0; y < this.height; y++) {
      rows.push(this.cells.slice(y * this.width, (y + 1) * this.width));
    }
    return rows;
  };

  /**
   * Build the undisturbed corrected column from stratigraphy.md.
   * Layer thickness is proportional; order is fixed and ages are
   * monotonic with depth:
   *   TOPSOIL (0 Ma) -> SEDIMENT Hell Creek 66-68 -> SANDSTONE Hell
   *   Creek 66-68 -> SHALE Djadochta 71-75 -> LIMESTONE Niobrara
   *   85-90 -> DEEP Morrison 150-155.
   */
  function createLayeredGrid(width, height) {
    var g = new VoxelGrid(width, height);
    // Fraction of total depth per layer, top to bottom.
    var bands = [
      ['TOPSOIL',   0.06],
      ['SEDIMENT',  0.16],
      ['SANDSTONE', 0.20],
      ['SHALE',     0.16],
      ['LIMESTONE', 0.18],
      ['DEEP',      0.24]
    ];
    var y = 0;
    for (var b = 0; b < bands.length; b++) {
      var rows = (b === bands.length - 1)
        ? height - y
        : Math.max(1, Math.round(height * bands[b][1]));
      for (var r = 0; r < rows && y < height; r++, y++) {
        for (var x = 0; x < width; x++) g.set(x, y, bands[b][0]);
      }
    }
    return g;
  }

  /* ------------------------------------------------------------------ *
   * FAULT
   *
   * Carves a single planar fault. The plane's surface trace is at
   * column `x0`; with depth the plane shifts by `dip` cells of x per
   * row of y (planeX(y) = x0 + dip * y). Every cell on the downthrown
   * side is displaced DOWN by exactly `throw` cells — the same throw
   * for every layer, so the whole stack steps and nothing is created,
   * destroyed, bent, or duplicated. A seam of fault GOUGE is smeared
   * along the plane. Cells vacated at the top of the downthrown side
   * are filled with TOPSOIL (younger cover burying the dropped block,
   * which is what real downthrow looks like at the surface).
   *
   * Options: { x0, dip = 0.35, throw = 3, downSide = 'east' | 'west',
   *            gougeWidth = 1 }
   * Returns: { type:'fault', throw, dip, downSide, planeX(y) }
   * ------------------------------------------------------------------ */

  function applyFault(grid, opts) {
    opts = opts || {};
    var x0 = (opts.x0 !== undefined) ? opts.x0 : Math.floor(grid.width / 2);
    var dip = (opts.dip !== undefined) ? opts.dip : 0.35;
    var throwCells = (opts.throw !== undefined) ? opts.throw : 3;
    var downSide = opts.downSide || 'east';
    // Seam threshold: the plane sits at fractional x for most rows, so
    // the gouge test needs +0.5 of slack or a width-1 seam vanishes.
    var gougeDist = ((opts.gougeWidth !== undefined) ? opts.gougeWidth : 1) / 2 + 0.5;

    function planeX(y) { return x0 + dip * y; }

    var src = (typeof grid.clone === 'function')
      ? grid.clone()
      : { width: grid.width, height: grid.height, get: function (x, y) { return grid.get(x, y); } };

    for (var y = 0; y < grid.height; y++) {
      var px = planeX(y);
      for (var x = 0; x < grid.width; x++) {
        var onDownSide = (downSide === 'east') ? (x >= px) : (x < px);
        if (Math.abs(x - px) < gougeDist) {
          grid.set(x, y, 'GOUGE');
        } else if (onDownSide) {
          var sy = y - throwCells;
          grid.set(x, y, sy < 0 ? 'TOPSOIL' : src.get(x, sy));
        }
        // Upthrown side: untouched — same layers, shallower. That
        // asymmetry IS the fault: one throw, read across the break.
      }
    }
    return { type: 'fault', throw: throwCells, dip: dip, downSide: downSide, planeX: planeX };
  }

  /* ------------------------------------------------------------------ *
   * DIKE
   *
   * Injects a near-vertical igneous sheet cutting ACROSS the layers.
   * Center line: dikeX(y) = x0 + slope * y, with |slope| small so the
   * sheet is steep but never layer-parallel for any distance.
   * Cells within `width/2` of the center line become DIKE (tagged
   * igneous, fossilBearing = false — hard rule). Cells within
   * `bakedWidth` beyond the sheet become BAKED wherever the dike
   * touches sedimentary rock, on BOTH sides, at every depth.
   *
   * Options: { x0, slope = 0.22, width = 2, bakedWidth = 1 }
   * Returns: { type:'dike', width, slope, centerX(y) }
   * ------------------------------------------------------------------ */

  function applyDike(grid, opts) {
    opts = opts || {};
    var x0 = (opts.x0 !== undefined) ? opts.x0 : Math.floor(grid.width * 0.6);
    var slope = (opts.slope !== undefined) ? opts.slope : 0.22;
    var halfW = ((opts.width !== undefined) ? opts.width : 2) / 2;
    var bakedWidth = (opts.bakedWidth !== undefined) ? opts.bakedWidth : 1;

    function centerX(y) { return x0 + slope * y; }

    for (var y = 0; y < grid.height; y++) {
      var cx = centerX(y);
      for (var x = 0; x < grid.width; x++) {
        var d = Math.abs(x - cx);
        if (d <= halfW) {
          grid.set(x, y, 'DIKE');
        } else if (d <= halfW + bakedWidth) {
          // Baked rim replaces sedimentary rock (and topsoil). It
          // never overwrites the dike itself or open fissures.
          var cur = grid.get(x, y);
          if (cur !== 'DIKE' && cur !== 'AIR') grid.set(x, y, 'BAKED');
        }
      }
    }
    return { type: 'dike', width: halfW * 2, slope: slope, centerX: centerX };
  }

  /* ------------------------------------------------------------------ *
   * SILL
   *
   * The one allowed layer-parallel igneous body: a sheet squeezed
   * between two layers. Occupies `thickness` rows starting at row
   * `yTop`, spanning columns [xStart, xEnd). Its tell, enforced here:
   * a BAKED margin on BOTH the top contact AND the bottom contact —
   * a real sedimentary layer never bakes the rock beneath it.
   * Interior is DIKE material (igneous, no fossils).
   *
   * Options: { yTop, xStart = 0, xEnd = grid.width, thickness = 2,
   *            bakedWidth = 1 }
   * Returns: { type:'sill', yTop, thickness }
   * ------------------------------------------------------------------ */

  function applySill(grid, opts) {
    opts = opts || {};
    if (opts.yTop === undefined) throw new Error('applySill requires opts.yTop (row of the sheet top)');
    var yTop = opts.yTop;
    var xStart = (opts.xStart !== undefined) ? opts.xStart : 0;
    var xEnd = (opts.xEnd !== undefined) ? opts.xEnd : grid.width;
    var thickness = (opts.thickness !== undefined) ? opts.thickness : 2;
    var bakedWidth = (opts.bakedWidth !== undefined) ? opts.bakedWidth : 1;

    for (var x = xStart; x < xEnd; x++) {
      var r, y;
      for (r = 0; r < bakedWidth; r++) {
        y = yTop - 1 - r;                       // baked ABOVE the sheet
        if (y >= 0 && grid.get(x, y) !== 'AIR') grid.set(x, y, 'BAKED');
        y = yTop + thickness + r;               // baked BELOW the sheet
        if (y < grid.height && grid.get(x, y) !== 'AIR') grid.set(x, y, 'BAKED');
      }
      for (r = 0; r < thickness; r++) {
        y = yTop + r;
        if (y >= 0 && y < grid.height) grid.set(x, y, 'DIKE');
      }
    }
    return { type: 'sill', yTop: yTop, thickness: thickness };
  }

  /* ------------------------------------------------------------------ *
   * FISSURES
   *
   * Generates `count` fracture paths by seeded random walk: each
   * starts near the surface or mid-rock, walks downward, wandering
   * +/-1 column per step, and may throw one shorter branch (veins
   * branch where the fracture branches — never anywhere else).
   * Each fissure is either OPEN (cells become AIR) or HEALED (cells
   * become VEIN_QUARTZ or VEIN_CALCITE — the mineral exists only
   * inside the crack, following it exactly). Fissures displace
   * nothing: any offset belongs to the fault, never to a fissure.
   *
   * Options: { count = 4, seed = 1, fillRatio = 0.6,
   *            minLength = 8, maxLength = 30 }
   * Returns: array of fissures:
   *   { filled: bool, mineral: 'VEIN_QUARTZ'|'VEIN_CALCITE'|null,
   *     cells: [{x, y}, ...] }   (main path + any branch cells)
   * ------------------------------------------------------------------ */

  function applyFissures(grid, opts) {
    opts = opts || {};
    var count = (opts.count !== undefined) ? opts.count : 4;
    var fillRatio = (opts.fillRatio !== undefined) ? opts.fillRatio : 0.6;
    var minLength = (opts.minLength !== undefined) ? opts.minLength : 8;
    var maxLength = (opts.maxLength !== undefined) ? opts.maxLength : 30;
    var rng = makeRng((opts.seed !== undefined) ? opts.seed : 1);

    function walk(x, y, length, cells) {
      for (var i = 0; i < length; i++) {
        if (x < 0 || x >= grid.width || y < 0 || y >= grid.height) break;
        cells.push({ x: x, y: y });
        y += 1;
        x += Math.floor(rng() * 3) - 1; // wander -1, 0, +1
      }
    }

    var fissures = [];
    for (var f = 0; f < count; f++) {
      var filled = rng() < fillRatio;
      var mineral = filled ? (rng() < 0.5 ? 'VEIN_QUARTZ' : 'VEIN_CALCITE') : null;
      var startX = Math.floor(rng() * grid.width);
      var startY = Math.floor(rng() * Math.max(1, Math.floor(grid.height / 3)));
      var length = minLength + Math.floor(rng() * (maxLength - minLength + 1));
      var cells = [];
      walk(startX, startY, length, cells);
      // One optional branch, from a mid-path cell, half length.
      if (cells.length > 4 && rng() < 0.35) {
        var bp = cells[Math.floor(cells.length / 2)];
        walk(bp.x + (rng() < 0.5 ? -1 : 1), bp.y, Math.floor(length / 2), cells);
      }
      var fillMat = filled ? mineral : 'AIR';
      for (var c = 0; c < cells.length; c++) {
        // A fissure never overwrites igneous rock: the dike is
        // younger and unfractured at this scale in our model.
        if (grid.get(cells[c].x, cells[c].y) !== 'DIKE') {
          grid.set(cells[c].x, cells[c].y, fillMat);
        }
      }
      fissures.push({ filled: filled, mineral: mineral, cells: cells });
    }
    return fissures;
  }

  /* ------------------------------------------------------------------ *
   * FOSSIL DAMAGE ZONES
   *
   * Given the fissures returned by applyFissures, returns the list of
   * fossil-bearing sedimentary cells within `radius` (Chebyshev
   * distance, default 1) of any fissure cell. Fossils spawning in
   * these cells should be generated broken / slightly displaced along
   * the crack — the honest explanation for damaged or "mixed" finds
   * near fissures. Vein and dike cells themselves are excluded (no
   * fossils exist inside them at all).
   *
   * Returns: [{x, y}, ...] with no duplicates.
   * ------------------------------------------------------------------ */

  function fossilDamageZones(grid, fissures, radius) {
    var r = (radius !== undefined) ? radius : 1;
    var seen = {};
    var zones = [];
    (fissures || []).forEach(function (fissure) {
      fissure.cells.forEach(function (cell) {
        for (var dy = -r; dy <= r; dy++) {
          for (var dx = -r; dx <= r; dx++) {
            var x = cell.x + dx, y = cell.y + dy;
            var key = x + ',' + y;
            if (seen[key]) continue;
            seen[key] = true;
            var mat = grid.get(x, y);
            if (mat && isFossilBearing(mat)) zones.push({ x: x, y: y });
          }
        }
      });
    });
    return zones;
  }

  /* ------------------------------------------------------------------ *
   * Convenience: apply the full disturbed-earth recipe, in the order
   * geology demands — fault first (it offsets the stack), then the
   * dike/sill (they cut the already-offset stack, so their rims bake
   * the displaced rock too), then fissures (youngest plumbing).
   * ------------------------------------------------------------------ */

  function disturb(grid, opts) {
    opts = opts || {};
    var result = { fault: null, dike: null, sill: null, fissures: [], damageZones: [] };
    if (opts.fault) result.fault = applyFault(grid, opts.fault);
    if (opts.dike) result.dike = applyDike(grid, opts.dike);
    if (opts.sill) result.sill = applySill(grid, opts.sill);
    if (opts.fissures) {
      result.fissures = applyFissures(grid, opts.fissures);
      result.damageZones = fossilDamageZones(grid, result.fissures, opts.damageRadius);
    }
    return result;
  }

  var api = {
    MATERIALS: MATERIALS,
    MATERIAL_BY_ID: MATERIAL_BY_ID,
    isFossilBearing: isFossilBearing,
    makeRng: makeRng,
    VoxelGrid: VoxelGrid,
    createLayeredGrid: createLayeredGrid,
    applyFault: applyFault,
    applyDike: applyDike,
    applySill: applySill,
    applyFissures: applyFissures,
    fossilDamageZones: fossilDamageZones,
    disturb: disturb
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.DisturbedEarth = api;
})(typeof window !== 'undefined' ? window : globalThis);
