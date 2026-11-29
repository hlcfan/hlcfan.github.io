// Prints the gzipped size of the biking script and exits 1 if it is over budget.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const file = "assets/biking/main.js";
const budget = 200 * 1024;
const size = gzipSync(readFileSync(file)).length;
const over = size > budget;
console.log(`${over ? "FAIL" : "ok  "} ${file} ${(size / 1024).toFixed(1)} KB gz (budget ${budget / 1024} KB)`);
process.exit(over ? 1 : 0);
