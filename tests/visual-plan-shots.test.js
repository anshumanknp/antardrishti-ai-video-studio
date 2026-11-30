import test from "node:test";
import assert from "node:assert/strict";
import { getVideoVisualPlan, getVisualImageTargets } from "../src/visual-plan.js";

test("every planned shot has its own image target", () => {
  for (const duration of [15, 30, 45, 60]) {
    const plan = getVideoVisualPlan(duration, 4);
    assert.equal(plan.totalImages, plan.totalShots);
    assert.equal(getVisualImageTargets(plan).length, plan.totalShots);
    assert.equal(plan.scenes.reduce((sum, scene) => sum + scene.shotCount, 0), plan.totalShots);
    assert.equal(plan.scenes.reduce((sum, scene) => sum + scene.imageCount, 0), plan.totalImages);
  }
});
