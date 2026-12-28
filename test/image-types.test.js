import test from "node:test";
import assert from "node:assert/strict";
import { getSceneImageType, IMAGE_TYPES } from "../src/image-types.js";

test("exposes all eight approved automatic image types", () => {
  assert.deepEqual(IMAGE_TYPES.map(item => item.id), [
    "photorealistic",
    "digital-art",
    "3d-render",
    "infographics",
    "cinematic-concept-art",
    "historical-reconstruction",
    "watercolor-sketch",
    "abstract-symbolic"
  ]);
});

test("uses a valid AI-selected image type", () => {
  assert.equal(getSceneImageType({ image_type: "3d-render", dialogue: "मन की बात" }), "3d-render");
});

test("classifies older scenes without an image_type", () => {
  assert.equal(getSceneImageType({ dialogue: "मस्तिष्क और तंत्रिका तंत्र", visual_direction: "3D brain model" }), "3d-render");
  assert.equal(getSceneImageType({ dialogue: "महाभारत में कृष्ण और अर्जुन", visual_direction: "प्राचीन रथ" }), "historical-reconstruction");
  assert.equal(getSceneImageType({ dialogue: "चेतना और ब्रह्मांड", visual_direction: "Abstract cosmic light" }), "abstract-symbolic");
  assert.equal(getSceneImageType({ dialogue: "एक व्यक्ति सुबह घर में बैठा है" }), "photorealistic");
});
