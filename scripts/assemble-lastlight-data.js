const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const partsDir = path.join(root, 'build-assets', 'lastlight-data');
const output = path.join(root, 'public', 'lastlight', 'Build', 'LAST LIGHT Web.data.unityweb');
const parts = fs.readdirSync(partsDir)
  .filter((name) => /^part-\d+\.bin$/.test(name))
  .sort();

if (parts.length === 0) {
  throw new Error(`No LAST LIGHT data parts found in ${partsDir}`);
}

const data = Buffer.concat(parts.map((name) => fs.readFileSync(path.join(partsDir, name))));
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, data);
console.log(`Assembled LAST LIGHT WebGL data (${data.length} bytes)`);
