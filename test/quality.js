// Runs the engine on raw RGBA bytes. Called by quality.py: node quality.js jobs.json
const fs = require('fs'), engine = require('../engine.js')();
for (const j of JSON.parse(fs.readFileSync(process.argv[2]))) {
  const all = fs.readFileSync(j.src), t = Date.now();
  const read = (top, n) => all.subarray(top * j.sw * 4, (top + n) * j.sw * 4);
  const rgb = engine.resize(read, j.sw, j.sh, j.dw, j.dh, engine.LANCZOS);
  fs.writeFileSync(j.out, Buffer.from(rgb.buffer));
  console.log(`${j.name} ${Date.now() - t}ms`);
}
