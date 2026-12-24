// Linear programs: minimise c.x with rows a.x (<, =, >) b and bounds on every x.
//
// A bounded revised simplex that only stores what is not zero. The basis is kept as sparse triangular factors plus the
// updates since they were made, so a step costs a small fraction of what it costs on a full tableau. A network gives
// thousands of lanes that touch two or three rows each, which is where that pays off.
//   dual()    from a priced-out basis: the first solve, and every re-solve after bounds or rows changed
//   primal()  when prices are not right yet, or to clean up after the dual simplex nudged them
const NET_SIMPLEX = (() => {
  const INF = Infinity;
  const PTOL = 1e-7; // feasibility
  const DTOL = 1e-7; // optimality
  const PIV = 1e-7; // smallest pivot
  const DROP = 1e-14; // anything smaller is rounding
  const UPDATES = 60; // steps between two factorisations

  // a list of (place, value) pairs that grows as needed
  class Pairs {
    constructor(size) {
      this.at = new Int32Array(size);
      this.val = new Float64Array(size);
      this.n = 0;
    }
    push(i, v) {
      if (this.n === this.at.length) {
        const at = new Int32Array(this.n * 2 + 64);
        const val = new Float64Array(this.n * 2 + 64);
        at.set(this.at);
        val.set(this.val);
        this.at = at;
        this.val = val;
      }
      this.at[this.n] = i;
      this.val[this.n++] = v;
    }
  }

  /* ---------------- the basis: B = L U, then one update per step ---------------- */
  class Basis {
    constructor(m, columns) {
      this.m = m;
      this.columns = columns; // {start, at, val} of all columns
      this.L = new Pairs(4 * m + 64);
      this.U = new Pairs(4 * m + 64);
      this.lStart = new Int32Array(m + 1);
      this.uStart = new Int32Array(m + 1);
      this.diag = new Float64Array(m);
      this.rowAt = new Int32Array(m); // row and place pivoted on in each step
      this.placeAt = new Int32Array(m);
      this.eta = new Pairs(4 * m + 64);
      this.etaStart = [0];
      this.etaRow = [];
      this.etaPivot = [];
      this.work = new Float64Array(m);
    }
    get updates() {
      return this.etaRow.length;
    }
    // Factorise the columns in `head`. Returns the places whose column depends on the others, and the rows left over.
    factor(head) {
      const { m, L, U, lStart, uStart, diag, rowAt, placeAt, work } = this;
      const { start, at, val } = this.columns;
      L.n = U.n = this.eta.n = 0;
      this.etaStart = [0];
      this.etaRow = [];
      this.etaPivot = [];
      const step = new Int32Array(m).fill(-1); // the step a row was pivoted in
      const done = new Uint8Array(m);
      const rowCount = new Int32Array(m);
      const colCount = new Int32Array(m);
      const rowStart = new Int32Array(m + 1);
      for (let p = 0; p < m; p++) {
        const j = head[p];
        colCount[p] = start[j + 1] - start[j];
        for (let k = start[j]; k < start[j + 1]; k++) rowCount[at[k]]++;
      }
      for (let i = 0; i < m; i++) rowStart[i + 1] = rowStart[i] + rowCount[i];
      const rowHas = new Int32Array(rowStart[m]);
      const fill = rowStart.slice();
      for (let p = 0; p < m; p++) for (let k = start[head[p]]; k < start[head[p] + 1]; k++) rowHas[fill[at[k]]++] = p;
      let n = 0;
      // the matrix is mostly triangular already: peel off columns, then rows, with a single entry left
      const settle = (p, i) => {
        done[p] = 1;
        step[i] = n;
        rowAt[n] = i;
        placeAt[n] = p;
        const j = head[p];
        uStart[n] = U.n;
        lStart[n] = L.n;
        let d = 0;
        for (let k = start[j]; k < start[j + 1]; k++) if (at[k] === i) d = val[k];
        diag[n] = d;
        for (let k = start[j]; k < start[j + 1]; k++) {
          const r = at[k];
          if (r === i) continue;
          if (step[r] >= 0) U.push(r, val[k]);
          else L.push(r, val[k] / d);
        }
        n++;
      };
      const entry = (p, i) => {
        for (let k = start[head[p]]; k < start[head[p] + 1]; k++) if (at[k] === i) return Math.abs(val[k]);
        return 0;
      };
      const queue = [];
      for (let p = 0; p < m; p++) if (colCount[p] === 1) queue.push(p);
      while (queue.length) {
        const p = queue.pop();
        if (done[p] || colCount[p] !== 1) continue;
        let i = -1;
        for (let k = start[head[p]]; k < start[head[p] + 1]; k++) if (step[at[k]] < 0) i = at[k];
        if (i < 0 || entry(p, i) < 1e-9) continue;
        settle(p, i);
        for (let k = rowStart[i]; k < rowStart[i + 1]; k++) if (--colCount[rowHas[k]] === 1) queue.push(rowHas[k]);
      }
      for (let i = 0; i < m; i++) {
        rowCount[i] = 0;
        if (step[i] < 0) for (let k = rowStart[i]; k < rowStart[i + 1]; k++) if (!done[rowHas[k]]) rowCount[i]++;
      }
      for (let i = 0; i < m; i++) if (step[i] < 0 && rowCount[i] === 1) queue.push(i);
      while (queue.length) {
        const i = queue.pop();
        if (step[i] >= 0 || rowCount[i] !== 1) continue;
        let p = -1;
        for (let k = rowStart[i]; k < rowStart[i + 1]; k++) if (!done[rowHas[k]]) p = rowHas[k];
        // a small entry would blow up the ones below it: leave those to the general step
        let most = 0;
        for (let k = start[head[p]]; k < start[head[p] + 1]; k++)
          if (step[at[k]] < 0) most = Math.max(most, Math.abs(val[k]));
        if (entry(p, i) < 0.01 * most || most < 1e-9) continue;
        settle(p, i);
        for (let k = start[head[p]]; k < start[head[p] + 1]; k++)
          if (step[at[k]] < 0 && --rowCount[at[k]] === 1) queue.push(at[k]);
      }
      // what is left is the hard core: column by column, short ones first
      const rest = [];
      for (let p = 0; p < m; p++)
        if (!done[p]) {
          let c = 0;
          for (let k = start[head[p]]; k < start[head[p] + 1]; k++) if (step[at[k]] < 0) c++;
          rest.push([c, p]);
        }
      rest.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const first = n; // steps before this one have nothing to add to a column of the core, except row steps
      const failed = [];
      const seen = [];
      const mark = new Uint8Array(m);
      for (const [, p] of rest) {
        const j = head[p];
        seen.length = 0;
        let from = n;
        for (let k = start[j]; k < start[j + 1]; k++) {
          const i = at[k];
          work[i] = val[k];
          mark[i] = 1;
          seen.push(i);
          if (step[i] >= 0 && step[i] < from) from = step[i];
        }
        for (let s = from; s < n; s++) {
          const t = work[rowAt[s]];
          if (!t || lStart[s] === (s + 1 < n ? lStart[s + 1] : L.n)) continue;
          for (let k = lStart[s], e = s + 1 < n ? lStart[s + 1] : L.n; k < e; k++) {
            const i = L.at[k];
            if (!mark[i]) {
              mark[i] = 1;
              seen.push(i);
            }
            work[i] -= t * L.val[k];
          }
        }
        let most = 0;
        for (const i of seen) if (step[i] < 0) most = Math.max(most, Math.abs(work[i]));
        let pick = -1;
        if (most > 1e-9)
          for (const i of seen)
            if (step[i] < 0 && Math.abs(work[i]) >= 0.1 * most)
              if (
                pick < 0 ||
                rowCount[i] < rowCount[pick] ||
                (rowCount[i] === rowCount[pick] && Math.abs(work[i]) > Math.abs(work[pick]))
              )
                pick = i;
        if (pick < 0) failed.push(p);
        else {
          uStart[n] = U.n;
          lStart[n] = L.n;
          const d = (diag[n] = work[pick]);
          for (const i of seen) {
            const v = work[i];
            if (i === pick || Math.abs(v) < DROP) continue;
            if (step[i] >= 0) U.push(i, v);
            else L.push(i, v / d);
          }
          step[pick] = n;
          rowAt[n] = pick;
          placeAt[n] = p;
          done[p] = 1;
          n++;
        }
        for (const i of seen) {
          work[i] = 0;
          mark[i] = 0;
        }
      }
      lStart[n] = L.n;
      uStart[n] = U.n;
      if (!failed.length) {
        this.list(first);
        return null;
      }
      const free = [];
      for (let i = 0; i < m; i++) if (step[i] < 0) free.push(i);
      return failed.map((p, k) => [p, free[k]]);
    }
    // the steps that have something below the diagonal: the only ones worth visiting
    list() {
      this.lower = [];
      for (let k = 0; k < this.m; k++) if (this.lStart[k + 1] > this.lStart[k]) this.lower.push(k);
    }
    // solve B y = v. v is by row and is used up; y is by place.
    ftran(v, y) {
      const { m, L, U, lStart, uStart, diag, rowAt, placeAt, lower } = this;
      for (let q = 0; q < lower.length; q++) {
        const k = lower[q];
        const t = v[rowAt[k]];
        if (t) for (let e = lStart[k], z = lStart[k + 1]; e < z; e++) v[L.at[e]] -= t * L.val[e];
      }
      for (let k = m - 1; k >= 0; k--) {
        const i = rowAt[k];
        let t = v[i];
        v[i] = 0;
        if (t) {
          t /= diag[k];
          if (Math.abs(t) < DROP) t = 0;
          else for (let e = uStart[k], z = uStart[k + 1]; e < z; e++) v[U.at[e]] -= t * U.val[e];
        }
        y[placeAt[k]] = t;
      }
      const { eta, etaStart, etaRow, etaPivot } = this;
      for (let q = 0; q < etaRow.length; q++) {
        const r = etaRow[q];
        if (!y[r]) continue;
        const t = (y[r] /= etaPivot[q]);
        for (let e = etaStart[q], z = etaStart[q + 1]; e < z; e++) y[eta.at[e]] -= t * eta.val[e];
      }
    }
    // solve z B = v. v is by place and is used up; z is by row.
    btran(v, z) {
      const { m, L, U, lStart, uStart, diag, rowAt, placeAt, lower } = this;
      const { eta, etaStart, etaRow, etaPivot } = this;
      for (let q = etaRow.length - 1; q >= 0; q--) {
        let t = v[etaRow[q]];
        for (let e = etaStart[q], s = etaStart[q + 1]; e < s; e++) t -= eta.val[e] * v[eta.at[e]];
        v[etaRow[q]] = t / etaPivot[q];
      }
      for (let k = 0; k < m; k++) {
        let t = v[placeAt[k]];
        for (let e = uStart[k], s = uStart[k + 1]; e < s; e++) t -= U.val[e] * z[U.at[e]];
        z[rowAt[k]] = Math.abs(t) < DROP ? 0 : t / diag[k];
      }
      for (let q = lower.length - 1; q >= 0; q--) {
        const k = lower[q];
        let t = z[rowAt[k]];
        for (let e = lStart[k], s = lStart[k + 1]; e < s; e++) t -= L.val[e] * z[L.at[e]];
        z[rowAt[k]] = t;
      }
    }
    // the column at place r is replaced by one that reads `y` in the current basis
    update(r, y) {
      const { m, eta } = this;
      for (let i = 0; i < m; i++) if (i !== r && Math.abs(y[i]) > DROP) eta.push(i, y[i]);
      this.etaRow.push(r);
      this.etaPivot.push(y[r]);
      this.etaStart.push(eta.n);
    }
  }

  /* ---------------- the simplex methods ---------------- */
  // Every row gets a slack, a.x + s = b, so the columns are the variables 0..n-1 and then one slack per row.
  class LP {
    constructor(P, cost) {
      this.n = P.n;
      this.m = 0;
      this.rows = [];
      this.lb = Float64Array.from(P.lb);
      this.ub = Float64Array.from(P.ub);
      this.c = Float64Array.from(cost);
      this.x = new Float64Array(this.n);
      this.d = new Float64Array(this.n);
      this.isBasic = new Uint8Array(this.n);
      this.head = new Int32Array(0);
      this.weight = new Float64Array(0);
      this.iters = 0;
      this.nudged = null; // costs a little off the real ones, while the dual simplex is stuck on ties
      this.seed = 12345; // deterministic, so runs repeat
      this.addRows(P.rows);
      for (let j = 0; j < this.n; j++) this.x[j] = this.rest(j);
    }
    random() {
      this.seed = (this.seed * 16807) % 2147483647;
      return this.seed / 2147483647;
    }
    // where a variable outside the basis belongs, by its price
    rest(j) {
      const lo = this.lb[j];
      const hi = this.ub[j];
      if (this.d[j] < -DTOL && hi < INF) return hi;
      return lo > -INF ? lo : hi < INF ? hi : 0;
    }
    // more rows (all of them at the start, cuts later); their slacks join the basis
    addRows(rows) {
      const { n } = this;
      const m0 = this.m;
      const m = m0 + rows.length;
      const longer = (a, size, start = 0) => {
        const b = new a.constructor(size).fill(start);
        b.set(a);
        return b;
      };
      for (const r of rows) {
        let most = 0;
        for (const v of r.val) most = Math.max(most, Math.abs(v));
        const scale = most > 0 ? 1 / most : 1;
        this.rows.push({ ...r, val: r.val.map(v => v * scale), rhs: r.rhs * scale, scale });
      }
      for (const key of ['lb', 'ub', 'c', 'x', 'd', 'isBasic']) this[key] = longer(this[key], n + m);
      this.head = longer(this.head, m);
      this.weight = longer(this.weight, m, 1);
      for (let i = m0; i < m; i++) {
        this.lb[n + i] = this.rows[i].sense === '>' ? -INF : 0;
        this.ub[n + i] = this.rows[i].sense === '<' ? INF : 0;
        this.isBasic[n + i] = 1;
        this.head[i] = n + i;
      }
      this.m = m;
      // the matrix by row and by column
      let size = 0;
      for (const r of this.rows) size += r.idx.length;
      const byRow = { start: new Int32Array(m + 1), at: new Int32Array(size), val: new Float64Array(size) };
      const count = new Int32Array(n);
      this.rows.forEach((r, i) => {
        byRow.start[i + 1] = byRow.start[i] + r.idx.length;
        byRow.at.set(r.idx, byRow.start[i]);
        byRow.val.set(r.val, byRow.start[i]);
        for (const j of r.idx) count[j]++;
      });
      const byCol = { start: new Int32Array(n + m + 1), at: new Int32Array(size + m), val: new Float64Array(size + m) };
      for (let j = 0; j < n; j++) byCol.start[j + 1] = byCol.start[j] + count[j];
      for (let i = 0; i < m; i++) byCol.start[n + i + 1] = byCol.start[n + i] + 1;
      const fill = byCol.start.slice();
      const put = (j, i, v) => {
        byCol.at[fill[j]] = i;
        byCol.val[fill[j]++] = v;
      };
      this.rows.forEach((r, i) => r.idx.forEach((j, k) => put(j, i, r.val[k])));
      for (let i = 0; i < m; i++) put(n + i, i, 1);
      this.byRow = byRow;
      this.byCol = byCol;
      this.space();
      this.refactor();
    }
    space() {
      const { n, m } = this;
      this.basis = new Basis(m, this.byCol);
      this.v = new Float64Array(m);
      this.y = new Float64Array(m);
      this.rho = new Float64Array(m);
      this.tau = new Float64Array(m);
      this.flip = new Float64Array(m);
      this.alpha = new Float64Array(n + m);
      this.touched = new Int32Array(n + m);
      this.mark = new Uint8Array(n + m);
      this.who = new Int32Array(n + m);
      this.ratio = new Float64Array(n + m);
    }
    clone() {
      const o = Object.assign(Object.create(LP.prototype), this);
      for (const key of ['lb', 'ub', 'c', 'x', 'd', 'isBasic', 'head', 'weight']) o[key] = this[key].slice();
      o.space();
      o.refactor();
      return o;
    }
    // the same rows, other bounds and costs
    change(P, cost) {
      this.c.set(cost);
      this.nudged = null;
      this.computeDuals();
      for (let j = 0; j < this.n; j++) this.setBounds(j, P.lb[j], P.ub[j]);
      this.iters = 0;
      return this;
    }
    // start the factors afresh; a column that turns out to depend on others makes way for a slack
    refactor() {
      for (let tries = 0; tries < 5; tries++) {
        const failed = this.basis.factor(this.head);
        if (!failed) break;
        for (const [p, i] of failed) {
          const out = this.head[p];
          this.isBasic[out] = 0;
          this.x[out] = Math.min(Math.max(this.x[out], this.lb[out]), this.ub[out]);
          this.head[p] = this.n + i;
          this.isBasic[this.n + i] = 1;
          this.weight[p] = 1;
        }
      }
      this.computeBasics();
      this.computeDuals();
    }
    computeBasics() {
      const { n, m, x, isBasic, head, v, y, byCol } = this;
      for (let i = 0; i < m; i++) v[i] = this.rows[i].rhs;
      for (let j = 0; j < n + m; j++) {
        const t = isBasic[j] ? 0 : x[j];
        if (t) for (let k = byCol.start[j]; k < byCol.start[j + 1]; k++) v[byCol.at[k]] -= t * byCol.val[k];
      }
      this.basis.ftran(v, y);
      for (let p = 0; p < m; p++) x[head[p]] = y[p];
    }
    // d = c - (c_B B^-1) A, for the real costs (or the nudged ones) or for others
    computeDuals(cost = this.nudged || this.c, d = this.d) {
      const { n, m, isBasic, head, v, y, byCol } = this;
      for (let p = 0; p < m; p++) v[p] = cost[head[p]];
      this.basis.btran(v, y);
      const { start, at, val } = byCol;
      for (let j = 0; j < n + m; j++) {
        let t = 0;
        if (!isBasic[j]) {
          t = cost[j];
          for (let k = start[j], e = start[j + 1]; k < e; k++) t -= y[at[k]] * val[k];
        }
        d[j] = t;
      }
      v.fill(0);
    }
    column(q, y) {
      const { v, byCol } = this;
      for (let k = byCol.start[q]; k < byCol.start[q + 1]; k++) v[byCol.at[k]] = byCol.val[k];
      this.basis.ftran(v, y);
    }
    // row r of B^-1 [A I]; returns how many entries of `touched` hold its places
    row(r) {
      const { n, m, v, rho, alpha, touched, mark, isBasic } = this;
      const { start, at, val } = this.byRow;
      v.fill(0);
      v[r] = 1;
      this.basis.btran(v, rho);
      v.fill(0);
      let count = 0;
      for (let i = 0; i < m; i++) {
        const t = rho[i];
        if (!t) continue;
        if (!isBasic[n + i]) {
          alpha[n + i] = t;
          touched[count++] = n + i;
        }
        for (let k = start[i], e = start[i + 1]; k < e; k++) {
          const j = at[k];
          if (isBasic[j]) continue;
          if (!mark[j]) {
            mark[j] = 1;
            alpha[j] = 0;
            touched[count++] = j;
          }
          alpha[j] += t * val[k];
        }
      }
      for (let k = 0; k < count; k++) mark[touched[k]] = 0;
      return count;
    }
    infeas(p) {
      const k = this.head[p];
      const v = this.x[k];
      const slack = PTOL * (1 + Math.abs(v));
      return v < this.lb[k] - slack ? v - this.lb[k] : v > this.ub[k] + slack ? v - this.ub[k] : 0;
    }
    swap(r, q, y) {
      const out = this.head[r];
      this.isBasic[out] = 0;
      this.isBasic[q] = 1;
      this.head[r] = q;
      this.basis.update(r, y);
      this.iters++;
      return out;
    }

    // stop: give up as soon as the cost is certain to end above this
    dual(maxIt, deadline, stop = INF) {
      const { n, m, x, d, lb, ub, y, tau, v, weight, alpha, touched, head, flip, byCol } = this;
      const all = n + m;
      let still = 0;
      // back to the real costs
      const leave = status => {
        if (this.nudged) {
          this.nudged = null;
          this.computeDuals();
          if (status === 'optimal' && !this.dualFeasible()) return this.primal(maxIt, deadline);
        }
        return status;
      };
      // everything outside the basis must sit where its price wants it; where that is infinitely far, the price gives in
      const settle = () => {
        let moved = false;
        for (let j = 0; j < all; j++) {
          if (this.isBasic[j] || lb[j] === ub[j]) continue;
          const to = d[j] < -DTOL ? ub[j] : d[j] > DTOL ? lb[j] : x[j];
          if (to === x[j]) continue;
          if (Math.abs(to) < INF) {
            x[j] = to;
            moved = true;
          } else {
            this.nudged = this.nudged || this.c.slice();
            this.nudged[j] -= d[j];
            d[j] = 0;
          }
        }
        if (moved) this.computeBasics();
      };
      settle();
      let sure = false; // the factors were just made, so a surprise is not rounding
      for (let it = 0; it < maxIt; it++) {
        if ((it & 31) === 0) {
          if (Date.now() > deadline) return leave('time');
          if (stop < INF && it && !this.nudged && this.objective(this.c) > stop) return leave('above');
        }
        if (this.basis.updates >= UPDATES) {
          this.refactor();
          settle();
        }
        // the row furthest outside its bounds, measured along its edge
        let r = -1;
        let worst = 0;
        for (let p = 0; p < m; p++) {
          const k = head[p];
          const t = x[k];
          const e = t < lb[k] ? lb[k] - t : t > ub[k] ? t - ub[k] : 0;
          if (e > PTOL && e > PTOL * (1 + Math.abs(t)) && e * e > worst * weight[p]) {
            worst = (e * e) / weight[p];
            r = p;
          }
        }
        if (r < 0) return leave('optimal');
        const k = head[r];
        const low = x[k] < lb[k];
        const target = low ? lb[k] : ub[k];
        const count = this.row(r);
        // who may enter: moving it must bring x_k back
        const { who, ratio } = this;
        let able = 0;
        for (let e = 0; e < count; e++) {
          const j = touched[e];
          const a = alpha[j];
          if ((a < PIV && a > -PIV) || lb[j] === ub[j]) continue;
          if (low ? a < 0 : a > 0) {
            if (x[j] >= ub[j] - 1e-12) continue; // it has to go up, and cannot
            ratio[j] = d[j] > 0 ? d[j] / Math.abs(a) : 0;
          } else {
            if (x[j] <= lb[j] + 1e-12) continue;
            ratio[j] = d[j] < 0 ? -d[j] / Math.abs(a) : 0;
          }
          who[able++] = j;
        }
        // pass over those that only have a short way to go: they flip to their other bound
        let need = low ? lb[k] - x[k] : x[k] - ub[k];
        let q = -1;
        let from = 0; // who[0..from) flips
        for (let pass = 0; from < able; pass++) {
          if (pass === 8) who.subarray(from, able).sort((i, j) => ratio[i] - ratio[j]);
          let reach = INF;
          for (let e = from; e < able; e++) {
            const j = who[e];
            if (pass >= 8 && ratio[j] > reach) break;
            const t = ratio[j] + DTOL / Math.abs(alpha[j]);
            if (t < reach) reach = t;
          }
          let gain = 0;
          let best = 0;
          let to = from;
          for (let e = from; e < able; e++) {
            const j = who[e];
            if (ratio[j] > reach) {
              if (pass >= 8) break;
              continue;
            }
            const a = Math.abs(alpha[j]);
            gain += a * (ub[j] - lb[j]);
            if (a > best) {
              best = a;
              q = j;
            }
            who[e] = who[to];
            who[to++] = j;
          }
          if (need - gain <= 1e-9 * (1 + need)) break;
          need -= gain;
          from = to;
          q = -1;
        }
        if (q < 0) {
          if (sure || !this.basis.updates) return leave('infeasible');
          this.refactor();
          settle();
          sure = true;
          continue;
        }
        this.column(q, y);
        if (Math.abs(y[r] - alpha[q]) > 1e-7 * (1 + Math.abs(y[r])) && !sure && this.basis.updates) {
          this.refactor();
          settle();
          sure = true;
          continue;
        }
        sure = false;
        const pivot = y[r];
        if (from) {
          for (let e = 0; e < from; e++) {
            const j = who[e];
            const to = x[j] <= lb[j] + 1e-12 ? ub[j] : lb[j];
            const dx = to - x[j];
            x[j] = to;
            for (let i = byCol.start[j]; i < byCol.start[j + 1]; i++) v[byCol.at[i]] += dx * byCol.val[i];
          }
          this.basis.ftran(v, flip);
          for (let p = 0; p < m; p++) if (flip[p]) x[head[p]] -= flip[p];
        }
        const step = d[q] / alpha[q];
        if (step) for (let e = 0; e < count; e++) d[touched[e]] -= step * alpha[touched[e]];
        d[q] = 0;
        d[k] = -step;
        const move = (x[k] - target) / pivot;
        for (let p = 0; p < m; p++) if (y[p]) x[head[p]] -= move * y[p];
        x[q] += move;
        x[k] = target;
        // steepest-edge weights
        let edge = 0;
        for (let i = 0; i < m; i++) if (this.rho[i]) edge += (v[i] = this.rho[i]) * this.rho[i];
        this.basis.ftran(v, tau);
        for (let p = 0; p < m; p++) {
          const f = y[p] / pivot;
          if (f && p !== r) weight[p] = Math.max(1e-4, weight[p] - 2 * f * tau[p] + f * f * edge);
        }
        weight[r] = Math.max(1e-4, edge / (pivot * pivot));
        this.swap(r, q, y);
        // many ties in a row: nudge the prices apart, and tidy up at the end
        still = Math.abs(step) < 1e-12 ? still + 1 : 0;
        if (still > 30 && !this.nudged) {
          still = 0;
          this.nudged = this.c.slice();
          for (let j = 0; j < all; j++) {
            if (this.isBasic[j] || lb[j] === ub[j]) continue;
            const e = (1 + this.random()) * 1e-6 * (1 + Math.abs(this.c[j])) * (x[j] <= lb[j] + 1e-12 ? 1 : -1);
            d[j] += e;
            this.nudged[j] += e;
          }
        }
      }
      return leave('iterations');
    }

    // phase 1 brings the basis inside its bounds, phase 2 lowers the cost
    primal(maxIt, deadline) {
      const { n, m, x, lb, ub, y, alpha, touched, head, isBasic } = this;
      const all = n + m;
      const one = new Float64Array(all);
      const d1 = new Float64Array(all);
      const edge = new Float64Array(all).fill(1);
      let still = 0;
      let loose = false;
      let fresh = false;
      this.nudged = null;
      this.computeDuals();
      const leave = status => {
        this.computeDuals();
        return status;
      };
      for (let it = 0; it < maxIt; it++) {
        if ((it & 31) === 0 && Date.now() > deadline) return leave('time');
        if (this.basis.updates >= UPDATES) this.refactor();
        let outside = false;
        for (let p = 0; p < m; p++) {
          const s = this.infeas(p);
          one[head[p]] = s < 0 ? -1 : s > 0 ? 1 : 0;
          if (s) outside = true;
        }
        let d = this.d;
        if (outside) {
          this.computeDuals(one, d1);
          d = d1;
        }
        for (let p = 0; p < m; p++) one[head[p]] = 0;
        let q = -1;
        let best = 0;
        let many = 0;
        for (let j = 0; j < all; j++) {
          const t = d[j];
          if (isBasic[j] || (t <= DTOL && t >= -DTOL) || lb[j] === ub[j]) continue;
          if (t < 0 ? x[j] >= ub[j] - 1e-12 : x[j] <= lb[j] + 1e-12) continue;
          if (loose) {
            if (this.random() * ++many < 1) q = j; // stalled: any improving column, at random, breaks the cycle
          } else if (t * t > best * edge[j]) {
            best = (t * t) / edge[j];
            q = j;
          }
        }
        if (q < 0) {
          if (!fresh && this.basis.updates) {
            fresh = true;
            this.refactor();
            continue;
          }
          return leave(outside ? 'infeasible' : 'optimal');
        }
        const dir = d[q] < 0 ? 1 : -1;
        this.column(q, y);
        // how far it can go: a basic variable moves by -dir * y per unit
        let far = ub[q] - lb[q];
        let r = far < INF ? -2 : -1;
        let bound = 0;
        let big = 0;
        for (let p = 0; p < m; p++) {
          const a = -dir * y[p];
          if (Math.abs(a) < PIV) continue;
          const k = head[p];
          const at = x[k];
          const slack = PTOL * (1 + Math.abs(at));
          let to;
          // one that is outside its bounds stops at the bound it comes back to
          if (a > 0) to = outside && at < lb[k] - slack ? lb[k] : outside && at > ub[k] + slack ? INF : ub[k];
          else to = outside && at > ub[k] + slack ? ub[k] : outside && at < lb[k] - slack ? -INF : lb[k];
          if (to === INF || to === -INF) continue;
          const t = Math.max(0, (to - at) / a);
          if (t < far - 1e-12 || (t <= far + 1e-12 && Math.abs(a) > big)) {
            far = t;
            r = p;
            bound = to;
            big = Math.abs(a);
          }
        }
        if (r === -1) return leave(outside ? 'infeasible' : 'unbounded');
        if (r >= 0 && big < 1e-5 && this.basis.updates && !fresh) {
          fresh = true;
          this.refactor();
          continue;
        }
        fresh = false;
        still = far < 1e-12 ? still + 1 : 0;
        loose = still > 40;
        const move = dir * far;
        if (move) for (let p = 0; p < m; p++) if (y[p]) x[head[p]] -= move * y[p];
        if (r === -2) {
          x[q] = dir > 0 ? ub[q] : lb[q];
          this.iters++;
          continue;
        }
        x[q] += move;
        const count = this.row(r);
        const pivot = y[r];
        const step = this.d[q] / pivot;
        const w = edge[q] / (pivot * pivot);
        for (let e = 0; e < count; e++) {
          const j = touched[e];
          this.d[j] -= step * alpha[j];
          edge[j] = Math.max(edge[j], alpha[j] * alpha[j] * w);
        }
        const out = this.swap(r, q, y);
        this.d[q] = 0;
        this.d[out] = -step;
        edge[out] = Math.max(1, w);
        x[out] = bound;
        this.weight[r] = 1;
      }
      return leave('iterations');
    }

    // new bounds for a variable; reopt() works out what they do to the rest
    setBounds(j, lo, hi) {
      this.lb[j] = lo;
      this.ub[j] = hi;
      if (!this.isBasic[j])
        this.x[j] = Math.abs(this.d[j]) > DTOL ? this.rest(j) : Math.min(Math.max(this.x[j], lo), hi);
    }
    // every variable outside the basis sits at the bound its price asks for
    dualFeasible() {
      const { x, d, lb, ub, isBasic } = this;
      for (let j = 0; j < d.length; j++) {
        if (isBasic[j] || lb[j] === ub[j]) continue;
        if (d[j] < -DTOL ? x[j] < ub[j] - 1e-12 : d[j] > DTOL && x[j] > lb[j] + 1e-12) return false;
      }
      return true;
    }
    reopt(maxIt, deadline, stop) {
      this.computeBasics();
      return this.dual(maxIt, deadline, stop);
    }
    objective(c) {
      let v = 0;
      for (let j = 0; j < this.n; j++) v += c[j] * this.x[j];
      return v;
    }
    // how far the current x breaks a row or a bound
    residual() {
      let worst = 0;
      const { x } = this;
      for (const r of this.rows) {
        let v = 0;
        for (let k = 0; k < r.idx.length; k++) v += r.val[k] * x[r.idx[k]];
        v = (v - r.rhs) / r.scale;
        const size = 1 + Math.abs(r.rhs / r.scale);
        const e = r.sense === '<' ? v : r.sense === '>' ? -v : Math.abs(v);
        if (e > 1e-6 * size) worst = Math.max(worst, e / size);
      }
      for (let j = 0; j < this.n; j++) {
        const e = Math.max(this.lb[j] - x[j], x[j] - this.ub[j]);
        if (e > 1e-6 * (1 + Math.abs(x[j]))) worst = Math.max(worst, e);
      }
      return worst;
    }
  }

  return { LP };
})();
if (typeof module !== 'undefined') module.exports = NET_SIMPLEX;
