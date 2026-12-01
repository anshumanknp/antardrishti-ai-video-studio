export const VISUAL_PLAN_BY_DURATION = Object.freeze({
  15: Object.freeze({ totalShots: 5, totalImages: 4 }),
  20: Object.freeze({ totalShots: 6, totalImages: 5 }),
  25: Object.freeze({ totalShots: 7, totalImages: 6 }),
  // Keep legacy durations readable for existing jobs already in the queue.
  30: Object.freeze({ totalShots: 8, totalImages: 8 }),
  45: Object.freeze({ totalShots: 10, totalImages: 10 }),
  60: Object.freeze({ totalShots: 13, totalImages: 13 })
});

function distribute(total, buckets) {
  const base = Math.floor(total / buckets);
  const remainder = total % buckets;
  return Array.from({ length: buckets }, (_, index) => base + (index < remainder ? 1 : 0));
}

export function getVideoVisualPlan(duration, sceneCount = 3) {
  const selectedDuration = [15, 20, 25, 30, 45, 60].includes(Number(duration)) ? Number(duration) : 45;
  const spec = VISUAL_PLAN_BY_DURATION[selectedDuration];
  const safeSceneCount = Math.max(1, Math.min(6, Math.round(Number(sceneCount) || 3)));
  const shotCounts = distribute(spec.totalShots, safeSceneCount);
  const imageCounts = distribute(spec.totalImages, safeSceneCount);

  return {
    duration: selectedDuration,
    totalShots: spec.totalShots,
    totalImages: spec.totalImages,
    scenes: shotCounts.map((shotCount, sceneIndex) => ({
      sceneIndex,
      shotCount,
      imageCount: imageCounts[sceneIndex]
    }))
  };
}

export function getVisualImageTargets(plan) {
  return (plan?.scenes || []).flatMap(scene =>
    Array.from({ length: scene.imageCount }, (_, variantIndex) => ({
      sceneIndex: scene.sceneIndex,
      variantIndex
    }))
  );
}

export function getAlternateShotType(shotType = "") {
  return /wide|establishing/i.test(String(shotType))
    ? "close-up detail shot"
    : "wide environmental shot";
}
