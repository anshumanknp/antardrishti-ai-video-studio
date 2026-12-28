import test from "node:test";
import assert from "node:assert/strict";
import { getSceneGraphicPlan, validateSceneGraphicPlan } from "../src/scene-graphics.js";

test("scene graphics are relevant to the scene and omit unrelated scenes", () => {
  const plan = getSceneGraphicPlan([
    { dialogue: "धीरे-धीरे अपनी श्वास पर ध्यान दें", visual_direction: "A calm breathing exercise" },
    { dialogue: "मन में उठते विचारों को देखें", visual_direction: "Thoughts moving through the mind" },
    { dialogue: "आज नदी किनारे टहलने चलें", visual_direction: "A walk beside a river" }
  ], "आत्म-जागरूकता", "test-job");

  assert.equal(plan[0].category, "breath-flow");
  assert.equal(plan[1].category, "mind-map");
  assert.notEqual(plan[2].category, "om-symbol");
  assert.equal(validateSceneGraphicPlan(plan, 3), true);
});

test("Om is selected only when the scene explicitly refers to it", () => {
  const plan = getSceneGraphicPlan([
    { dialogue: "ॐ का उच्चारण मन को शांत करता है", visual_direction: "A symbolic Om visual", graphic_type: "om-symbol" },
    { dialogue: "अपने विचारों को समझें", visual_direction: "A person reflecting" }
  ], "आत्म-जागरूकता", "om-test");

  assert.equal(plan[0].category, "om-symbol");
  assert.notEqual(plan[1].category, "om-symbol");
});

test("graphic plan is deterministic and does not repeat categories", () => {
  const scenes = [
    { dialogue: "श्वास पर ध्यान दें" },
    { dialogue: "मन के विचारों को देखें" },
    { dialogue: "ध्यान और एकाग्रता का अभ्यास करें" }
  ];
  const first = getSceneGraphicPlan(scenes, "आत्म-जागरूकता", "stable-id");
  const second = getSceneGraphicPlan(scenes, "आत्म-जागरूकता", "stable-id");

  assert.deepEqual(first, second);
  assert.equal(validateSceneGraphicPlan(first, scenes.length), true);
  const categories = first.filter(item => item.category !== "none").map(item => item.category);
  assert.equal(new Set(categories).size, categories.length);
});

test("graphic plan validator rejects repeated or malformed entries", () => {
  assert.equal(validateSceneGraphicPlan([
    { sceneIndex: 0, category: "mind-map", label: "मन", motif: "nodes" },
    { sceneIndex: 1, category: "mind-map", label: "मन", motif: "nodes" }
  ], 2), false);
  assert.equal(validateSceneGraphicPlan([], 1), false);
});


test("model-selected graphic type is used only when the scene supports it", () => {
  const plan = getSceneGraphicPlan([
    { dialogue: "अपनी श्वास को सहज रखें", graphic_type: "breath-flow", graphic_direction: "A gentle inhale-exhale flow diagram" },
    { dialogue: "अपने विचारों को देखें", graphic_type: "none", graphic_direction: "No overlay needed" },
    { dialogue: "मन को शांत करें", graphic_type: "om-symbol", graphic_direction: "Show Om" }
  ], "आत्म-जागरूकता", "model-plan");

  assert.equal(plan[0].category, "breath-flow");
  assert.equal(plan[0].direction, "A gentle inhale-exhale flow diagram");
  assert.equal(plan[1].category, "none");
  assert.equal(plan[2].category, "mind-map");
});
