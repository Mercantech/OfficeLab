import {
  BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Group,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, SRGBColorSpace,
  TorusGeometry, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type Surface = Material | string;
type Size = [number, number, number];
const metal = (color: string, metalness = 0.42, roughness = 0.36) =>
  new MeshStandardMaterial({ color, metalness, roughness });
const lit = (color: string) => new MeshBasicMaterial({ color });

function box(parent: Group, size: Size, at: Size, finish: Surface, bevel = 0) {
  const shape = bevel ? new RoundedBoxGeometry(...size, 2, bevel) : new BoxGeometry(...size);
  const part = new Mesh(shape, typeof finish === "string" ? metal(finish) : finish);
  part.position.set(...at);
  parent.add(part);
  return part;
}

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

function cloudServer() {
  const body = new Group();
  const shell = metal("#416bff", 0.32);
  const panel = metal("#10216c");
  const lamp = lit("#89faff");
  const vent = metal("#122b98");
  for (let i = 0; i < 3; i++) {
    const y = 0.26 + i * 0.55;
    box(body, [2.26, 0.47, 1.64], [0, y, 0], shell, 0.105);
    box(body, [2.07, 0.31, 0.075], [0, y, 0.816], panel, 0.04);
    box(body, [0.83, 0.058, 0.022], [-0.46, y, 0.86], lamp, 0.012);
    for (let j = 0; j < 3; j++) {
      const led = new Mesh(new CircleGeometry(0.055, 16), j === 0 ? lit("#4585ff") : lamp);
      led.position.set(0.51 + j * 0.18, y, 0.858);
      body.add(led);
    }
    for (let j = 0; j < 8; j++)
      box(body, [0.012, 0.2, 0.055], [1.13, y, -0.55 + j * 0.12], vent);
    if (i < 2) box(body, [2.05, 0.115, 1.45], [0, y + 0.275, 0], panel, 0.05);
  }
  // A continuous bevel keeps the cloud legible even at thumbnail size.
  const cloud = new Shape();
  cloud.moveTo(-0.67, 0);
  cloud.bezierCurveTo(-1.12, 0, -1.14, 0.7, -0.6, 0.7);
  cloud.bezierCurveTo(-0.45, 1.39, 0.48, 1.34, 0.56, 0.76);
  cloud.bezierCurveTo(1.13, 0.8, 1.14, 0, 0.65, 0);
  cloud.closePath();
  const porcelain = metal("#f0f5ff", 0.06, 0.38);
  porcelain.emissive.set("#555872");
  const icon = new Mesh(new ExtrudeGeometry(cloud, {
    depth: 0.32, bevelThickness: 0.075, bevelSize: 0.072, bevelSegments: 5, curveSegments: 20,
  }), porcelain);
  icon.position.set(0, 1.67, -0.16);
  icon.rotation.y = 0.18;
  body.add(icon);
  return { body, reveal: (amount: number) => { icon.position.y = 1.67 + 0.18 * amount; } };
}

function laptop() {
  const body = new Group();
  const shell = metal("#b9aff7", 0.55, 0.29);
  const bezel = metal("#241b48", 0.25);
  box(body, [3.3, 0.15, 2.26], [0, 0.09, 0], shell, 0.07);
  box(body, [2.96, 0.03, 1.14], [0, 0.16, -0.28], "#645991", 0.014);
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 13; i++) {
      if (row === 4 && i > 3 && i < 9 && i !== 6) continue;
      box(body, [row === 4 && i === 6 ? 1.08 : 0.19, 0.04, 0.17],
        [(i - 6) * 0.222, 0.191, row * 0.217 - 0.71], bezel);
    }
  }
  box(body, [1.16, 0.015, 0.59], [0, 0.166, 0.69], "#867ab9");
  box(body, [1.12, 0.015, 0.55], [0, 0.169, 0.69], shell);
  for (const z of [-0.6, -0.32])
    box(body, [0.013, 0.045, 0.16], [1.65, 0.09, z], bezel);
  const lid = new Group();
  lid.position.set(0, 0.14, -1.035);
  lid.rotation.x = -0.23;
  body.add(lid);
  box(lid, [3.3, 2.1, 0.13], [0, 1.05, 0], shell, 0.06);
  box(lid, [3.24, 2.045, 0.052], [0, 1.04, 0.063], bezel, 0.025);
  const map = paint(640, 384, (c) => {
    const sky = c.createLinearGradient(0, 380, 520, 0);
    sky.addColorStop(0, "#4815ab");
    sky.addColorStop(0.52, "#8142ef");
    sky.addColorStop(1, "#c199ff");
    c.fillStyle = sky;
    c.fillRect(0, 0, 640, 384);
    for (let i = 0; i < 3; i++) {
      const ribbon = c.createLinearGradient(360, 140, 540, 335);
      ribbon.addColorStop(0, "#f5c2ff");
      ribbon.addColorStop(1, "#4515be");
      c.fillStyle = ribbon;
      c.beginPath();
      c.moveTo(-10, 300 + 50 * i);
      c.bezierCurveTo(395, 535, 370 + i * 70, 40 + i * 50, 650, 54 + i * 72);
      c.lineTo(650, 400);
      c.lineTo(-10, 400);
      c.fill();
    }
    c.lineCap = c.lineJoin = "round";
    c.strokeStyle = "#fff";
    c.lineWidth = 28;
    c.beginPath();
    c.moveTo(187, 111);
    c.lineTo(272, 184);
    c.lineTo(187, 257);
    c.moveTo(306, 257);
    c.lineTo(418, 257);
    c.stroke();
  });
  const display = new Mesh(new PlaneGeometry(3.045, 1.825), new MeshBasicMaterial({ map }));
  display.position.set(0, 1.07, 0.092);
  lid.add(display);
  return { body, reveal: (amount: number) => { lid.rotation.x = -0.23 + 0.15 * amount; } };
}

function rack() {
  const body = new Group();
  const graphite = metal("#163441");
  const trim = metal("#10bebc", 0.38, 0.3);
  const steel = metal("#428598");
  const green = lit("#86fff7");
  const dark = metal("#081b2c");
  box(body, [2.21, 0.15, 1.73], [0, 0.095, 0], graphite, 0.07);
  box(body, [2.36, 2.48, 1.92], [0, 1.37, 0], trim, 0.12);
  box(body, [2.21, 2.32, 0.12], [0, 1.37, 0.955], dark, 0.055);
  for (let i = 0; i < 6; i++) {
    const y = 0.45 + i * 0.37;
    box(body, [2.03, 0.31, 0.14], [0, y, 1.016], steel, 0.05);
    box(body, [1.91, 0.24, 0.045], [0, y, 1.077], graphite, 0.018);
    for (let j = 0; j < 7; j++)
      box(body, [0.082, 0.132, 0.018], [-0.795 + j * 0.125, y, 1.099], dark);
    for (let j = 0; j < 3; j++)
      box(body, [0.092, 0.083, 0.02], [0.47 + j * 0.156, y, 1.1], j === i % 4 ? trim : green);
  }
  box(body, [0.05, 2.14, 1.55], [1.168, 1.37, 0], graphite, 0.02);
  for (let i = 0; i < 10; i++)
    box(body, [0.028, 1.87, 0.065], [1.195, 1.37, -0.63 + i * 0.14], steel);
  for (let i = 0; i < 6; i++)
    box(body, [1.38, 0.02, 0.075], [0, 2.61, -0.47 + i * 0.15], graphite);
  return { body };
}

function tower() {
  const body = new Group();
  const graphite = metal("#261e38", 0.35);
  const inside = metal("#442854");
  const shell = metal("#f9e3ff", 0.24, 0.27);
  const hot = lit("#ff60c9");
  const light = lit("#ffdcfb");
  const rotors: Group[] = [];
  const fan = (x: number, y: number, z: number, scale: number, side = false) => {
    const assembly = new Group();
    assembly.position.set(x, y, z);
    assembly.scale.setScalar(scale);
    if (side) assembly.rotation.y = -Math.PI / 2;
    body.add(assembly);
    rotors.push(assembly);
    const casing = new Mesh(new CylinderGeometry(0.575, 0.575, 0.08, 40), inside);
    casing.rotation.x = Math.PI / 2;
    assembly.add(casing);
    const bladeColor = metal("#a43695", 0.24);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const blade = box(assembly, [0.164, 0.29, 0.035],
        [Math.sin(angle) * 0.28, Math.cos(angle) * 0.28, 0.05], bladeColor, 0.017);
      blade.rotation.z = 0.44 - angle;
    }
    for (const [radius, tube, finish] of [[0.457, 0.094, hot], [0.46, 0.032, light], [0.15, 0.047, hot]] as const) {
      const ring = new Mesh(new TorusGeometry(radius, tube, 8, 48), finish);
      ring.position.z = finish === light ? 0.156 : 0.078;
      assembly.add(ring);
    }
    const bloom = paint(128, 128, (c) => {
      const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, "#ff6abc20");
      gradient.addColorStop(0.52, "#ff43ab55");
      gradient.addColorStop(1, "#ff30b000");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 128, 128);
    });
    const glow = new Mesh(new PlaneGeometry(1.64, 1.64),
      new MeshBasicMaterial({ map: bloom, transparent: true, depthWrite: false }));
    glow.position.z = 0.2;
    assembly.add(glow);
  };
  box(body, [1.18, 0.16, 1.93], [0, 0.1, 0], graphite, 0.05);
  box(body, [1.5, 2.94, 2.45], [0, 1.605, 0], shell, 0.11);
  box(body, [1.35, 2.75, 0.08], [0, 1.6, 1.215], graphite, 0.04);
  fan(0, 1.02, 1.26, 1);
  fan(0, 2.2, 1.26, 1);
  box(body, [0.05, 2.46, 2.18], [-0.75, 1.735, -0.02], graphite, 0.02);
  box(body, [0.07, 1.33, 1.78], [-0.79, 2.14, -0.04], inside);
  fan(-0.85, 2.15, -0.344, 0.88, true);
  for (const z of [0.36, 0.56]) box(body, [0.08, 0.99, 0.075], [-0.856, 2.12, z], hot);
  box(body, [0.15, 0.35, 1.73], [-0.87, 1.18, -0.18], "#884880", 0.05);
  box(body, [0.018, 0.061, 1.55], [-0.95, 1.19, -0.18], light);
  box(body, [0.022, 0.045, 1.89], [-0.8, 0.66, 0], hot);
  for (let i = 0; i < 6; i++)
    box(body, [0.91, 0.015, 0.079], [0, 3.075, -0.875 + i * 0.175], inside);
  box(body, [0.35, 0.012, 0.075], [0, 3.075, 0.88], hot);
  return {
    body,
    reveal: (amount: number) => {
      for (const rotor of rotors) rotor.rotation.z = amount * Math.PI;
    },
  };
}

type Design = {
  build: () => { body: Group; reveal?: (amount: number) => void };
  yaw: number;
  pitch: number;
  footprint: number[];
};

export const machines: Record<Machine, Design> = {
  cloud: { build: cloudServer, yaw: -0.57, pitch: 0.38, footprint: [2.3, 1.65] },
  laptop: { build: laptop, yaw: -0.56, pitch: 0.41, footprint: [3.3, 2.25] },
  rack: { build: rack, yaw: -0.62, pitch: 0.41, footprint: [2.25, 1.83] },
  tower: { build: tower, yaw: 0.82, pitch: 0.34, footprint: [1.6, 2.5] },
};

export type Machine = "cloud" | "laptop" | "rack" | "tower";

export function contactShadow([width, depth]: number[]) {
  const map = paint(256, 256, (c) => {
    c.fillStyle = "#091039";
    for (const [blur, opacity] of [[20, 0.24], [8, 0.23]]) {
      c.globalAlpha = opacity;
      c.filter = "blur(" + blur + "px)";
      c.fillRect(57, 57, 142, 142);
    }
  });
  const floor = new Mesh(new PlaneGeometry(width * 1.75, depth * 1.75),
    new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  return floor;
}
