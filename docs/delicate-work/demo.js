/* The Delicate Work — demo driver. All game logic lives in delicate-work.js.
 * Feedback contract (playable muted — eyes first, ears second):
 *   the gauge band is always drawn; it brightens/pulses as the chisel nears,
 *   glows solid green in the RELEASE NOW state, and the red overshoot zone
 *   brightens (with hairline cracks + creaks) past the band. Every point ends
 *   with a plain-language result banner. Point 1 of a session is coached.
 * Loadout: up to 2 consumable assists per session, chosen before it starts,
 * consumed on use. Prices mirror CONSUMABLES.md. */
(function () {
  'use strict';
  var DW = window.DelicateWork;

  var SPECIMENS = {
    femur:  { name: 'Triceratops femur',  rarity: 'common',    points: 3, valueCredits: 420,  researchValue: 130, incoming: 100, bigSpecimen: false },
    raptor: { name: 'Velociraptor skull', rarity: 'rare',      points: 4, valueCredits: 950,  researchValue: 320, incoming: 96,  bigSpecimen: false },
    rex:    { name: 'T. rex jaw',         rarity: 'legendary', points: 6, valueCredits: 4200, researchValue: 950, incoming: 92,  bigSpecimen: true }
  };
  // Marker spots around the bone in the SVG scene, by point count order.
  var SPOTS = [[150, 140], [265, 112], [390, 112], [505, 145], [465, 272], [205, 272]];

  // Consumables (see CONSUMABLES.md for the shop spec these prices come from).
  var ITEMS = {
    steadyHand:       { price: 400, blurb: 'Chisel advances slower and the tremble calms — more time to read the gauge.' },
    softMatrixSpray:  { price: 500, blurb: 'The band widens ×1.5 for the whole session.' },
    chalkMark:        { price: 600, blurb: 'The band is pinned visibly on the gauge — no hunting. Timing still matters.' },
    secondChanceShim: { price: 750, blurb: 'Your first overshoot is caught instead of cracking. The band narrows after it saves you.' }
  };
  var ITEM_ORDER = ['steadyHand', 'softMatrixSpray', 'chalkMark', 'secondChanceShim'];
  var MAX_LOADOUT = 2;
  var inventory = { steadyHand: 2, softMatrixSpray: 1, chalkMark: 1, secondChanceShim: 1 };
  var loadoutSel = {};

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    select: $('specimen'), num: $('integrity-num'), grade: $('integrity-grade'),
    bar: $('integrity-bar'), status: $('status-line'), markers: $('markers'),
    cracks: $('cracks'), hairlines: $('hairlines'), chisel: $('chisel'),
    track: $('track'), fill: $('gauge-fill'), band: $('band'), danger: $('danger'),
    pointLabel: $('point-label'), pointState: $('point-state'),
    coach: $('coach'), nowFlag: $('now-flag'), result: $('result-banner'),
    pad: $('hold-pad'), end: $('end-screen'), endTitle: $('end-title'),
    endQuality: $('end-quality'), endDetail: $('end-detail'), endPayout: $('end-payout'),
    again: $('again'), howto: $('howto'), howtoStart: $('howto-start'),
    loadout: $('loadout'), loadoutItems: $('loadout-items'), begin: $('begin'),
    sessionUi: $('session-ui')
  };

  var audio = DW.createAudio();
  var session = null, spec = null, raf = null, lastT = 0, holding = false;
  var displayedIntegrity = 100, hairlineStage = 0, lastCreak = 0, bannerTimer = null;
  var tutorial = false, coachStage = 0;

  function say(msg) { els.status.textContent = msg; }

  // ------------------------------------------------------------ pre-session
  function renderLoadout() {
    els.loadoutItems.innerHTML = '';
    var chosen = ITEM_ORDER.filter(function (k) { return loadoutSel[k]; }).length;
    ITEM_ORDER.forEach(function (key) {
      var owned = inventory[key];
      var selected = !!loadoutSel[key];
      var row = document.createElement('div');
      row.className = 'item' + (selected ? ' selected' : '') + (owned <= 0 && !selected ? ' empty' : '');

      var info = document.createElement('div'); info.className = 'item-info';
      var nm = document.createElement('strong');
      nm.textContent = DW.ASSISTS[key].label + ' — ' + ITEMS[key].price + ' cr';
      var bl = document.createElement('span'); bl.textContent = ITEMS[key].blurb;
      var own = document.createElement('span'); own.className = 'item-own';
      own.textContent = owned > 0 ? 'In your kit: ' + owned : 'None left in your kit';
      info.appendChild(nm); info.appendChild(bl); info.appendChild(own);

      var btn = document.createElement('button');
      btn.className = 'take';
      btn.textContent = selected ? 'Packed ✓' : 'Take';
      btn.disabled = (!selected && owned <= 0) || (!selected && chosen >= MAX_LOADOUT);
      btn.addEventListener('click', function () {
        loadoutSel[key] = !loadoutSel[key];
        renderLoadout();
      });
      row.appendChild(info); row.appendChild(btn);
      els.loadoutItems.appendChild(row);
    });
  }

  function showLoadout() {
    els.end.hidden = true;
    els.sessionUi.hidden = true;
    renderLoadout();
    els.loadout.hidden = false;
  }

  els.howtoStart.addEventListener('click', function () {
    els.howto.hidden = true;
    showLoadout();
  });

  els.begin.addEventListener('click', function () {
    var assists = {};
    ITEM_ORDER.forEach(function (k) {
      if (loadoutSel[k] && inventory[k] > 0) { assists[k] = true; inventory[k]--; }
    });
    loadoutSel = {};
    els.loadout.hidden = true;
    start(els.select.value, assists);
  });

  els.again.addEventListener('click', showLoadout);

  // ------------------------------------------------------------ scene build
  function buildMarkers() {
    els.markers.innerHTML = '';
    els.cracks.innerHTML = '';
    els.hairlines.innerHTML = '';
    session.points.forEach(function (p, i) {
      var spot = SPOTS[i % SPOTS.length];
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', spot[0]); c.setAttribute('cy', spot[1]); c.setAttribute('r', 13);
      c.setAttribute('class', 'pt'); c.id = 'pt-' + i;
      var t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', spot[0]); t.setAttribute('y', spot[1] + 5); t.textContent = i + 1;
      els.markers.appendChild(c); els.markers.appendChild(t);
    });
  }

  function drawPolyline(group, pointIndex, spread, wobble, stroke, width, opacity) {
    var spot = SPOTS[pointIndex % SPOTS.length];
    var pts = [];
    var x = spot[0], y = spot[1];
    for (var i = 0; i < 6; i++) {
      pts.push(x + ',' + y);
      x += (Math.random() - 0.3) * spread; y += (Math.random() - 0.2) * wobble;
    }
    var pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    pl.setAttribute('points', pts.join(' '));
    pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', stroke);
    pl.setAttribute('stroke-width', width); pl.setAttribute('stroke-linejoin', 'round');
    pl.setAttribute('opacity', opacity);
    group.appendChild(pl);
  }
  function drawCrack(i) { drawPolyline(els.cracks, i, 46, 30, '#1c130a', 3, 1); }
  function drawHairline(i, op) { drawPolyline(els.hairlines, i, 26, 16, '#241708', 1.5, op); }

  // ------------------------------------------------------------ gauge + coach
  function setupBandGeometry() {
    var p = session.current(); if (!p) return;
    els.band.style.left = (p.start * 100) + '%';
    els.band.style.width = (p.width * 100) + '%';
    els.band.classList.toggle('pinned', !!session.assists.chalkMark);
    els.danger.style.left = (p.end * 100) + '%';
    els.danger.style.width = ((p.crackAt - p.end) * 100) + '%';
  }

  function setupPointUI() {
    var p = session.current(); if (!p) return;
    els.pointLabel.textContent = 'Point ' + (p.index + 1) + ' of ' + session.points.length + ' — ' + p.label;
    els.pointState.textContent = '';
    els.chisel.style.left = '0px';
    els.fill.style.width = '0%';
    hairlineStage = 0;
    setupBandGeometry();
    if (tutorial && p.index === 0) coachShow('Hold the pad (or hold SPACE) to advance the chisel.');
  }

  function coachShow(msg) { els.coach.textContent = msg; els.coach.classList.add('on'); }
  function coachHide() { els.coach.classList.remove('on'); }

  function updateCoach(fb) {
    if (!tutorial || !session) return;
    var p = session.current(); if (!p || p.index !== 0) return;
    if (fb.zone === 'in' && coachStage < 2) {
      coachStage = 2; coachShow('Release NOW — you are in the band!');
    } else if (holding && coachStage < 1) {
      coachStage = 1; coachShow('Watch the gauge — release inside the glowing green band.');
    }
  }

  function showResult(kind, title, sub) {
    els.result.textContent = '';
    var t = document.createElement('strong'); t.textContent = title;
    var s = document.createElement('span'); s.textContent = sub;
    els.result.appendChild(t); els.result.appendChild(s);
    els.result.className = 'show ' + kind;
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { els.result.className = ''; }, 1700);
  }

  function refreshMeter() {
    var v = session.liveIntegrity();
    displayedIntegrity = v;
    els.num.textContent = v + '%';
    els.grade.textContent = DW.gradeFor(v);
    els.bar.style.width = v + '%';
  }

  function integrityDeltaText(before) {
    var after = session.liveIntegrity();
    var d = after - before;
    return 'Integrity ' + before + '% → ' + after + '%' +
      (d < 0 ? ' (' + d + ')' : d > 0 ? ' (+' + d + ')' : '');
  }

  function renderGauge(fb) {
    var p = session.current(); if (!p) return;
    els.track.style.setProperty('--prox', fb.proximity.toFixed(3));
    els.fill.style.width = (fb.position * 100) + '%';
    var hue, sat, light;
    if (fb.zone === 'in') { hue = 112; sat = 62; light = 46; }
    else if (fb.zone === 'past') { hue = 6; sat = 82; light = 44 + fb.overshoot * 6; }
    else { hue = 212 - fb.proximity * 178; sat = 32 + fb.proximity * 48; light = 44; }
    els.fill.style.background = 'hsl(' + hue + ',' + sat + '%,' + light + '%)';
    els.band.classList.toggle('near', fb.zone === 'before' && fb.proximity > 0.55);
    els.band.classList.toggle('now', fb.zone === 'in');
    els.danger.style.opacity = fb.zone === 'past' ? (0.35 + fb.overshoot * 0.65).toFixed(2) : 0.18;
    els.nowFlag.classList.toggle('on', fb.zone === 'in');
    els.pad.classList.toggle('now', fb.zone === 'in');

    // Past the band: hairline cracks creep across the matrix before it goes.
    if (fb.zone === 'past') {
      if (fb.overshoot > 0.35 && hairlineStage < 1) { hairlineStage = 1; drawHairline(p.index, 0.55); }
      if (fb.overshoot > 0.70 && hairlineStage < 2) { hairlineStage = 2; drawHairline(p.index, 0.85); }
      var now = performance.now();
      if (holding && now - lastCreak > 300) { lastCreak = now; audio.creak(fb.overshoot); }
    }

    // Chisel: trembles on approach, dead steady inside the band.
    var trackW = els.chisel.parentElement.clientWidth - 10;
    var shake = (holding && fb.zone !== 'in') ? (Math.random() - 0.5) * fb.tremble * 9 : 0;
    els.chisel.style.left = (fb.position * trackW + shake) + 'px';

    // Audio: pitch/tremble reinforce; in the band the tone locks steady.
    var afb = fb;
    if (fb.zone === 'in') {
      afb = { proximity: fb.proximity, tremble: 0.04, pitchHz: fb.pitchHz, inSpot: true, position: fb.position };
    }
    audio.update(afb, holding);
    updateCoach(fb);
  }

  function loop(t) {
    if (!session || session.finished) { raf = null; return; }
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    renderGauge(session.tick(dt));
    raf = requestAnimationFrame(loop);
  }
  function startLoop() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } }

  // ------------------------------------------------------------ session
  function start(key, assists) {
    spec = SPECIMENS[key];
    if (raf) cancelAnimationFrame(raf); raf = null;
    holding = false;
    session = DW.createSession({
      rarity: spec.rarity, points: spec.points,
      incomingIntegrity: spec.incoming, bigSpecimen: spec.bigSpecimen,
      assists: assists || {}
    });
    els.end.hidden = true;
    els.sessionUi.hidden = false;
    els.pad.disabled = false;
    els.pad.classList.remove('held', 'now');
    els.nowFlag.hidden = false; els.coach.hidden = false; els.result.hidden = false;
    els.result.className = '';
    tutorial = true; coachStage = 0;
    buildMarkers();
    refreshMeter();
    setupPointUI();
    var usedNames = ITEM_ORDER.filter(function (k) { return assists && assists[k]; })
      .map(function (k) { return DW.ASSISTS[k].label; });
    say(spec.name + ' — dug out at ' + spec.incoming + '% integrity.' +
      (usedNames.length ? ' Assists packed: ' + usedNames.join(' · ') + ' — spent, whatever happens.' : '') +
      ' Hold to advance the chisel. Release inside the glowing green band; the red zone past it cracks.');

    session.on('clean', function (e) {
      var before = displayedIntegrity;
      audio.clean();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-clean');
      els.pointState.textContent = 'CLEAN RELEASE · ' + e.score;
      showResult('clean', 'CLEAN RELEASE', 'Point score ' + e.score + ' · ' + integrityDeltaText(before));
      say('Clean. The section lifts away and the bone breathes.');
      refreshMeter();
    });
    session.on('blunt', function (e) {
      var before = displayedIntegrity;
      audio.blunt();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-blunt');
      els.pointState.textContent = 'BLUNT — TOO EARLY · ' + e.score;
      showResult('blunt', 'BLUNT — TOO EARLY', 'Point score ' + e.score + ' · ' + integrityDeltaText(before));
      say('Thud. Solid matrix — you let go before the band. Safe, but that section barely freed.');
      refreshMeter();
    });
    session.on('crack', function (e) {
      var before = displayedIntegrity;
      audio.crack();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-cracked');
      drawCrack(e.point.index);
      els.pointState.textContent = 'CRACKED — TOO FAR · ' + e.score;
      showResult('crack', 'CRACKED — TOO FAR', 'Point score ' + e.score + ' · ' + integrityDeltaText(before));
      say('A crack runs through the matrix into the bone. That one hurts — integrity lost. Let go while the gauge is green next time.');
      refreshMeter();
    });
    session.on('shim', function (e) {
      holding = false;
      els.pad.classList.remove('held');
      audio.stop(); audio.blunt();
      showResult('shim', 'SHIM CAUGHT IT', 'First overshoot forgiven — the band just narrowed. Press again, gently.');
      say('The Second-Chance Shim wedged into the fracture line and took the force. The band is narrower now — one save per session, and it is spent.');
      setupBandGeometry();
      els.chisel.style.left = ((e.point.position) * (els.track.clientWidth - 10)) + 'px';
    });
    session.on('pointDone', function (e) {
      if (e.index === 0 && tutorial) { tutorial = false; coachHide(); }
      setTimeout(function () { if (session && !session.finished) setupPointUI(); }, 650);
    });
    session.on('complete', function (r) {
      audio.stop();
      els.pad.disabled = true;
      els.nowFlag.classList.remove('on');
      coachHide();
      var pay = DW.computePayout(spec.valueCredits, spec.researchValue, r.finalIntegrity);
      els.end.hidden = false;
      els.endTitle.textContent = spec.name + ' extracted';
      els.endQuality.textContent = r.finalIntegrity + '% — ' + r.grade;
      var usedList = ITEM_ORDER.filter(function (k) { return r.assistsUsed[k]; })
        .map(function (k) { return DW.ASSISTS[k].label; });
      els.endDetail.textContent =
        r.clean + ' clean releases · ' + r.blunt + ' blunt strikes · ' + r.cracks + ' cracks · ' +
        'average point score ' + r.avgScore + (r.museumGrade ? ' · MUSEUM-GRADE (≥85%)' : '') +
        (usedList.length ? ' · Assists used: ' + usedList.join(', ') +
          (r.assistsUsed.shimTriggered ? ' (shim triggered)' : '') : '');
      els.endPayout.textContent =
        'Catalog payout: ' + pay.credits + ' credits (of ' + spec.valueCredits + ' at pristine) · ' +
        pay.research + ' research (of ' + spec.researchValue + ')';
      say('Extraction complete. Quality is money: at ' + r.finalIntegrity + '% this specimen earns ' +
          Math.round(pay.creditFactor * 100) + '% of its pristine credit value.');
      els.end.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    startLoop();
  }

  // --- input: press-hold to advance, release to set. Mouse, touch, pen, space.
  function press(e) {
    if (e) e.preventDefault();
    if (!session || session.finished || holding) return;
    holding = true;
    els.pad.classList.add('held');
    session.press();
    startLoop();
  }
  function release() {
    if (!holding) return;
    holding = false;
    els.pad.classList.remove('held');
    audio.stop();
    if (!session || session.finished) return;
    var p = session.current();
    var posBefore = p ? p.position : 0;
    session.release();
    if (p && p.state === 'pending' && posBefore > p.end) {
      say('You let go PAST the band — the matrix held, barely. The point is still live: ease back in and release inside the green, or the red takes it.');
    }
  }
  els.pad.addEventListener('pointerdown', press);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  els.pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && !e.repeat) { press(e); }
  });
  window.addEventListener('keyup', function (e) {
    if (e.code === 'Space') release();
  });

  // Page flow: legend once → loadout → session → (end) → loadout …
  els.howto.hidden = false;
})();
