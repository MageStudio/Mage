// tsc does not emit declarations for input .d.ts files. Copy the hand-written sibling
// declarations under src/ (excluding the ambient src/types/) into dist/types at the same path.
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "src");
const OUT = path.join(__dirname, "..", "dist", "types");
const SKIP = new Set([path.join(SRC, "types"), path.join(SRC, "__mocks__")]);

const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            return SKIP.has(full) || entry.name === "__tests__" ? [] : walk(full);
        }
        return entry.name.endsWith(".d.ts") ? [full] : [];
    });

walk(SRC).forEach((file) => {
    const target = path.join(OUT, path.relative(SRC, file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file, target);
    console.log(`copied ${path.relative(SRC, file)}`);
});
