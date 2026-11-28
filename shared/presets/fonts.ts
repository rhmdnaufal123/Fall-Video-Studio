// Curated Google Fonts families (loaded on demand from fonts.googleapis.com,
// which needs no API key). All are under the SIL Open Font License or Apache 2.0.
export interface FontDef {
  family: string;
  category: "Sans Serif" | "Serif" | "Display" | "Monospace" | "Handwriting" | "Condensed" | "Variable";
  weights: number[];
}

export const FONTS: FontDef[] = [
  { family: "Inter", category: "Variable", weights: [300, 400, 600, 700, 900] },
  { family: "Montserrat", category: "Sans Serif", weights: [400, 600, 800, 900] },
  { family: "Poppins", category: "Sans Serif", weights: [400, 600, 700, 900] },
  { family: "Roboto", category: "Sans Serif", weights: [400, 700, 900] },
  { family: "Raleway", category: "Sans Serif", weights: [300, 500, 800] },
  { family: "Space Grotesk", category: "Sans Serif", weights: [400, 700] },
  { family: "Work Sans", category: "Sans Serif", weights: [400, 700, 900] },
  { family: "Manrope", category: "Variable", weights: [400, 700, 800] },
  { family: "Lexend", category: "Variable", weights: [400, 700] },
  { family: "Josefin Sans", category: "Sans Serif", weights: [300, 700] },
  { family: "Kanit", category: "Sans Serif", weights: [400, 700, 900] },
  { family: "Syne", category: "Sans Serif", weights: [500, 800] },
  { family: "Unbounded", category: "Display", weights: [400, 800] },
  { family: "Playfair Display", category: "Serif", weights: [400, 700, 900] },
  { family: "Merriweather", category: "Serif", weights: [400, 700, 900] },
  { family: "Lora", category: "Serif", weights: [400, 700] },
  { family: "Cinzel", category: "Serif", weights: [400, 700, 900] },
  { family: "DM Serif Display", category: "Serif", weights: [400] },
  { family: "Source Serif 4", category: "Serif", weights: [400, 700] },
  { family: "Bebas Neue", category: "Condensed", weights: [400] },
  { family: "Oswald", category: "Condensed", weights: [400, 600, 700] },
  { family: "Anton", category: "Condensed", weights: [400] },
  { family: "Barlow Condensed", category: "Condensed", weights: [400, 700, 900] },
  { family: "Teko", category: "Condensed", weights: [400, 700] },
  { family: "Archivo Black", category: "Display", weights: [400] },
  { family: "Abril Fatface", category: "Display", weights: [400] },
  { family: "Righteous", category: "Display", weights: [400] },
  { family: "Bungee", category: "Display", weights: [400] },
  { family: "Monoton", category: "Display", weights: [400] },
  { family: "Orbitron", category: "Display", weights: [500, 700, 900] },
  { family: "Audiowide", category: "Display", weights: [400] },
  { family: "Russo One", category: "Display", weights: [400] },
  { family: "Black Ops One", category: "Display", weights: [400] },
  { family: "Rajdhani", category: "Display", weights: [500, 700] },
  { family: "Exo 2", category: "Display", weights: [400, 800] },
  { family: "Press Start 2P", category: "Display", weights: [400] },
  { family: "Creepster", category: "Display", weights: [400] },
  { family: "Nosifer", category: "Display", weights: [400] },
  { family: "Eater", category: "Display", weights: [400] },
  { family: "Butcherman", category: "Display", weights: [400] },
  { family: "Special Elite", category: "Display", weights: [400] },
  { family: "Roboto Mono", category: "Monospace", weights: [400, 700] },
  { family: "IBM Plex Mono", category: "Monospace", weights: [400, 700] },
  { family: "Fira Code", category: "Monospace", weights: [400, 700] },
  { family: "Permanent Marker", category: "Handwriting", weights: [400] },
  { family: "Pacifico", category: "Handwriting", weights: [400] },
  { family: "Lobster", category: "Handwriting", weights: [400] },
  { family: "Dancing Script", category: "Handwriting", weights: [400, 700] },
  { family: "Caveat", category: "Handwriting", weights: [400, 700] },
  { family: "Satisfy", category: "Handwriting", weights: [400] },
  { family: "Shadows Into Light", category: "Handwriting", weights: [400] },
];

export const FONT_FAMILIES = FONTS.map((f) => f.family);

/** Builds the fonts.googleapis.com CSS2 URL for a family (no API key needed). */
export function googleFontCssUrl(family: string): string {
  const def = FONTS.find((f) => f.family === family);
  const weights = def ? def.weights.join(";") : "400;700";
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@${weights}&display=swap`;
}
