import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { makeInputFrame } from "./inputSource.js";

// Flat-mode (desktop) input. Mouse-look via PointerLockControls; movement from
// WASD + Space + a connected PC gamepad (standard mapping, e.g. Xbox).
// Gamepad right stick = smooth yaw + pitch on the camera (standard FPS look).
// Snap-turn is VR-only — desktop gets continuous rotation like every other FPS.

const LOOK_SPEED = 5.0;        // rad/sec at full stick deflection (~286°/s)
const LOOK_DEADZONE = 0.12;
const PITCH_LIMIT = Math.PI / 2 - 0.01;
const _euler = new THREE.Euler(0, 0, 0, "YXZ");

function isEditable(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  return !["checkbox", "radio", "range", "button", "submit", "reset", "file", "color"].includes(el.type);
}

export function createFlatControls(camera, /* unused */_player, domElement) {
  const controls = new PointerLockControls(camera, domElement);

  const keys = { w: false, a: false, s: false, d: false, space: false, shift: false };
  let placeScreenPending = false;   // T 键按下（边沿，按住不连发），readInputs 取走一次
  const onKey = (down) => (e) => {
    // 在文本框里打字（抽屉里的「电脑地址」「口令」）不算操作：不走路、不吞空格、不挪屏幕。
    // 松开照常处理，免得在框外按下、框里松开时键卡住。
    if (down && isEditable(e.target)) return;
    const k = e.code;
    if (k === "KeyW") keys.w = down;
    else if (k === "KeyA") keys.a = down;
    else if (k === "KeyS") keys.s = down;
    else if (k === "KeyD") keys.d = down;
    else if (k === "Space") { keys.space = down; if (down) e.preventDefault(); }
    else if (k === "ShiftLeft" || k === "ShiftRight") keys.shift = down;  // dash
    else if (k === "KeyT") { if (down && !e.repeat) placeScreenPending = true; }  // 把房间里的 PC 屏幕挪到面前
    else return;
  };
  document.addEventListener("keydown", onKey(true));
  document.addEventListener("keyup", onKey(false));

  // Standard gamepad mapping (Xbox / DualShock / DualSense / Steam / generic):
  //   axes[0,1] = left stick (X right+, Y down+)   → walk
  //   axes[2,3] = right stick (X right+, Y down+)  → smooth yaw + pitch (look)
  //   buttons[0] = bottom face button (A / Cross)   → jump
  //   buttons[10] = left stick press (L3)           → dash
  function readGamepad() {
    const pads = navigator.getGamepads?.() || [];
    for (const p of pads) {
      if (p && p.mapping === "standard" && p.connected) return p;
    }
    return null;
  }

  // Read gameplay inputs (called once per render frame, then handed to
  // physics steps). NO writes — just observation. This is the FLAT adapter of
  // the InputSource seam: it only observes the shared fields; snapStickX/reload/
  // respawn come from makeInputFrame's defaults (XR-only, inert on this path).
  function readInputs() {
    const placeScreen = placeScreenPending;
    placeScreenPending = false;
    let walkX = 0, walkZ = 0, jumpHeld = false, dash = keys.shift;
    if (keys.w) walkZ += 1;
    if (keys.s) walkZ -= 1;
    if (keys.a) walkX -= 1;
    if (keys.d) walkX += 1;
    if (keys.space) jumpHeld = true;

    const pad = readGamepad();
    if (pad) {
      if (walkX === 0 && walkZ === 0) {
        walkX += pad.axes[0] || 0;
        walkZ += -(pad.axes[1] || 0);
      }
      if (pad.buttons[0]?.pressed) jumpHeld = true;
      if (pad.buttons[10]?.pressed) dash = true;   // L3 = dash
    }
    return makeInputFrame({ walkX, walkZ, jumpHeld, dash, placeScreen });
  }

  // Apply gamepad smooth-look to camera.quaternion. Per-render-frame
  // (representation, NOT physics) — must match render rate or the look
  // feels rate-coupled. Mouse-look is handled internally by
  // PointerLockControls via mousemove events, already per-frame.
  function applyLook(dt) {
    const pad = readGamepad();
    if (!pad) return;
    const lx = pad.axes[2] || 0;
    const ly = pad.axes[3] || 0;
    if (Math.abs(lx) <= LOOK_DEADZONE && Math.abs(ly) <= LOOK_DEADZONE) return;
    _euler.setFromQuaternion(camera.quaternion, "YXZ");
    _euler.y -= lx * LOOK_SPEED * dt;
    _euler.x -= ly * LOOK_SPEED * dt;
    if (_euler.x > PITCH_LIMIT) _euler.x = PITCH_LIMIT;
    else if (_euler.x < -PITCH_LIMIT) _euler.x = -PITCH_LIMIT;
    _euler.z = 0;
    camera.quaternion.setFromEuler(_euler);
  }

  return { controls, readInputs, applyLook, isLocked: () => controls.isLocked };
}
