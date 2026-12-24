// Mixed-integer linear solver for the browser (no dependencies).
// Branch and bound over the linear programs of simplex.js: depth-first until a first solution, then best bound, with a
// time limit and the optimality gap reported.
//   opt.root is the solved relaxation of a problem that differs only in its bounds; every result carries its own.
//   opt.near is the same for a problem with the same rows but other bounds and costs: a head start, not an answer.
//   opt.onBest(answer) hears once about the best solution so far, if the search takes longer than opt.patience ms.
//   opt.above: give up once the cost is sure to end above this.
//   opt.start may hold a solution that is already known: the search only looks for better ones.
//   opt.rootCuts(x) may return extra valid rows, added at the root only when they are violated.
const NET_MILP = (() => {
  const { LP } = typeof NET_SIMPLEX !== 'undefined' ? NET_SIMPLEX : require('./simplex.js');
  const INF = Infinity;
  const ITOL = 1e-6; // how close to a whole number counts as whole

  class Problem {
    constructor() {
      this.n = 0;
      this.lb = [];
      this.ub = [];
      this.c = [];
      this.int = [];
      this.names = [];
      this.rows = [];
      this.row = []; // the row a variable was seen in last, and its place there
      this.place = [];
      this.sense = 'min';
      this.objConst = 0;
      this.count = 0;
    }
    addVar(o = {}) {
      const j = this.n++;
      this.lb.push(o.lb ?? 0);
      this.ub.push(o.ub ?? (o.bin ? 1 : INF));
      this.c.push(o.obj || 0);
      this.int.push(!!(o.int || o.bin));
      this.names.push(o.name || 'x' + j); // or a function that gives the name, for whoever wants to read it
      this.row.push(-1);
      this.place.push(0);
      return j;
    }
    // terms: array of [index, coef]; repeated indices are summed
    addRow(terms, sense, rhs, name = '') {
      const { row, place } = this;
      const at = this.count++;
      let idx = [];
      let val = [];
      let tiny = false;
      for (const [j, a] of terms) {
        if (!a) continue;
        if (row[j] === at) val[place[j]] += a;
        else {
          row[j] = at;
          place[j] = idx.length;
          idx.push(j);
          val.push(a);
        }
        if (Math.abs(val[place[j]]) <= 1e-13) tiny = true;
      }
      if (tiny) {
        idx = idx.filter((_, i) => Math.abs(val[i]) > 1e-13);
        val = val.filter(a => Math.abs(a) > 1e-13);
      }
      if (!idx.length) {
        const ok = sense === '<' ? 0 <= rhs + 1e-9 : sense === '>' ? 0 >= rhs - 1e-9 : Math.abs(rhs) < 1e-9;
        if (!ok) this.trivialInfeasible = (typeof name === 'function' ? name() : name) || 'an empty constraint';
        return -1;
      }
      this.rows.push({ idx, val, sense, rhs, name });
      return this.rows.length - 1;
    }
    addObj(j, c) {
      this.c[j] += c;
    }
  }

  /* ---------------- branch and bound ---------------- */
  function solve(P, opt = {}) {
    const t0 = Date.now(),
      timeLimit = opt.timeLimit ?? 20000,
      gapTol = opt.gap ?? 1e-6;
    // without any solution yet, a little over time beats coming back with nothing
    let deadline = t0 + timeLimit * (opt.inner ? 1 : 1.6);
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
    const above = opt.above == null ? INF : sgn * (opt.above - P.objConst) * cs;
    let root = opt.root;
    let st = 'optimal';
    if (opt.near) {
      root = opt.near.clone().change(P, cost);
      const tried = root.reopt(600, deadline, above);
      if (tried === 'above') return { status: 'above', time: Date.now() - t0, nodes: 0 };
      if (tried !== 'optimal') root = null; // it was not that near
    }
    if (!root) {
      root = new LP(P, cost);
      st = root.reopt(maxIt, deadline);
    }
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
    const intVars = [];
    for (let j = 0; j < P.n; j++) if (P.int[j]) intVars.push(j);
    // rows the caller holds back because there are many: add the ones the relaxed solution breaks, and repeat
    if (opt.rootCuts && !opt.root && !opt.near)
      for (let round = 0; round < 30; round++) {
        const rows = opt.rootCuts(root.x);
        if (!rows.length) break;
        root.addRows(rows);
        cuts += rows.length;
        if (root.reopt(maxIt, deadline) !== 'optimal') return out('time');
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
    // A choice that would cost more than the best solution leaves room for can be ruled out for good: that is what its
    // reduced cost in the root relaxation says. The room shrinks with every better solution.
    const lower = Float64Array.from(P.lb),
      upper = Float64Array.from(P.ub);
    const price = Float64Array.from(root.d.slice(0, P.n));
    const side = intVars.map(j =>
      root.isBasic[j] ? 0 : root.x[j] <= root.lb[j] + 1e-9 ? -1 : root.x[j] >= root.ub[j] - 1e-9 ? 1 : 0,
    );
    let ruledFor = INF;
    const rule = () => {
      if (!(incObj < ruledFor)) return;
      ruledFor = incObj;
      const room = incObj - rootObj + 1e-9 * Math.abs(incObj);
      intVars.forEach((j, i) => {
        if (side[i] < 0 && price[j] > room) upper[j] = Math.min(upper[j], Math.max(lower[j], root.lb[j]));
        if (side[i] > 0 && -price[j] > room) lower[j] = Math.max(lower[j], Math.min(upper[j], root.ub[j]));
      });
    };
    const groupOf = new Map();
    for (const g of P.groups || []) for (const j of g) groupOf.set(j, g);
    // Look around the best solution: hold most of its choices and search what is left, which takes a moment and often
    // finds a better one. Two ways take turns: free the choices where the relaxation disagrees with it, or free a random
    // handful of groups (whole customers, say, that may trade places) and every choice outside the groups now and then.
    let nextLook = 4;
    let lookEvery = 8;
    let share = 0.25; // of the groups, freed at a time
    let looks = 0;
    let spent = 0;
    // a third of the time goes to this, and more early on while the best solution is still far from the bound
    const allowance = () =>
      0.3 * (Date.now() - t0) + (incObj - rootObj > 0.02 * Math.abs(incObj) ? 0.2 * timeLimit : 0);
    const groups = P.groups || [];
    let seed = 12345; // deterministic, so runs repeat
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lookAround = x => {
      const free = new Uint8Array(P.n);
      const mixed = groups.length > 3 && looks++ % 3 > 0;
      if (mixed) {
        for (const g of groups) {
          // customers the best solution leaves short are always worth another try
          const idle = !g.some(j => inc[j] > 0.5);
          if (idle || random() < share) for (const j of g) free[j] = 1;
        }
        if (looks % 6 === 0) for (const j of intVars) if (!groupOf.has(j)) free[j] = 1;
      } else for (const j of intVars) if (Math.abs(x[j] - inc[j]) >= 0.1) free[j] = 1;
      const lb = lower.slice();
      const ub = upper.slice();
      let count = 0;
      for (const j of intVars)
        if (!free[j]) lb[j] = ub[j] = inc[j];
        else if (lb[j] < ub[j]) count++;
      if (!count || (!mixed && count > 0.7 * intVars.length)) return;
      const near = solve(Object.assign(Object.create(Object.getPrototypeOf(P)), P, { lb, ub }), {
        root: root.clone(),
        start: inc,
        gap: gapTol,
        nodeLimit: 100,
        inner: true,
        timeLimit: Math.max(20, Math.min(600, (deadline - Date.now()) / 5)),
      });
      if (mixed) share = near.status === 'optimal' ? Math.min(0.8, share * 1.15) : Math.max(0.05, share * 0.8);
      if (!near.x) return;
      let v = 0;
      for (let j = 0; j < P.n; j++) v += cost[j] * near.x[j];
      if (v < incObj - 1e-9 * Math.abs(incObj)) {
        lookEvery = 4;
        incObj = v;
        inc = near.x;
      } else lookEvery = Math.min(100, lookEvery * 1.3);
    };
    // node = {bnds: [[j, lo, hi], ...], bound, depth}
    let open = [{ bnds: [], bound: rootObj, depth: 0 }];
    const absTol = 1e-9;
    let branched = false; // the last node of the list is a child of the one just solved
    let plunge = 0;
    let status = 'optimal',
      lp = root.clone();
    let passed = INF; // the lowest bound among branches dropped for promising less than the tolerance
    while (open.length) {
      if (inc) deadline = t0 + timeLimit;
      if (Date.now() > deadline || nodes >= nodeLimit) {
        status = 'limit';
        break;
      }
      // depth-first until a solution exists, then best bound (with ties to depth)
      const dive = !inc || opt.inner;
      let pick = open.length - 1;
      if (!dive) {
        let bb = INF;
        for (let i = 0; i < open.length; i++)
          if (
            open[i].bound < bb - 1e-12 ||
            (Math.abs(open[i].bound - bb) <= 1e-12 && open[i].depth > open[pick].depth)
          ) {
            bb = open[i].bound;
            pick = i;
          }
        // stay in the branch just made while it is about as promising: its answer is only a few steps away
        const next = open[open.length - 1];
        if (branched && plunge < 12 && next.bound <= bb + 0.3 * (incObj - bb)) {
          pick = open.length - 1;
          plunge++;
        } else plunge = 0;
      }
      branched = false;
      const node = open[pick];
      open[pick] = open[open.length - 1];
      open.pop();
      if (node.bound > above) continue;
      if (inc && node.bound >= incObj - Math.max(absTol, gapTol * Math.abs(incObj))) {
        passed = Math.min(passed, node.bound);
        continue;
      }
      nodes++;
      if (inc && opt.onBest && Date.now() - t0 > opt.patience) {
        const bound = open.reduce((low, o) => Math.min(low, o.bound), Math.min(node.bound, passed, incObj));
        opt.onBest({ x: inc.slice(), obj: realObj(inc), gap: (incObj - bound) / Math.max(1e-9, Math.abs(incObj)) });
        opt.onBest = null;
      }
      // warm start: the previous node's basis stays dual feasible when bounds change
      const want = new Map();
      for (const [j, lo, hi] of node.bnds) want.set(j, [lo, hi]);
      rule();
      if (node.bnds.some(([j, lo, hi]) => lo > upper[j] || hi < lower[j])) continue;
      const setAll = L => {
        for (const j of intVars) {
          const w = want.get(j),
            lo = w ? Math.max(w[0], lower[j]) : lower[j],
            hi = w ? Math.min(w[1], upper[j]) : upper[j];
          if (L.lb[j] !== lo || L.ub[j] !== hi) L.setBounds(j, lo, hi);
        }
      };
      const it0 = lp.iters;
      setAll(lp);
      const stop = Math.min(above, inc ? incObj - Math.max(absTol, gapTol * Math.abs(incObj)) : INF);
      let s = lp.reopt(maxIt, deadline, stop);
      if ((s === 'optimal' && lp.residual() > 1e-5) || s === 'iterations' || s === 'unbounded') {
        lp = root.clone();
        setAll(lp);
        s = lp.reopt(maxIt, deadline, stop);
      }
      iters += Math.max(0, lp.iters - it0);
      if (s === 'above') passed = Math.min(passed, stop);
      if (s === 'infeasible' || s === 'above') continue;
      if (s !== 'optimal') {
        if (s === 'time') {
          status = 'limit';
          open.push(node);
          break;
        }
        continue;
      }
      const obj = lp.objective(cost);
      const j = frac(lp);
      if (j < 0) {
        accept(lp);
        continue;
      }
      if (obj >= stop) {
        passed = Math.min(passed, obj);
        continue;
      }
      if (inc && !opt.inner && nodes >= nextLook && spent < allowance()) {
        const from = Date.now();
        lookAround(lp.x);
        spent += Date.now() - from;
        nextLook = nodes + lookEvery;
      }
      branched = true;
      // One of several. On the way down to a solution, take the likeliest; after that, split the candidates in two halves
      // instead of asking yes or no about one of them.
      const left = (groupOf.get(j) || []).filter(i => lp.ub[i] > 0.5);
      if (left.length > 2) {
        left.sort((a, b) => lp.x[b] - lp.x[a] || lp.d[a] - lp.d[b]);
        const child = bnds => ({ bnds: [...node.bnds, ...bnds], bound: obj, depth: node.depth + 1 });
        const none = half => child(left.filter((_, i) => i % 2 === half).map(i => [i, 0, 0]));
        if (dive) open.push(child([[left[0], 0, 0]]), child([[left[0], 1, 1]]));
        else open.push(none(0), none(1));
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
    }
    let openBound = Math.min(incObj, passed);
    for (const o of open) openBound = Math.min(openBound, o.bound);
    if (!inc) return out(status === 'limit' ? 'time' : 'infeasible');
    const best = realObj(inc),
      bound = (sgn * openBound) / cs + P.objConst;
    const gap = Math.abs(best - bound) / Math.max(1e-9, Math.abs(best));
    return out(status === 'limit' && gap > gapTol ? 'feasible' : 'optimal', {
      obj: best,
      x: inc,
      bound,
      gap,
      rootBound: (sgn * rootObj) / cs + P.objConst,
      root,
    });
  }

  return { Problem, solve };
})();
if (typeof module !== 'undefined') module.exports = NET_MILP;
