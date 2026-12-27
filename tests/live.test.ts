import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../web/today.ts';
const day = '2026-12-27',
  midnight = Date.parse(day + 'T00:00:00Z');
test('Live Analytics crosses UTC midnight without attributing unknown traffic', () => {
  const result = today(
    {
      start: midnight - 3600000,
      end: midnight + 4500000,
      rows: [
        { hour: midnight - 3600000, name: 'demo', requests: 150, errors: 6 },
        { hour: midnight, name: 'demo', requests: 30, errors: 0 },
        { hour: midnight + 3600000, name: 'demo', requests: 12, errors: 1 },
        { hour: midnight, name: '__unknown__', requests: 15, errors: 0 },
      ],
    },
    day,
  );
  assert.equal(result?.requests, 57);
  assert.equal(result?.unknown, 15);
  assert.deepEqual(result?.scripts.get('demo'), { requests: 42, errors: 1 });
  assert.equal(today({ start: midnight - 3600000, end: midnight - 1, rows: [] }, day), null);
});
