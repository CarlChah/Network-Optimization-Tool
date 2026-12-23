// The map: pan, zoom, drag places, drop new ones, and draw the plan's flows. It knows nothing about the model;
// the page gives it nodes and lanes and listens to its events.
const NetworkMap = (() => {
  const mercator = lat =>
    (Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * Math.PI) / 360)) * 180) / Math.PI;
  const inverse = y => ((Math.atan(Math.exp((y * Math.PI) / 180)) - Math.PI / 4) * 360) / Math.PI;
  const COLORS = {
    in: '#d28e05',
    out: '#338ced',
    ink: '#ecebe8',
    land: '#191a1e',
    border: '#2b2d32',
    back: '#0e0f11',
    muted: '#8e8d89',
    bad: '#f18a59',
  };
  const short = id => id.replace(/^(DC|Plant|Port of) /, '');

  // which country a point is in, from the basemap outlines
  function countryAt(basemap, lat, lon) {
    for (const c of basemap.countries) {
      let inside = false;
      for (const r of c.rings)
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
          if (
            r[i + 1] > lat !== r[j + 1] > lat &&
            lon < ((r[j] - r[i]) * (lat - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]
          )
            inside = !inside;
      if (inside) return c.code;
    }
    return '';
  }

  function create(canvas, basemap, on) {
    const g = canvas.getContext('2d'),
      calm = matchMedia('(prefers-reduced-motion: reduce)');
    const M = {
      nodes: [],
      plan: null,
      lanes: new Map(),
      selected: null,
      hover: null,
      tool: 'move',
      motion: !calm.matches,
      view: { lon: -96, y: mercator(39), scale: 12 },
    };
    let W = 0,
      H = 0,
      raf = 0,
      last = 0,
      phase = 0,
      visible = true;
    const paths = basemap.countries.map(c => ({ rings: c.rings.map(r => project(r)) })),
      stateLines = basemap.stateLines.map(project);
    function project(r) {
      const out = new Float32Array(r.length);
      for (let i = 0; i < r.length; i += 2) {
        out[i] = r[i];
        out[i + 1] = mercator(r[i + 1]);
      }
      return out;
    }
    const X = lon => W / 2 + (lon - M.view.lon) * M.view.scale,
      Y = lat => H / 2 - (mercator(lat) - M.view.y) * M.view.scale;
    const place = (px, py) => ({
      lon: M.view.lon + (px - W / 2) / M.view.scale,
      lat: inverse(M.view.y - (py - H / 2) / M.view.scale),
    });

    function fit() {
      const nodes = M.nodes.length
        ? M.nodes
        : [
            { lat: 25, lon: -124 },
            { lat: 52, lon: -65 },
          ];
      const xs = nodes.map(n => n.lon),
        ys = nodes.map(n => mercator(n.lat)),
        x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      M.view = {
        lon: (x0 + x1) / 2,
        y: (y0 + y1) / 2,
        scale: Math.max(1.5, Math.min(120, (W - 90) / Math.max(2, x1 - x0), (H - 70) / Math.max(2, y1 - y0))),
      };
      draw();
    }
    function zoom(factor, px = W / 2, py = H / 2) {
      const before = place(px, py);
      M.view.scale = Math.max(1.5, Math.min(300, M.view.scale * factor));
      const after = place(px, py);
      M.view.lon += before.lon - after.lon;
      M.view.y += mercator(before.lat) - mercator(after.lat);
      draw();
    }

    /* ---------------- drawing ---------------- */
    function trace(r) {
      const { lon, y, scale } = M.view;
      g.moveTo(W / 2 + (r[0] - lon) * scale, H / 2 - (r[1] - y) * scale);
      for (let i = 2; i < r.length; i += 2) g.lineTo(W / 2 + (r[i] - lon) * scale, H / 2 - (r[i + 1] - y) * scale);
    }
    function paint(now) {
      raf = 0;
      const dt = Math.min(60, now - last);
      last = now;
      if (M.motion) phase = (phase + dt * 0.018) % 1e6;
      let easing = false;
      for (const [k, l] of M.lanes) {
        const step = calm.matches ? 1 : Math.min(1, dt / 130);
        l.now += (l.goal - l.now) * step;
        if (Math.abs(l.goal - l.now) < 0.02) l.now = l.goal;
        else easing = true;
        if (!l.goal && l.now < 0.05) M.lanes.delete(k);
      }
      const ratio = Math.min(2, devicePixelRatio || 1);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.fillStyle = COLORS.back;
      g.fillRect(0, 0, W, H);
      g.beginPath();
      for (const c of paths)
        for (const r of c.rings) {
          trace(r);
          g.closePath();
        }
      g.fillStyle = COLORS.land;
      g.fill('evenodd');
      g.strokeStyle = COLORS.border;
      g.lineWidth = 1;
      g.stroke();
      g.beginPath();
      for (const r of stateLines) trace(r);
      g.strokeStyle = '#232529';
      g.lineWidth = 0.8;
      g.stroke();

      const at = Object.fromEntries(M.nodes.map(n => [n.id, n])),
        busy = id => [...M.lanes.values()].some(l => l.goal && (l.from === id || l.to === id)),
        focus = (M.hover && M.hover.id) || (M.selected && at[M.selected] && busy(M.selected) ? M.selected : null);
      g.lineCap = 'round';
      for (const l of [...M.lanes.values()].sort((a, b) => (a.kind === 'in' ? 1 : 0) - (b.kind === 'in' ? 1 : 0))) {
        const a = at[l.from],
          b = at[l.to];
        if (!a || !b) continue;
        const picked = M.selected === l.key || (M.hover && M.hover.key === l.key),
          dim = focus && l.from !== focus && l.to !== focus;
        g.strokeStyle = COLORS[l.kind];
        g.lineWidth = Math.max(0.6, l.now) + (picked ? 2 : 0);
        g.globalAlpha = (dim ? 0.12 : picked ? 1 : 0.5) * Math.min(1, l.now);
        g.beginPath();
        g.moveTo(X(a.lon), Y(a.lat));
        g.lineTo(X(b.lon), Y(b.lat));
        g.stroke();
        if (M.motion && !dim) {
          g.globalAlpha = Math.min(0.95, l.now);
          g.lineWidth = Math.max(1.6, l.now * 0.8);
          g.strokeStyle = l.kind === 'in' ? '#f0bd55' : '#9dc8f7';
          g.setLineDash([3, 26]);
          g.lineDashOffset = -phase * (l.kind === 'in' ? 0.7 : 1);
          g.stroke();
          g.setLineDash([]);
        }
      }
      g.globalAlpha = 1;
      for (const id of M.blocked || []) {
        const [a, b] = id.split('|').map(x => at[x]);
        if (!a || !b) continue;
        g.strokeStyle = COLORS.bad;
        g.lineWidth = 1.2;
        g.setLineDash([4, 5]);
        g.beginPath();
        g.moveTo(X(a.lon), Y(a.lat));
        g.lineTo(X(b.lon), Y(b.lat));
        g.stroke();
        g.setLineDash([]);
      }
      const order = { C: 0, S: 1, W: 2 };
      for (const n of [...M.nodes].sort((a, b) => order[a.type] - order[b.type])) node(n, focus);
      labels();
      if (visible && !document.hidden && (easing || (M.motion && M.lanes.size))) schedule();
    }
    function shape(type, x, y, r) {
      g.beginPath();
      if (type === 'C') g.arc(x, y, r, 0, 7);
      else if (type === 'W') {
        g.moveTo(x, y - r);
        g.lineTo(x + r, y);
        g.lineTo(x, y + r);
        g.lineTo(x - r, y);
        g.closePath();
      } else {
        g.moveTo(x, y - r);
        g.lineTo(x + r, y + r * 0.8);
        g.lineTo(x - r, y + r * 0.8);
        g.closePath();
      }
    }
    function node(n, focus) {
      const x = X(n.lon),
        y = Y(n.lat),
        r = radius(n),
        site = M.plan && M.plan.sites && M.plan.sites[n.id],
        customer = M.plan && M.plan.customers && M.plan.customers[n.id];
      const lit = n.id === focus;
      g.lineWidth = 2;
      if (n.type === 'W') {
        const open = site && site.open;
        shape('W', x, y, r + (lit ? 2 : 0));
        g.fillStyle = open ? COLORS.out : COLORS.back;
        g.fill();
        g.strokeStyle = site && site.offline ? COLORS.bad : open ? '#dcebfd' : COLORS.muted;
        g.stroke();
        if (n.locked) {
          g.beginPath();
          g.arc(x, y, r + 5, 0, 7);
          g.strokeStyle = COLORS.ink;
          g.lineWidth = 1.2;
          g.stroke();
        }
        if (site && site.offline) cross(x, y, r * 0.55);
      } else if (n.type === 'S') {
        shape('S', x, y, r + (lit ? 2 : 0));
        g.fillStyle = COLORS.in;
        g.fill();
        g.strokeStyle = COLORS.back;
        g.stroke();
        if (n.down) cross(x, y + 1, r * 0.55);
      } else {
        shape('C', x, y, r + (lit ? 1.5 : 0));
        const short = customer && customer.served < customer.demand * 0.999;
        g.fillStyle = COLORS.ink;
        g.fill();
        g.strokeStyle = short ? COLORS.bad : COLORS.back;
        g.lineWidth = short ? 3 : 2;
        g.stroke();
      }
      if (n.id === M.selected) {
        g.beginPath();
        g.arc(x, y, r + 8, 0, 7);
        g.strokeStyle = COLORS.ink;
        g.lineWidth = 1.5;
        g.setLineDash([3, 3]);
        g.stroke();
        g.setLineDash([]);
      }
    }
    function cross(x, y, r) {
      g.beginPath();
      g.moveTo(x - r, y - r);
      g.lineTo(x + r, y + r);
      g.moveTo(x + r, y - r);
      g.lineTo(x - r, y + r);
      g.strokeStyle = COLORS.bad;
      g.lineWidth = 2;
      g.stroke();
    }
    const radius = n => (n.type === 'W' ? 8.5 : n.type === 'S' ? 8 : 3 + 6 * Math.sqrt(Math.min(1, n.size || 0)));
    function labels() {
      // open sites and sources first, then customers where there is room
      const boxes = [];
      g.font = '500 11.5px "IBM Plex Sans", system-ui, sans-serif';
      g.textBaseline = 'middle';
      const rank = n =>
        n.id === M.selected || (M.hover && M.hover.id === n.id)
          ? 0
          : n.type === 'W'
            ? M.plan && M.plan.sites && M.plan.sites[n.id] && M.plan.sites[n.id].open
              ? 1
              : 3
            : n.type === 'S'
              ? 2
              : 4;
      for (const n of [...M.nodes].sort((a, b) => rank(a) - rank(b) || (b.size || 0) - (a.size || 0))) {
        if (n.type === 'C' && rank(n) && M.view.scale < 22) continue;
        const text = n.type === 'C' ? n.id : short(n.id),
          w = g.measureText(text).width,
          x = X(n.lon),
          y = Y(n.lat),
          gap = radius(n) + (n.id === M.selected ? 11 : 5);
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
        const spot = [
          [x + gap, y],
          [x - gap - w, y],
          [x - w / 2, y - gap - 6],
          [x - w / 2, y + gap + 7],
        ]
          .map(([a, b]) => [a - 2, b - 7, w + 4, 14])
          .find(
            b =>
              b[0] > 2 &&
              b[0] + b[2] < W - 2 &&
              !boxes.some(o => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]),
          );
        if (!spot) continue;
        boxes.push(spot);
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(14,15,17,.85)';
        g.lineJoin = 'round';
        g.strokeText(text, spot[0] + 2, y === spot[1] + 7 ? y : spot[1] + 7);
        g.fillStyle = n.type === 'C' ? '#b5b4b0' : COLORS.ink;
        g.fillText(text, spot[0] + 2, spot[1] + 7);
      }
    }
    const schedule = () => {
        if (!raf) raf = requestAnimationFrame(paint);
      },
      draw = () => {
        schedule();
      };

    /* ---------------- data ---------------- */
    function setNodes(nodes, blocked) {
      M.nodes = nodes;
      M.blocked = blocked || [];
      draw();
    }
    function setPlan(plan) {
      M.plan = plan;
      const flows = new Map();
      for (const l of (plan && plan.lanes) || []) {
        const k = l.from + '|' + l.to,
          f = flows.get(k) || { key: k, from: l.from, to: l.to, kind: l.kind, qty: 0 };
        f.qty += l.qty;
        flows.set(k, f);
      }
      const most = Math.max(1, ...[...flows.values()].map(f => f.qty)) || 1;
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
      let best = null,
        d0 = Infinity;
      for (const n of M.nodes) {
        const d = Math.hypot(X(n.lon) - px, Y(n.lat) - py) - radius(n) - (n.type === 'C' ? 0 : 3);
        if (d < reach && d < d0) {
          d0 = d;
          best = n;
        }
      }
      return best;
    }
    function laneAt(px, py) {
      const at = Object.fromEntries(M.nodes.map(n => [n.id, n]));
      let best = null,
        d0 = 6;
      for (const l of M.lanes.values()) {
        const a = at[l.from],
          b = at[l.to];
        if (!a || !b || !l.goal) continue;
        const ax = X(a.lon),
          ay = Y(a.lat),
          dx = X(b.lon) - ax,
          dy = Y(b.lat) - ay,
          t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))),
          d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
        if (d < d0) {
          d0 = d;
          best = l;
        }
      }
      return best;
    }
    const pointers = new Map();
    let drag = null,
      pinch = 0;
    canvas.addEventListener('pointerdown', e => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = point(e);
      pointers.set(e.pointerId, [x, y]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (drag && drag.moved && drag.node) on.drop(drag.node.id);
        drag = null;
        return;
      }
      const n = M.tool === 'move' ? nodeAt(x, y, e.pointerType === 'touch' ? 14 : 5) : null;
      drag = { x, y, node: n, view: { ...M.view }, moved: false };
    });
    canvas.addEventListener('pointermove', e => {
      const [x, y] = point(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [x, y]);
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()],
          d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinch = d;
        return;
      }
      if (drag) {
        if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
        drag.moved = true;
        on.hover(null);
        if (drag.node) {
          const p = place(x, y);
          on.drag(drag.node.id, p.lat, p.lon);
          canvas.style.cursor = 'grabbing';
        } else {
          M.view.lon = drag.view.lon - (x - drag.x) / M.view.scale;
          M.view.y = drag.view.y + (y - drag.y) / M.view.scale;
          draw();
        }
        return;
      }
      if (e.pointerType === 'touch') return;
      const n = nodeAt(x, y, 5),
        l = n ? null : laneAt(x, y),
        was = M.hover;
      M.hover = n || l;
      canvas.style.cursor = M.tool !== 'move' ? 'copy' : n ? 'grab' : l ? 'pointer' : 'default';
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
      const l = d.node ? null : laneAt(x, y);
      on.select(d.node ? d.node.id : l ? l.key : null, l);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => {
      if (!drag) {
        M.hover = null;
        on.hover(null);
        draw();
      }
    });
    canvas.addEventListener(
      'wheel',
      e => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        zoom(Math.exp(-e.deltaY * 0.004), ...point(e));
      },
      { passive: false },
    );
    const resize = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || (w === W && h === H)) return;
      const first = !W,
        ratio = Math.min(2, devicePixelRatio || 1);
      W = w;
      H = h;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      if (first) fit();
      else draw();
    };
    new ResizeObserver(resize).observe(canvas);
    resize();
    new IntersectionObserver(es => {
      visible = es[0].isIntersecting;
      if (visible) draw();
    }).observe(canvas);
    document.addEventListener('visibilitychange', draw);

    return {
      setNodes,
      setPlan,
      fit,
      zoom,
      draw,
      select: id => {
        M.selected = id;
        draw();
      },
      tool: t => {
        M.tool = t;
        canvas.style.cursor = t === 'move' ? 'default' : 'copy';
      },
      motion: v => {
        if (v != null) {
          M.motion = v;
          draw();
        }
        return M.motion;
      },
      screen: id => {
        const n = M.nodes.find(x => x.id === id);
        return n && [X(n.lon), Y(n.lat)];
      },
    };
  }
  return { create, countryAt, COLORS, short };
})();
