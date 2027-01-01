import assert from "node:assert/strict";
import test from "node:test";
import { GiB, summarize } from "../src/utils/capacity.ts";

function machine(threads, load, free) {
  return {
    online: true,
    hardware: { cpu_cores_logical: threads },
    latest: {
      cpu_percent: load,
      ram_total_bytes: 16 * GiB,
      ram_used_bytes: 4 * GiB,
      disks: [
        { mount: "D:", total_bytes: 200 * GiB, used_bytes: 100 * GiB, available_bytes: 100 * GiB },
        { mount: "/", total_bytes: 64 * GiB, used_bytes: 48 * GiB, available_bytes: free },
      ],
    },
  };
}

test("sums available threads by host and excludes offline or pending hosts", () => {
  const small = machine(4, 75, 12 * GiB);
  const large = machine(20, 10, 4 * GiB);
  const summary = summarize([small, large, { ...large, online: false }, { online: false, latest: null }]);
  assert.equal(summary.cpu.free, 19);
  assert.equal(summary.cpu.total, 24);
  assert.equal(summary.cpu.best, large);
  assert.equal(summary.ram.free, 24 * GiB);
  assert.equal(summary.ram.best, undefined);
});

test("disk excludes other mounts and reserved blocks, distinguishing zero from missing data", () => {
  const summary = summarize([machine(2, 0, 7 * GiB), machine(2, 0, 0), machine(2, 0, null)]);
  assert.equal(summary.disk.count, 2);
  assert.equal(summary.disk.free, 7 * GiB);
  assert.equal(summary.disk.total, (48 + 7 + 48) * GiB);
  assert.equal(summary.rows[1].capacity.disk.free, 0);
  assert.equal(summary.rows[2].capacity.disk, null);
});
