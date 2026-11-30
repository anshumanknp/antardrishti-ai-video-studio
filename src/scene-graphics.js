const GRAPHIC_CATEGORIES = [
  { id: "om-symbol", terms: ["ॐ", "om", "mantra", "प्रणव", "ओंकार"], label: "ॐ", motif: "sacred-symbol" },
  { id: "breath-flow", terms: ["श्वास", "सांस", "breath", "प्राणायाम", "inhale", "exhale"], label: "श्वास", motif: "flow" },
  { id: "mind-map", terms: ["मन", "विचार", "thought", "mind", "चिंतन", "सोच"], label: "मन", motif: "nodes" },
  { id: "awareness", terms: ["जागरूकता", "awareness", "साक्षी", "observer", "consciousness", "होश"], label: "साक्षीभाव", motif: "focus" },
  { id: "meditation", terms: ["ध्यान", "meditation", "एकाग्र", "focus", "मौन"], label: "ध्यान", motif: "focus" },
  { id: "balance", terms: ["संतुलन", "balance", "समता", "स्थिरता", "equilibrium"], label: "संतुलन", motif: "balance" },
  { id: "cycle", terms: ["चक्र", "cycle", "आवर्तन", "जन्म", "मृत्यु", "परिवर्तन"], label: "चक्र", motif: "cycle" },
  { id: "connection", terms: ["संबंध", "connection", "रिश्ता", "करुणा", "प्रेम", "जुड़ाव"], label: "संबंध", motif: "nodes" },
  { id: "energy", terms: ["ऊर्जा", "energy", "प्राण", "शक्ति", "vitality"], label: "ऊर्जा", motif: "flow" }
];

function hashText(value) {
  let hash = 2166136261;
  for (const char of String(value || "")) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededIndex(seed, length) {
  let value = seed || 1;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  return (value >>> 0) % length;
}

export function getSceneGraphicPlan(scenes, topic = "", seed = "antardrishti") {
  if (!Array.isArray(scenes)) return [];
  const used = new Set();
  return scenes.map((scene, sceneIndex) => {
    const text = [scene?.title, scene?.dialogue, scene?.subtitle, scene?.visual_direction]
      .filter(value => typeof value === "string")
      .join(" ")
      .toLocaleLowerCase("hi");
    const matches = GRAPHIC_CATEGORIES.filter(category =>
      category.terms.some(term => term === "om"
        ? /(^|[^a-z])om([^a-z]|$)/i.test(text)
        : text.includes(term.toLocaleLowerCase("hi")))
    );
    const requestedType = String(scene?.graphic_type || "").trim();
    if (requestedType === "none") {
      return { sceneIndex, category: "none", label: "", motif: "none", direction: "" };
    }
    const requested = GRAPHIC_CATEGORIES.find(category => category.id === requestedType);
    const preferred = requested && matches.some(category => category.id === requested.id)
      ? requested
      : null;
    const choices = preferred ? [preferred] : matches.filter(category => !used.has(category.id));
    if (!choices.length) return { sceneIndex, category: "none", label: "", motif: "none", direction: "" };
    const fresh = choices.filter(category => !used.has(category.id));
    if (!fresh.length) return { sceneIndex, category: "none", label: "", motif: "none", direction: "" };
    const category = fresh[seededIndex(hashText(String(seed) + ":" + sceneIndex), fresh.length)];
    used.add(category.id);
    return {
      sceneIndex,
      category: category.id,
      label: category.label,
      motif: category.motif,
      direction: String(scene?.graphic_direction || "").slice(0, 240)
    };
  });
}

export function validateSceneGraphicPlan(plan, sceneCount) {
  if (!Array.isArray(plan) || plan.length !== sceneCount) return false;
  const seen = new Set();
  return plan.every((item, index) => {
    if (!item || item.sceneIndex !== index) return false;
    if (item.category === "none") return item.motif === "none";
    if (!GRAPHIC_CATEGORIES.some(category => category.id === item.category)) return false;
    if (typeof item.label !== "string" || !item.label.trim()) return false;
    if (seen.has(item.category)) return false;
    seen.add(item.category);
    return true;
  });
}
