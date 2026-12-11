import type { SignatureStyle } from '../types';

export function signaturePlacement(style?: SignatureStyle) {
  // Fit the rotated stamp inside its reserved box, including saved offsets from older backups.
  const degrees = Number(style?.rotation) || 0;
  const radians = degrees * Math.PI / 180;
  const cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians));
  const width = 64 * cos + 28 * sin;
  const height = 64 * sin + 28 * cos;
  const scale = Math.min(Math.max(0.1, Number(style?.scale) || 1), 116 / width, 52 / height);
  const offset = (value: number | undefined, room: number) =>
    Math.sign(Number(value) || 0) * Math.min(Math.abs(Number(value) || 0), Math.max(0, room / 2));
  const x = offset(style?.offsetX, 116 - width * scale);
  const y = offset(style?.offsetY, 52 - height * scale);
  return {x,y,degrees,scale};
}
