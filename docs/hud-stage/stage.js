/*
 * BREAKING GROUND — HUD + Forced-Landscape Stage module
 * Dependency-free vanilla JS. Pairs with hud.css.
 *
 * The stage ALWAYS presents landscape:
 *  - viewport already landscape  -> stage fills it, no rotation.
 *  - viewport portrait           -> stage is sized to the landscape dimensions
 *    (width = viewport height, height = viewport width), centered, and rotated
 *    90deg with CSS. The player physically turns the phone and the game is
 *    upright and full-screen. There is NO orientation prompt or hint, ever.
 *  - settings mode 'portrait'    -> stage fills the portrait viewport unrotated
 *    and hud.css rearranges the same zones for a tall screen.
 *
 * Pointer/touch remapping: buttons inside a CSS-transformed element are hit
 * tested by the browser at their VISUAL position, so taps land correctly for
 * free. Custom drag math (the joystick, canvas taps) needs stage-local
 * coordinates: use stage.toLocal(clientX, clientY), which inverts the
 * rotation exactly (see README for the derivation).
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Stage                                                               */
  /* ------------------------------------------------------------------ */

  function createStage(options) {
    options = options || {};
    var mount = options.mount || document.body;

    var viewport = document.createElement('div');
    viewport.className = 'bg-viewport';
    var stage = document.createElement('div');
    stage.className = 'bg-stage';
    viewport.appendChild(stage);
    mount.appendChild(viewport);

    var mode = 'landscape'; // 'landscape' (forced) | 'portrait' (setting)
    try {
      var saved = global.localStorage && global.localStorage.getItem('bg-layout-mode');
      if (saved === 'portrait' || saved === 'landscape') mode = saved;
    } catch (e) { /* storage unavailable (file:// in some browsers) — in-memory only */ }

    var geom = { w: 0, h: 0, left: 0, top: 0, vw: 0, vh: 0, rotation: 0 };
    var layoutListeners = [];

    function layout() {
      var vw = global.innerWidth, vh = global.innerHeight;
      var w, h, rotated = false;
      if (mode === 'portrait') {
        w = vw; h = vh;
      } else if (vw >= vh) {
        w = vw; h = vh;
      } else {
        w = vh; h = vw; rotated = true; // portrait viewport, landscape stage
      }
      geom.w = w; geom.h = h; geom.vw = vw; geom.vh = vh;
      geom.rotation = rotated ? 90 : 0;
      geom.left = (vw - w) / 2;
      geom.top = (vh - h) / 2;

      stage.style.width = w + 'px';
      stage.style.height = h + 'px';
      stage.style.left = geom.left + 'px';
      stage.style.top = geom.top + 'px';
      stage.style.transform = rotated ? 'rotate(90deg)' : 'none';
      stage.setAttribute('data-rotation', String(geom.rotation));
      stage.classList.toggle('bg-stage--rotated', rotated);
      stage.classList.toggle('bg-stage--portrait', mode === 'portrait');
      // Compact when the stage is too narrow for full-size zones side by side.
      stage.classList.toggle('bg-stage--compact', w < 780);

      for (var i = 0; i < layoutListeners.length; i++) layoutListeners[i](geom);
    }

    /*
     * Convert viewport (client) coordinates to stage-local coordinates.
     * Rotation is about the stage center, which layout() places exactly on
     * the viewport center. CSS rotate(90deg) is clockwise in screen space
     * (y down): local offset (x, y) appears at viewport offset (-y, x).
     * Inverting: local = center + (offsetY, -offsetX).
     */
    function toLocal(clientX, clientY) {
      if (geom.rotation === 90) {
        var cx = geom.vw / 2, cy = geom.vh / 2;
        return {
          x: geom.w / 2 + (clientY - cy),
          y: geom.h / 2 - (clientX - cx)
        };
      }
      return { x: clientX - geom.left, y: clientY - geom.top };
    }

    function setMode(next) {
      if (next !== 'landscape' && next !== 'portrait') return;
      mode = next;
      try { global.localStorage.setItem('bg-layout-mode', mode); } catch (e) {}
      layout();
    }

    global.addEventListener('resize', layout);
    global.addEventListener('orientationchange', layout);
    layout();

    return {
      element: stage,
      viewportElement: viewport,
      layout: layout,
      toLocal: toLocal,
      setMode: setMode,
      getMode: function () { return mode; },
      isRotated: function () { return geom.rotation === 90; },
      size: function () { return { w: geom.w, h: geom.h }; },
      geometry: function () { return geom; },
      onLayoutChange: function (fn) { layoutListeners.push(fn); }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Joystick — drag math done in stage-local coordinates via toLocal()  */
  /* ------------------------------------------------------------------ */

  function createJoystick(stage, baseEl, opts) {
    opts = opts || {};
    var knobEl = baseEl.querySelector('.hud-joystick-knob');
    var deadzone = (opts.deadzone != null) ? opts.deadzone : 0.12;
    var vector = { x: 0, y: 0 };
    var activePointer = null;
    var onChange = opts.onChange || function () {};

    function center() {
      // offsetLeft/offsetTop are layout values inside the stage: unaffected
      // by the stage's CSS rotation, so they pair correctly with toLocal().
      return {
        x: baseEl.offsetLeft + baseEl.offsetWidth / 2,
        y: baseEl.offsetTop + baseEl.offsetHeight / 2,
        r: baseEl.offsetWidth / 2
      };
    }

    function update(e) {
      var c = center();
      var p = stage.toLocal(e.clientX, e.clientY);
      var dx = p.x - c.x, dy = p.y - c.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var max = c.r;
      if (dist > max) { dx = dx / dist * max; dy = dy / dist * max; }
      if (knobEl) {
        knobEl.style.transform =
          'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
      }
      var nx = dx / max, ny = dy / max;
      var mag = Math.sqrt(nx * nx + ny * ny);
      if (mag < deadzone) { nx = 0; ny = 0; }
      vector.x = nx; vector.y = ny;
      onChange(vector);
    }

    function end() {
      activePointer = null;
      vector.x = 0; vector.y = 0;
      if (knobEl) knobEl.style.transform = 'translate(-50%, -50%)';
      onChange(vector);
    }

    baseEl.addEventListener('pointerdown', function (e) {
      activePointer = e.pointerId;
      try { baseEl.setPointerCapture(e.pointerId); } catch (err) {}
      update(e);
      e.preventDefault();
    });
    baseEl.addEventListener('pointermove', function (e) {
      if (activePointer === e.pointerId) update(e);
    });
    baseEl.addEventListener('pointerup', function (e) {
      if (activePointer === e.pointerId) end();
    });
    baseEl.addEventListener('pointercancel', end);

    return {
      vector: vector,
      reset: end
    };
  }

  /* ------------------------------------------------------------------ */
  /* Standard HUD — builds every zone from the spec into the stage.      */
  /* The integrator either uses this wholesale or builds its own DOM     */
  /* with the same hud.css class names.                                  */
  /* ------------------------------------------------------------------ */

  var MENU_ITEMS = ['Bag', 'Journal', 'Museum', 'Shop', 'Site', 'Pause'];
  var ACTION_ITEMS = ['DIG', 'Interact', 'Precise', 'Jump', 'Run', 'Lamp'];
  var DEFAULT_TOOLS = ['Shovel', 'Pickaxe', 'Brush', 'Hammer', 'Drill'];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function flash(node) {
    node.classList.remove('flash');
    // restart the animation even on rapid repeats
    void node.offsetWidth;
    node.classList.add('flash');
    setTimeout(function () { node.classList.remove('flash'); }, 180);
  }

  function mountStandardHUD(stage, handlers) {
    handlers = handlers || {};
    var root = stage.element;

    /* Game mount: the integrator appends its <canvas> here. */
    var gameMount = el('div', 'hud-game');
    root.appendChild(gameMount);

    /* Crosshair + fossil readout (center). */
    var crosshair = el('div', 'hud-crosshair');
    root.appendChild(crosshair);
    var fossil = el('div', 'hud-fossil');
    var fossilLabel = el('span', 'hud-fossil-label', 'Fossil integrity');
    var fossilValue = el('span', 'hud-fossil-value', '—');
    fossil.appendChild(fossilLabel);
    fossil.appendChild(fossilValue);
    root.appendChild(fossil);

    /* Status chip (top-left). */
    var status = el('div', 'hud-status');
    var statusVals = {};
    [['credits', 'Credits'], ['research', 'Research'], ['bag', 'Bag']].forEach(function (pair) {
      var item = el('div', 'hud-status-item');
      item.appendChild(el('span', 'hud-status-name', pair[1]));
      var v = el('span', 'hud-status-value', '0');
      item.appendChild(v);
      status.appendChild(item);
      statusVals[pair[0]] = v;
    });
    root.appendChild(status);

    /* Layer + depth readout (top-center, inside a container that spans only
       the free space between the status chip and the menu row). */
    var readout = el('div', 'hud-readout');
    var readoutChip = el('div', 'hud-readout-chip');
    var layerVal = el('span', 'hud-readout-layer', 'Topsoil');
    var depthVal = el('span', 'hud-readout-depth', 'Depth 0.0 m');
    readoutChip.appendChild(layerVal);
    readoutChip.appendChild(depthVal);
    readout.appendChild(readoutChip);
    root.appendChild(readout);

    /* Menu row (top-right). */
    var menu = el('div', 'hud-menu');
    MENU_ITEMS.forEach(function (name) {
      var b = el('button', 'hud-menu-btn', name);
      b.type = 'button';
      b.setAttribute('data-menu', name);
      b.addEventListener('click', function () {
        flash(b);
        // onMenu may return an HTML string to use as the panel body.
        var html = handlers.onMenu ? handlers.onMenu(name) : undefined;
        if (name === 'Pause') api.openSettings();
        else api.openPanel(name, html);
      });
      menu.appendChild(b);
    });
    root.appendChild(menu);

    /* Joystick (bottom-left, alone in its zone). */
    var joyBase = el('div', 'hud-joystick');
    joyBase.appendChild(el('div', 'hud-joystick-knob'));
    root.appendChild(joyBase);
    var joystick = createJoystick(stage, joyBase, {
      onChange: function (v) { if (handlers.onJoystick) handlers.onJoystick(v); }
    });

    /* Action cluster (bottom-right): a fixed 3x2 grid of small buttons with
       DIG as a separate large button on the thumb side. Fixed geometry is
       what keeps the cluster's width — and therefore every other zone's
       clearance — predictable at any stage size. */
    var actions = el('div', 'hud-actions');
    var actionsGrid = el('div', 'hud-actions-grid');
    actions.appendChild(actionsGrid);
    ACTION_ITEMS.forEach(function (name) {
      var b = el('button', 'hud-action-btn' + (name === 'DIG' ? ' hud-action-btn--dig' : ''), name);
      b.type = 'button';
      b.setAttribute('data-action', name);
      b.addEventListener('pointerdown', function () {
        flash(b);
        if (handlers.onActionDown) handlers.onActionDown(name);
      });
      b.addEventListener('pointerup', function () {
        if (handlers.onActionUp) handlers.onActionUp(name);
      });
      b.addEventListener('click', function () {
        if (handlers.onAction) handlers.onAction(name);
      });
      if (name === 'DIG') actions.appendChild(b);
      else actionsGrid.appendChild(b);
    });
    root.appendChild(actions);

    /* Tool bar (bottom-center, 5 slots). */
    var tools = (handlers.tools || DEFAULT_TOOLS).slice(0, 5);
    var toolbar = el('div', 'hud-toolbar');
    var toolBtns = [];
    tools.forEach(function (name, i) {
      var b = el('button', 'hud-tool-btn' + (i === 0 ? ' selected' : ''));
      b.type = 'button';
      b.setAttribute('data-tool', String(i));
      b.appendChild(el('span', 'hud-tool-num', String(i + 1)));
      b.appendChild(el('span', 'hud-tool-name', name));
      b.addEventListener('click', function () {
        flash(b);
        api.selectTool(i);
        if (handlers.onToolSelect) handlers.onToolSelect(i, name);
      });
      toolbar.appendChild(b);
      toolBtns.push(b);
    });
    root.appendChild(toolbar);

    /* Dialogue strip — space is ALWAYS reserved, empty or not. */
    var dialogue = el('div', 'hud-dialogue');
    var dlgSpeaker = el('span', 'hud-dialogue-speaker', '');
    var dlgText = el('span', 'hud-dialogue-text', '');
    dialogue.appendChild(dlgSpeaker);
    dialogue.appendChild(dlgText);
    root.appendChild(dialogue);

    /* Full-screen panel overlay (replaces the HUD while open). */
    var panel = el('div', 'hud-panel');
    var panelCard = el('div', 'hud-panel-card');
    var panelTitle = el('div', 'hud-panel-title', '');
    var panelBody = el('div', 'hud-panel-body');
    var panelClose = el('button', 'hud-panel-close', 'Close');
    panelClose.type = 'button';
    panelClose.addEventListener('click', function () { api.closePanel(); });
    panelCard.appendChild(panelTitle);
    panelCard.appendChild(panelBody);
    panelCard.appendChild(panelClose);
    panel.appendChild(panelCard);
    root.appendChild(panel);

    var selectedTool = 0;

    var api = {
      gameMount: gameMount,
      joystick: joystick,
      setStatus: function (s) {
        if (!s) return;
        if (s.credits != null) statusVals.credits.textContent = String(s.credits);
        if (s.research != null) statusVals.research.textContent = String(s.research);
        if (s.bag != null) statusVals.bag.textContent = String(s.bag);
      },
      setReadout: function (r) {
        if (!r) return;
        if (r.layer != null) layerVal.textContent = String(r.layer);
        if (r.depth != null) depthVal.textContent = 'Depth ' + r.depth;
      },
      selectTool: function (i) {
        selectedTool = i;
        toolBtns.forEach(function (b, j) { b.classList.toggle('selected', j === i); });
      },
      getSelectedTool: function () { return selectedTool; },
      say: function (speaker, text) {
        dlgSpeaker.textContent = speaker ? speaker + ': ' : '';
        dlgText.textContent = text || '';
        dialogue.classList.add('speaking');
      },
      clearDialogue: function () {
        dlgSpeaker.textContent = '';
        dlgText.textContent = '';
        dialogue.classList.remove('speaking');
      },
      showFossil: function (pct) {
        fossilValue.textContent = (pct != null) ? Math.round(pct) + '%' : '—';
        fossil.classList.add('on');
      },
      hideFossil: function () { fossil.classList.remove('on'); },
      openPanel: function (title, bodyHTML) {
        panelTitle.textContent = title || '';
        panelBody.innerHTML = bodyHTML ||
          '<p class="hud-panel-note">' + (title || 'Panel') + ' — game content mounts here.</p>';
        panel.classList.add('open');
        if (handlers.onPanel) handlers.onPanel(title, true);
      },
      openSettings: function () {
        panelTitle.textContent = 'Settings';
        panelBody.innerHTML = '';
        var row = el('label', 'hud-setting-row');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = stage.getMode() === 'portrait';
        cb.addEventListener('change', function () {
          stage.setMode(cb.checked ? 'portrait' : 'landscape');
          if (handlers.onLayoutMode) handlers.onLayoutMode(stage.getMode());
        });
        row.appendChild(cb);
        row.appendChild(el('span', null, 'Portrait layout'));
        panelBody.appendChild(row);
        var note = el('p', 'hud-panel-note',
          'Off (default): the game always presents landscape and rotates to fit a portrait screen. On: the HUD rearranges for a tall portrait screen.');
        panelBody.appendChild(note);
        panel.classList.add('open');
        if (handlers.onPanel) handlers.onPanel('Settings', true);
      },
      closePanel: function () {
        panel.classList.remove('open');
        if (handlers.onPanel) handlers.onPanel(null, false);
      },
      isPanelOpen: function () { return panel.classList.contains('open'); }
    };

    return api;
  }

  global.BGStage = {
    createStage: createStage,
    createJoystick: createJoystick,
    mountStandardHUD: mountStandardHUD
  };
})(window);
