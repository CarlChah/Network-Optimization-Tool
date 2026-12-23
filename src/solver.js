// Mixed-integer linear solver for the browser (no dependencies).
//   LP: bounded-variable simplex on a dense tableau. Primal simplex (composite phase 1, then phase 2)
//       for the root, dual simplex to re-optimise after bound changes and new cuts.
//   MILP: branch and bound. Depth-first until a first solution, then best bound, with a time limit
//       and the optimality gap reported.
// Sizes it is meant for: a few hundred rows and a few thousand columns.
//   opt.start may hold a solution that is already known: the search only looks for better ones.
//   opt.rootCuts(x) may return extra valid rows, added at the root only when they are violated.
const NET_MILP = (() => {
  const INF = Infinity,
    PTOL = 1e-7,
    DTOL = 1e-7,
    PIV = 1e-7,
    ITOL = 1e-6; // feasibility, optimality, smallest pivot, integrality
  let seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // deterministic, so runs repeat

  class Problem {
    constructor() {
      this.n = 0;
      this.lb = [];
      this.ub = [];
      this.c = [];
      this.int = [];
      this.names = [];
      this.rows = [];
      this.sense = 'min';
      this.objConst = 0;
    }
    addVar(o = {}) {
      const j = this.n++;
      this.lb.push(o.lb ?? 0);
      this.ub.push(o.ub ?? (o.bin ? 1 : INF));
      this.c.push(o.obj || 0);
      this.int.push(!!(o.int || o.bin));
      this.names.push(o.name || 'x' + j);
      return j;
    }
    // terms: array of [index, coef]; repeated indices are summed
    addRow(terms, sense, rhs, name = '') {
      const m = new Map();
      for (const [j, a] of terms) if (a) m.set(j, (m.get(j) || 0) + a);
      const idx = [],
        val = [];
      for (const [j, a] of m)
        if (Math.abs(a) > 1e-13) {
          idx.push(j);
          val.push(a);
        }
      if (!idx.length) {
        const ok = sense === '<' ? 0 <= rhs + 1e-9 : sense === '>' ? 0 >= rhs - 1e-9 : Math.abs(rhs) < 1e-9;
        if (!ok) this.trivialInfeasible = name || 'an empty constraint';
        return -1;
      }
      this.rows.push({ idx, val, sense, rhs, name });
      return this.rows.length - 1;
    }
    addObj(j, c) {
      this.c[j] += c;
    }
  }

  /* ---------------- dense bounded simplex ---------------- */
  // State: rows of B^-1 [A | I] plus rhs column B^-1 b; basis head; nonbasic values at a bound.
  class LP {
    constructor(P, cost) {
      const m = P.rows.length,
        n = P.n;
      this.m = m;
      this.n = n;
      this.cap = n + m + 64;
      this.P = P;
      this.lb = new Float64Array(this.cap);
      this.ub = new Float64Array(this.cap);
      this.c = new Float64Array(this.cap);
      for (let j = 0; j < n; j++) {
        this.lb[j] = P.lb[j];
        this.ub[j] = P.ub[j];
        this.c[j] = cost[j];
      }
      this.T = [];
      this.scale = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        const r = P.rows[i],
          row = new Float64Array(this.cap + 1);
        let mx = 0;
        for (let k = 0; k < r.idx.length; k++) mx = Math.max(mx, Math.abs(r.val[k]));
        const s = mx > 0 ? 1 / mx : 1;
        this.scale[i] = s;
        for (let k = 0; k < r.idx.length; k++) row[r.idx[k]] = r.val[k] * s;
        row[n + i] = 1;
        row[this.cap] = r.rhs * s;
        this.T.push(row);
        this.setSlackBounds(n + i, r.sense);
      }
      this.cols = n + m;
      this.head = new Int32Array(m + 64);
      for (let i = 0; i < m; i++) this.head[i] = n + i;
      this.isBasic = new Int8Array(this.cap);
      for (let i = 0; i < m; i++) this.isBasic[n + i] = 1;
      this.x = new Float64Array(this.cap);
      for (let j = 0; j < n; j++) this.x[j] = isFinite(this.lb[j]) ? this.lb[j] : isFinite(this.ub[j]) ? this.ub[j] : 0;
      this.d = new Float64Array(this.cap);
      this.iters = 0;
      this.computeBasics();
    }
    setSlackBounds(k, sense) {
      this.lb[k] = sense === '>' ? -INF : 0;
      this.ub[k] = sense === '<' ? INF : 0;
      this.c[k] = 0;
    }
    grow(need) {
      if (need <= this.cap) return;
      const cap = Math.max(need, Math.ceil(this.cap * 1.6));
      const ext = a => {
        const b = new a.constructor(cap);
        b.set(a.subarray(0, Math.min(a.length, cap)));
        return b;
      };
      this.lb = ext(this.lb);
      this.ub = ext(this.ub);
      this.c = ext(this.c);
      this.x = ext(this.x);
      this.d = ext(this.d);
      this.isBasic = ext(this.isBasic);
      this.T = this.T.map(row => {
        const r = new Float64Array(cap + 1);
        r.set(row.subarray(0, this.cols));
        r[cap] = row[this.cap];
        return r;
      });
      this.cap = cap;
    }
    clone() {
      const o = Object.create(LP.prototype);
      Object.assign(o, this);
      o.T = this.T.map(r => r.slice());
      o.lb = this.lb.slice();
      o.ub = this.ub.slice();
      o.c = this.c.slice();
      o.x = this.x.slice();
      o.d = this.d.slice();
      o.head = this.head.slice();
      o.isBasic = this.isBasic.slice();
      o.scale = this.scale.slice();
      o.rowsAll = this.rowsAll.slice();
      o.orig = this.orig;
      return o;
    }
    // basic values from the rhs column and nonbasic values
    computeBasics() {
      const { m, T, cap, cols, x, isBasic } = this;
      const nz = [];
      for (let j = 0; j < cols; j++) if (!isBasic[j] && x[j] !== 0) nz.push(j);
      for (let i = 0; i < m; i++) {
        const row = T[i];
        let v = row[cap];
        for (const j of nz) v -= row[j] * x[j];
        x[this.head[i]] = v;
      }
    }
    computeDuals(cost) {
      // d_j = c_j - c_B^T T[:,j]
      const { m, T, cols, d } = this;
      for (let j = 0; j < cols; j++) d[j] = cost[j];
      for (let i = 0; i < m; i++) {
        const cb = cost[this.head[i]];
        if (!cb) continue;
        const row = T[i];
        for (let j = 0; j < cols; j++) if (row[j]) d[j] -= cb * row[j];
      }
    }
    pivot(r, q) {
      const { m, T, cap, cols } = this,
        pr = T[r],
        p = pr[q];
      // nonzeros of the pivot row once, then update only those columns
      const nz = this._nz && this._nz.length >= cols ? this._nz : (this._nz = new Int32Array(Math.max(cols, 16) * 2));
      let nn = 0;
      for (let j = 0; j < cols; j++) {
        const v = pr[j];
        if (v) {
          pr[j] = v / p;
          nz[nn++] = j;
        }
      }
      pr[cap] /= p;
      pr[q] = 1;
      for (let i = 0; i < m; i++) {
        if (i === r) continue;
        const row = T[i],
          f = row[q];
        if (!f) continue;
        for (let k = 0; k < nn; k++) {
          const j = nz[k];
          row[j] -= f * pr[j];
        }
        row[cap] -= f * pr[cap];
        row[q] = 0;
      }
      const dq = this.d[q];
      if (dq) {
        const d = this.d;
        for (let k = 0; k < nn; k++) {
          const j = nz[k];
          d[j] -= dq * pr[j];
        }
        d[q] = 0;
      }
      const out = this.head[r];
      this.isBasic[out] = 0;
      this.isBasic[q] = 1;
      this.head[r] = q;
      this.iters++;
      this.since = (this.since || 0) + 1;
    }
    infeas(i) {
      const v = this.x[this.head[i]],
        k = this.head[i];
      const lo = this.lb[k],
        hi = this.ub[k],
        tl = PTOL * (1 + Math.abs(v));
      return v < lo - tl ? v - lo : v > hi + tl ? v - hi : 0;
    }

    // primal simplex. phase 1 minimises the sum of infeasibilities, phase 2 the real cost.
    primal(maxIt, deadline) {
      const r = this.primal0(maxIt, deadline);
      if (this.lastPhase === 1) this.computeDuals(this.c);
      return r;
    }
    primal0(maxIt, deadline) {
      const { m, n } = this;
      let phase = 1,
        degen = 0,
        bland = false;
      const S = (this.stats = { p1: 0, p2: 0, degen: 0, flips: 0, bland: 0 });
      const cost1 = new Float64Array(this.cap);
      // phase-1 reduced costs are kept up to date incrementally: when a basic variable's infeasibility sign changes,
      // only its row is applied (a full recompute costs rows x columns per pivot); refreshed in full every 100 pivots
      const cur = new Float64Array(this.cap),
        want = new Float64Array(this.cap),
        pos = new Int32Array(this.cap);
      let curList = [],
        p1 = false,
        since1 = 0;
      for (let it = 0; it < maxIt; it++) {
        if ((it & 63) === 0 && Date.now() > deadline) return 'time';
        this.lastPhase = phase;
        if (phase === 1) {
          const wl = [];
          for (let i = 0; i < m; i++) {
            const s = this.infeas(i);
            if (s) {
              const j = this.head[i];
              want[j] = s < 0 ? -1 : 1;
              pos[j] = i;
              wl.push(j);
            }
          }
          if (!wl.length) {
            for (const j of curList) cur[j] = 0;
            curList = [];
            p1 = false;
            phase = 2;
            this.lastPhase = 2;
            this.computeDuals(this.c);
            bland = false;
            degen = 0;
          } else if (!p1 || ++since1 >= 100) {
            for (const j of curList) cur[j] = 0;
            cost1.fill(0);
            for (const j of wl) {
              cost1[j] = want[j];
              cur[j] = want[j];
            }
            this.computeDuals(cost1);
            curList = wl;
            p1 = true;
            since1 = 0;
          } else {
            const d = this.d,
              cols = this.cols;
            for (let i = 0; i < m; i++) pos[this.head[i]] = i;
            const apply = j => {
              const delta = want[j] - cur[j];
              if (!delta) return;
              cur[j] = want[j];
              if (this.isBasic[j]) {
                const Ti = this.T[pos[j]];
                for (let k = 0; k < cols; k++) {
                  const t = Ti[k];
                  if (t) d[k] -= delta * t;
                }
              }
              d[j] += delta;
            };
            for (const j of curList) apply(j); // want[j] is 0 for those that became feasible or left the basis
            for (const j of wl) apply(j);
            curList = wl;
          }
          for (const j of wl) want[j] = 0;
        }
        // entering
        let q = -1,
          best = 0,
          nElig = 0;
        for (let j = 0; j < this.cols; j++) {
          if (this.isBasic[j]) continue;
          const dj = this.d[j];
          if (Math.abs(dj) <= DTOL) continue;
          const atL = this.x[j] <= this.lb[j] + 1e-12,
            atU = this.x[j] >= this.ub[j] - 1e-12,
            fixed = this.lb[j] === this.ub[j];
          if (fixed) continue;
          const ok = (dj < 0 && !atU) || (dj > 0 && !atL);
          if (!ok) continue;
          if (bland) {
            nElig++;
            if (rnd() * nElig < 1) q = j;
            continue;
          } // stalled: random improving column (breaks cycles)
          if (Math.abs(dj) > best) {
            best = Math.abs(dj);
            q = j;
          }
        }
        if (q < 0) {
          if (phase === 1) return 'infeasible';
          // confirm with fresh values: incremental reduced costs drift over many degenerate pivots
          if (!this._fresh) {
            this._fresh = true;
            this.computeBasics();
            let bad = false;
            for (let i = 0; i < m && !bad; i++) if (this.infeas(i)) bad = true;
            if (bad) {
              phase = 1;
              p1 = false;
            } else this.computeDuals(this.c);
            continue;
          }
          this._fresh = false;
          return 'optimal';
        }
        this._fresh = false;
        const dir = this.d[q] < 0 ? 1 : -1; // increase x_q if its reduced cost is negative
        // ratio test: x_B(i) changes by -dir*T[i][q]*theta
        let theta = INF,
          r = -1,
          bound = 0,
          big = 0;
        const span = this.ub[q] - this.lb[q];
        if (isFinite(span)) {
          theta = span;
          r = -2;
        }
        for (let i = 0; i < m; i++) {
          const a = -dir * this.T[i][q];
          if (Math.abs(a) < PIV) continue;
          const k = this.head[i],
            v = this.x[k],
            lo = this.lb[k],
            hi = this.ub[k],
            tl = PTOL * (1 + Math.abs(v));
          let t = INF,
            b = 0;
          if (phase === 2) {
            // all basics are feasible up to rounding: each one blocks at the bound it moves toward
            if (a > 0) {
              if (isFinite(hi)) {
                t = Math.max(0, (hi - v) / a);
                b = hi;
              }
            } else if (isFinite(lo)) {
              t = Math.max(0, (lo - v) / a);
              b = lo;
            }
          } else if (a > 0) {
            if (v < lo - tl) {
              t = (lo - v) / a;
              b = lo;
            } else if (v <= hi + tl && isFinite(hi)) {
              t = Math.max(0, (hi - v) / a);
              b = hi;
            }
          } else {
            if (v > hi + tl) {
              t = (hi - v) / a;
              b = hi;
            } else if (v >= lo - tl && isFinite(lo)) {
              t = Math.max(0, (lo - v) / a);
              b = lo;
            }
          }
          if (t < theta - 1e-12 || (t <= theta + 1e-12 && Math.abs(a) > big)) {
            if (t < INF) {
              theta = t;
              r = i;
              bound = b;
              big = Math.abs(a);
            }
          }
        }
        if (r === -1) {
          if (phase === 1) return 'infeasible';
          return 'unbounded';
        }
        if (phase === 1) S.p1++;
        else {
          S.p2++;
          if (S.p2 % 400 === 0) {
            this.computeBasics();
            this.computeDuals(this.c);
          }
        }
        if (theta < 1e-12) {
          S.degen++;
          if (++degen > 40) bland = true;
        } else {
          degen = 0;
          bland = false;
        }
        if (bland) S.bland++;
        // move
        const step = dir * theta;
        if (step) {
          for (let i = 0; i < m; i++) {
            const t = this.T[i][q];
            if (t) this.x[this.head[i]] -= step * t;
          }
          this.x[q] += step;
        }
        if (r === -2) {
          S.flips++;
          this.x[q] = dir > 0 ? this.ub[q] : this.lb[q];
          continue;
        } // bound flip, basis unchanged
        const out = this.head[r];
        const xq = this.x[q];
        this.pivot(r, q);
        this.x[out] = bound;
        this.x[q] = xq;
        if (phase === 1) continue;
      }
      return 'iterations';
    }

    // dual simplex from a dual feasible basis (after bounds changed or rows were added)
    dual(maxIt, deadline) {
      const { m } = this;
      for (let it = 0; it < maxIt; it++) {
        if ((it & 63) === 0 && Date.now() > deadline) return 'time';
        let r = -1,
          worst = 0;
        for (let i = 0; i < m; i++) {
          const s = this.infeas(i);
          if (Math.abs(s) > worst) {
            worst = Math.abs(s);
            r = i;
          }
        }
        if (r < 0) return 'optimal';
        const k = this.head[r],
          v = this.x[k],
          toLower = v < this.lb[k];
        const target = toLower ? this.lb[k] : this.ub[k],
          row = this.T[r];
        // x_k = rhs - sum T[r][j] x_j : to raise x_k a nonbasic j moves so that -T[r][j]*dx_j > 0
        let q = -1,
          ratio = INF,
          piv = 0;
        for (let j = 0; j < this.cols; j++) {
          if (this.isBasic[j]) continue;
          const a = row[j];
          if (Math.abs(a) < PIV) continue;
          if (this.lb[j] === this.ub[j]) continue;
          const atL = this.x[j] <= this.lb[j] + 1e-12,
            atU = this.x[j] >= this.ub[j] - 1e-12,
            free = !isFinite(this.lb[j]) && !isFinite(this.ub[j]);
          const need = toLower ? -a : a; // sign of dx_j that helps
          const canUp = !atU,
            canDown = !atL;
          if (!(free || (need > 0 && canUp) || (need < 0 && canDown))) continue;
          const t = Math.abs(this.d[j] / a);
          if (t < ratio - 1e-12 || (t <= ratio + 1e-12 && Math.abs(a) > Math.abs(piv))) {
            ratio = t;
            q = j;
            piv = a;
          }
        }
        if (q < 0) return 'infeasible';
        const dxq = (v - target) / row[q];
        for (let i = 0; i < m; i++) {
          const t = this.T[i][q];
          if (t) this.x[this.head[i]] -= dxq * t;
        }
        const xq = this.x[q] + dxq;
        this.pivot(r, q);
        this.x[k] = target;
        this.x[q] = xq;
      }
      return 'iterations';
    }

    // rebuild the tableau from the original rows for the current basis (accuracy)
    refactor() {
      const { m } = this,
        cap = this.cap;
      // B matrix: original (scaled) columns of the basic variables
      const pos = new Int32Array(this.cols).fill(-1);
      for (let c = 0; c < m; c++) pos[this.head[c]] = c;
      const Bm = Array.from({ length: m }, () => new Float64Array(m));
      this.rowsAll.forEach((r, i) => {
        const sc = this.scale[i];
        for (let q = 0; q < r.idx.length; q++) {
          const c = pos[r.idx[q]];
          if (c >= 0) Bm[i][c] = r.val[q] * sc;
        }
        const cs = pos[this.n + i];
        if (cs >= 0) Bm[i][cs] = 1;
      });
      // invert by Gauss-Jordan with partial pivoting
      const inv = Array.from({ length: m }, (_, i) => {
        const r = new Float64Array(m);
        r[i] = 1;
        return r;
      });
      for (let c = 0; c < m; c++) {
        let p = c,
          mx = Math.abs(Bm[c][c]);
        for (let i = c + 1; i < m; i++)
          if (Math.abs(Bm[i][c]) > mx) {
            mx = Math.abs(Bm[i][c]);
            p = i;
          }
        if (mx < 1e-12) return false;
        if (p !== c) {
          [Bm[p], Bm[c]] = [Bm[c], Bm[p]];
          [inv[p], inv[c]] = [inv[c], inv[p]];
        }
        const pv = Bm[c][c];
        for (let j = 0; j < m; j++) {
          Bm[c][j] /= pv;
          inv[c][j] /= pv;
        }
        for (let i = 0; i < m; i++) {
          if (i === c) continue;
          const f = Bm[i][c];
          if (!f) continue;
          for (let j = 0; j < m; j++) {
            Bm[i][j] -= f * Bm[c][j];
            inv[i][j] -= f * inv[c][j];
          }
        }
      }
      const R = this.rowsAll,
        n = this.n;
      for (let i = 0; i < m; i++) {
        const row = new Float64Array(cap + 1),
          iv = inv[i];
        for (let k = 0; k < m; k++) {
          const f = iv[k];
          if (!f) continue;
          const r = R[k],
            sc = this.scale[k] * f;
          for (let q = 0; q < r.idx.length; q++) row[r.idx[q]] += sc * r.val[q];
          row[n + k] += f;
          row[cap] += sc * r.rhs;
        }
        this.T[i] = row;
      }
      this.computeBasics();
      this.computeDuals(this.c);
      this.since = 0;
      return true;
    }
    origRows() {
      // scaled original rows [A | I | b] (cuts included)
      return this.rowsAll.map((r, i) => {
        const row = new Float64Array(this.cap + 1);
        for (let k = 0; k < r.idx.length; k++) row[r.idx[k]] = r.val[k] * this.scale[i];
        row[this.n + i] = 1;
        row[this.cap] = r.rhs * this.scale[i];
        return row;
      });
    }
    // append a row (a cut): express it in the current basis, its slack becomes basic
    addRow(r) {
      const i = this.m,
        s = this.n + i;
      this.grow(this.cols + 2);
      if (this.head.length <= i) {
        const h = new Int32Array(this.head.length * 2 + 8);
        h.set(this.head);
        this.head = h;
      }
      const sc = (() => {
        let mx = 0;
        for (const v of r.val) mx = Math.max(mx, Math.abs(v));
        return mx > 0 ? 1 / mx : 1;
      })();
      const sa = new Float64Array(this.scale.length + 1);
      sa.set(this.scale);
      sa[i] = sc;
      this.scale = sa;
      const row = new Float64Array(this.cap + 1);
      for (let k = 0; k < r.idx.length; k++) row[r.idx[k]] = r.val[k] * sc;
      row[this.cap] = r.rhs * sc;
      for (let t = 0; t < this.m; t++) {
        const b = this.head[t],
          f = row[b];
        if (!f) continue;
        const tr = this.T[t];
        for (let j = 0; j < this.cols; j++) if (tr[j]) row[j] -= f * tr[j];
        row[this.cap] -= f * tr[this.cap];
        row[b] = 0;
      }
      row[s] = 1;
      this.T.push(row);
      this.m++;
      this.cols++;
      this.setSlackBounds(s, r.sense);
      this.isBasic[s] = 1;
      this.head[i] = s;
      this.d[s] = 0;
      this.rowsAll.push(r);
      this.orig = null;
      let v = row[this.cap];
      for (let j = 0; j < this.cols; j++) if (!this.isBasic[j] && this.x[j] && row[j]) v -= row[j] * this.x[j];
      this.x[s] = v;
    }
    // set bounds of a structural variable (nonbasic ones move to the bound that keeps dual feasibility)
    setBounds(j, lo, hi) {
      this.lb[j] = lo;
      this.ub[j] = hi;
      if (this.isBasic[j]) return;
      const old = this.x[j];
      let nv;
      if (lo === hi) nv = lo;
      else if (this.d[j] > DTOL) nv = isFinite(lo) ? lo : hi;
      else if (this.d[j] < -DTOL) nv = isFinite(hi) ? hi : lo;
      else nv = Math.min(Math.max(old, lo), hi);
      if (!isFinite(nv)) nv = 0;
      if (nv !== old) {
        const dx = nv - old;
        for (let i = 0; i < this.m; i++) {
          const t = this.T[i][j];
          if (t) this.x[this.head[i]] -= dx * t;
        }
        this.x[j] = nv;
      }
    }
    // every nonbasic variable sits at the bound its reduced cost asks for (else the dual simplex may stop early)
    dualFeasible() {
      for (let j = 0; j < this.cols; j++) {
        if (this.isBasic[j] || this.lb[j] === this.ub[j]) continue;
        const d = this.d[j],
          atL = this.x[j] <= this.lb[j] + 1e-12,
          atU = this.x[j] >= this.ub[j] - 1e-12;
        if ((d < -DTOL && !atU) || (d > DTOL && !atL)) return false;
      }
      return true;
    }
    reopt(maxIt, deadline) {
      this.computeBasics();
      return this.dualFeasible() ? this.dual(maxIt, deadline) : this.primal(maxIt, deadline);
    }
    objective(c) {
      let v = 0;
      for (let j = 0; j < this.n; j++) v += c[j] * this.x[j];
      return v;
    }
    residual() {
      // max violation of the original rows and bounds by the current x
      let worst = 0;
      const x = this.x;
      for (const r of this.rowsAll) {
        let v = 0;
        for (let k = 0; k < r.idx.length; k++) v += r.val[k] * x[r.idx[k]];
        const tol = 1e-6 * (1 + Math.abs(r.rhs));
        const e = r.sense === '<' ? v - r.rhs : r.sense === '>' ? r.rhs - v : Math.abs(v - r.rhs);
        if (e > tol) worst = Math.max(worst, e / (1 + Math.abs(r.rhs)));
      }
      for (let j = 0; j < this.n; j++) {
        const e = Math.max(this.lb[j] - x[j], x[j] - this.ub[j]);
        if (e > 1e-6 * (1 + Math.abs(x[j]))) worst = Math.max(worst, e);
      }
      return worst;
    }
  }

  /* ---------------- branch and bound ---------------- */
  function solve(P, opt = {}) {
    const t0 = Date.now(),
      timeLimit = opt.timeLimit ?? 20000,
      deadline = t0 + timeLimit,
      gapTol = opt.gap ?? 1e-6;
    const maxIt = opt.maxIt ?? 200000,
      nodeLimit = opt.nodeLimit ?? 200000;
    if (P.trivialInfeasible) return { status: 'infeasible', reason: P.trivialInfeasible, time: 0, nodes: 0 };
    const sgn = P.sense === 'max' ? -1 : 1;
    // scale costs so a typical one is about 1 (scaling by the largest pushes small costs under the tolerances)
    const nzc = P.c
        .map(Math.abs)
        .filter(v => v > 0)
        .sort((a, b) => a - b),
      cs = nzc.length ? 1 / nzc[Math.floor(nzc.length / 2)] : 1;
    const cost = new Float64Array(P.n);
    for (let j = 0; j < P.n; j++) cost[j] = sgn * P.c[j] * cs;
    const realObj = x => {
      let v = P.objConst;
      for (let j = 0; j < P.n; j++) v += P.c[j] * x[j];
      return v;
    };
    const root = new LP(P, cost);
    root.rowsAll = P.rows.slice();
    const st = root.primal(maxIt, deadline);
    if (opt.debug) opt.debug.lp = root.stats;
    const out = (status, extra = {}) => ({
      status,
      time: Date.now() - t0,
      nodes,
      iters: root.iters + iters,
      cuts,
      ...extra,
    });
    let nodes = 0,
      iters = 0,
      cuts = 0;
    if (st === 'infeasible') return out('infeasible');
    if (st === 'unbounded') return out('unbounded');
    if (st !== 'optimal') return out('time');
    root.refactor();
    const intVars = [];
    for (let j = 0; j < P.n; j++) if (P.int[j]) intVars.push(j);
    // rows the caller holds back because there are many: add the ones the relaxed solution breaks, and repeat
    if (opt.rootCuts)
      for (let round = 0; round < 30; round++) {
        const rows = opt.rootCuts(root.x);
        if (!rows.length) break;
        for (const r of rows) {
          root.addRow(r);
          cuts++;
        }
        if (root.dual(maxIt, deadline) !== 'optimal') return out('time');
      }
    const rootObj = root.objective(cost);
    const prio = P.prio || []; // branch on higher-priority variables (facility openings) first
    const frac = lp => {
      let best = -1,
        score = -1;
      for (const j of intVars) {
        const v = lp.x[j],
          f = v - Math.floor(v);
        if (f > ITOL && f < 1 - ITOL) {
          const s = (prio[j] || 0) * 10 + 0.5 - Math.abs(f - 0.5) + 1e-6 * Math.abs(cost[j]);
          if (s > score) {
            score = s;
            best = j;
          }
        }
      }
      return best;
    };
    let inc = null,
      incObj = INF;
    if (opt.start) {
      inc = Float64Array.from(opt.start);
      incObj = 0;
      for (let j = 0; j < P.n; j++) incObj += cost[j] * inc[j];
    }
    const accept = lp => {
      // integer feasible: candidate incumbent
      const v = lp.objective(cost);
      if (v < incObj - 1e-12) {
        incObj = v;
        inc = lp.x.slice(0, P.n);
        for (const j of intVars) inc[j] = Math.round(inc[j]);
      }
    };
    // node = {bnds: [[j, lo, hi], ...], bound, depth}
    let open = [{ bnds: [], bound: rootObj, depth: 0 }];
    const absTol = 1e-9;
    let status = 'optimal',
      lp = root.clone();
    while (open.length) {
      if (Date.now() > deadline || nodes >= nodeLimit) {
        status = 'limit';
        break;
      }
      // depth-first until a solution exists, then best bound (with ties to depth)
      let pick = open.length - 1;
      if (inc) {
        let bb = INF;
        for (let i = 0; i < open.length; i++)
          if (
            open[i].bound < bb - 1e-12 ||
            (Math.abs(open[i].bound - bb) <= 1e-12 && open[i].depth > open[pick].depth)
          ) {
            bb = open[i].bound;
            pick = i;
          }
      }
      const node = open[pick];
      open[pick] = open[open.length - 1];
      open.pop();
      if (inc && node.bound >= incObj - Math.max(absTol, gapTol * Math.abs(incObj))) continue;
      nodes++;
      // warm start: the previous node's basis stays dual feasible when bounds change
      const want = new Map();
      for (const [j, lo, hi] of node.bnds) want.set(j, [lo, hi]);
      const setAll = L => {
        for (const j of intVars) {
          const w = want.get(j),
            lo = w ? w[0] : P.lb[j],
            hi = w ? w[1] : P.ub[j];
          if (L.lb[j] !== lo || L.ub[j] !== hi) L.setBounds(j, lo, hi);
        }
      };
      const it0 = lp.iters;
      if ((lp.since || 0) > Math.max(300, 2 * lp.m) && !lp.refactor()) lp = root.clone(); // clear accumulated rounding error
      setAll(lp);
      let s = lp.reopt(maxIt, deadline);
      if (s === 'infeasible' && (lp.since || 0) > 25 && lp.m <= 320) {
        if (lp.refactor()) {
          setAll(lp);
          s = lp.reopt(maxIt, deadline);
        }
      } // confirm on a fresh tableau
      if ((s === 'optimal' && lp.residual() > 1e-5) || s === 'iterations' || s === 'unbounded') {
        if (!lp.refactor()) {
          lp = root.clone();
          setAll(lp);
        }
        s = lp.reopt(maxIt, deadline);
      }
      if (s === 'optimal' && lp.residual() > 1e-5) {
        lp = root.clone();
        setAll(lp);
        s = lp.reopt(maxIt, deadline);
      }
      iters += Math.max(0, lp.iters - it0);
      if (s === 'infeasible') continue;
      if (s !== 'optimal') {
        if (s === 'time') {
          status = 'limit';
          open.push(node);
          break;
        }
        continue;
      }
      const obj = lp.objective(cost);
      if (inc && obj >= incObj - Math.max(absTol, gapTol * Math.abs(incObj))) continue;
      const j = frac(lp);
      if (j < 0) {
        accept(lp);
        continue;
      }
      const v = lp.x[j],
        lo = lp.lb[j],
        hi = lp.ub[j],
        fl = Math.floor(v),
        up = fl + 1;
      const down = { bnds: [...node.bnds, [j, lo, fl]], bound: obj, depth: node.depth + 1 };
      const upN = { bnds: [...node.bnds, [j, up, hi]], bound: obj, depth: node.depth + 1 };
      // explore the nearer side first (pushed last = popped first in depth-first)
      if (v - fl >= 0.5) {
        open.push(down, upN);
      } else {
        open.push(upN, down);
      }
      if (opt.onProgress && (nodes & 31) === 0) {
        let lb = INF;
        for (const o of open) lb = Math.min(lb, o.bound);
        opt.onProgress({
          nodes,
          best: inc ? (sgn * incObj) / cs + P.objConst : null,
          bound: (sgn * lb) / cs + P.objConst,
          time: Date.now() - t0,
        });
      }
    }
    let openBound = incObj;
    for (const o of open) openBound = Math.min(openBound, o.bound);
    if (!inc) return out(status === 'limit' ? 'time' : 'infeasible');
    const best = realObj(inc),
      bound = status === 'limit' ? (sgn * Math.min(openBound, incObj)) / cs + P.objConst : best;
    const gap = status === 'limit' ? Math.abs(best - bound) / Math.max(1e-9, Math.abs(best)) : 0;
    return out(status === 'limit' && gap > gapTol ? 'feasible' : 'optimal', {
      obj: best,
      x: inc,
      bound,
      gap,
      rootBound: (sgn * rootObj) / cs + P.objConst,
    });
  }

  return { Problem, solve };
})();
if (typeof module !== 'undefined') module.exports = NET_MILP;
