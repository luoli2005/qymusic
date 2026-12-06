import { sceneRandom, type FieldDynamics } from "./player/fieldDynamics";
import { projector, type Point3, type ProjectedPoint } from "./player/orbitCamera";
import type { CameraPose } from "../shared/stage";
import type { VisualFrame } from "./player/visualization";

const turn = Math.PI * 2;
const sectors = 144, sides = 14;

function cross(a: Point3, b: Point3) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function unit(v: Point3) {
  const length = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

// Cross sections follow the tangent of a closed trefoil in three dimensions.
function spine(t: number) {
  const r = .95 + .37 * Math.cos(3 * t);
  return { x: r * Math.cos(2 * t), y: r * Math.sin(2 * t) * .92, z: .61 * Math.sin(3 * t) };
}

const surface = Array.from({ length: sectors }, (_, i) => {
  const t = i * turn / sectors, center = spine(t), next = spine(t + .001);
  const tangent = unit({x: next.x - center.x, y: next.y - center.y, z: next.z - center.z});
  const across = unit(cross(tangent, {x: 0, y: 0, z: 1})), up = cross(tangent, across);
  const normals = Array.from({length: sides}, (_, j) => {
    const a = j * turn / sides + t * 2;
    return { x: across.x * Math.cos(a) + up.x * Math.sin(a), y: across.y * Math.cos(a) + up.y * Math.sin(a),
      z: across.z * Math.cos(a) + up.z * Math.sin(a) };
  });
  return {center, normals, t, bin: Math.round(Math.exp(Math.log(250) * (.5 - .5 * Math.cos(t)))) };
});

const pigments = [[92, 217, 218], [140, 242, 225], [111, 157, 222], [176, 138, 222], [243, 166, 156], [255, 220, 166], [92, 217, 218]];
function ink(t: number, light: number) {
  const index = t / turn * (pigments.length - 1), base = Math.floor(index), f = index - base;
  const color = pigments[base].map((value, i) => Math.min(255, Math.round((value * (1 - f) + pigments[base + 1][i] * f) * light)));
  return 'rgb(' + color.join(' ') + ')';
}
const inks = surface.map(ring => Array.from({length: 30}, (_, level) => ink(ring.t, .24 + level * .036)));

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, color); fill.addColorStop(1, 'transparent');
  ctx.fillStyle = fill; ctx.fillRect(x-r, y-r, r*2, r*2);
}

type Face = { depth: number; points: ProjectedPoint[]; ink: string; ring: boolean };
type Dust = { depth: number; point: ProjectedPoint; radius: number; ink: string };

export function createOrbitDrawing(key: string) {
  const random = sceneRandom(key);
  const stars = Array.from({length: 330}, () => ({x: random(), y: random(), r: .3 + random() ** 4 * 1.4}));
  const dust = Array.from({length: 1150}, (_, index) => {
    const t = random() * turn, plane = index % 3;
    const r = 1.6 + (random() + random() - 1) * .27 + plane * .14;
    const x = r * Math.cos(t), y = r * Math.sin(t), z = (random() - .5) * .1;
    const tilt = .78 + plane * .29, roll = -.73 + plane * .66;
    const localY = y * Math.cos(tilt) - z * Math.sin(tilt);
    return { point: { x: x * Math.cos(roll) - localY * Math.sin(roll),
      y: x * Math.sin(roll) + localY * Math.cos(roll), z: y * Math.sin(tilt) + z * Math.cos(tilt) },
      size: .003 + random() ** 3 * .009, ink: ['#76aeb7', '#b0b9e1', '#d5b397'][plane] };
  });
  let background: HTMLCanvasElement | undefined;
  return (ctx: CanvasRenderingContext2D, width: number, height: number, pose: CameraPose, sound: FieldDynamics,
    audio: VisualFrame | null, density: number) => {
    if (!background || background.width !== Math.round(width) || background.height !== Math.round(height)) {
      background = document.createElement("canvas"); background.width = Math.round(width); background.height = Math.round(height);
      const bg = background.getContext("2d")!;
      bg.fillStyle = "#080d19"; bg.fillRect(0,0,width,height);
      const size = Math.min(width, height);
      glow(bg, width*.40, height*.46, size*.62, "#22505f90");
      glow(bg, width*.63, height*.51, size*.50, "#573d604f");
      for (const star of stars) {
        bg.fillStyle = star.r > 1.0 ? "#7799ac" : "#364858";
        bg.fillRect(star.x * width, star.y * height, star.r, star.r);
      }
    }
    ctx.drawImage(background, 0, 0, width, height);
    const project = projector(pose, width, height);
    const faces: (Face | Dust)[] = [];
    // The light is fixed in world space; perspective depth controls occlusion of every surface and orbit particle.
    const rings = surface.map(({t, center, normals, bin}) => {
      const band = audio ? (audio.spectrum[bin] ?? 0) / 255 : 0;
      const radius = .141 + .030 * Math.sin(t * 5) + band * .058 * sound.level + sound.bass * .029;
      return normals.map(n => project({x: center.x + n.x * radius, y: center.y + n.y * radius, z: center.z + n.z * radius}));
    });
    for (let i = 0; i < sectors; i++) {
      const a = rings[i], b = rings[(i + 1) % sectors];
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides, points = [a[j], b[j], b[k], a[k]];
        const area = (points[1].x - points[0].x) * (points[3].y - points[0].y)
          - (points[1].y - points[0].y) * (points[3].x - points[0].x);
        if (area <= 0) continue;
        const n = surface[i].normals[j];
        const diffuse = Math.max(0, n.x * -.36 + n.y * .66 + n.z * .62);
        const rim = Math.abs(Math.sin(j / sides * turn + surface[i].t * 2.4));
        const light = Math.min(29, Math.round(5 + 15 * diffuse + 6 * rim + (i % 4 === 0 ? 3 : 0)));
        faces.push({depth: (a[j].depth + b[k].depth) / 2, points, ink: inks[i][light], ring: i % 4 === 0});
      }
    }
    const count = Math.round(200 + density * 9.5);
    for (let i = 0; i < count; i++) {
      const d = dust[i], p = project(d.point);
      if (p.depth < .12) continue;
      faces.push({depth: p.depth, point: p, radius: Math.min(4.3, Math.max(.55, p.scale * d.size * (.7 + sound.air*.6))), ink: d.ink});
    }
    faces.sort((a,b) => b.depth - a.depth);
    ctx.lineJoin = "round";
    for (const face of faces) {
      ctx.fillStyle = face.ink;
      if ("point" in face) {
        ctx.fillRect(face.point.x, face.point.y, face.radius, face.radius);
        continue;
      }
      const [a,b,c,d] = face.points;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
      ctx.fill();
      // Fill subpixel seams while keeping the etched cross sections visible.
      ctx.strokeStyle = face.ink; ctx.lineWidth = .6; ctx.stroke();
      if (face.ring) {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(d.x, d.y);
        ctx.strokeStyle = "#d8fff34a"; ctx.lineWidth = .85; ctx.stroke();
      }
    }
  };
}
