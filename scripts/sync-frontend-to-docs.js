/* Copies frontend/ into docs/ so GitHub Pages (which serves /docs)
   always matches the frontend you edited. Run after any frontend change:
     npm run sync-docs
*/
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const from = path.join(root, "frontend");
const to = path.join(root, "docs");

fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });

const files = fs.readdirSync(to).sort();
console.log(`Synced frontend/ -> docs/ (${files.join(", ")})`);
