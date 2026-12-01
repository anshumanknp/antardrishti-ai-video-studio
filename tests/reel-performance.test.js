import test from "node:test";
import assert from "node:assert/strict";
import { buildPerformanceSummary, validatePerformanceEntry } from "../src/reel-performance.js";

test("validates platform, traffic type and non-negative metrics", () => {
  assert.deepEqual(validatePerformanceEntry({ title:"Test reel", platform:"instagram", trafficType:"organic", views:100, threeSecondViews:120 }), ["3-second views cannot exceed total views."]);
  assert.ok(validatePerformanceEntry({ title:"", platform:"x", trafficType:"boosted", views:-1 }).length >= 3);
});

test("keeps paid and organic performance separate", () => {
  const result = buildPerformanceSummary([
    { trafficType:"organic", views:100, averageWatchSeconds:2, holdRate:1, saves:0, shares:0 },
    { trafficType:"paid", views:1000, averageWatchSeconds:8, holdRate:20 }
  ]);
  assert.equal(result.organicCount, 1);
  assert.equal(result.paidCount, 1);
  assert.equal(result.averages.organicWatchSeconds, 2);
  assert.equal(result.averages.paidWatchSeconds, 8);
  assert.ok(result.recommendations.some(line => line.includes("Paid और Organic")));
});
