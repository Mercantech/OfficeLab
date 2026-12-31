import {
  Box3, DirectionalLight, Group, HemisphereLight, Mesh, OrthographicCamera,
  Scene, Texture, Vector3, WebGLRenderer,
} from "three";
import { contactShadow, machines, type Machine } from "./models";

// Each card keeps its last frame. Only the card under the pointer needs a redraw.
let renderer: WebGLRenderer | undefined;
let users = 0;
const width = 448;
const height = 384;

function createRenderer() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!context) return;
  const studio = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  studio.setSize(width, height, false);
  return studio;
}

export function attach(canvas: HTMLCanvasElement, type: Machine) {
  const link = canvas.closest("a");
  const view = canvas.getContext("2d");
  const studio = renderer ??= createRenderer();
  if (!link || !view || !studio) return;
  users++;
  canvas.width = width;
  canvas.height = height;
  const scene = new Scene();
  const key = new DirectionalLight(0xfffaff, 2.85);
  key.position.set(-4, 6, 4);
  const rim = new DirectionalLight(0xe4f1ff, 2.85);
  rim.position.set(3, 4, -4);
  const fill = new DirectionalLight(0xdce9ff, 1.32);
  fill.position.set(3, 1, 4);
  scene.add(key, rim, fill, new HemisphereLight(0xf6f9ff, 0x8798d0, 1.65));

  const { build, yaw, pitch, footprint } = machines[type];
  const { body: model, reveal } = build();
  const pivot = new Group();
  pivot.add(model);
  scene.add(pivot);
  pivot.rotation.set(pitch, yaw, 0);
  // Fit once at the resting angle so the object doesn't resize as it moves.
  const bounds = new Box3().setFromObject(pivot, true);
  const size = bounds.getSize(new Vector3());
  const half = Math.max(size.y, size.x * height / width) * 0.63;
  const side = half * width / height;
  const camera = new OrthographicCamera(-side, side, half, -half, 0.1, 25);
  bounds.getCenter(camera.position);
  camera.position.z = 10;
  model.add(contactShadow(footprint));

  let x = 0, y = 0, aimX = 0, aimY = 0, frame = 0;
  let active = 0, amount = 0, previous = 0;
  const draw = (now: number) => {
    frame = 0;
    if (studio.getContext().isContextLost()) return;
    const elapsed = Math.max(0, now - previous);
    previous = now;
    const ease = 1 - Math.exp(-elapsed / 70);
    x += (aimX - x) * ease;
    y += (aimY - y) * ease;
    amount += (active - amount) * (1 - Math.exp(-elapsed / 92));
    const moving = Math.abs(aimX - x) + Math.abs(aimY - y) + Math.abs(active - amount) > 0.012;
    if (!moving) { x = aimX; y = aimY; amount = active; }
    pivot.rotation.set(pitch + y * 0.105, yaw + x * 0.34, 0);
    reveal?.(amount);
    studio.render(scene, camera);
    view.clearRect(0, 0, width, height);
    view.drawImage(studio.domElement, 0, 0);
    if (moving) frame = requestAnimationFrame(draw);
  };
  function aim(nextX: number, nextY: number, nextActive = 1) {
    aimX = nextX;
    aimY = nextY;
    active = nextActive;
    if (!frame) {
      previous = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  const move = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const rect = link.getBoundingClientRect();
    aim(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
  };
  const reset = () => aim(0, 0, 0);
  const focus = () => aim(-Math.sign(yaw) * 0.62, 0.2);
  link.addEventListener("pointermove", move);
  link.addEventListener("pointerleave", reset);
  link.addEventListener("focus", focus);
  link.addEventListener("blur", reset);
  draw(0);
  canvas.dataset.ready = "";

  return () => {
    cancelAnimationFrame(frame);
    link.removeEventListener("pointermove", move);
    link.removeEventListener("pointerleave", reset);
    link.removeEventListener("focus", focus);
    link.removeEventListener("blur", reset);
    model.traverse(part => {
      if (!(part instanceof Mesh)) return;
      part.geometry.dispose();
      if (part.material.map instanceof Texture) part.material.map.dispose();
      part.material.dispose();
    });
    delete canvas.dataset.ready;
    if (--users === 0) {
      studio.dispose();
      studio.forceContextLoss();
      renderer = undefined;
    }
  };
}
