// Color keys also identify special finishes in the browser, without extending the mesh format.
interface Material {
  readonly color: string;
  readonly roughness: number;
  readonly metallic: number;
}

export const MATS = {
  paint: { color: "#f6b300", roughness: 0.28, metallic: 0.09 },
  trim: { color: "#161718", roughness: 0.6, metallic: 0 },
  satin: { color: "#2a2c2f", roughness: 0.38, metallic: 0.35 },
  glass: { color: "#0d1216", roughness: 0.03, metallic: 0 },
  chrome: { color: "#d9dcdf", roughness: 0.1, metallic: 1 },
  alloy: { color: "#aeb3b8", roughness: 0.3, metallic: 1 },
  lens: { color: "#f3f4ef", roughness: 0.05, metallic: 0 },
  red: { color: "#c3121b", roughness: 0.1, metallic: 0 },
  amber: { color: "#f28a0f", roughness: 0.1, metallic: 0 },
  liner: { color: "#1f2022", roughness: 0.82, metallic: 0 },
  chassis: { color: "#3a3d42", roughness: 0.45, metallic: 0.55 },
  rubber: { color: "#1c1c1d", roughness: 0.9, metallic: 0 },
  wheel: { color: "#efede5", roughness: 0.28, metallic: 0 },
  stripe: { color: "#11515a", roughness: 0.26, metallic: 0.12 },
  piping: { color: "#ffe6ad", roughness: 0.32, metallic: 0 },
  seat: { color: "#ae5532", roughness: 0.68, metallic: 0 },
  mirror: { color: "#a1bccc", roughness: 0.06, metallic: 1 },
  lamp: { color: "#ffedbd", roughness: 0.09, metallic: 0 },
  sidewall: { color: "#d3cda8", roughness: 0.78, metallic: 0 },
  coil: { color: "#d61f26", roughness: 0.3, metallic: 0.5 },
} as const satisfies Record<string, Material>;

// The fixed frame stays under the removable shell. Slightly warmer machining
// finishes keep those batches separate in the shared seven-field mesh format.
export const hardware: Record<string,string> = {
 [MATS.chassis.color]:"#41444b", [MATS.trim.color]:"#202426", [MATS.alloy.color]:"#bbc0c1",
 [MATS.chrome.color]:"#dddbd6", [MATS.satin.color]:"#353940",
 [MATS.stripe.color]:"#087478", [MATS.amber.color]:"#e97c16", [MATS.red.color]:"#c93b22"
};
export const isHardware=(color:string)=>Object.values(hardware).includes(color);
