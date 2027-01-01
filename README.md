# Network Optimization Tool

[![Tests](https://github.com/CarlChah/Network-Optimization-Tool/actions/workflows/test.yml/badge.svg)](https://github.com/CarlChah/Network-Optimization-Tool/actions/workflows/test.yml)

**[Open the live tool](https://gehirn.cc/network)**, or download [`index.html`](index.html) and open it in a browser.

**Built for a manufacturer, retailer or distributor whose freight costs keep rising, or whose tariffs just changed, and who has to decide which warehouses to open, close or move.** Bring last year's shipments, and it tells you what to do first, what that takes, when it pays back, and what every month of waiting costs.

![Four questions first, then the best network, what a change does to it, and whether it is worth the money](docs/opening.gif)

It is one page that runs entirely in the browser. No account, no server, nothing to install, and your files never leave your computer.

## What an answer looks like

A manufacturer serves 45 markets from three warehouses, and freight just went up 20%. This is the North American network, a made-up company, with nothing changed: open the tool, pick **North America** and **Freight keeps going up**, and take the rest as it is.

| You ask | The tool answers |
|---|---|
| What if we do nothing? | The network costs $102.6M a year now and $132.6M by year 5, and the warehouses are full from year 2 |
| What can we win without building anything? | $5.1M a year, by delivering and restocking differently and sharing trucks |
| What should we do first? | Open Harrisburg and Dallas now, and Toronto in year 2 |
| What does it take? | $4.5M, back after 11 months, and worth $38.1M over 5 years in today's money |
| Will customers notice? | 83% of demand arrives within two days, where today's network would manage 50% |
| And if we are wrong? | With demand and freight 20% lower, moves at twice the cost and everything a year late, $9.6M is still left |
| Can it wait? | Every month costs $778k |

These figures are worked out again by one of the [tests](test/readme.test.js), so they stay what the tool says.

## Why a business needs this now

- In a [2026 survey of 306 US manufacturing logistics leaders](https://factoryinvestigator.com/manufacturer-warehouse-network-survey-2026/), 88% expect their warehouse footprint to change within 18 months, and 75% say their network grew over time rather than being designed.
- In [KPMG's 2026 survey of 462 large companies](https://kpmg.com/kpmg-us/content/dam/kpmg/corporate-communications/pdf/2026/US%20procurement_supply%20chain%20survey_2026.pdf), 33% plan to rearrange their networks because of tariffs, and transport and logistics are the place where value leaks away most.
- By [Bain's estimate](https://bain.com/insights/are-your-distribution-and-transportation-costs-out-of-control) (2018), a company with an inefficient network can take 10 to 25% out of its distribution costs.

The decision is large, hard to undo, and usually waits for a study. This tool gives a first answer the same day, with every assumption in view.

## From a problem to a decision

**1. Say what you want to test.** Before anything is worked out, the tool asks four things on a full screen: where you sell, what is going on, what you want to know and what matters most.

- **Where:** the whole world, Asia, Europe, North America, South America, or one of ten countries. Each has its own cities, plants, costs, duties and, where there is water in between, ships. Or bring your own data.
- **What is going on:** freight keeps going up, tariffs just changed, space is running out, customers want it faster, you bought a competitor, costs have to come down, or one stop would hurt too much. Each one sets the rest up for you.

![The setup: what is going on?](docs/setup.jpg)

Then everything you asked is answered side by side under the map, in a line each. Open one to see what is behind it. Your choices stay on the left, where you can change them or try something else, and after every change the tool marks what it did: each number with its difference, and the answers that are no longer the same.

![The best plan on the map, and the answers to what was asked below it](docs/screenshot.jpg)

**2. Bring last year's shipments.** An Excel or CSV export from the transport or order system is enough, as it comes. More on that [below](#your-own-data).

**3. Take what needs no building first.** The tool works out what today's warehouses can still give: serving customers from the right one, letting neighbors share a truck, delivering less often, restocking in smaller lots, dropping the slowest articles. Each counts on top of the one before, so nothing is counted twice, and you untick what your customers or suppliers would not accept. Then it shows what new warehouses add to that. In the British and Indian networks, running the present warehouses better is worth more than moving any.

![What today's warehouses can still give, one step on top of the other, and what new warehouses add](docs/right-away.jpg)

If a tariff is what brought you here, one more question comes first: **pay it, switch suppliers or move?** The tool shows the bill if you keep buying as before, whom to buy from instead, the most a new supplier may ask before that stops paying, and from what tariff on it is worth the trouble. On the North American sample, switching takes a quarter off the bill without touching a warehouse; on the European one, more than half.

![What a new tariff costs if you keep buying, switch suppliers or also move warehouses](docs/tariff.jpg)

**4. See if it is worth doing.** Changing nothing, the best single move, a step-by-step plan, everything at once, and renting instead of building stand next to each other, with the investment, the payback month by month and the value over the coming years. Then the questions that decide it: what today's network costs if nothing changes, what is left when demand or freight comes out 20% lower, the moves cost double or everything runs a year late, and the most each new warehouse may cost before another place is better. It also puts a price on your own pace: what making two moves a year costs against making them all at once. For sales it names the customers who get their orders later and has you tell them first; for finance it says how much more or less money sits in stock.

![Is it worth doing? The options, their payback and the cost of waiting](docs/decision.jpg)

**5. Take it to the meeting.** **Present it** plays the decision full screen: today's network, what happens if nothing changes, each step on the map in the year it is taken, the money, and what is left of it if the assumptions are wrong. It runs by itself or with the arrow keys, and every number in it comes from the plan on screen.

![The decision as a short show: one step on the map, what it costs and what it brings](docs/present.jpg)

**Export plan** writes what you send before and leave behind after:

- **An email with the proposal** in a few short paragraphs: the proposal, what doing nothing costs, what is left if the numbers come out worse, and what you need a yes for. Change it, copy it, send it.
- **A brief** of three pages as a PDF. The first page is the decision: what to do, what it takes, when the money is back and what the alternatives are. The other two hold the dated next steps, where the saving comes from, what could go wrong, and what the numbers rest on.
- **Slides** with the same story for PowerPoint. Nothing on them is a picture: the titles, tables, charts and the map can all be edited.
- **A business case** for finance in Excel, year by year and with live formulas. Change the discount rate, the tax rate, the share of the savings you believe in or the size of an overrun, and see what is left.

The plan itself is also available as a workbook, down to every lane.

**6. Get real prices.** **Request for quotes** writes an Excel file with what warehouse providers and carriers need to know: volumes, stock, trucks and deliveries for each new warehouse, and every lane with its yearly loads. They fill in the yellow cells. Drop their answers on the page, and the plan is worked out again with real prices: which offers to take, the most each one may ask, and the cheapest carrier on every lane.

![Four quotes in one table: what each one saves and the most it may ask](docs/offer.jpg)

**7. Keep it right.** A network plan is usually made once and then ages. Drop in the newest shipments, and the tool says whether the plan still holds: how volume, customers and freight prices on the same lanes have moved, which warehouses opened or closed since, and what sticking to the plan costs against the best one now. Three months are enough, since the season is taken into account. It also says when to look again, such as when volume grows by 20% or freight by 40%, and what to do then.

![Newer shipments against the plan made before: it still holds, and when to look again](docs/hold.jpg)

![The first page of the decision brief, and two of the slides](docs/brief.jpg)

New to it? Press **Show me around**. Nine short stops let you try each part on a sample network, and put everything back afterwards.

## Questions it answers

| Question | What you get |
|---|---|
| Which warehouses should we run? | What to open, extend, close and keep, who serves whom, and what it saves. A switch on the map shows today's network next to it |
| Is it worth the money? | The options next to each other with their investment, payback and value, what waiting costs, and what is left if the assumptions are wrong |
| When should we make each move? | A yearly plan with demand growth, inflation, investment and a limit on moves per year |
| What can we save without moving? | What better use of today's warehouses saves, what it asks of customers and suppliers, which customers to move first, and what new warehouses still add on top |
| How many warehouses do we need? | The cost of running one more or one fewer |
| Where else could a warehouse go? | The best spots anywhere on the map, tested against your own candidates |
| Own, automate or rent? | How to run each warehouse, and from what volume each way pays |
| Can customers share a truck? | The actual delivery rounds on the map, stop by stop, what they save, and the network planned with them |
| What does faster or greener cost? | The price of each step towards faster or greener delivery |
| What would a tariff cost us? | What it costs if you keep buying as before, whom to buy from instead and what that saves, from what tariff on it pays, and whether the tariff changes which warehouses are best |
| What if we have a bad year? | 200 random futures, and what losing any warehouse or source would cost |
| Do we depend on one country? | What a stop of the largest foreign origin would cost, and whether buying less there, extra stock or neither is the cheapest answer at the risk you expect |
| What could change the answer? | Every assumption 20% lower and higher, and what sticking to the plan would then cost |
| Does it work day to day? | A live run with random orders, late trucks and stock. Take a warehouse down and watch |
| Is this offer any good? | Type in what a warehouse provider asks: take it or not, the most it may ask before the plan is better off without it, and several quotes next to each other. Works for a warehouse you run today too |
| Does the plan still hold? | An earlier plan against newer shipments: what changed, what sticking to it costs, and how far volume and freight may move before other warehouses are better |

Click a warehouse to see why it is in the plan or not, what it saves and adds, and what would have to change for the answer to turn. Customers can be colored by how the change touches them: who gets another warehouse, and whose orders arrive earlier or later.

![A year played day by day, with a warehouse taken down in May](docs/live-run.jpg)

## What if

One click tries the situations companies plan for now: new tariffs, bringing production closer, the main source stopping, a fuel shock, a storm in peak season, scarce labor, falling demand, buying a competitor, a price on carbon. Or build your own from demand, freight, labor, outage, storm and tariff events, for the whole year or a few months.

You can also type a change: `close Chicago`, `why not Memphis`, `demand +20% in Dallas`, `at most 4 warehouses`, `90% within 2 days`.

## Your own data

**Last year's shipments are enough.** One row per shipment, in any order and with any column names:

| Needed | Helps if you have it |
|---|---|
| The warehouse it left from | The day, for the seasons of the year |
| Where it went: a city, a US, Canadian or British postal code, or an address in one line | What the carrier charged, to set freight prices to yours |
| How much: pallets, cartons, units, or the weight | The city of the warehouse, when its name does not say it |

Customers, today's warehouses and how the year runs come out of the file. The tool adds the warehouse markets worth looking at for a new warehouse, at the rents and wages of each place, lists everything it assumed, and asks what a shipment file cannot say, such as where the goods come from and what a pallet of them is worth. Write “Long Beach, CA from China”, and duties and tariffs count for them. 200,000 rows are read in about two seconds.

Money can be in US, Canadian or Australian dollars, euros, British pounds or Swiss francs. The tool takes the currency from the file or from the country of the customers, lets you change it, and converts the planning values it fills in at the [Federal Reserve's rates](https://www.federalreserve.gov/releases/h10/current/) of December 18, 2026.

**Then it checks itself against last year's bills.** It works out what today's network should cost and puts that next to what you paid for freight and for warehouses. Where the two differ, prices are set so that today's network costs what it really did, and every saving is measured from there.

![A shipment file, what was read from it, and the check against last year's bills](docs/upload.jpg)

No file at hand? Press **See it with an example**.

**For more detail** there are three short tables: customers with their demand, sites with their capacity, and sources. Optional ones cover products, transport, duties, agreed lane rates, building sizes, quotes from warehouse providers and the months of the year. The tool shows every column it reads with an example, and hands you a workbook to fill in. What you leave out gets a stated default, and mistakes are named with their table, column and row. Distances and freight prices are in miles for networks in the US and the UK and in kilometers elsewhere, on the page and in the files, and one click changes it.

## What the model covers

It is one mixed-integer program that picks the warehouses, their size, how each one is run, the sources and every flow at the same time.

- **Costs:** running, opening and closing warehouses, handling, freight in and out, stock at the warehouses and in transit, duties and border fees, purchase price differences, source contracts, lost sales.
- **Freight as it is charged:** trucks and rail per vehicle, part loads and express per unit with a minimum charge, parcels by distance zone. Small orders pay for the empty part of the truck, so delivery frequency matters. Agreed rates replace the formula on their lanes. Where there is water in between, goods go by container, by shared container or by air.
- **Stock that depends on the network:** a product stands for many articles, each reordered every few weeks with a safety stock of its own at every warehouse. So a wide range, more warehouses and longer supply lines all tie up more money. The samples come out at 29 to 45 days of stock; the [median company reports 40](https://www.apqc.org/what-we-do/benchmarking/open-standards-benchmarking/measures/field-finished-goods-inventory-days).
- **Leases:** a warehouse you are bound to cannot close before its lease ends. The yearly plan works around it and dates the notice.
- **Rules:** capacity with room to spare, number of warehouses, largest share through one warehouse, one warehouse per customer, no customer left out unless you allow it, least volume per warehouse, contract minimums, products per warehouse, delivery promises, closed lanes, direct shipping from the source.
- **Three ways to run a warehouse:** your own building, the same building automated (more investment, less labor per unit), or a contract warehouse (a small yearly fee, a price per unit, nothing to build). The plan can mix them, and shows from what volume each one pays. Real quotes take the place of the assumed contract price.
- **Scope:** redesign everything, only add warehouses, or only consolidate the ones you have.

![Customers who share a truck, stop by stop, and what that saves](docs/rounds.jpg)

![Five years of moves with their investment](docs/roadmap.jpg)

## How far to trust it

- The solver is written from scratch in JavaScript: a sparse revised simplex, with branch and bound and local search on top. It proves its plan is within 0.01% of the best possible (0.05% when every customer must have a single warehouse), or shows the gap that is left. A network with 100 customers and 20 possible warehouses takes a second or two. If a search needs longer, the best plan so far is on screen after about a second while it goes on.
- Safety stock does not grow in a straight line, so that proof holds for a close straight-line stand-in. The plan then defends itself at the true cost: one warehouse less, one more, and each warehouse against its nearest alternatives. In 240 random networks this found the cheapest of every possible combination of warehouses each time, and one of the tests repeats that check.
- Random networks were also solved with [HiGHS](https://highs.dev), an established open-source solver: every plan this tool calls proven came out the same there, within that tolerance.
- The live run is a separate day-by-day simulation with random orders and delays, so it checks the plan instead of repeating it. On most of the sample networks 90 to 97% of units arrive on the planned day, with stock within 5% of what the plan expects. Where much comes by sea it is less: 83% on the global network and 88% on the Asian one, with 8 to 12% less stock.
- Over several years, a warehouse that is full rents space next door at 50% more per unit, and a new warehouse takes six months to work. Both are planning assumptions, not measured values, and can be changed under Rules.
- What you leave out of your own data gets a planning value, listed before you use it. Unless you say otherwise, a warehouse costs $350,000 a year plus $7 per pallet of capacity to run and $400,000 plus $9 to open, and handling a pallet costs $7. Smaller units cost less in proportion. These are assumptions, not quotes, so put your own in before you sign anything.
- In the US those running and handling costs follow the place, because space in Memphis costs a third of what it does in Miami. Rents are the asking rents of 83 warehouse markets in [Cushman & Wakefield's report for the second quarter of 2026](https://assets.cushmanwakefield.com/-/media/cw/marketbeat-pdfs/2026/q2/us-reports/national/q22026usindustrialmarketbeat.pdf), wages the median for hand movers by state from the [US Bureau of Labor Statistics](https://www.bls.gov/oes/), May 2025. Outside the US the average stands.
- Distances on land are straight lines times 1.2, not road routes. Ships go around the land, along the usual lanes.
- The sample networks are made up. What space, people, trucks and borders cost in each country are rounded planning values. Truck costs start from the American Transportation Research Institute's cost per mile, and emissions from the US EPA's SmartWay factors. All of it can be edited.
- It suits networks of up to roughly 100 customers and 20 candidate warehouses.

## Run it

Open `index.html`, or serve the folder. To change the tool, edit `src/` and rebuild:

```bash
node build.js           # writes index.html
npm test                # Node 20 or newer, no packages to install
npm run test:browser    # clicks through the page; needs Playwright: npm install --no-save playwright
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
| `src/shipments.js`, `src/books.js` | A shipment file turned into a network, and the check against last year's bills |
| `src/case.js` | The business case as a workbook with formulas |
| `src/quotes.js` | The request for quotes, and reading the answers |
| `src/update.js` | Newer shipments for a network that is already there, and what changed |
| `src/template.js`, `src/validate.js`, `src/xlsx.js` | Your own data in tables: columns, checks, Excel and CSV |
| `src/distance.js`, `src/money.js` | Miles or kilometers, and the currency |
| `src/study.js` | Opening a saved study: rebuilt field by field, so a file from someone else can only bring text and numbers |
| `src/map.js`, `src/charts.js` | The map and the charts |
| `src/brief.js`, `src/paper.js` | The decision brief, and the small PDF writer behind it |
| `src/slides.js`, `src/office-chart.js` | The slides for PowerPoint, and the charts in them and in the business case |
| `src/page/` | The page: setup, guided tour, questions, controls, dashboards, tables, the full-screen show, command line |
| `src/samples.js`, `src/regions.js` | The sample networks: every region and country of the setup, with its places and price levels |
| `src/oceans.js` | Where a truck can drive and where only a ship gets through, and how far that is |
| `src/cities.js`, `src/states.js`, `src/places.js` | The cities, states and ZIP codes the tool knows, and how an address is read |
| `src/local.js`, `data/site-costs.json` | Warehouse rents by market and wages by state, with their sources |
| `data/basemap.json` | Outlines from Natural Earth and the US Census Bureau (public domain), built by `scripts/make-basemap.js` |
| `data/places.json` | US ZIP code areas from the US Census Bureau (public domain) and 6,000 cities and the British postcode areas from [GeoNames](https://www.geonames.org) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), built by `scripts/make-places.js` |
