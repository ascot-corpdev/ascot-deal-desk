// Cuts pieces of web/index.html out by their own text, so the randomised suites run the page's real code under plain
// Node (no browser) and can never drift from it. Nothing here is a copy of page code: cut() takes the text between two
// markers that are in the page today, and fails loudly when a marker is gone.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");

const ROOT = path.join(__dirname, "..", "..");
const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");

/** The page's text from the first `from` up to (not including) the next `to`. */
function cut(from, to) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error(`web/index.html no longer has ${JSON.stringify(from)}`);
  const j = html.indexOf(to, i + from.length);
  if (j < 0) throw new Error(`web/index.html no longer has ${JSON.stringify(to)} after ${JSON.stringify(from)}`);
  return html.slice(i, j);
}
/** A marked pure block: between "// <name>-begin" and "// <name>-end". */
const block = (name) => cut(`// ${name}-begin`, `// ${name}-end`);
/** A constant written as NAME=<number> or NAME="<text>" in the page. */
function constant(name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|-?[0-9.]+(?:\\*[0-9.]+)*)`).exec(html);
  if (!m) throw new Error(`web/index.html no longer sets ${name}`);
  return m[2] !== undefined ? m[2] : m[1].split("*").reduce((a, b) => a * Number(b), 1);
}

/**
 * A Date for the page code whose "now" the test owns. clock.now = null means "there is no now": new Date() and
 * Date.now() throw, which is how the suites prove a function doesn't read the clock. Everything else is the real Date.
 */
function fakeDate(clock) {
  return class PageDate extends Date {
    constructor(...a) {
      if (a.length === 0) { if (clock.now == null) throw new Error("the code under test asked for the current time"); super(clock.now); }
      else super(...a);
    }
    static now() { if (clock.now == null) throw new Error("the code under test asked for the current time"); return clock.now; }
  };
}
/** Math without random(): pure code has no business rolling dice. */
function quietMath() {
  const m = Object.create(Math);
  Object.defineProperty(m, "random", { value: () => { throw new Error("the code under test asked for a random number"); } });
  return m;
}

/**
 * Runs page source in a fresh realm and returns the names asked for. `globals` are the stand-ins for what the page
 * has around this code (state, the DOM); every one is listed at the call site, so it is plain what is real and what
 * is not. The page's script starts with "use strict"; so does this.
 */
function run(pieces, names, globals) {
  const ctx = vm.createContext({ console, ...(globals || {}) });
  const src = '"use strict";\n' + pieces.join("\n;\n") + `\n;this.__out = {${names.join(", ")}};`;
  vm.runInContext(src, ctx, { filename: "web/index.html (cut)" });
  return { ctx, X: ctx.__out };
}

/**
 * A value as PostgreSQL's jsonb gives it back: through JSON (undefined keys and functions gone, NaN and Infinity
 * null) and with every object's keys in jsonb's order, shortest first and then by bytes. Checked against PostgreSQL
 * 16: '{"pipelineStages":1,"exits":2,"lateAfterMinutes":3,"stallDays":4,"missingEv":5}'::jsonb prints exits,
 * missingEv, stallDays, pipelineStages, lateAfterMinutes.
 */
function jsonb(v) {
  const order = (x) => {
    if (Array.isArray(x)) return x.map(order);
    if (x && typeof x === "object") {
      const keys = Object.keys(x).sort((a, b) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)));
      const o = {}; for (const k of keys) o[k] = order(x[k]); return o;
    }
    return x;
  };
  return order(JSON.parse(JSON.stringify(v)));
}

module.exports = { ROOT, html, cut, block, constant, fakeDate, quietMath, run, jsonb };
