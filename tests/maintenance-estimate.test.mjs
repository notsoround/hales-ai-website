import assert from 'node:assert/strict';
import { importCupcakeSource } from './cupcake-source-fixture.mjs';
const { maintenanceEstimate } = await importCupcakeSource('maintenanceEstimate.ts');
const sample = { age: '40', heightIn: String(170 / 2.54), weightLb: String(75 / 0.45359237), activity: 'inactive', sex: 'female' };
for (const [sex, expected] of Object.entries({ female: [2155,2328,2467,2715], male: [2482,2680,2873,3136] })) {
  assert.deepEqual(['inactive','lowActive','active','veryActive'].map(activity => maintenanceEstimate({ ...sample, activity, sex })), expected);
}
for (const missing of Object.keys(sample)) assert.equal(maintenanceEstimate({ ...sample, [missing]: '' }), null);
for (const invalid of [{ age: '18' }, { activity: 'toString' }, { heightIn: 'Infinity' }, { weightLb: '-2' }]) {
  assert.equal(maintenanceEstimate({ ...sample, ...invalid }), null);
}
console.log('Adult maintenance equations pass for all eight combinations, unit conversions and missing inputs.');
