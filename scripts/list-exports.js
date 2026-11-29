#!/usr/bin/env node
"use strict";

// Prints the sorted exported names of dist/mage.js, one per line.
// Parses the last compact `export{a,b as c,...}` clause (rollup `compact: true`),
// using the alias after `as` when present.

const fs = require("fs");
const path = require("path");

const file = path.resolve(process.argv[2] || path.join(__dirname, "../dist/mage.js"));
const source = fs.readFileSync(file, "utf8");

const matches = [...source.matchAll(/export\s*\{([^}]*)\}/g)];

if (!matches.length) {
    console.error(`No export clause found in ${file}`);
    process.exit(1);
}

const names = matches[matches.length - 1][1]
    .split(",")
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
        const bits = part.split(/\s+as\s+/);
        return bits[bits.length - 1].trim();
    })
    .sort();

console.log(names.join("\n"));
