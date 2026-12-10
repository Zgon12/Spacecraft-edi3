export const furnitureDimensionsCm = {
  bed: [200, 160, 50], wardrobe: [120, 60, 205], desk: [120, 60, 75],
  table: [100, 60, 75], chair: [50, 50, 85], shelf: [80, 35, 160],
  drawer: [80, 45, 90], sofa: [180, 85, 80],
};
export type FurnitureKind = keyof typeof furnitureDimensionsCm;
