import assert from 'node:assert/strict';
import test from 'node:test';

import { resetsAt } from './usage.js';

test('resetsAt: the next midnight in Atlanta, standard and daylight time', () => {
  assert.equal(resetsAt(new Date('2027-01-05T15:30:00Z')).toISOString(), '2027-01-06T05:00:00.000Z'); // 10:30 am EST
  assert.equal(resetsAt(new Date('2027-07-05T03:30:00Z')).toISOString(), '2027-07-05T04:00:00.000Z'); // 11:30 pm EDT
});
