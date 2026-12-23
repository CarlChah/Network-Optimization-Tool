const test = require('node:test');
const assert = require('node:assert/strict');
const { LP } = require('../src/simplex.js');
const { Problem, solve } = require('../src/solver.js');

let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const whole = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));

// random rows and bounds of every kind, also ones without a solution
function randomProblem(n, m, density, int) {
  const P = new Problem();
  for (let j = 0; j < n; j++) {
    const lb = random() < 0.2 ? -whole(1, 5) : 0;
    P.addVar({ obj: whole(-9, 20), lb, ub: lb + whole(0, int ? 3 : 12), int });
  }
  for (let i = 0; i < m; i++) {
    const terms = [];
    for (let j = 0; j < n; j++) if (random() < density) terms.push([j, whole(-4, 9)]);
    P.addRow(terms, '<>='[whole(0, int ? 1 : 2)], whole(0, 3 * n));
  }
  return P;
}
const cost = (P, x) => P.c.reduce((t, c, j) => t + c * x[j], 0);
const holds = (P, x) =>
  P.rows.every(r => {
    const v = r.idx.reduce((t, j, k) => t + r.val[k] * x[j], 0);
    return r.sense === '<' ? v <= r.rhs + 1e-6 : r.sense === '>' ? v >= r.rhs - 1e-6 : Math.abs(v - r.rhs) <= 1e-6;
  }) && P.lb.every((lb, j) => x[j] >= lb - 1e-6 && x[j] <= P.ub[j] + 1e-6);

test('a linear program ends at a point that its own prices prove best', () => {
  let solved = 0;
  for (let t = 0; t < 400; t++) {
    const P = randomProblem(whole(3, 40), whole(2, 25), 0.3, false);
    if (P.trivialInfeasible) continue;
    const lp = new LP(P, P.c);
    const status = lp.reopt(1e5, Infinity);
    if (status === 'infeasible') continue;
    assert.equal(status, 'optimal');
    assert.ok(holds(P, lp.x));
    // prices and slacks: whatever is not at a bound costs nothing to move, the rest would only cost more
    lp.d.forEach((d, j) => {
      if (d > 1e-6) assert.ok(lp.x[j] <= lp.lb[j] + 1e-6);
      if (d < -1e-6) assert.ok(lp.x[j] >= lp.ub[j] - 1e-6);
    });
    solved++;
  }
  assert.ok(solved > 100);
});

test('small whole-number problems match trying every combination', () => {
  let solved = 0;
  let without = 0;
  for (let t = 0; t < 150; t++) {
    const P = randomProblem(5, whole(1, 4), 0.7, true);
    if (P.trivialInfeasible) continue;
    let best = Infinity;
    const x = P.lb.slice();
    const every = j => {
      if (j === P.n) {
        if (holds(P, x)) best = Math.min(best, cost(P, x));
        return;
      }
      for (x[j] = P.lb[j]; x[j] <= P.ub[j]; x[j]++) every(j + 1);
      x[j] = P.lb[j];
    };
    every(0);
    const R = solve(P);
    if (best === Infinity) {
      assert.equal(R.status, 'infeasible');
      without++;
    } else {
      assert.equal(R.status, 'optimal');
      assert.ok(holds(P, R.x));
      assert.ok(Math.abs(R.obj - best) < 1e-6, `${R.obj} is not ${best}`);
      // told that close is good enough, it says how close, and that is never better than the truth
      const near = solve(P, { gap: 0.2 });
      assert.ok(holds(P, near.x) && near.obj >= best - 1e-6);
      assert.ok(near.bound <= best + 1e-6, `${near.bound} is above ${best}`);
      assert.ok(Math.abs(near.obj - near.bound) <= 0.2 * Math.abs(near.obj) + 1e-6);
      solved++;
    }
  }
  assert.ok(solved > 50 && without > 5);
});

test('changing bounds and adding rows gives the same answer as starting over', () => {
  for (let t = 0; t < 60; t++) {
    const P = randomProblem(20, 10, 0.3, false);
    if (P.trivialInfeasible) continue;
    const lp = new LP(P, P.c);
    lp.reopt(1e5, Infinity);
    for (let k = 0; k < 5; k++) {
      const j = whole(0, P.n - 1);
      P.ub[j] = Math.max(P.lb[j], P.ub[j] - whole(0, 4));
      lp.setBounds(j, P.lb[j], P.ub[j]);
    }
    P.addRow(
      [0, 3, 7, 11].map(j => [j, whole(1, 5)]),
      '<',
      whole(5, 30),
    );
    lp.addRows(P.rows.slice(-1));
    const status = lp.reopt(1e5, Infinity);
    const anew = new LP(P, P.c);
    assert.equal(status, anew.reopt(1e5, Infinity));
    if (status === 'optimal') assert.ok(Math.abs(lp.objective(P.c) - anew.objective(P.c)) < 1e-5);
  }
});

test('a problem with nothing to stop it is reported, not solved', () => {
  const P = new Problem();
  const x = P.addVar({ obj: -1 });
  const y = P.addVar({ obj: 1 });
  P.addRow(
    [
      [x, 1],
      [y, -1],
    ],
    '<',
    4,
  );
  P.c[y] = 0.5;
  assert.equal(solve(P).status, 'unbounded');
  P.ub[y] = 10;
  assert.ok(Math.abs(solve(P).obj + 9) < 1e-9);
});
