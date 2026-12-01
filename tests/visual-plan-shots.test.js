import test from "node:test";
import assert from "node:assert/strict";
import { getVideoVisualPlan, getVisualImageTargets } from "../src/visual-plan.js";

test("planned shots and image targets match configured budgets", () => {
  for (const duration of [15, 20, 25, 30, 45, 60]) {
    const plan = getVideoVisualPlan(duration, 4);
    assert.equal(getVisualImageTargets(plan).length, plan.totalImages);
    assert.equal(getVisualImageTargets(plan).length, plan.totalImages);
    assert.equal(plan.scenes.reduce((sum, scene) => sum + scene.shotCount, 0), plan.totalShots);
    assert.equal(plan.scenes.reduce((sum, scene) => sum + scene.imageCount, 0), plan.totalImages);
  }
});
