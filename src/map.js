// The map: pan, zoom, drag places, drop new ones, and draw what moves between them. It knows nothing about the model;
// the page gives it nodes, lanes and trucks and listens to its events.
const NetworkMap = (() => {
  const RAD = Math.PI / 180;
  const mercator = lat => Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * RAD) / 2)) / RAD;
  const inverse = y => ((Math.atan(Math.exp(y * RAD)) - Math.PI / 4) * 2) / RAD;
  const COLORS = {
    in: '#d28e05',
    out: '#338ced',
    direct: '#1fa37a',
    ink: '#ecebe8',
    sea: '#0b0d10',
    land: '#171a1f',
    border: '#2d323a',
    state: '#21252b',
    muted: '#8e8d89',
    bad: '#f18a59',
    scale: ['#1c4a7a', '#2a6db3', '#4f97df', '#8dbff2', '#d4e8fd'], // low to high
    turn: ['#2fae6e', '#a3dcbf', '#8e8d89', '#f7c3a1', '#e8713a'], // better, the same, worse
  };
  const DASH = { in: '#f0bd55', out: '#a9d0fa', direct: '#7fdcbc' };
  const short = id => id.replace(/^(DC|Plant|Port of) /, '');
  const FONT = '"IBM Plex Sans", system-ui, sans-serif';

  // which country a point is in, from the basemap outlines
  function countryAt(basemap, lat, lon) {
    for (const c of basemap.countries) {
      let inside = false;
      for (const r of c.rings)
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const crosses = r[i + 1] > lat !== r[j + 1] > lat;
          if (crosses && lon < ((r[j] - r[i]) * (lat - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
        }
      if (inside) return c.code;
    }
    return '';
  }
  function project(ring) {
    const out = new Float32Array(ring.length);
    for (let i = 0; i < ring.length; i += 2) {
      out[i] = ring[i];
      out[i + 1] = mercator(ring[i + 1]);
    }
    return out;
  }
  const shapes = new WeakMap(); // projected outlines, shared by every map on the page
  function outlines(basemap) {
    if (!shapes.has(basemap))
      shapes.set(basemap, {
        land: basemap.countries.flatMap(c => c.rings.map(project)),
        states: basemap.stateLines.map(project),
      });
    return shapes.get(basemap);
  }

  /* ---------------- drawing pieces shared by the big map and the small previews ---------------- */
  function drawLand(g, basemap, W, H, view) {
    const { land, states } = outlines(basemap);
    const trace = r => {
      g.moveTo(W / 2 + (r[0] - view.lon) * view.scale, H / 2 - (r[1] - view.y) * view.scale);
      for (let i = 2; i < r.length; i += 2)
        g.lineTo(W / 2 + (r[i] - view.lon) * view.scale, H / 2 - (r[i + 1] - view.y) * view.scale);
    };
    g.fillStyle = COLORS.sea;
    g.fillRect(0, 0, W, H);
    g.beginPath();
    for (const r of land) {
      trace(r);
      g.closePath();
    }
    g.fillStyle = COLORS.land;
    g.fill('evenodd');
    g.strokeStyle = COLORS.border;
    g.lineWidth = 1;
    g.stroke();
    if (view.scale < 7) return;
    g.beginPath();
    for (const r of states) trace(r);
    g.strokeStyle = COLORS.state;
    g.lineWidth = 0.8;
    g.stroke();
  }
  // show all nodes, clear of what lies over the edges of the map: [sides, top, bottom]
  function viewOf(nodes, W, H, [side, top, bottom] = [45, 66, 44]) {
    const list = nodes.length
      ? nodes
      : [
          { lat: 25, lon: -124 },
          { lat: 52, lon: -65 },
        ];
    const xs = list.map(n => n.lon);
    const ys = list.map(n => mercator(n.lat));
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const fits = Math.min((W - 2 * side) / Math.max(2, x1 - x0), (H - top - bottom) / Math.max(2, y1 - y0));
    const scale = Math.max(0.5, Math.min(120, fits));
    return { lon: (x0 + x1) / 2, y: (y0 + y1) / 2 + (top - bottom) / 2 / scale, scale };
  }
  // The nodes worth a picture: a few customers far away, with next to no volume, would make everything else tiny.
  // units: how much a customer takes -> all nodes, or those left when up to 3% of the volume is out of the picture
  function core(nodes, W, H, room, units) {
    const total = nodes.reduce((t, n) => t + units(n), 0);
    const scale = list => viewOf(list, W, H, room).scale;
    let left = total * 0.03;
    let list = nodes;
    while (left > 0) {
      // the customers at each edge of the picture, together with their neighbors there
      const sides = [n => n.lon, n => -n.lon, n => mercator(n.lat), n => -mercator(n.lat)].map(at => {
        const edge = Math.min(...list.map(at));
        return new Set(list.filter(n => at(n) < edge + 4));
      });
      const choices = sides
        .map(out => ({ out, units: [...out].reduce((t, n) => t + units(n), 0) }))
        .filter(s => s.units <= left && s.out.size < list.length && [...s.out].every(n => n.type === 'C'))
        .map(s => ({ ...s, rest: list.filter(n => !s.out.has(n)) }));
      if (!choices.length) break;
      const best = choices.reduce((a, b) => (scale(b.rest) > scale(a.rest) ? b : a));
      if (scale(best.rest) < scale(list) * 1.1) break;
      list = best.rest;
      left -= best.units;
    }
    return scale(list) > scale(nodes) * 1.4 ? list : nodes;
  }
  // what every customer of a network takes in a year
  const unitsOf = net => {
    const by = {};
    for (const d of net.demand) by[d.customer] = (by[d.customer] || 0) + (+d.qty || 0);
    return n => (n.type === 'C' && by[n.id]) || 0;
  };
  // lanes bow a little, so the two directions and near-parallel lanes stay apart
  function bow(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const side = dx >= 0 ? -1 : 1;
    return [(ax + bx) / 2 - side * dy * 0.12, (ay + by) / 2 + side * dx * 0.12];
  }
  const along = (t, a, c, b) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;

  function siteShape(g, x, y, r) {
    // a gabled building
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r, y - r * 0.28);
    g.lineTo(x + r, y + r * 0.8);
    g.lineTo(x - r, y + r * 0.8);
    g.lineTo(x - r, y - r * 0.28);
    g.closePath();
  }
  function sourceShape(g, x, y, r) {
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r, y + r * 0.8);
    g.lineTo(x - r, y + r * 0.8);
    g.closePath();
  }

  // a still picture of a network, for the start screen
  function preview(canvas, basemap, net) {
    const ratio = Math.min(2, devicePixelRatio || 1);
    const W = canvas.clientWidth || 280;
    const H = canvas.clientHeight || 120;
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const room = [18, 13, 13];
    const view = viewOf(core(net.nodes, W, H, room, unitsOf(net)), W, H, room);
    drawLand(g, basemap, W, H, view);
    const at = n => [W / 2 + (n.lon - view.lon) * view.scale, H / 2 - (mercator(n.lat) - view.y) * view.scale];
    const running = net.nodes.filter(n => net.facilities.some(f => f.id === n.id && +f.existing));
    g.lineWidth = 1;
    g.strokeStyle = COLORS.out;
    g.globalAlpha = 0.45;
    for (const c of net.nodes.filter(n => n.type === 'C')) {
      if (!running.length) break;
      const wide = s => Math.abs(s.lon - c.lon);
      const near = s => Math.min(wide(s), 360 - wide(s)) ** 2 + (s.lat - c.lat) ** 2;
      const s = running.reduce((a, b) => (near(b) < near(a) ? b : a));
      if (wide(s) > 180) continue; // over the edge of the picture
      const [[ax, ay], [bx, by]] = [at(s), at(c)];
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(...bow(ax, ay, bx, by), bx, by);
      g.stroke();
    }
    g.globalAlpha = 1;
    for (const n of net.nodes) {
      const [x, y] = at(n);
      if (n.type === 'C') {
        g.beginPath();
        g.arc(x, y, 1.6, 0, 7);
        g.fillStyle = COLORS.ink;
        g.fill();
      } else if (n.type === 'S') {
        sourceShape(g, x, y, 4);
        g.fillStyle = COLORS.in;
        g.fill();
      }
    }
    for (const n of running) {
      siteShape(g, ...at(n), 5.5);
      g.fillStyle = COLORS.out;
      g.fill();
      g.strokeStyle = '#dcebfd';
      g.stroke();
    }
  }

  function create(canvas, basemap, on) {
    const g = canvas.getContext('2d');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const M = {
      nodes: [],
      at: {},
      plan: null,
      lanes: new Map(),
      on: {}, // site -> 0..1, on its way to closed or running
      pace: 130, // ms, how fast that and the lanes change
      slow: false,
      blocked: [],
      rounds: [], // trucks that visit several customers: { site, stops, on }
      ghosts: [], // suggested sites that are not part of the network yet
      pulse: [], // sites that call for attention
      paint: null, // { of: node id -> 0..4, colors } colors customers by a value; without colors, light is high
      live: null, // { trucks, time, sites } while the live run is on
      selected: null,
      hover: null,
      tool: 'move',
      motion: !calm.matches,
      view: { lon: -96, y: mercator(39), scale: 12 },
      beyond: 0, // customers left out of the picture
    };
    let W = 0;
    let H = 0;
    let frame = 0;
    let last = 0;
    let phase = 0;
    let visible = true;
    const X = lon => W / 2 + (lon - M.view.lon) * M.view.scale;
    const Y = lat => H / 2 - (mercator(lat) - M.view.y) * M.view.scale;
    const place = (px, py) => ({
      lon: M.view.lon + (px - W / 2) / M.view.scale,
      lat: inverse(M.view.y - (py - H / 2) / M.view.scale),
    });
    // a lane across the Pacific leaves the picture on one side and comes back in on the other, so it has two paths
    const paths = l => {
      const a = M.at[l.from];
      const b = M.at[l.to];
      if (!a || !b) return [];
      const turn = b.lon - a.lon > 180 ? -360 : b.lon - a.lon < -180 ? 360 : 0;
      const between = (from, to) => {
        const [ax, ay, bx, by] = [X(from), Y(a.lat), X(to), Y(b.lat)];
        return [ax, ay, ...bow(ax, ay, bx, by), bx, by];
      };
      return turn ? [between(a.lon, b.lon + turn), between(a.lon - turn, b.lon)] : [between(a.lon, b.lon)];
    };

    // everything: also the few customers far from all others
    function fit(everything = false) {
      const nodes = [...M.nodes, ...M.ghosts];
      const most = everything ? nodes : core(nodes, W, H, undefined, n => n.size || 0);
      M.view = viewOf(most, W, H);
      M.fitted = everything ? 'all' : 'most'; // until the user moves the map, it keeps showing this
      beyond(nodes.length - most.length);
      draw();
    }
    // glide to some of the nodes, or back to all of them
    let gliding = 0;
    function move(nodes, ms = 900) {
      cancelAnimationFrame(gliding);
      const start = { ...M.view };
      if (nodes && nodes.length) {
        M.fitted = '';
        beyond(0);
      } else fit();
      const goal = nodes && nodes.length ? viewOf(nodes, W, H, [Math.min(120, W * 0.1), 60, 50]) : M.view;
      goal.scale = Math.min(goal.scale, 30);
      if (!ms) {
        M.view = goal;
        return draw();
      }
      const began = performance.now();
      const tick = now => {
        const t = Math.min(1, Math.max(0, (now - began) / ms));
        const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        const mix = (a, b) => a + (b - a) * e;
        M.view = { lon: mix(start.lon, goal.lon), y: mix(start.y, goal.y), scale: start.scale * (goal.scale / start.scale) ** e }; // prettier-ignore
        draw();
        if (t < 1) gliding = requestAnimationFrame(tick);
      };
      tick(began);
    }
    function beyond(count) {
      if (count === M.beyond) return;
      M.beyond = count;
      if (on.beyond) on.beyond(count);
    }
    function zoom(factor, px = W / 2, py = H / 2) {
      const before = place(px, py);
      M.fitted = '';
      beyond(0);
      M.view.scale = Math.max(1, Math.min(300, M.view.scale * factor));
      const after = place(px, py);
      M.view.lon += before.lon - after.lon;
      M.view.y += mercator(before.lat) - mercator(after.lat);
      draw();
    }

    /* ---------------- drawing ---------------- */
    // the land only changes when the view does, so it is kept as a picture
    const ground = document.createElement('canvas');
    let groundKey = '';
    function drawGround(ratio) {
      const key = [W, H, ratio, M.view.lon, M.view.y, M.view.scale].join();
      if (key !== groundKey) {
        groundKey = key;
        ground.width = canvas.width;
        ground.height = canvas.height;
        const back = ground.getContext('2d');
        back.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawLand(back, basemap, W, H, M.view);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(ground, 0, 0);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const isOpen = id => !!(M.plan && M.plan.sites && M.plan.sites[id] && M.plan.sites[id].open);
    function paint(now) {
      frame = 0;
      const dt = Math.min(60, now - last);
      last = now;
      if (M.motion) phase = (phase + dt * 0.018) % 1e6;
      const step = calm.matches ? 1 : Math.min(1, dt / M.pace);
      let easing = false;
      for (const n of M.nodes) {
        if (n.type !== 'W') continue;
        const goal = isOpen(n.id) ? 1 : 0;
        const now = M.on[n.id] ?? goal;
        M.on[n.id] = Math.abs(goal - now) < 0.01 ? goal : now + (goal - now) * step;
        if (M.on[n.id] !== goal) easing = true;
      }
      for (const [k, l] of M.lanes) {
        l.now += (l.goal - l.now) * step;
        if (Math.abs(l.goal - l.now) < 0.02) l.now = l.goal;
        else easing = true;
        if (!l.goal && l.now < 0.05) M.lanes.delete(k);
      }
      drawGround(Math.min(2, devicePixelRatio || 1));
      const used = new Set([...M.lanes.values()].filter(l => l.goal).flatMap(l => [l.from, l.to]));
      const focus =
        (M.hover && M.hover.id) || (M.selected && M.at[M.selected] && used.has(M.selected) ? M.selected : null);
      drawLanes(focus);
      if (M.rounds.length) drawRounds();
      drawBlocked();
      if (M.live) drawTrucks(focus);
      const order = { C: 0, S: 1, W: 2 };
      for (const n of M.ghosts) drawGhost(n);
      for (const n of [...M.nodes].sort((a, b) => order[a.type] - order[b.type])) drawNode(n, focus);
      drawLabels();
      if (M.rounds.length) drawStops();
      if (visible && !document.hidden && (easing || (M.motion && M.lanes.size && !M.live))) schedule();
    }
    function drawLanes(focus) {
      g.lineCap = 'round';
      const toured = new Set(M.rounds.flatMap(r => r.stops.map(id => r.site + '|' + id)));
      const inFirst = (a, b) => (a.kind === 'in' ? 1 : 0) - (b.kind === 'in' ? 1 : 0);
      for (const l of [...M.lanes.values()].sort(inFirst)) {
        const ways = toured.has(l.key) ? [] : paths(l);
        if (!ways.length) continue;
        const picked = M.selected === l.key || (M.hover && M.hover.key === l.key);
        const dim = (focus && l.from !== focus && l.to !== focus) || M.rounds.length;
        const line = () => {
          g.beginPath();
          for (const p of ways) {
            g.moveTo(p[0], p[1]);
            g.quadraticCurveTo(p[2], p[3], p[4], p[5]);
          }
          g.stroke();
        };
        const shown = Math.min(1, l.now);
        g.strokeStyle = COLORS[l.kind];
        g.lineWidth = Math.max(0.6, l.now) + (picked ? 2 : 0);
        g.globalAlpha = (dim ? 0.1 : picked ? 1 : M.live ? 0.22 : 0.5) * shown;
        line();
        if (!M.motion || dim || M.live) continue;
        g.globalAlpha = 0.95 * shown;
        g.lineWidth = Math.max(1.6, l.now * 0.7);
        g.strokeStyle = DASH[l.kind];
        g.setLineDash([3, 26]);
        g.lineDashOffset = -phase * (l.kind === 'in' ? 0.7 : 1);
        line();
        g.setLineDash([]);
      }
      g.globalAlpha = 1;
    }
    // a round is drawn stop by stop; the picked one shows the order of its stops
    function drawRounds() {
      const any = M.rounds.some(r => r.on);
      for (const r of [...M.rounds].sort((a, b) => !!a.on - !!b.on)) {
        const stops = [r.site, ...r.stops].map(id => M.at[id]);
        if (stops.some(n => !n)) continue;
        const line = () => {
          g.beginPath();
          stops.forEach((n, i) => g[i ? 'lineTo' : 'moveTo'](X(n.lon), Y(n.lat)));
          g.stroke();
        };
        g.lineJoin = 'round';
        g.strokeStyle = r.on ? DASH.out : COLORS.out;
        g.lineWidth = r.on ? 3.5 : 2.2;
        g.globalAlpha = any && !r.on ? 0.3 : 0.9;
        line();
        if (M.motion && (!any || r.on)) {
          g.strokeStyle = r.on ? COLORS.sea : DASH.out;
          g.lineWidth = 2;
          g.setLineDash([3, 26]);
          g.lineDashOffset = -phase;
          line();
          g.setLineDash([]);
        }
        g.globalAlpha = 1;
      }
    }
    function drawStops() {
      g.font = `600 11px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const r of M.rounds.filter(r => r.on))
        r.stops.forEach((id, i) => {
          const n = M.at[id];
          if (!n) return;
          g.beginPath();
          g.arc(X(n.lon), Y(n.lat), 9, 0, 7);
          g.fillStyle = DASH.out;
          g.fill();
          g.fillStyle = COLORS.sea;
          g.fillText(i + 1, X(n.lon), Y(n.lat) + 0.5);
        });
      g.textAlign = 'left';
    }
    function drawBlocked() {
      g.strokeStyle = COLORS.bad;
      g.lineWidth = 1.2;
      g.setLineDash([4, 5]);
      for (const id of M.blocked) {
        const [from, to] = id.split('|');
        g.beginPath();
        for (const p of paths({ from, to })) {
          g.moveTo(p[0], p[1]);
          g.quadraticCurveTo(p[2], p[3], p[4], p[5]);
        }
        g.stroke();
      }
      g.setLineDash([]);
    }
    function drawTrucks(focus) {
      const { trucks, time } = M.live;
      const big = Math.max(0.85, Math.min(1.5, Math.sqrt(160 / (trucks.length + 1)))); // a busy map gets smaller ones
      for (const [t, p] of trucks.flatMap(t => paths(t).map(p => [t, p]))) {
        const s = Math.max(0, Math.min(1, (time - t.left) / Math.max(0.5, t.due - t.left)));
        const x = along(s, p[0], p[2], p[4]);
        const y = along(s, p[1], p[3], p[5]);
        const e = Math.min(1, s + 0.01);
        const angle = Math.atan2(along(e, p[1], p[3], p[5]) - y, along(e, p[0], p[2], p[4]) - x);
        const size = big * (2.6 + Math.min(2.4, Math.sqrt(t.qty) * 0.22));
        g.globalAlpha = focus && t.from !== focus && t.to !== focus ? 0.15 : 1;
        g.save();
        g.translate(x, y);
        if (s < 1) g.rotate(angle);
        g.fillStyle = DASH[t.kind];
        g.fillRect(-size * 1.3, -size * 0.55, size * 2, size * 1.1); // the trailer
        g.fillStyle = COLORS.ink;
        g.fillRect(size * 0.95, -size * 0.48, size * 0.7, size * 0.96); // and the cab
        g.restore();
      }
      g.globalAlpha = 1;
    }
    const radius = n => (n.type === 'W' ? 9 : n.type === 'S' ? 8 : 3 + 6 * Math.sqrt(Math.min(1, n.size || 0)));
    function ring(x, y, r, share, color) {
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.strokeStyle = 'rgba(255,255,255,.14)';
      g.stroke();
      g.beginPath();
      g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, Math.min(1, share)));
      g.strokeStyle = color;
      g.stroke();
    }
    function cross(x, y, r) {
      g.beginPath();
      g.moveTo(x - r, y - r);
      g.lineTo(x + r, y + r);
      g.moveTo(x + r, y - r);
      g.lineTo(x - r, y + r);
      g.strokeStyle = COLORS.bad;
      g.lineWidth = 2.4;
      g.stroke();
    }
    function drawGhost(n) {
      const [x, y] = [X(n.lon), Y(n.lat)];
      siteShape(g, x, y, 10);
      g.fillStyle = 'rgba(51,140,237,.18)';
      g.fill();
      g.setLineDash([3, 3]);
      g.strokeStyle = '#a9d0fa';
      g.lineWidth = 1.6;
      g.stroke();
      g.setLineDash([]);
    }
    function drawNode(n, focus) {
      const x = X(n.lon);
      const y = Y(n.lat);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) return;
      const r = radius(n) + (n.id === focus ? 1.5 : 0);
      const site = M.plan && M.plan.sites && M.plan.sites[n.id];
      const customer = M.plan && M.plan.customers && M.plan.customers[n.id];
      const live = M.live && M.live.sites[n.id];
      g.lineWidth = 2;
      if (n.type === 'W') {
        const open = site && site.open;
        const down = (site && site.offline) || (live && live.down);
        const on = M.on[n.id] ?? (open ? 1 : 0);
        if (M.slow && on > 0 && on < 1) {
          // a ring that spreads when a site opens and shrinks when it closes
          g.beginPath();
          g.arc(x, y, r + 6 + 26 * on, 0, 7);
          g.strokeStyle = open ? DASH.out : COLORS.in;
          g.lineWidth = 2.5;
          g.globalAlpha = open ? 1 - on : on;
          g.stroke();
          g.globalAlpha = 1;
        }
        if (M.pulse.includes(n.id)) {
          const t = M.motion ? (last / 1600) % 1 : 0.3;
          g.beginPath();
          g.arc(x, y, r + 7 + 24 * t, 0, 7);
          g.strokeStyle = open ? DASH.out : COLORS.in;
          g.lineWidth = 2;
          g.globalAlpha = 0.9 * (1 - t);
          g.stroke();
          g.globalAlpha = 1;
        }
        if (open && !down) {
          g.globalAlpha = on;
          g.beginPath();
          g.arc(x, y, r + 5.5, 0, 7);
          g.fillStyle = 'rgba(11,13,16,.72)';
          g.fill();
          const share = live ? live.level : site.used;
          const color = live ? (live.behind ? COLORS.bad : COLORS.ink) : site.used > 0.97 ? COLORS.bad : COLORS.ink;
          ring(x, y, r + 5.5, share, color);
          g.globalAlpha = 1;
        }
        siteShape(g, x, y, r - 2.5 + on);
        const rented = open && site.way === 'contract';
        g.fillStyle = COLORS.sea;
        g.fill();
        g.fillStyle = rented ? '#12304f' : COLORS.out;
        g.globalAlpha = on;
        g.fill();
        g.globalAlpha = 1;
        g.lineWidth = 1.6;
        g.strokeStyle = down ? COLORS.bad : rented ? COLORS.out : open ? '#dcebfd' : COLORS.muted;
        g.stroke();
        if (open && site.way === 'automated') bolt(x, y + 0.5, r - 2);
        if (n.locked) lock(x + r + 2, y - r - 2);
        if (down) cross(x, y, r * 0.6);
      } else if (n.type === 'S') {
        sourceShape(g, x, y, r);
        g.fillStyle = COLORS.in;
        g.fill();
        g.strokeStyle = COLORS.sea;
        g.stroke();
        if (n.locked) lock(x + r + 2, y - r - 2);
        if (n.down || (M.live && M.live.broken.has(n.id))) cross(x, y + 1, r * 0.6);
      } else {
        const missing = customer && customer.served < customer.demand * 0.999;
        const step = M.paint && M.paint.of[n.id];
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fillStyle = step == null ? COLORS.ink : (M.paint.colors || COLORS.scale)[step];
        g.fill();
        g.strokeStyle = missing ? COLORS.bad : COLORS.sea;
        g.lineWidth = missing ? 3 : 2;
        g.stroke();
      }
      if (n.id !== M.selected) return;
      g.beginPath();
      g.arc(x, y, r + (n.type === 'W' ? 11 : 8), 0, 7);
      g.strokeStyle = COLORS.ink;
      g.lineWidth = 1.5;
      g.setLineDash([3, 3]);
      g.stroke();
      g.setLineDash([]);
    }
    function bolt(x, y, r) {
      g.beginPath();
      for (const [a, b] of [
        [0.15, -0.8],
        [-0.55, 0.15],
        [-0.08, 0.15],
        [-0.2, 0.85],
        [0.55, -0.12],
        [0.08, -0.12],
      ])
        g.lineTo(x + a * r, y + b * r);
      g.closePath();
      g.fillStyle = '#fff';
      g.fill();
    }
    // a small padlock: this one was decided by the user
    function lock(x, y) {
      g.beginPath();
      g.arc(x, y - 2, 2.4, Math.PI, 0);
      g.strokeStyle = COLORS.ink;
      g.lineWidth = 1.4;
      g.stroke();
      g.fillStyle = COLORS.ink;
      g.fillRect(x - 3.4, y - 2, 6.8, 5);
    }
    function drawLabels() {
      const isOpen = n => M.plan && M.plan.sites && M.plan.sites[n.id] && M.plan.sites[n.id].open;
      // open sites and sources first, then customers where there is room
      const boxes = [];
      // names stay off the sites and sources too
      const marks = M.nodes
        .filter(n => n.type !== 'C')
        .map(n => {
          const r = n.type === 'W' && isOpen(n) ? 15 : 7;
          return { id: n.id, box: [X(n.lon) - r, Y(n.lat) - r, 2 * r, 2 * r] };
        });
      const apart = (b, o) => b[0] >= o[0] + o[2] || b[0] + b[2] <= o[0] || b[1] >= o[1] + o[3] || b[1] + b[3] <= o[1];
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      const rank = n => {
        if (n.id === M.selected || (M.hover && M.hover.id === n.id)) return 0;
        return n.ghost ? 0.5 : n.type === 'W' ? (isOpen(n) ? 1 : 3) : n.type === 'S' ? 2 : 4;
      };
      const list = [...M.ghosts.map(n => ({ ...n, ghost: true })), ...M.nodes];
      for (const n of list.sort((a, b) => rank(a) - rank(b) || (b.size || 0) - (a.size || 0))) {
        const x = X(n.lon);
        const y = Y(n.lat);
        if (n.type === 'C' && rank(n) && M.view.scale < 24) continue;
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
        // goods that come in at a site need no name of their own next to it
        if (
          n.type === 'S' &&
          rank(n) &&
          M.nodes.some(o => o.type === 'W' && Math.hypot(X(o.lon) - x, Y(o.lat) - y) < 4)
        )
          continue;
        const strong = n.type === 'W' && isOpen(n);
        g.font = `${strong ? 600 : 500} ${strong ? 12.5 : 11.5}px ${FONT}`;
        const text = n.type === 'C' ? n.id : short(n.id);
        const w = g.measureText(text).width;
        const gap = radius(n) + (n.id === M.selected ? 13 : strong ? 10 : 5);
        const spots = [
          [x + gap, y],
          [x - gap - w, y],
          [x - w / 2, y - gap - 6],
          [x - w / 2, y + gap + 7],
          [x + gap * 0.7, y - gap * 0.7 - 5],
          [x + gap * 0.7, y + gap * 0.7 + 5],
          [x - gap * 0.7 - w, y - gap * 0.7 - 5],
          [x - gap * 0.7 - w, y + gap * 0.7 + 5],
        ].map(([a, b]) => [a - 2, b - 7, w + 4, 14]);
        const free = b => b[0] > 2 && b[0] + b[2] < W - 2 && boxes.every(o => apart(b, o));
        const clear = b => free(b) && marks.every(m => m.id === n.id || apart(b, m.box));
        // a running site or a source always gets its name, the others only where it reads well
        const spot = spots.find(clear) || (rank(n) < 3 && spots.find(free));
        if (!spot) continue;
        boxes.push(spot);
        g.lineWidth = 3.5;
        g.strokeStyle = 'rgba(11,13,16,.88)';
        g.strokeText(text, spot[0] + 2, spot[1] + 7);
        g.fillStyle = n.type === 'C' ? '#b5b4b0' : n.type === 'W' && !strong && !n.ghost ? '#a5a49f' : COLORS.ink;
        g.fillText(text, spot[0] + 2, spot[1] + 7);
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const draw = schedule;

    /* ---------------- data ---------------- */
    function setNodes(nodes, blocked) {
      M.nodes = nodes;
      M.at = Object.fromEntries(nodes.map(n => [n.id, n]));
      M.blocked = blocked || [];
      draw();
    }
    // slow: let the eye follow what opens and what closes
    function setPlan(plan, slow = false) {
      M.plan = plan;
      M.pace = slow ? 420 : 130;
      M.slow = slow;
      const flows = new Map();
      for (const l of (plan && plan.lanes) || []) {
        const key = l.from + '|' + l.to;
        const f = flows.get(key) || { key, from: l.from, to: l.to, kind: l.kind, qty: 0 };
        f.qty += l.qty;
        flows.set(key, f);
      }
      const most = Math.max(1, ...[...flows.values()].map(f => f.qty));
      for (const l of M.lanes.values()) l.goal = 0;
      for (const f of flows.values()) {
        const old = M.lanes.get(f.key);
        M.lanes.set(f.key, { ...f, goal: 1 + 6 * Math.sqrt(f.qty / most), now: old ? old.now : 0 });
      }
      draw();
    }

    /* ---------------- pointer ---------------- */
    const point = e => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    function nodeAt(px, py, reach) {
      let best = null;
      let near = Infinity;
      for (const n of M.nodes) {
        const d = Math.hypot(X(n.lon) - px, Y(n.lat) - py) - radius(n) - (n.type === 'C' ? 0 : 4);
        if (d < reach && d < near) [near, best] = [d, n];
      }
      return best;
    }
    function laneAt(px, py) {
      let best = null;
      let near = 6;
      for (const l of M.lanes.values()) {
        for (const p of l.goal ? paths(l) : [])
          for (let t = 0.04; t < 1; t += 0.04) {
            const d = Math.hypot(along(t, p[0], p[2], p[4]) - px, along(t, p[1], p[3], p[5]) - py);
            if (d < near) [near, best] = [d, l];
          }
      }
      return best;
    }
    const pointers = new Map();
    let drag = null;
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    canvas.addEventListener('pointerdown', e => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = point(e);
      pointers.set(e.pointerId, [x, y]);
      if (pointers.size === 2) {
        pinch = spread()[0];
        if (drag && drag.moved && drag.node) on.drop(drag.node.id);
        drag = null;
        return;
      }
      const node = M.tool === 'move' && !M.live ? nodeAt(x, y, e.pointerType === 'touch' ? 14 : 5) : null;
      drag = { x, y, node, view: { ...M.view }, moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      const [x, y] = point(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [x, y]);
      if (pointers.size === 2 && pinch) {
        const [d, mx, my] = spread();
        zoom(d / pinch, mx, my);
        pinch = d;
        return;
      }
      if (drag) {
        if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
        drag.moved = true;
        on.hover(null);
        canvas.style.cursor = 'grabbing';
        if (drag.node) {
          const p = place(x, y);
          on.drag(drag.node.id, p.lat, p.lon);
        } else {
          M.fitted = '';
          beyond(0);
          M.view.lon = drag.view.lon - (x - drag.x) / M.view.scale;
          M.view.y = drag.view.y + (y - drag.y) / M.view.scale;
          draw();
        }
        return;
      }
      if (e.pointerType === 'touch') return;
      const n = nodeAt(x, y, 5);
      const l = n ? null : laneAt(x, y);
      const was = M.hover;
      M.hover = n || l;
      canvas.style.cursor = M.tool !== 'move' ? 'copy' : n && !M.live ? 'grab' : n || l ? 'pointer' : 'default';
      on.hover(n ? { node: n } : l ? { lane: l } : null, x, y);
      if (was !== M.hover) draw();
    });
    const up = e => {
      const [x, y] = point(e);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!drag) return;
      const d = drag;
      drag = null;
      canvas.style.cursor = 'default';
      if (d.moved) {
        if (d.node) on.drop(d.node.id);
        return;
      }
      if (e.type === 'pointercancel') return;
      if (M.tool !== 'move') {
        const p = place(x, y);
        on.add(M.tool, p.lat, p.lon);
        return;
      }
      const n = d.node || nodeAt(x, y, e.pointerType === 'touch' ? 14 : 5);
      const l = n ? null : laneAt(x, y);
      on.select(n ? n.id : l ? l.key : null);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => {
      if (drag) return;
      M.hover = null;
      on.hover(null);
      draw();
    });
    canvas.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), ...point(e));
      },
      { passive: false },
    );
    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h || (w === W && h === H)) return;
      const first = !W;
      const ratio = Math.min(2, devicePixelRatio || 1);
      [W, H] = [w, h];
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      if (first || M.fitted) fit(M.fitted === 'all');
      if (first) return;
      paint(performance.now()); // at once, so a resize never shows an empty map
    };
    new ResizeObserver(resize).observe(canvas);
    resize();
    new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) draw();
    }).observe(canvas);
    document.addEventListener('visibilitychange', draw);
    if (document.fonts) document.fonts.ready.then(draw);

    return {
      setNodes,
      setPlan,
      fit,
      move,
      zoom,
      draw,
      select(id) {
        M.selected = id;
        draw();
      },
      tool(t) {
        M.tool = t;
        canvas.style.cursor = t === 'move' ? 'default' : 'copy';
      },
      motion(v) {
        if (v != null) M.motion = v;
        draw();
        return M.motion;
      },
      ghosts(list) {
        M.ghosts = (list || []).map(n => ({ ...n, id: n.name, type: 'W' }));
        draw();
      },
      rounds(list) {
        M.rounds = list || [];
        draw();
      },
      paint(p) {
        M.paint = p;
        draw();
      },
      pulse(ids) {
        M.pulse = ids || [];
        draw();
      },
      live(state) {
        M.live = state;
        draw();
      },
      screen(id) {
        const n = M.at[id];
        return n && [X(n.lon), Y(n.lat)];
      },
    };
  }
  return { create, preview, countryAt, COLORS, short, mercator, outlines, viewOf, core, unitsOf, bow };
})();
if (typeof module !== 'undefined') module.exports = NetworkMap;
