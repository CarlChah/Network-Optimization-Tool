# Network Optimization Tool

**[Open the live tool](https://carlchah.github.io/Network-Optimization-Tool/)**

Which warehouses should run, which customers should each one serve, and where should the goods come from? This tool answers that on a live map. Drag a site, add a customer, close a lane or switch on a storm, and the best plan is worked out again, usually in well under a second. It runs entirely in the browser.

![The map with the best plan, the goals on the left and the yearly cost above](docs/screenshot.jpg)

## What you can do

- **Shape the network on the map.** Drag any place, or click to add sites, customers and sources. Click a place to change its capacity, costs, demand or prices, or a lane to close it. Everything is editable in tables too.
- **Decide what matters.** Start from lowest cost, fast delivery, low carbon or low risk, then adjust the mix: a delivery-time target, a limit on how much runs through one site, spare capacity, a carbon price, the number of sites. You can also force any site open or closed.
- **Ask what if.** Stack demand changes, freight prices, site or source outages, storms and tariffs. Each can last all year or a few months.
- **Play the year.** See how the chosen sites cope with every month, including the seasonal peak and short events, and which orders would be missed.
- **Compare.** Every plan is measured against today's sites or any plan you saved. After each change, one line says which sites opened or closed, how many customers moved and what it did to the cost.
- **Use your own data.** Download the network as an Excel workbook, edit it, and upload it. Mistakes are listed with the sheet, column and row. Files never leave your browser.

## How it works

There is one model. The map, goals and events are turned into a mixed-integer program that chooses the sites to run and the flow of every product from source to site to customer, by truck, rail or express.

**It minimizes** site running, opening and closing costs, handling, inbound and outbound freight, stock in transit, duties, purchase price differences and lost sales. A carbon price or a value for faster delivery steers the plan but is not counted in the reported cost.

**It respects** supply, site capacity, flow balance at every site, closed lanes, and your limits on the number of sites and the share through any one of them. The delivery-time target is met wherever possible, and demand that cannot be met is reported with the reason.

The solver is written in JavaScript with no dependencies: a bounded simplex with branch and bound, plus cuts added only where a relaxed solution breaks them. It proves its answer is within 0.01% of the best possible, or shows the remaining gap if it hits its 10-second limit.

### Good to know

- Distances are straight lines times 1.2, not road routes.
- The monthly run plans each month on its own and does not build stock ahead of a peak.
- The sample networks are illustrative. Their costs are planning assumptions, not quotes.
- It is meant for networks of roughly up to 100 customers and 20 candidate sites.

## Run it

Open `index.html`, or serve the folder. To change the tool, edit `src/` and rebuild:

```bash
node build.js    # writes index.html
npm test         # Node 20 or newer, no packages to install
```

One of the tests checks the chosen sites against every possible combination of sites.

| File | What it holds |
|---|---|
| `src/model.js` | The model: goals and events, costs, constraints, the monthly run, and the plain-language explanations |
| `src/solver.js` | The mixed-integer solver |
| `src/map.js`, `src/charts.js` | The map and the charts |
| `src/app.js`, `src/page.html`, `src/style.css` | The page |
| `src/samples.js` | The starting networks and the city list |
| `src/template.js`, `src/validate.js`, `src/xlsx.js` | Reading, checking and writing Excel files |
| `data/basemap.json` | Outlines from Natural Earth and the US Census Bureau (public domain), built by `scripts/make-basemap.js` |
