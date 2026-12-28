export const IMAGE_TYPES = Object.freeze([
  Object.freeze({ id: "photorealistic", label: "Photorealistic", instruction: "Photorealistic camera image with natural Indian people, authentic locations, realistic materials, believable lighting and documentary-level detail." }),
  Object.freeze({ id: "digital-art", label: "Digital Art", instruction: "High-quality digital illustration with carefully painted forms, expressive composition and a refined Indian visual language; clearly illustrated, not a fake photograph." }),
  Object.freeze({ id: "3d-render", label: "3D Render", instruction: "Polished 3D-rendered educational visual with accurate forms, clear depth, realistic materials and controlled studio lighting." }),
  Object.freeze({ id: "infographics", label: "Infographics", instruction: "Clean visual-explainer artwork using simple diagram shapes, icons, arrows or visual comparisons; no written words, letters, numbers or labels." }),
  Object.freeze({ id: "cinematic-concept-art", label: "Cinematic Concept Art", instruction: "Cinematic concept artwork that communicates the scene's emotion or idea through composition, atmosphere, light and visual metaphor." }),
  Object.freeze({ id: "historical-reconstruction", label: "Historical Reconstruction", instruction: "Historically grounded reconstruction of the specified period, with plausible Indian architecture, clothing, objects and environment; avoid modern elements." }),
  Object.freeze({ id: "watercolor-sketch", label: "Watercolor / Sketch", instruction: "Handmade watercolor and pencil-sketch treatment, visible paper texture, soft pigment edges and restrained natural colors." }),
  Object.freeze({ id: "abstract-symbolic", label: "Abstract / Symbolic", instruction: "Abstract symbolic composition using shape, light, texture and visual metaphor; do not add people unless the scene explicitly requires them." })
]);

const IMAGE_TYPE_IDS = new Set(IMAGE_TYPES.map(item => item.id));

export function normalizeImageType(value) {
  const normalized = String(value || "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  return IMAGE_TYPE_IDS.has(normalized) ? normalized : "";
}

export function getImageTypeSpec(value) {
  const id = normalizeImageType(value) || "photorealistic";
  return IMAGE_TYPES.find(item => item.id === id);
}

export function getSceneImageType(scene = {}) {
  const explicit = normalizeImageType(scene.image_type || scene.imageType);
  if (explicit) return explicit;

  const text = [scene.title, scene.dialogue, scene.subtitle, scene.visual_direction]
    .filter(value => typeof value === "string").join(" ").toLocaleLowerCase("hi");

  if (/infographic|diagram|chart|statistics|data|comparison|process flow|steps|तुलना|आंकड़े|आंकड़ा|चार्ट|आरेख|चरण/.test(text)) return "infographics";
  if (/3d|three-dimensional|brain|nervous system|neuron|molecule|cell|anatomy|human body|दिमाग|मस्तिष्क|तंत्रिका|नसों|शरीर|कोशिका|विज्ञान/.test(text)) return "3d-render";
  if (/historical|ancient|vedic era|ancient india|civilization|mahabharat|ramayan|महाभारत|रामायण|प्राचीन|ऐतिहासिक|इतिहास|वैदिक काल/.test(text)) return "historical-reconstruction";
  if (/mytholog|deity|divine|krishna|arjuna|rama|श्रीकृष्ण|कृष्ण|अर्जुन|राम|देवता|पौराणिक|भगवान/.test(text)) return "digital-art";
  if (/abstract|symbolic|cosmic|universe|consciousness|energy field|soul|आत्मा|चेतना|ब्रह्मांड|ऊर्जा|अनंत/.test(text)) return "abstract-symbolic";
  if (/watercolor|pencil sketch|hand-drawn|landscape|mountain|river|forest|nature|जलरंग|रेखाचित्र|प्रकृति|पर्वत|नदी|वन/.test(text)) return "watercolor-sketch";
  if (/cinematic|emotion|emotional|fear|stress|anxiety|grief|loneliness|inner conflict|तनाव|भय|भावना|अकेलापन|दुविधा/.test(text)) return "cinematic-concept-art";
  return "photorealistic";
}
