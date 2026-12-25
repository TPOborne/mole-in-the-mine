import { invalidate } from '@react-three/fiber';
import {
  CanvasTexture, CylinderGeometry, ExtrudeGeometry, MeshLambertMaterial, Shape, ShapeGeometry, SRGBColorSpace,
  type BufferGeometry, type Material, type Texture,
} from 'three';
import { COLS, ROWS } from '@mole/engine';
import { CARD, CELL, TABLE } from './layout';

/* Geometry, textures and materials shared by the whole scene. Card faces are the same SVG art
   as the 2D game, drawn once per different card and then reused. */

function rounded(w: number, h: number, r: number) {
  const s = new Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
/** Stretch the texture over the shape once, then lay it flat with its top edge pointing away. */
function flat(g: BufferGeometry, w: number, h: number) {
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
  return g.rotateX(-Math.PI / 2);
}
export const sheet = (w: number, d: number, r: number) => flat(new ShapeGeometry(rounded(w, d, r), 10), w, d);
const slab = (w: number, d: number, r: number, h: number) =>
  flat(new ExtrudeGeometry(rounded(w, d, r), { depth: h, bevelEnabled: false, curveSegments: 10 }), w, d);

export const cardShape = slab(CARD.w, CARD.d, 0.097, CARD.h);
export const markShape = sheet(CARD.w + 0.02, CARD.d + 0.02, 0.1);
export const tableShape = slab(TABLE.w, TABLE.d, TABLE.corner, 0.5);
export const feltShape = sheet(TABLE.w - 0.7, TABLE.d - 0.7, TABLE.corner - 0.35);
export const boardSize = { w: COLS * CELL.w + 0.3, d: ROWS * CELL.d + 0.3 };
export const boardShape = sheet(boardSize.w, boardSize.d, 0.25);
export const padShape = sheet(2.1, 0.95, 0.2);
export const tokenShape = new CylinderGeometry(0.15, 0.15, 0.06, 24);
export const tokenRing = new CylinderGeometry(0.2, 0.2, 0.04, 24);

export function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const el = document.createElement('canvas');
  [el.width, el.height] = [w, h];
  const ctx = el.getContext('2d')!;
  draw(ctx);
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Part lit, part glowing, so that cards stay as bright and readable as in 2D. */
const printed = (map: Texture) => new MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.32 });

export const cardEdge = new MeshLambertMaterial({ color: '#d8c7a2' });
const faces = new Map<string, Material[]>();
/** Materials for a card: its printed face, then its edge. */
export function cardMaterials(svg: string): Material[] {
  let made = faces.get(svg);
  if (made) return made;
  const w = 448, h = 320;
  const map = canvas(w, h, (c) => {
    c.fillStyle = '#e6d5b0';
    c.fillRect(0, 0, w, h);
    const img = new Image();
    img.onload = () => {
      c.drawImage(img, 0, 0, w, h);
      map.needsUpdate = true;
      invalidate();
    };
    img.src = `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `))}`;
  });
  made = [printed(map), cardEdge];
  faces.set(svg, made);
  return made;
}

/** See-through copies, for showing where a card would fit. */
const ghosts = new Map<string, Material[]>();
export function ghostMaterials(svg: string): Material[] {
  let made = ghosts.get(svg);
  if (!made) {
    made = cardMaterials(svg).map((m) => {
      const g = m.clone();
      g.transparent = true;
      g.depthWrite = false;
      return g;
    });
    ghosts.set(svg, made);
  }
  return made;
}

/** The mat under the cards, with a faint outline for every square. */
export const boardTexture = canvas(780, 980, (c) => {
  const [sx, sz] = [780 / boardSize.w, 980 / boardSize.d];
  c.fillStyle = '#211a14';
  c.fillRect(0, 0, 780, 980);
  c.strokeStyle = '#ffffff2b';
  c.fillStyle = '#ffffff09';
  c.lineWidth = 2;
  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
    c.beginPath();
    c.roundRect((0.15 + q * CELL.w + 0.03) * sx, (0.15 + r * CELL.d + 0.02) * sz, (CELL.w - 0.06) * sx, (CELL.d - 0.04) * sz, 10);
    c.fill();
    c.stroke();
  }
});

/** A rounded outline, tinted by whoever uses it. */
export const outlineTexture = canvas(280, 200, (c) => {
  c.strokeStyle = '#fff';
  c.lineWidth = 12;
  c.beginPath();
  c.roundRect(7, 7, 266, 186, 18);
  c.stroke();
});

export const LABEL = { w: 2.7, h: 0.62 };
export function labelTexture(name: string, colour: string, active: boolean): Texture {
  const w = 432, h = 100;
  const t = canvas(w, h, () => {});
  const c = (t.image as HTMLCanvasElement).getContext('2d')!;
  const draw = () => {
    c.clearRect(0, 0, w, h);
    c.font = '700 52px Outfit, system-ui, sans-serif';
    const text = Math.min(c.measureText(name).width, w - 56), pill = text + 52;
    c.fillStyle = active ? colour : '#1c1713e6';
    c.beginPath();
    c.roundRect((w - pill) / 2, 4, pill, h - 8, 46);
    c.fill();
    c.fillStyle = active ? '#1a120c' : '#f4ece1';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name, w / 2, h / 2 + 3, w - 56);
    t.needsUpdate = true;
    invalidate();
  };
  draw();
  void document.fonts?.load('700 52px Outfit').then(draw);
  return t;
}
