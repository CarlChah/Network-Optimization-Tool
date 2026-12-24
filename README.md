# Network Optimization Tool

**[Open the live tool](https://carlchah.github.io/Network-Optimization-Tool/)**

Which warehouses should run, where should the next one go, and when? This tool answers that on a live map. Pick a network or bring your own, say what may change and what matters most, and it finds the best plan, usually in under a second. Then ask it the questions a board would ask, and run the plan day by day to see if it holds.

It is one page that runs entirely in the browser. No account, no server, nothing to install.

Six made-up networks to start from: pallets across North America, Europe with its customs borders, a regional distributor, a growing brand, a national retailer with chilled food, and an online shop that ships parcels.

New to it? Press **Show me around**. Nine short stops let you try each part on a sample network, and put everything back afterwards.

![Today's network turns into the best one while the cost counts down](docs/opening.gif)

## Questions it answers

| Question | What you get |
|---|---|
| Which network is best? | Sites to open, extend, close and keep, who serves whom, and what it saves. A switch on the map shows today's network next to it |
| How many sites do we need? | The cost of running one more or one fewer |
| Why this site, why not that one? | Click a site: what it saves and adds, and what would have to change for the answer to turn |
| Where should new sites go? | The best spots anywhere on the map, tested against your own candidates |
| Is it worth doing, and what does waiting cost? | Changing nothing, one move, a step-by-step plan, all at once and renting, next to each other: investment, payback by month, value over the coming years, what is left of it if the assumptions are wrong, and the most each new site may cost |
| When should we make each move? | A yearly plan with demand growth, inflation, investment and a limit on moves per year |
| What do speed and carbon cost? | The price of each step towards faster or greener delivery |
| Own, automate or rent? | How to run each site, and from what volume each way pays |
| Which orders share a truck? | The actual delivery rounds on the map, stop by stop, what they save, and the network planned with them |
| Does it work day to day? | A live run with random orders, late trucks and stock. Take a warehouse down and watch |
| Will it hold up? | 200 random futures, and what losing any site or source would cost |
| Do we depend on one country? | What a stop of the largest foreign origin would cost, and whether buying less there, extra stock or neither is the cheapest answer at the risk you expect |
| What could change the answer? | Every assumption 20% lower and higher, and what sticking to the plan would then cost |

![A year played day by day, with a warehouse taken down in May](docs/live-run.jpg)

![The best plan on the map, with its cost, investment, service and risk below](docs/screenshot.jpg)

## What if

One click tries the situations companies plan for now: new tariffs, bringing production closer, the main source stopping, a fuel shock, a storm in peak season, scarce labor, falling demand, buying a competitor, a price on carbon. Or build your own from demand, freight, labor, outage, storm and tariff events, for the whole year or a few months.

You can also type a change: `close Chicago`, `why not Memphis`, `demand +20% in Dallas`, `at most 4 sites`, `90% within 2 days`.

## A brief for the meeting

**Export plan** writes a two-page brief as a PDF: what to do, what it saves and where that comes from, the moves year by year, how the plan does in 200 random futures, what happens if a site or source goes down, which assumptions could change the answer, and what the numbers rest on. The same plan is also available as a workbook, down to every lane.

![The two pages of the decision brief](docs/brief.jpg)

## Your own data

Three short tables are enough: **customers** with their demand, **sites** with their capacity, and **sources**. A city name is enough, for the position and as the name. Drop an Excel workbook or CSV files on the page, or paste cells straight from a spreadsheet.

Everything you leave out gets a stated default, and the tool lists what it filled in before you use it. Optional tables cover products, transport, duties, agreed lane rates, building sizes and the months of the year. Mistakes are named with their table, column and row, and how to fix them. Files are read in your browser and never leave your computer.

The tool shows every column it reads, with an example. It can also hand you an empty workbook, or one filled with the map on screen.

## What the model covers

It is one mixed-integer program that picks the sites, their size, how each one is run, the sources and every flow at the same time.

- **Costs:** running, opening and closing sites, handling, freight in and out, stock at the sites and in transit, duties and border fees, purchase price differences, source contracts, lost sales.
- **Freight as it is charged:** trucks and rail per vehicle, part loads and express per unit with a minimum charge, parcels by distance zone. Small orders pay for the empty part of the truck, so delivery frequency matters. Agreed rates replace the formula on their lanes.
- **Stock that depends on the network:** a product stands for many articles, each reordered every few weeks with a safety stock of its own at every site. So a wide range, more sites and longer supply lines all tie up more money. The samples come out at 30 to 36 days of stock; the [median company reports 40](https://www.apqc.org/what-we-do/benchmarking/open-standards-benchmarking/measures/field-finished-goods-inventory-days).
- **Rules:** capacity with room to spare, number of sites, largest share through one site, one site per customer, least volume per site, contract minimums, products per site, delivery promises, closed lanes, direct shipping from the source.
- **Three ways to run a site:** your own building, the same building automated (more investment, less labor per unit), or a contract warehouse (a small yearly fee, a price per unit, nothing to build). The plan can mix them, and shows from what volume each one pays.
- **Scope:** redesign everything, only add sites, or only consolidate the ones you have.

![Customers who share a truck, stop by stop, and what that saves](docs/rounds.jpg)

![Five years of moves with their investment](docs/roadmap.jpg)

## How far to trust it

- The solver is written from scratch in JavaScript: a sparse revised simplex, with branch and bound and local search on top. It proves its plan is within 0.01% of the best possible (0.05% when every customer must have a single site), or shows the gap that is left. A network with 100 customers and 20 possible sites takes a second or two. If a search needs longer, the best plan so far is on screen after about a second while it goes on.
- Safety stock does not grow in a straight line, so that proof holds for a close straight-line stand-in. The plan then defends itself at the true cost: one site less, one more, and each site against its nearest alternatives. In 240 random networks this found the cheapest of every possible combination of sites each time, and one of the tests repeats that check.
- Random networks were also solved with [HiGHS](https://highs.dev), an established open-source solver: every plan this tool calls proven came out the same there, within that tolerance.
- The live run is a separate day-by-day simulation with random orders and delays, so it checks the plan instead of repeating it. On the sample networks 90 to 96% of units arrive on time, with stock within 4% of what the plan expects.
- Over several years, a site that is full rents space next door at 50% more per unit, and a new site takes six months to work. Both are planning assumptions, not measured values, and can be changed in Setup.
- Distances are straight lines times 1.2, not road routes.
- The sample networks are made up. Truck costs start from the American Transportation Research Institute's cost per mile, and emissions from the US EPA's SmartWay factors. All of it can be edited.
- It suits networks of up to roughly 100 customers and 20 candidate sites.

## Run it

Open `index.html`, or serve the folder. To change the tool, edit `src/` and rebuild:

```bash
node build.js    # writes index.html
npm test         # Node 20 or newer, no packages to install
```

| File | What it holds |
|---|---|
| `src/model.js` | The model: goals, events, costs, rules, the monthly run and the plain-language explanations |
| `src/simplex.js` | Linear programs: a sparse revised simplex |
| `src/solver.js` | Whole-number decisions on top of that: branch and bound with local search |
| `src/rounds.js` | Delivery rounds: which customers share a truck, in which order |
| `src/analysis.js` | New locations, random futures, knock-outs, sensitivity, trade-offs, cost to serve |
| `src/decision.js` | The coming years: when to make each move, what the options are worth and what waiting costs |
| `src/simulate.js` | The day-by-day run |
| `src/template.js`, `src/validate.js`, `src/xlsx.js` | Your own data: tables, checks, Excel and CSV |
| `src/study.js` | Opening a saved study: rebuilt field by field, so a file from someone else can only bring text and numbers |
| `src/map.js`, `src/charts.js` | The map and the charts |
| `src/brief.js`, `src/paper.js` | The decision brief, and the small PDF writer behind it |
| `src/page/` | The page: start screen, guided tour, questions, controls, dashboards, tables, command line |
| `src/samples.js`, `src/cities.js`, `src/states.js` | The sample networks, and the cities and US states the tool knows |
| `data/basemap.json` | Outlines from Natural Earth and the US Census Bureau (public domain), built by `scripts/make-basemap.js` |
