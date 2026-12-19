/* 3D-отрисовка боя «Арены» поверх готовой симуляции (three.js r149). Карта (BG) — земля, юниты — 3D-модели.
   Координаты сцены совпадают с 2D-экраном: X = WH - y, Z = x, поэтому управление и мини-карта не меняются. */
(function () {
  'use strict';
  window.Arena3D = function (A) {
    var T = THREE, WH = A.WH, LW = A.LW, LH = A.LH, TEAMC = A.TEAMC, HEROES = A.HEROES;
    T.ColorManagement.legacyMode = false;
    var renderer = new T.WebGLRenderer({ canvas: A.canvas, antialias: A.aa !== false, powerPreference: 'high-performance' });
    renderer.outputEncoding = T.sRGBEncoding; renderer.setClearColor(0x0f1a2a, 1);
    var scene = new T.Scene(), FOV = 36, TAN = Math.tan(FOV * Math.PI / 360), camera = new T.PerspectiveCamera(FOV, 2, 30, 3000);
    scene.fog = new T.Fog(0x0f1a2a, 900, 1700);
    scene.add(new T.HemisphereLight(0xffffff, 0x7f8da0, .9));
    var sun = new T.DirectionalLight(0xfff4e0, .6); sun.position.set(-150, 300, 120); scene.add(sun);

    /* общие геометрии и материалы */
    var BOX = new T.BoxGeometry(1, 1, 1), SPH = new T.SphereGeometry(1, 14, 10), CYL = new T.CylinderGeometry(1, 1, 1, 14), CONE = new T.ConeGeometry(1, 1, 14), OCT = new T.OctahedronGeometry(1),
      HEMI = new T.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), CIRC = new T.CircleGeometry(1, 22).rotateX(-Math.PI / 2), RING = new T.RingGeometry(.82, 1, 30).rotateX(-Math.PI / 2);
    var MC = {};
    function M(c, em) { var k = c + '|' + (em || ''); return MC[k] || (MC[k] = new T.MeshLambertMaterial({ color: new T.Color(c), emissive: new T.Color(em || '#000000') })); }
    var SHM = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .3, depthWrite: false });
    function RM(c) { var k = 'r' + c; return MC[k] || (MC[k] = new T.MeshBasicMaterial({ color: new T.Color(c), transparent: true, opacity: .95, depthWrite: false })); }
    function add(p, geo, col, sx, sy, sz, x, y, z, em) { var m = new T.Mesh(geo, typeof col === 'string' ? M(col, em) : col); m.scale.set(sx, sy, sz); m.position.set(x || 0, y || 0, z || 0); p.add(m); return m; }
    function pivot(p, x, y, z) { var g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); p.add(g); return g; }
    function shadowRing(g, r, col) { var s = new T.Mesh(CIRC, SHM); s.scale.set(r, 1, r); s.position.y = .4; g.add(s); var ring = null; if (col) { ring = new T.Mesh(RING, RM(col)); ring.scale.set(r + 2, 1, r + 2); ring.position.y = .6; g.add(ring); } return ring; }

    /* земля: готовая карта из 2D-режима */
    var tex = new T.CanvasTexture(A.BG); tex.encoding = T.sRGBEncoding; tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    var ground = new T.Mesh(new T.PlaneGeometry(LW, LH), new T.MeshBasicMaterial({ map: tex })); ground.rotation.x = -Math.PI / 2; ground.position.set(LW / 2, 0, LH / 2); scene.add(ground);
    var apron = new T.Mesh(new T.PlaneGeometry(LW + 1600, LH + 1600), new T.MeshBasicMaterial({ color: 0x1d3b2b })); apron.rotation.x = -Math.PI / 2; apron.position.set(LW / 2, -1, LH / 2); scene.add(apron);
    /* лес по краям */
    (function () {
      var N = 340, tr = new T.InstancedMesh(new T.CylinderGeometry(1, 1.3, 1, 6), M('#6b4a2b'), N), cn = new T.InstancedMesh(new T.ConeGeometry(1, 1, 8), new T.MeshLambertMaterial({ color: 0xffffff }), N), d = new T.Object3D(), s = 12345;
      function rnd() { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }
      for (var i = 0; i < N; i++) {
        var x, z, n = 0; do { x = rnd() * (LW + 420) - 210; z = rnd() * (LH + 420) - 210; n++; } while (n < 30 && x > -8 && x < LW + 8 && z > -8 && z < LH + 8);
        var h = 28 + rnd() * 30, w = 10 + rnd() * 6;
        d.position.set(x, h * .17, z); d.scale.set(3, h * .35, 3); d.rotation.set(0, 0, 0); d.updateMatrix(); tr.setMatrixAt(i, d.matrix);
        d.position.set(x, h * .35 + h * .5, z); d.scale.set(w, h, w); d.updateMatrix(); cn.setMatrixAt(i, d.matrix); cn.setColorAt(i, new T.Color().setHSL(.32 + rnd() * .06, .45, .22 + rnd() * .12));
      }
      scene.add(tr); scene.add(cn);
    })();

    /* ---------- модели ---------- */
    function human(o) {
      var W = o.W || 1, sc = o.scale || 1, g = new T.Group(), body = pivot(g, 0, 0, 0), TC = o.team < 2 ? TEAMC[o.team] : { m: '#e0b43a', d: '#8a6a1a', l: '#ffe9a8' };
      var ring = shadowRing(g, 12 * sc, o.ring);
      var legL = pivot(body, -2.5, 11), legR = pivot(body, 2.5, 11);
      [legL, legR].forEach(function (l) { add(l, BOX, o.legs || '#4a4452', 3.2, 11, 3.6, 0, -5.5, 0); add(l, BOX, '#2f2a36', 3.6, 2.6, 5.4, 0, -10, 1); });
      var Wd = 10.5 * W;
      add(body, BOX, o.b, Wd, 16, 6.4, 0, 19, 0); add(body, BOX, TC.m, Wd + .4, 2, 6.8, 0, 15.5, 0);
      if (o.cape) add(body, BOX, TC.d, Wd * .85, 18, 1.3, 0, 18, -3.8);
      var armL = pivot(body, -(Wd / 2 + 1.6), 26), armR = pivot(body, Wd / 2 + 1.6, 26);
      [armL, armR].forEach(function (a) { add(a, BOX, o.b, 2.7, 11.5, 2.7, 0, -5.7, 0); add(a, SPH, o.sk, 1.9, 1.9, 1.9, 0, -12.2, 0); });
      if (W > 1.05) [armL, armR].forEach(function (a) { add(a, SPH, o.a, 3.4, 3.4, 3.4, 0, 1, 0); });
      add(body, SPH, o.sk, 5.6, 6, 5.6, 0, 33, 0); add(body, SPH, '#1b1b22', .9, .9, .9, -2, 33.6, 5); add(body, SPH, '#1b1b22', .9, .9, .9, 2, 33.6, 5);
      var hat = o.hat;
      if (o.hair && hat !== 'hood') add(body, HEMI, o.hair, 6, 6.4, 6.2, 0, 33.6, -.3);
      if (hat === 'wiz') { add(body, CYL, o.a, 8.4, .8, 8.4, 0, 38.6, 0); add(body, CONE, o.a, 6, 18, 6, 0, 47.4, 0); }
      else if (hat === 'hood') add(body, HEMI, o.a, 6.8, 7.2, 6.8, 0, 32.5, -.6);
      else if (hat === 'helm' || hat === 'horn') { add(body, HEMI, o.helm || '#aab4c0', 6.2, 6.4, 6.2, 0, 33.8, 0); if (hat === 'horn') { [-1, 1].forEach(function (s) { var hn = add(body, CONE, '#f1e6c8', 2.2, 8, 2.2, s * 6, 39.4, 0); hn.rotation.z = -s * .6; }); } }
      else if (hat === 'crown') { add(body, CYL, '#f2c230', 5, 4, 5, 0, 39.5, 0, '#503a00'); [-1, 0, 1].forEach(function (s) { add(body, CONE, '#f2c230', 1.8, 4, 1.8, s * 4, 43.5, 0, '#503a00'); }); }
      else if (hat === 'cap') { add(body, HEMI, o.a, 6.1, 6, 6.1, 0, 34.2, 0); add(body, BOX, o.a, 7, .9, 4, 0, 34.2, 5); }
      else if (hat === 'band') add(body, CYL, o.a, 6, 1.4, 6, 0, 35.2, 0);
      var wp = pivot(armR, 0, -12, 0);
      if (o.weapon === 'staff') { add(wp, CYL, '#6b4a2b', .9, 34, .9, 0, 6, 0); add(wp, SPH, o.a, 3.6, 3.6, 3.6, 0, 24, 0, o.a); }
      else if (o.weapon === 'spear') { wp.rotation.x = 1.0; add(wp, CYL, '#8a6a3a', .8, 24, .8, 0, 8, 0); add(wp, CONE, '#dfe5ec', 1.6, 6, 1.6, 0, 22, 0); }
      else { wp.rotation.x = 1.15; add(wp, BOX, '#6b4a2b', 1.6, 4, 1.6, 0, 0, 0); add(wp, BOX, '#8a8f99', 6, 1.2, 2, 0, 2.2, 0); add(wp, BOX, '#dfe5ec', 1.8, 17, 3.4, 0, 11, 0); }
      g.scale.setScalar(sc);
      return { g: g, body: body, legL: legL, legR: legR, armR: armR, armL: armL, ring: ring, sc: sc, kind: 'human', top: (o.top || 50) };
    }

    /* настоящая анимированная модель героя (скелет): грузится один раз, остальное — перекраска и аксессуары */
    var UVNAME = /vMapUv/.test(T.ShaderLib.standard.fragmentShader + T.ShaderChunk.map_fragment) ? 'vMapUv' : 'vUv';
    var REAL = null, tq = new T.Quaternion(), tq2 = new T.Quaternion(), tv = new T.Vector3(), AX = new T.Vector3(1, 0, 0), AZ = new T.Vector3(0, 0, 1);
    if (window.GLTFLoader && A.real !== false) { try { new window.GLTFLoader().load((A.base || '/r3d/') + 'hero.glb', function (gl) { REAL = gl; }, undefined, function () {}); } catch (e) {} }
    function bone(root, n) { return root.getObjectByName('mixamorig' + n) || root.getObjectByName('mixamorig:' + n); }
    function hatFor(o) {
      var g = new T.Group(), a = o.a, h = o.hat;
      if (h === 'wiz') { add(g, CYL, a, 6.6, .5, 6.6, 0, 2.2, 0); add(g, CONE, a, 4.3, 12, 4.3, 0, 8.4, 0); }
      else if (h === 'horn') { [-1, 1].forEach(function (q) { var hn = add(g, CONE, '#f1e6c8', 1.1, 5.5, 1.1, q * 3.7, 3.2, 0); hn.rotation.z = -q * .6; }); }
      else if (h === 'crown') { add(g, CYL, '#f2c230', 3.1, 2.2, 3.1, 0, 3.9, 0, '#503a00'); [-1, 0, 1].forEach(function (q) { add(g, CONE, '#f2c230', .9, 2.4, .9, q * 2, 5.8, 0, '#503a00'); }); }
      else if (h === 'hood') add(g, HEMI, a, 4.4, 4.6, 4.5, 0, .2, -.2);
      else if (h === 'band') add(g, CYL, a, 3.6, .9, 3.6, 0, 1.6, 0);
      return g;
    }
    function weaponFor(o) {
      var w = new T.Group();
      if (o.weapon === 'staff') { add(w, CYL, '#6b4a2b', .5, 34, .5, 0, 5, 0); add(w, SPH, o.a, 2.4, 2.4, 2.4, 0, 22.5, 0, o.a); }
      else { add(w, BOX, '#6b4a2b', 1, 3.6, 1, 0, 0, 0); add(w, BOX, '#8a8f99', 5, .9, 1.6, 0, 2, 0); add(w, BOX, '#e8eef5', 1.2, 17, 2.6, 0, 11, 0, '#222a33'); }
      return w;
    }
    function buildReal(u) {
      var hv = (HEROES[u.key] || {}).v || {}, T0 = TEAMC[u.team], sk = u.skn ? A.SKINS[u.skn - 1] : null, b = (sk && sk.b) || hv.b || T0.m, a = (sk && sk.a) || hv.a || T0.d;
      var g = new T.Group(), ring = shadowRing(g, 17, T0.l), root = window.SkeletonUtils.clone(REAL.scene); root.scale.setScalar(34); g.add(root);
      root.traverse(function (m) {
        if (!m.isMesh) return; m.material = m.material.clone(); m.frustumCulled = false;
        if (/visor/i.test(m.name) || /visor/i.test(m.material.name)) { m.material.color.set('#101820'); m.material.emissive = new T.Color(a); m.material.emissiveIntensity = .9; }
        else {
          m.material.color.set(b).lerp(new T.Color('#ffffff'), .25); m.material.metalness = .2; m.material.roughness = .5;
          m.material.onBeforeCompile = function (sh) { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 sdc = texture2D( map, UVV ); float lt = dot( sdc.rgb, vec3( .299, .587, .114 ) ); diffuseColor.rgb *= ( lt * 3.3 + .15 );\n#endif'.replace('UVV', UVNAME)); };
        }
      });
      var mx = new T.AnimationMixer(root), cl = function (n) { return T.AnimationClip.findByName(REAL.animations, n); }, idle = mx.clipAction(cl('Idle')), run = mx.clipAction(cl('Run'));
      idle.play(); run.play(); idle.setEffectiveWeight(1); run.setEffectiveWeight(0);
      var head = bone(root, 'Head'), hand = bone(root, 'RightHand'), spine = bone(root, 'Spine2'), arm = bone(root, 'RightArm');
      var hatG = hatFor({ hat: hv.hat, a: a }), cape = null, wp = weaponFor({ weapon: (hv.hat === 'wiz' || u.rng > 120) ? 'staff' : 'sword', a: a });
      var hh = new T.Group(); hh.add(hatG); hatG.position.set(0, 3.6, .4); g.add(hh);
      var wh = new T.Group(); wh.add(wp); g.add(wh); var staff = (hv.hat === 'wiz' || u.rng > 120); if (!staff) wp.rotation.x = WROT;
      var ch = null;
      return { g: g, root: root, mx: mx, idle: idle, run: run, w: 0, head: head, hand: hand, spine: spine, arm: arm, hh: hh, wh: wh, wp: wp, staff: staff, ch: ch, cape: cape, ring: ring, sc: 1, kind: "real", top: 76, body: root };
    }
    var WROT = Math.PI / 2;
    function follow(g, obj, bn, upright) {
      if (!bn || !obj) return; bn.getWorldPosition(tv); g.worldToLocal(tv); obj.position.copy(tv); if (upright) { obj.quaternion.identity(); return; }
      bn.getWorldQuaternion(tq); g.getWorldQuaternion(tq2).invert(); obj.quaternion.copy(tq2.multiply(tq));
    }
    function buildHero(u) {
      if (REAL && window.SkeletonUtils) { try { return buildReal(u); } catch (e) { REAL = null; } }
      var hv = (HEROES[u.key] || {}).v || {}, T0 = TEAMC[u.team], sk = u.skn ? A.SKINS[u.skn - 1] : null;
      return human({ team: u.team, b: (sk && sk.b) || hv.b || T0.m, a: (sk && sk.a) || hv.a || T0.d, sk: hv.sk || '#f2c8a2', hair: hv.hair, hat: hv.hat, cape: hv.cape, W: hv.w || 1, ring: T0.l, weapon: (hv.hat === 'wiz' || u.rng > 120) ? 'staff' : 'sword', scale: 1.3, top: hv.hat === 'wiz' ? 80 : 70 });
    }
    function buildMinion(u) {
      var T0 = TEAMC[u.team];
      if (u.lord) { var r = human({ team: u.team, b: T0.m, a: T0.l, sk: '#f2c8a2', hat: 'horn', helm: T0.d, W: 1.3, scale: 1.9, weapon: 'sword', cape: 1, top: 40 }); r.top = 96; return r; }
      if (u.siege) {
        var g = new T.Group(); shadowRing(g, 11); add(g, BOX, '#6b5236', 12, 5, 18, 0, 6, 0); [-1, 1].forEach(function (s) { var w = add(g, CYL, '#3d3744', 4.5, 1.6, 4.5, s * 7, 4.5, 0); w.rotation.z = Math.PI / 2; });
        var cn = add(g, CYL, T0.m, 3.4, 16, 3.4, 0, 11, 3); cn.rotation.x = 1.2; add(g, SPH, T0.d, 4.5, 4.5, 4.5, 0, 9.5, -3);
        return { g: g, kind: 'prop', sc: 1, top: 30, body: g };
      }
      var r2 = human({ team: u.team, b: T0.m, a: T0.d, sk: '#f2c8a2', hat: 'helm', helm: T0.d, scale: .82, weapon: 'spear', top: 40 }); r2.top = 40; return r2;
    }
    function buildTower(u) {
      var T0 = TEAMC[u.team], g = new T.Group(); shadowRing(g, 20);
      add(g, CYL, '#7d8794', 18, 9, 18, 0, 4.5, 0); add(g, CYL, '#a9b3bf', 10.5, 40, 10.5, 0, 29, 0); add(g, CYL, T0.m, 12.5, 5, 12.5, 0, 50, 0); add(g, CYL, '#7d8794', 14.5, 3, 14.5, 0, 54, 0);
      for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; add(g, BOX, '#8c97a5', 3.4, 4, 3.4, Math.cos(a) * 12, 57.5, Math.sin(a) * 12); }
      var cr = add(g, OCT, T0.l, 6, 9, 6, 0, 66, 0, T0.m);
      return { g: g, kind: 'tower', crystal: cr, sc: 1, top: 78, body: g };
    }
    function buildBase(u) {
      var T0 = TEAMC[u.team], g = new T.Group(); shadowRing(g, 36);
      add(g, CYL, '#a5afbc', 21, 50, 21, 0, 25, 0); add(g, CONE, T0.m, 26, 28, 26, 0, 64, 0); add(g, SPH, T0.l, 4.5, 4.5, 4.5, 0, 81, 0, T0.m);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { add(g, CYL, '#8c97a5', 7, 34, 7, q[0] * 26, 17, q[1] * 26); add(g, CONE, T0.d, 9, 13, 9, q[0] * 26, 40.5, q[1] * 26); });
      add(g, BOX, '#3a3340', 12, 16, 4, 0, 8, 21.5); add(g, BOX, '#8c97a5', 34, 12, 4, 0, 6, 26);
      var dome = add(g, SPH, new T.MeshBasicMaterial({ color: new T.Color(T0.l), transparent: true, opacity: .22, depthWrite: false }), 40, 34, 40, 0, 6, 0);
      return { g: g, kind: 'base', dome: dome, sc: 1, top: 96, body: g };
    }
    function buildNeutral(u) {
      var c = u.c || {}, g = new T.Group(), vr = ((c.x || 0) + (c.y || 0)) % 2;
      if (c.boss === 'lord') { var r = human({ team: 2, b: '#5b3a8a', a: '#e04040', sk: '#8d6fb0', hat: 'horn', helm: '#3a2a55', W: 1.45, scale: 2.5, weapon: 'sword', cape: 1, top: 40 }); r.top = 108; r.g.children[0].visible = true; return r; }
      if (c.boss === 'turtle') {
        shadowRing(g, 30); add(g, HEMI, '#3f7d4a', 30, 24, 30, 0, 12, 0); for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; add(g, SPH, '#2f6a3b', 7, 5, 7, Math.cos(a) * 17, 20, Math.sin(a) * 17); }
        add(g, CYL, '#b9a36b', 31, 8, 31, 0, 6, 0); add(g, SPH, '#7fb069', 8, 8, 9, 0, 14, 29); add(g, SPH, '#111', 1.4, 1.4, 1.4, -3, 17, 35); add(g, SPH, '#111', 1.4, 1.4, 1.4, 3, 17, 35);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) { add(g, CYL, '#7fb069', 6, 10, 6, q[0] * 19, 5, q[1] * 17); });
        return { g: g, kind: 'prop', sc: 1, top: 58, body: g };
      }
      var big = !!c.b, s = big ? 1.7 : 1, col = c.buf === 'red' ? '#d9534f' : c.buf === 'blue' ? '#4a8fe0' : (vr ? '#8a5fc4' : '#5fae4a'), dark = c.buf ? '#7a2b2b' : (vr ? '#5a3a8a' : '#3b7a30');
      var body = pivot(g, 0, 0, 0); shadowRing(g, 10 * s);
      add(body, SPH, col, 9 * s, 8.5 * s, 9 * s, 0, 9 * s, 0); add(body, SPH, '#fff', 2.3 * s, 2.6 * s, 2 * s, -3.2 * s, 12 * s, 7.4 * s); add(body, SPH, '#fff', 2.3 * s, 2.6 * s, 2 * s, 3.2 * s, 12 * s, 7.4 * s);
      add(body, SPH, '#111', 1.1 * s, 1.3 * s, 1, -3.2 * s, 12 * s, 9 * s); add(body, SPH, '#111', 1.1 * s, 1.3 * s, 1, 3.2 * s, 12 * s, 9 * s);
      [-1, 1].forEach(function (q) { var hn = add(body, CONE, dark, 2.4 * s, 7 * s, 2.4 * s, q * 6 * s, 18 * s, 0); hn.rotation.z = -q * .45; add(body, BOX, dark, 3.4 * s, 4 * s, 3.4 * s, q * 4 * s, 1.5 * s, 2 * s); });
      if (c.buf) add(body, OCT, c.buf === 'red' ? '#ff8a80' : '#8ab4ff', 3 * s, 4 * s, 3 * s, 0, 26 * s, 0, col);
      return { g: g, body: body, kind: 'blob', sc: 1, top: big ? 62 : 34 };
    }
    function build(u) {
      if (u.k === 'h') return buildHero(u); if (u.k === 'm') return buildMinion(u); if (u.k === 'tw') return buildTower(u); if (u.k === 'base') return buildBase(u); return buildNeutral(u);
    }

    /* ---------- синхронизация сцены ---------- */
    var DT = 1 / 60, lastT = performance.now(), rigs = new Map(), fid = 0, fx = null, fz = 0, tmp = new T.Vector3();
    function upd(r, u, G) {
      var sx = WH - u.y, sz = u.x, g = r.g, dx = r.px === undefined ? 0 : sx - r.px, dz = r.pz === undefined ? 0 : sz - r.pz, mv = Math.abs(dx) + Math.abs(dz) > .05;
      r.px = sx; r.pz = sz; g.position.set(sx, 0, sz);
      if (r.yaw === undefined) { var ex = u.team === 0 ? 1 : -1; r.yaw = Math.atan2(ex, ex); }
      if (!mv && u.a_t && u.atkt > 0) { dx = u.a_t.sx - sx; dz = u.a_t.sz - sz; mv = false; var t2 = Math.atan2(dx, dz), d2 = t2 - r.yaw; while (d2 > Math.PI) d2 -= 2 * Math.PI; while (d2 < -Math.PI) d2 += 2 * Math.PI; r.yaw += d2 * .5; }
      if (mv) { var ty = Math.atan2(dx, dz), df = ty - r.yaw; while (df > Math.PI) df -= 2 * Math.PI; while (df < -Math.PI) df += 2 * Math.PI; r.yaw += df * .35; }
      if (r.kind === 'human' || r.kind === 'blob' || r.kind === 'real') g.rotation.y = r.yaw;
      r.ph = (r.ph || 0) + (mv ? .3 : .05); var ph = r.ph, at = u.atkt || 0; if (u.atkt > 0) u.atkt--;
      if (r.kind === 'human') {
        var sw = mv ? Math.sin(ph) : 0; r.legL.rotation.x = sw * .75; r.legR.rotation.x = -sw * .75; r.body.position.y = mv ? Math.abs(Math.sin(ph)) * 1.6 : Math.sin(ph * .4) * .5;
        r.armL.rotation.x = sw * .6; r.armR.rotation.x = at > 0 ? -Math.sin((1 - at / 10) * Math.PI) * 2.2 : -sw * .6;
      } else if (r.kind === 'real') {
        r.w += ((mv ? 1 : 0) - r.w) * .18; r.idle.setEffectiveWeight(1 - r.w); r.run.setEffectiveWeight(r.w); r.run.timeScale = 1.15; r.mx.update(DT);
        var pa = at > 0 ? Math.sin((1 - at / 10) * Math.PI) : 0; r.root.position.z = pa * 4;
        if (r.arm && pa > 0) { r.arm.quaternion.multiply(tq.setFromAxisAngle(AX, -pa * 1.9)); }
        r.g.updateMatrixWorld(true);
        follow(r.g, r.hh, r.head); follow(r.g, r.wh, r.hand, r.staff); if (r.ch) { follow(r.g, r.ch, r.spine); r.cape.rotation.x = mv ? .35 + Math.sin(ph * .8) * .12 : .06; }
      } else if (r.kind === 'blob') {
        r.body.position.y = mv ? Math.abs(Math.sin(ph)) * 2.5 : Math.sin(ph * .5) * .8; r.body.scale.set(1, at > 0 ? 1 - Math.sin((1 - at / 10) * Math.PI) * .18 : 1, 1);
      } else if (r.kind === 'tower') {
        var fl = u.cdt > u.cd - 6; r.crystal.rotation.y = G.t * .04; r.crystal.position.y = 66 + Math.sin(G.t * .06) * 1.8; r.crystal.scale.set(fl ? 10 : 6, fl ? 14 : 9, fl ? 10 : 6);
      } else if (r.kind === 'base') r.dome.visible = !G.open[u.team];
      var pulse = 1; if (u.hit > 0) { u.hit--; pulse = 1.07; } g.scale.setScalar(r.sc * pulse);
      if (r.ring) { r.ring.material = RM(u === G.P ? '#ffffff' : TEAMC[u.team < 2 ? u.team : 0].l); }
    }
    function render(G, VW, VH, DPR, ZOOM) {
      var P = G.P;
      if (renderer.getPixelRatio() !== DPR) renderer.setPixelRatio(DPR);
      var sz = renderer.getSize(new T.Vector2()); if (Math.round(sz.x) !== Math.round(VW) || Math.round(sz.y) !== Math.round(VH)) { renderer.setSize(VW, VH, false); camera.aspect = VW / VH; camera.updateProjectionMatrix(); }
      var px = WH - P.y, pz = P.x; if (fx === null || Math.hypot(px - fx, pz - fz) > 260) { fx = px; fz = pz; } else { fx += (px - fx) * .2; fz += (pz - fz) * .2; }
      var D = (VH / ZOOM) * .78 / (2 * TAN), th = 56 * Math.PI / 180;
      camera.position.set(fx, D * Math.sin(th), fz + D * Math.cos(th) + 18); camera.lookAt(fx, 0, fz + 6); camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      fid++; var nt = performance.now(); DT = Math.min(.05, Math.max(.001, (nt - lastT) / 1000)); lastT = nt;
      G.u.forEach(function (u) {
        if (u.dead || u.gone || (u.hid && u.team !== P.team)) return;
        var r = rigs.get(u); if (r && u.k === 'h' && r.kind === 'human' && REAL && window.SkeletonUtils) { scene.remove(r.g); rigs.delete(u); r = null; }
        if (!r) { r = build(u); rigs.set(u, r); scene.add(r.g); }
        if (r.dying !== undefined) { r.dying = undefined; r.g.rotation.x = 0; }
        if (u.atkt > 0 && u.k !== 'n') { var bd = 1e9; u.a_t = null; G.u.forEach(function (e) { if (e.team === u.team || e.dead || e.gone) return; var q = (e.x - u.x) * (e.x - u.x) + (e.y - u.y) * (e.y - u.y); if (q < bd) { bd = q; u.a_t = { sx: WH - e.y, sz: e.x }; } }); }
        r.f = fid; upd(r, u, G);
      });
      rigs.forEach(function (r, u) {
        if (r.f === fid) return;
        if ((r.kind === 'human' || r.kind === 'blob' || r.kind === 'real') && (r.dying === undefined || r.dying > 0)) { r.dying = r.dying === undefined ? 16 : r.dying - 1; var q = r.dying / 16; r.g.scale.setScalar(r.sc * (.25 + .75 * q)); r.g.rotation.x = (1 - q) * -1.3; r.g.position.y = -(1 - q) * 6; return; }
        scene.remove(r.g); rigs.delete(u);
      });
      renderer.render(scene, camera);
      VWc = VW; VHc = VH;
    }
    var VWc = 1, VHc = 1;
    function proj(x, h, z) {
      tmp.set(x, h, z).applyMatrix4(camera.matrixWorldInverse); var d = -tmp.z; tmp.applyMatrix4(camera.projectionMatrix);
      return { x: (tmp.x * .5 + .5) * VWc, y: (-tmp.y * .5 + .5) * VHc, s: (VHc * .5) / (TAN * Math.max(d, 1)), d: d };
    }
    return { render: render, proj: proj, top: function (u) { var r = rigs.get(u); return r ? r.top : 40; }, dispose: function () { try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) {} } };
  };
})();
