/* The Delicate Work — demo driver. All game logic lives in delicate-work.js. */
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

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    select: $('specimen'), num: $('integrity-num'), grade: $('integrity-grade'),
    bar: $('integrity-bar'), status: $('status-line'), markers: $('markers'),
    cracks: $('cracks'), chisel: $('chisel'), reveal: $('spot-reveal'),
    pointLabel: $('point-label'), pointState: $('point-state'),
    pad: $('hold-pad'), end: $('end-screen'), endTitle: $('end-title'),
    endQuality: $('end-quality'), endDetail: $('end-detail'), endPayout: $('end-payout'),
    again: $('again')
  };

  var audio = DW.createAudio();
  var session = null, spec = null, raf = null, lastT = 0, holding = false;

  function say(msg) { els.status.textContent = msg; }

  function buildMarkers() {
    els.markers.innerHTML = '';
    els.cracks.innerHTML = '';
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

  function drawCrack(pointIndex) {
    var spot = SPOTS[pointIndex % SPOTS.length];
    var pts = [];
    var x = spot[0], y = spot[1];
    for (var i = 0; i < 6; i++) {
      pts.push(x + ',' + y);
      x += (Math.random() - 0.3) * 46; y += (Math.random() - 0.2) * 30;
    }
    var pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    pl.setAttribute('points', pts.join(' '));
    pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', '#1c130a');
    pl.setAttribute('stroke-width', '3'); pl.setAttribute('stroke-linejoin', 'round');
    els.cracks.appendChild(pl);
  }

  function refreshMeter() {
    var v = session.liveIntegrity();
    els.num.textContent = v + '%';
    els.grade.textContent = DW.gradeFor(v);
    els.bar.style.width = v + '%';
  }

  function refreshPointUI(revealSpot) {
    var p = session.current();
    if (!p) return;
    els.pointLabel.textContent = 'Point ' + (p.index + 1) + ' of ' + session.points.length + ' — ' + p.label;
    els.pointState.textContent = '';
    els.chisel.style.left = '0px';
    if (revealSpot) {
      els.reveal.style.display = 'block';
      els.reveal.style.left = (revealSpot.start * 100) + '%';
      els.reveal.style.width = (revealSpot.width * 100) + '%';
    } else {
      els.reveal.style.display = 'none';
    }
  }

  function loop(t) {
    if (!session || session.finished) { raf = null; return; }
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    var fb = session.tick(dt);
    // Chisel position + tremble shake.
    var trackW = els.chisel.parentElement.clientWidth - 10;
    var shake = holding ? (Math.random() - 0.5) * fb.tremble * 9 : 0;
    els.chisel.style.left = (fb.position * trackW + shake) + 'px';
    audio.update(fb, holding);
    raf = requestAnimationFrame(loop);
  }
  function startLoop() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } }

  function start(key) {
    spec = SPECIMENS[key];
    if (raf) cancelAnimationFrame(raf); raf = null;
    session = DW.createSession({
      rarity: spec.rarity, points: spec.points,
      incomingIntegrity: spec.incoming, bigSpecimen: spec.bigSpecimen
    });
    els.end.hidden = true;
    els.pad.disabled = false;
    buildMarkers();
    refreshMeter();
    refreshPointUI(null);
    say(spec.name + ' — dug out at ' + spec.incoming + '% integrity. The rest is in your hands. ' +
        'Hold to advance the chisel; the pitch climbs and the shake grows near the seam. Release inside it. Hold too long and the matrix cracks.');
    session.on('clean', function (e) {
      audio.clean();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-clean');
      els.pointState.textContent = 'CLEAN RELEASE · ' + e.score;
      say('Clean. The section lifts away and the bone breathes. ' + e.score + ' on that point.');
      refreshPointUI(e.point); refreshMeter();
    });
    session.on('blunt', function (e) {
      audio.blunt();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-blunt');
      els.pointState.textContent = 'BLUNT STRIKE · ' + e.score;
      say('Thud. Solid matrix — you stopped short of the seam. Safe, but that section barely freed. ' + e.score + ' on that point.');
      refreshPointUI(e.point); refreshMeter();
    });
    session.on('crack', function (e) {
      audio.crack();
      $('pt-' + e.point.index).setAttribute('class', 'pt done-cracked');
      drawCrack(e.point.index);
      els.pointState.textContent = 'CRACKED · ' + e.score;
      say('A crack runs through the matrix into the bone. That one hurts — integrity lost. Feel for the tremble peak next time, and let go sooner.');
      refreshPointUI(e.point); refreshMeter();
    });
    session.on('pointDone', function () {
      setTimeout(function () { if (!session.finished) refreshPointUI(null); }, 650);
    });
    session.on('complete', function (r) {
      audio.stop();
      els.pad.disabled = true;
      var pay = DW.computePayout(spec.valueCredits, spec.researchValue, r.finalIntegrity);
      els.end.hidden = false;
      els.endTitle.textContent = spec.name + ' extracted';
      els.endQuality.textContent = r.finalIntegrity + '% — ' + r.grade;
      els.endDetail.textContent =
        r.clean + ' clean releases · ' + r.blunt + ' blunt strikes · ' + r.cracks + ' cracks · ' +
        'average point score ' + r.avgScore + (r.museumGrade ? ' · MUSEUM-GRADE (≥85%)' : '');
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
    if (session) session.release();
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

  els.select.addEventListener('change', function () { start(els.select.value); });
  els.again.addEventListener('click', function () { start(els.select.value); });

  start(els.select.value);
})();
