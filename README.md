# Network Optimization Tool

[![Tests](https://github.com/CarlChah/Network-Optimization-Tool/actions/workflows/test.yml/badge.svg)](https://github.com/CarlChah/Network-Optimization-Tool/actions/workflows/test.yml)

Should you open another warehouse? Close one? Move one? These decisions cost a lot and they're hard to undo. I wanted a tool where anyone who knows a bit about supply chain can go in, model their network and get an answer they understand, and that includes people in sales or marketing.

**[Try it here](https://gehirn.cc/network)**, there's nothing to install.

![Four questions first, then the best network and whether it's worth the money](docs/opening.gif)

## How it works

1. **Answer four questions.** Where you sell, what's going on, what you want to know and what matters most to you. Maybe freight keeps getting more expensive, tariffs just changed, or you're running out of space. There are sample networks for different regions and countries, or you can bring your own.
2. **Get the best network for it.** It tells you which warehouses to open, close or keep, and which one should serve which customer. It looks at freight, warehousing, inventory and duties together, because saving on one can cost you more on another.
3. **Ask what if.** Add a tariff, grow demand by 20% or take a warehouse down. After every change, the tool shows you what moved and by how much.
4. **See if it's worth doing.** You get what it costs, when you make your money back, and what it costs you to wait.

![Is it worth doing? The options next to each other](docs/decision.jpg)

## Using your own data

Last year's shipments are enough to start: where each one left from, where it went and how much was on it. Excel or CSV both work, and your files stay in your browser.

## Good to know

The sample networks are made up. If something is missing from your data, the tool fills it in with an assumption and shows you which ones it used. It's a good first answer, but put your own numbers in before you sign anything.

If you want to go deeper, [the details are here](docs/details.md): what the model covers, how it was tested, and how the code is set up.
