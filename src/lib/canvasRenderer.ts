import {
  formatFileNameForLanguage,
  formatFunctionNameForLanguage,
  LANGUAGES,
} from "./languages";
import { sliceHighlightTokens, tokenizeCodeLine } from "./syntaxHighlighter";
import type { CodeLineItem, PetKind, StudioSettings } from "./types";

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;
export const CANVAS_FPS = 30;

const FONT_SIZE = 36;
const LINE_HEIGHT = 72;
const GUTTER_WIDTH = 76;
const CODE_BASE_LEFT = 148;
const INDENT_SPACES = 2;
const PET_ROTATION: readonly PetKind[] = ["cat", "rabbit", "fox"];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function computeLineTypingState(
  line: CodeLineItem,
  lyricTime: number,
  isActive: boolean,
  typingSpeedCps: number
): { visibleChars: number; smoothChars: number; isTyping: boolean } {
  const isHeader =
    line.displayLineNumber === 1 &&
    (line.code.includes("function ") ||
      line.code.includes("def ") ||
      line.code.includes("fn ") ||
      line.code.startsWith("auto "));
  const openParenIdx = isHeader && line.code.includes("(") ? line.code.indexOf("(") + 1 : 0;
  const preLead = isHeader && openParenIdx > 0 ? Math.min(1.5, Math.max(0, line.startTime - 0.5)) : 0;

  if (lyricTime < line.startTime - preLead) {
    return { visibleChars: 0, smoothChars: 0, isTyping: false };
  }

  if (isHeader && preLead > 0 && lyricTime < line.startTime) {
    const t = clamp((lyricTime - (line.startTime - preLead)) / (preLead * 0.9), 0, 1);
    const sc = openParenIdx * t;
    return { visibleChars: Math.floor(sc), smoothChars: sc, isTyping: t < 1 };
  }

  if (line.wordSegments && line.wordSegments.length > 0) {
    let sc = isHeader ? openParenIdx : 0;
    let typing = false;
    for (let i = 0; i < line.wordSegments.length; i++) {
      const seg = line.wordSegments[i];
      if (lyricTime < seg.startTime) break;
      const effStart = i === 0 && isHeader ? Math.max(seg.startChar, openParenIdx) : seg.startChar;
      const segLen = Math.max(1, seg.endChar - effStart);
      const natural = segLen / Math.max(5, typingSpeedCps);
      const wordDur = Math.min(seg.duration * 0.92, Math.max(0.28, Math.min(1.45, natural)));
      const elapsed = lyricTime - seg.startTime;
      if (elapsed >= wordDur) {
        sc = seg.endChar;
      } else {
        sc = effStart + segLen * clamp(elapsed / wordDur, 0, 1);
        typing = isActive;
        break;
      }
    }
    const done = sc >= line.code.length;
    return {
      visibleChars: done ? line.code.length : Math.floor(sc),
      smoothChars: done ? line.code.length : sc,
      isTyping: typing && !done,
    };
  }

  const charCount = Math.max(1, line.code.length);
  const targetDur = line.isAutoClosing
    ? 0.22
    : clamp(
        Math.min(line.duration * 0.88, charCount / Math.max(5, typingSpeedCps)),
        0.4,
        Math.max(0.4, line.duration * 0.92)
      );
  const progress = clamp((lyricTime - line.startTime) / targetDur, 0, 1);
  const sc = progress * line.code.length;
  return {
    visibleChars: progress >= 1 ? line.code.length : Math.floor(sc),
    smoothChars: progress >= 1 ? line.code.length : sc,
    isTyping: isActive && progress < 1,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawSquiggle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number
) {
  ctx.save();
  ctx.strokeStyle = "#F43F5E";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const step = 6;
  ctx.moveTo(x, y);
  for (let px = 0; px < width; px += step) {
    const dir = (px / step) % 2 === 0 ? -3 : 3;
    ctx.quadraticCurveTo(x + px + step / 2, y + dir, x + Math.min(width, px + step), y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawWalkingPet(
  ctx: CanvasRenderingContext2D,
  kind: PetKind,
  x: number,
  y: number,
  t: number,
  isWalking: boolean
) {
  const speed = isWalking ? 11.5 : 2.2;
  const phase = t * speed;
  const legA = isWalking ? Math.sin(phase) * 0.45 : 0;
  const legB = isWalking ? Math.sin(phase + Math.PI) * 0.45 : 0;
  const tail = Math.sin(t * (isWalking ? 7.5 : 3.2)) * 0.25;
  const bobY =
    kind === "rabbit"
      ? isWalking
        ? -Math.abs(Math.sin(phase * 0.7)) * 13
        : -Math.abs(Math.sin(t * 2.5)) * 2
      : isWalking
      ? -Math.abs(Math.sin(phase)) * 4
      : Math.sin(t * 2.4) * 1.5;

  ctx.save();
  ctx.translate(x, y + bobY);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "cat") {
    ctx.shadowColor = "#38BDF8";
    ctx.shadowBlur = 14;
    // Ekor
    ctx.save();
    ctx.translate(-22, -16);
    ctx.rotate(tail);
    ctx.strokeStyle = "#D977FF";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-14, -4, -18, -22, -6, -26);
    ctx.stroke();
    ctx.restore();
    // Kaki
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 3.2;
    for (const [lx, rot, alpha] of [
      [-14, legA, 1],
      [-8, legB, 0.65],
      [10, legB, 1],
      [16, legA, 0.65],
    ] as const) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(lx, -8);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(1, 14);
      ctx.stroke();
      ctx.restore();
    }
    // Badan
    ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, -20, -21, 38, 15, 7.5);
    ctx.fill();
    ctx.stroke();
    // Kepala & telinga
    ctx.fillStyle = "rgba(217, 119, 255, 0.35)";
    ctx.strokeStyle = "#D977FF";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(15, -31);
    ctx.lineTo(11, -41);
    ctx.lineTo(20, -34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(23, -32);
    ctx.lineTo(28, -41);
    ctx.lineTo(30, -30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(56, 189, 248, 0.26)";
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(21, -24, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(25, -25.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "rabbit") {
    ctx.shadowColor = "#FB7185";
    ctx.shadowBlur = 14;
    // Ekor bulat
    ctx.fillStyle = "rgba(251, 191, 36, 0.38)";
    ctx.strokeStyle = "#FBBF24";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-20, -11, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Kaki
    ctx.strokeStyle = "#FB7185";
    ctx.lineWidth = 3.2;
    ctx.save();
    ctx.translate(-10, -7);
    ctx.rotate(legA);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-4, 10, 7, 12);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(12, -8);
    ctx.rotate(legB);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(5, 12);
    ctx.stroke();
    ctx.restore();
    // Badan
    ctx.fillStyle = "rgba(251, 113, 133, 0.24)";
    ctx.beginPath();
    ctx.ellipse(0, -13, 17, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Telinga panjang
    ctx.strokeStyle = "#FBBF24";
    ctx.fillStyle = "rgba(251, 191, 36, 0.24)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(12, -37, 3.6, 12, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#FB7185";
    ctx.fillStyle = "rgba(251, 113, 133, 0.24)";
    ctx.beginPath();
    ctx.ellipse(20, -38, 3.6, 12, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Kepala
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(17, -21, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(21, -22.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Fox (Rubah)
    ctx.shadowColor = "#FB923C";
    ctx.shadowBlur = 15;
    ctx.save();
    ctx.translate(-18, -14);
    ctx.rotate(tail);
    ctx.fillStyle = "rgba(251, 146, 60, 0.34)";
    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-14, -8, -28, -2, -24, 8);
    ctx.bezierCurveTo(-18, 14, -6, 10, 0, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FDE047";
    ctx.beginPath();
    ctx.arc(-21, 5, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 3.2;
    for (const [lx, rot, alpha] of [
      [-13, legA, 1],
      [-7, legB, 0.65],
      [12, legB, 1],
      [18, legA, 0.65],
    ] as const) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(lx, -8);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(2, 14);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = "rgba(251, 146, 60, 0.24)";
    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, -18, -21, 39, 14, 7);
    ctx.fill();
    ctx.stroke();
    // Telinga lancip
    ctx.fillStyle = "rgba(253, 224, 71, 0.32)";
    ctx.strokeStyle = "#FDE047";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(16, -29);
    ctx.lineTo(12, -41);
    ctx.lineTo(22, -32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(23, -30);
    ctx.lineTo(27, -41);
    ctx.lineTo(30, -28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Kepala bermoncong
    ctx.fillStyle = "rgba(251, 146, 60, 0.28)";
    ctx.strokeStyle = "#FB923C";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(13, -26);
    ctx.quadraticCurveTo(22, -33, 31, -25);
    ctx.lineTo(37, -20);
    ctx.lineTo(29, -16);
    ctx.quadraticCurveTo(18, -14, 13, -26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(26, -24, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawEditorChrome(
  ctx: CanvasRenderingContext2D,
  settings: StudioSettings,
  reveal: number
) {
  const lang = LANGUAGES[settings.language];
  const fileName = formatFileNameForLanguage(settings.title, settings.language);
  const fnName = formatFunctionNameForLanguage(settings.title, settings.language);
  const x = 100;
  const y = 215 - (1 - reveal) * 26;
  const w = CANVAS_WIDTH - 200;

  ctx.save();
  ctx.globalAlpha = reveal;
  ctx.fillStyle = "#0B0D13";
  ctx.strokeStyle = "#1B2030";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, x, y, w, 178, 12);
  ctx.fill();
  ctx.stroke();

  // Titlebar dots
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = "#3A4256";
    ctx.beginPath();
    ctx.arc(x + 34 + i * 24, y + 26, 6.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Titlebar pill
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  drawRoundedRect(ctx, x + w / 2 - 150, y + 10, 300, 32, 7);
  ctx.fill();
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillStyle = "#8B95A8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${fileName} - STUDIO`, x + w / 2, y + 26);

  // Divider 1
  ctx.strokeStyle = "#1B2030";
  ctx.beginPath();
  ctx.moveTo(x, y + 52);
  ctx.lineTo(x + w, y + 52);
  ctx.stroke();

  // Active tab
  const tabW = Math.max(255, fileName.length * 15 + 115);
  ctx.fillStyle = "#07080C";
  ctx.fillRect(x + 1, y + 53, tabW, 70);
  ctx.fillStyle = "#D977FF";
  ctx.fillRect(x + 1, y + 53, tabW, 3);

  // Language badge
  ctx.fillStyle = lang.badgeBg;
  drawRoundedRect(ctx, x + 26, y + 71, 40, 34, 6);
  ctx.fill();
  ctx.fillStyle = lang.badgeText;
  ctx.font = '800 16px "JetBrains Mono", monospace';
  ctx.textAlign = "center";
  ctx.fillText(lang.badge, x + 46, y + 89);

  // File name
  ctx.fillStyle = "#F1F5F9";
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.textAlign = "left";
  ctx.fillText(fileName, x + 80, y + 89);

  // Secondary tab
  ctx.globalAlpha = reveal * 0.42;
  ctx.fillStyle = "#8B95A8";
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText(lang.secondaryFile, x + tabW + 32, y + 89);
  ctx.globalAlpha = reveal;

  // Breadcrumb
  ctx.fillStyle = "#07080C";
  ctx.fillRect(x + 1, y + 124, w - 2, 52);
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ctx.textAlign = "left";
  let bx = x + 28;
  const by = y + 150;
  ctx.fillStyle = "#8B95A8";
  ctx.fillText(`${lang.folder} > `, bx, by);
  bx += ctx.measureText(`${lang.folder} > `).width;
  ctx.fillStyle = "#F1F5F9";
  ctx.fillText(`${fileName} > `, bx, by);
  bx += ctx.measureText(`${fileName} > `).width;
  ctx.fillStyle = "#FB7185";
  ctx.fillText(`${lang.fnBadge} `, bx, by);
  bx += ctx.measureText(`${lang.fnBadge} `).width;
  ctx.fillStyle = "#FBBF24";
  ctx.fillText(fnName, bx, by);

  ctx.restore();
}

function drawIntroShowcase(
  ctx: CanvasRenderingContext2D,
  currentTime: number,
  showcaseEnd: number,
  settings: StudioSettings
) {
  if (currentTime >= showcaseEnd) return;
  const fadeIn = easeOutCubic(clamp((currentTime - 0.7) / 1.0, 0, 1));
  const fadeOutStart = Math.max(1.8, showcaseEnd - 1.2);
  const fadeOut = 1 - easeInOutCubic(clamp((currentTime - fadeOutStart) / 1.1, 0, 1));
  const alpha = fadeIn * fadeOut;
  if (alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;

  // JSDoc Author Box
  const boxX = 86;
  const boxY = 430;
  const boxW = CANVAS_WIDTH - 172;
  const boxH = 268;
  ctx.fillStyle = "rgba(11, 13, 19, 0.86)";
  ctx.strokeStyle = "#1B2030";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 14);
  ctx.fill();
  ctx.stroke();

  const headerLines = [
    { prefix: "/**", tag: "", val: "", col: "#6E7B91" },
    { prefix: " * ", tag: "@title  ", val: settings.title || "Lirik", col: "#FBBF24" },
    { prefix: " * ", tag: "@artist ", val: settings.artist || "Artist", col: "#FB7185" },
    { prefix: " * ", tag: "@author ", val: settings.author || "ikanngeming", col: "#38BDF8" },
    { prefix: " */", tag: "", val: "", col: "#6E7B91" },
  ];
  const totalChars = headerLines.reduce((s, l) => s + l.prefix.length + l.tag.length + l.val.length, 0);
  const typed = Math.floor(clamp((currentTime - 1.0) / Math.min(3.0, showcaseEnd * 0.45), 0, 1) * totalChars);

  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let cursorCount = 0;
  headerLines.forEach((line, idx) => {
    const full = line.prefix + line.tag + line.val;
    const shown = clamp(typed - cursorCount, 0, full.length);
    cursorCount += full.length;
    if (shown === 0 && idx > 0) return;

    const ly = boxY + 46 + idx * 45;
    let lx = boxX + 34;
    const pPart = full.slice(0, Math.min(shown, line.prefix.length));
    const tPart = shown > line.prefix.length ? full.slice(line.prefix.length, Math.min(shown, line.prefix.length + line.tag.length)) : "";
    const vPart = shown > line.prefix.length + line.tag.length ? full.slice(line.prefix.length + line.tag.length, shown) : "";

    ctx.fillStyle = "#6E7B91";
    ctx.fillText(pPart, lx, ly);
    lx += ctx.measureText(pPart).width;
    ctx.fillStyle = "#D977FF";
    ctx.fillText(tPart, lx, ly);
    lx += ctx.measureText(tPart).width;
    ctx.fillStyle = line.col;
    ctx.fillText(vPart, lx, ly);
  });

  // Bunga mekar di tengah + ikan neon + kucing & rubah (tanpa hewan terbang)
  if (showcaseEnd >= 3.5) {
    const bloom = easeOutCubic(clamp((currentTime - 1.8) / 5.5, 0, 1));
    const cx = CANVAS_WIDTH / 2;
    const cy = 1140;

    // Aura bunga
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(10, 260 * bloom));
    grad.addColorStop(0, "rgba(217, 119, 255, 0.28)");
    grad.addColorStop(0.6, "rgba(56, 189, 248, 0.08)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 260 * bloom, 0, Math.PI * 2);
    ctx.fill();

    // Batang & daun
    ctx.strokeStyle = "#2DD4BF";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 220 * bloom);
    ctx.quadraticCurveTo(cx + Math.sin(currentTime) * 14, cy + 110 * bloom, cx, cy);
    ctx.stroke();

    // Kelopak bunga mekar
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(currentTime * 0.55) * 0.12);
    const breath = bloom * (1 + Math.sin(currentTime * 1.4) * 0.035);
    ctx.scale(breath, breath);
    for (let p = 0; p < 8; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI) / 4);
      const col = p % 2 === 0 ? "#D977FF" : "#FB7185";
      ctx.strokeStyle = col;
      ctx.fillStyle = p % 2 === 0 ? "rgba(217,119,255,0.16)" : "rgba(251,113,133,0.16)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-34, -55, -32, -135, 0, -165);
      ctx.bezierCurveTo(32, -135, 34, -55, 0, 0);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = "#FDE047";
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ikan neon berenang
    const fishCycle = ((currentTime * 0.16) % 1.4) - 0.2;
    const fx = -120 + fishCycle * 1320;
    const fy = 950 + Math.sin(currentTime * 1.4) * 65;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(Math.cos(currentTime * 1.4) * 0.16);
    ctx.strokeStyle = "#38BDF8";
    ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-55, 0);
    ctx.bezierCurveTo(-25, -32, 32, -32, 65, 0);
    ctx.bezierCurveTo(32, 32, -25, 32, -55, 0);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-55, 0);
    ctx.lineTo(-92, -26 + Math.sin(currentTime * 8) * 10);
    ctx.lineTo(-92, 26 + Math.sin(currentTime * 8) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(38, -5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Kucing & rubah berjalan di kiri dan kanan bawah bunga
    drawWalkingPet(ctx, "cat", 240 + Math.sin(currentTime * 0.45) * 55, 1365, currentTime, true);
    drawWalkingPet(ctx, "fox", 830 - Math.sin(currentTime * 0.38) * 55, 1365, currentTime, true);
  }

  // Equalizer bawah + countdown
  const eqY = 1660;
  const barCount = 24;
  const totalEqW = barCount * 18;
  const startX = (CANVAS_WIDTH - totalEqW) / 2;
  for (let i = 0; i < barCount; i++) {
    const wave = 0.25 + 0.75 * Math.abs(Math.sin(currentTime * 3.4 + i * 0.45) * Math.cos(currentTime * 1.7 - i * 0.22));
    const h = 10 + wave * 48;
    ctx.fillStyle = i % 3 === 0 ? "#38BDF8" : i % 3 === 1 ? "#D977FF" : "#2DD4BF";
    drawRoundedRect(ctx, startX + i * 18, eqY - h, 8, h, 4);
    ctx.fill();
  }

  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillStyle = "#8B95A8";
  ctx.textAlign = "left";
  ctx.fillText(`// intro.play(${settings.author || "ikanngeming"})`, 110, 1710);
  ctx.fillStyle = "#38BDF8";
  ctx.textAlign = "right";
  ctx.fillText(`${Math.max(0, showcaseEnd - currentTime).toFixed(1)}s`, CANVAS_WIDTH - 110, 1710);

  const waitPct = clamp(currentTime / Math.max(0.1, showcaseEnd), 0, 1);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  drawRoundedRect(ctx, 110, 1738, CANVAS_WIDTH - 220, 6, 3);
  ctx.fill();
  ctx.fillStyle = "#38BDF8";
  drawRoundedRect(ctx, 110, 1738, (CANVAS_WIDTH - 220) * waitPct, 6, 3);
  ctx.fill();

  ctx.restore();
}

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  /** Waktu lagu saat ini (detik, mulai dari clipStartSeconds) */
  songTime: number;
  clipStartSeconds: number;
  clipEndSeconds: number;
  codeLines: CodeLineItem[];
  settings: StudioSettings;
}

/**
 * Merender satu frame 1080x1920 penuh ke Canvas 2D.
 * Dipakai bersama oleh Preview real-time dan WebCodecs MP4 Exporter.
 */
export function renderLyricFrame(params: RenderFrameParams): void {
  const { ctx, songTime, clipStartSeconds, clipEndSeconds, codeLines, settings } = params;
  const elapsed = Math.max(0, songTime - clipStartSeconds);
  const lyricTime = songTime + settings.syncOffsetSeconds;
  const totalEnd = clipEndSeconds + settings.outroDurationSeconds;

  // Background hitam pekat
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#020204";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Outro fade out gelap di akhir video
  const outroOpacity =
    songTime <= clipEndSeconds
      ? 1
      : 1 - easeInOutCubic(clamp((songTime - clipEndSeconds) / Math.max(0.2, settings.outroDurationSeconds), 0, 1));

  if (outroOpacity <= 0.002) {
    ctx.restore();
    return;
  }

  ctx.globalAlpha = outroOpacity;

  // Tentukan baris aktif & smoothIndex
  let activeIndex = -1;
  for (let i = 0; i < codeLines.length; i++) {
    const start =
      i === 0 && codeLines[0].code.includes("(")
        ? Math.max(clipStartSeconds, codeLines[0].startTime - 1.5)
        : codeLines[i].startTime;
    if (lyricTime >= start) activeIndex = i;
    else break;
  }

  let smoothIndex = Math.max(0, activeIndex);
  if (activeIndex > 0) {
    const line = codeLines[activeIndex];
    const trDur = clamp(line.duration * 0.25, 0.18, 0.45);
    const el = lyricTime - line.startTime;
    if (el < trDur) {
      smoothIndex = activeIndex - 1 + easeOutCubic(el / trDur);
    }
  }

  const lineStates = codeLines.map((line, idx) =>
    computeLineTypingState(line, lyricTime, idx === activeIndex, settings.typingSpeedCps)
  );

  const activeLine = activeIndex >= 0 ? codeLines[activeIndex] : null;
  const activeState = activeIndex >= 0 ? lineStates[activeIndex] : null;
  const isActivelyTyping = activeState?.isTyping ?? false;

  const firstLyricStart = codeLines.length > 0 ? codeLines[0].startTime : clipStartSeconds + 2;
  const showcaseEnd =
    codeLines.length > 0 && codeLines[0].code.includes("(")
      ? Math.max(clipStartSeconds + 2, firstLyricStart - 1.5)
      : firstLyricStart;

  const chromeReveal = easeOutCubic(clamp(elapsed / 1.1, 0, 1));

  // Kamera 3D bergerak kontinu & halus di setiap frame (tanpa loncatan biner saat ketik/jeda)
  const motion = settings.cameraMotion;
  const sectionPhase = (smoothIndex / 2) * Math.PI;
  const smoothZoomWave =
    Math.sin(elapsed * 0.52) * 0.055 +
    Math.cos(elapsed * 0.24 + sectionPhase * 0.35) * 0.032;
  const zoom = 1.2 + smoothZoomWave * motion;
  const rollRad =
    (Math.sin(elapsed * 0.42 + sectionPhase * 0.3) * 0.028 +
      Math.cos(elapsed * 0.19) * 0.01) *
    motion;
  const skewX =
    (Math.sin(sectionPhase * 0.85 + elapsed * 0.28) * 0.068 +
      Math.cos(elapsed * 0.45) * 0.015) *
    motion;
  const skewY =
    Math.cos(elapsed * 0.48 + sectionPhase * 0.4) * 0.026 * motion;
  const driftX = Math.sin(elapsed * 0.62) * 12 * motion;
  const driftY = Math.cos(elapsed * 0.49) * 9 * motion;

  // Ukur karakter monospace untuk tracking kursor di tengah layar
  ctx.font = `700 ${FONT_SIZE}px "JetBrains Mono", monospace`;
  const charW = ctx.measureText("M").width || 21.6;
  const textOriginX = CODE_BASE_LEFT + 20 + GUTTER_WIDTH;
  const anchorX = CANVAS_WIDTH * 0.54;

  const computePanX = (line: CodeLineItem, chars: number): number => {
    const indentW = line.indentLevel * INDENT_SPACES * charW;
    const localCursorX = textOriginX + indentW + chars * charW;
    return -Math.max(0, localCursorX - anchorX);
  };

  let targetPanX = 0;
  if (activeLine && activeState) {
    const curPan = computePanX(activeLine, activeState.smoothChars);
    if (activeIndex > 0) {
      const prev = codeLines[activeIndex - 1];
      const elLine = Math.max(0, lyricTime - activeLine.startTime);
      const retDur = Math.min(0.45, Math.max(0.2, activeLine.duration * 0.25));
      if (elLine < retDur) {
        const prevPan = computePanX(prev, prev.code.length);
        targetPanX = prevPan + (curPan - prevPan) * easeInOutCubic(elLine / retDur);
      } else {
        targetPanX = curPan;
      }
    } else {
      targetPanX = curPan;
    }
  }

  // Transformasi panggung kamera 3D berpusat di pivot (50%, 52%)
  const pivotX = CANVAS_WIDTH * 0.5;
  const pivotY = CANVAS_HEIGHT * 0.52;

  ctx.save();
  ctx.translate(pivotX + driftX, pivotY + driftY);
  ctx.scale(zoom, zoom);
  ctx.rotate(rollRad);
  ctx.transform(1, skewY, skewX, 1, 0, 0);
  ctx.translate(-pivotX, -pivotY);

  // Header VS Code di dalam panggung kamera 3D
  drawEditorChrome(ctx, settings, chromeReveal);

  // Gambar baris-baris kode
  if (activeIndex >= 0) {
    const blinkOn = isActivelyTyping || Math.sin(elapsed * 7.0) > -0.15;

    for (let idx = 0; idx < codeLines.length; idx++) {
      const dist = idx - smoothIndex;
      if (Math.abs(dist) > 9) continue;

      const item = codeLines[idx];
      const st = lineStates[idx];
      const isCur = idx === activeIndex;
      const absDist = Math.abs(dist);
      const rowY = pivotY + dist * LINE_HEIGHT;
      const rowOpacity = Math.max(0.14, 1 - absDist * 0.16);
      const blurPx = absDist < 0.08 ? 0 : Math.min(10, (absDist - 0.08) * 2.1);

      ctx.save();
      ctx.globalAlpha = outroOpacity * rowOpacity;
      if (blurPx > 0.2) {
        ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      }

      const rowBaseX = CODE_BASE_LEFT + targetPanX;

      // Sorotan baris aktif
      if (isCur) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.095)";
        ctx.fillRect(-1000, rowY - LINE_HEIGHT / 2, 5000, LINE_HEIGHT);
        ctx.fillStyle = "rgba(217, 119, 255, 0.75)";
        ctx.fillRect(rowBaseX, rowY - LINE_HEIGHT / 2, 4, LINE_HEIGHT);
      }

      // Gutter nomor baris
      ctx.font = `500 ${Math.round(FONT_SIZE * 0.72)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isCur ? "#A5B4FC" : "#3C465E";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(String(item.displayLineNumber), rowBaseX + GUTTER_WIDTH, rowY);

      // Token kode berwarna + glow kuat
      const allTokens = tokenizeCodeLine(item.code, settings.language, item.squiggleWords);
      const visTokens = sliceHighlightTokens(allTokens, st.visibleChars);
      ctx.font = `700 ${FONT_SIZE}px "JetBrains Mono", monospace`;
      ctx.textAlign = "left";

      let drawX = rowBaseX + GUTTER_WIDTH + 24 + item.indentLevel * INDENT_SPACES * charW;
      const lineStartX = drawX;

      for (const tok of visTokens) {
        const w = ctx.measureText(tok.text).width;
        ctx.fillStyle = tok.color;
        if (isCur && settings.glowIntensity > 0) {
          ctx.shadowColor = tok.color;
          ctx.shadowBlur = 24 * settings.glowIntensity;
          ctx.fillText(tok.text, drawX, rowY);
          ctx.shadowBlur = 8 * settings.glowIntensity;
          ctx.fillText(tok.text, drawX, rowY);
          ctx.shadowBlur = 0;
        } else {
          ctx.shadowBlur = 0;
          ctx.fillText(tok.text, drawX, rowY);
        }

        if (tok.squiggle) {
          drawSquiggle(ctx, drawX, rowY + 21, w);
        }
        drawX += w;
      }

      // Refleksi cermin halus di bawah baris aktif
      if (isCur && visTokens.length > 0) {
        ctx.save();
        ctx.globalAlpha = outroOpacity * 0.2;
        ctx.translate(lineStartX, rowY + 34);
        ctx.scale(1, -0.75);
        let rx = 0;
        for (const tok of visTokens) {
          ctx.fillStyle = tok.color;
          ctx.fillText(tok.text, rx, 0);
          rx += ctx.measureText(tok.text).width;
        }
        ctx.restore();
      }

      // Kursor + Hewan berjalan (ON/OFF) + Popup IntelliSense
      if (isCur) {
        if (blinkOn) {
          ctx.save();
          ctx.fillStyle = "#FFFFFF";
          ctx.shadowColor = "#38BDF8";
          ctx.shadowBlur = 22;
          drawRoundedRect(ctx, drawX + 2, rowY - 22, 4, 44, 2);
          ctx.fill();
          ctx.restore();
        }

        if (settings.showWalkingPets && !item.isAutoClosing) {
          const pet = PET_ROTATION[Math.floor((item.displayLineNumber - 1) / 3) % PET_ROTATION.length];
          drawWalkingPet(ctx, pet, drawX - 20, rowY - 26, elapsed, st.isTyping);
        }

        const prog = st.smoothChars / Math.max(1, item.code.length);
        if (
          !item.isAutoClosing &&
          item.autocompleteOptions.length >= 2 &&
          item.displayLineNumber % 2 === 0 &&
          prog > 0.35 &&
          prog < 0.88
        ) {
          const px = drawX - 42;
          const py = rowY + 34;
          const pw = 250;
          const ph = item.autocompleteOptions.length * 34 + 14;
          ctx.save();
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(15, 18, 28, 0.94)";
          ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, px, py, pw, ph, 8);
          ctx.fill();
          ctx.stroke();

          ctx.font = '500 19px "JetBrains Mono", monospace';
          item.autocompleteOptions.slice(0, 3).forEach((opt, oIdx) => {
            const oy = py + 7 + oIdx * 34;
            if (oIdx === 0) {
              ctx.fillStyle = "rgba(14, 116, 194, 0.6)";
              ctx.fillRect(px + 2, oy, pw - 4, 32);
            }
            ctx.fillStyle = oIdx === 0 ? "#FFFFFF" : "#94A3B8";
            ctx.fillText(opt, px + 18, oy + 17);
          });
          ctx.restore();
        }
      }

      ctx.restore();
    }
  }

  ctx.restore(); // tutup transformasi 3D

  // Overlay gradient fade atas/bawah + vignette gelap
  const vGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
  vGrad.addColorStop(0, "rgba(2,2,4,0.5)");
  vGrad.addColorStop(0.2, "rgba(2,2,4,0.12)");
  vGrad.addColorStop(0.38, "rgba(2,2,4,0)");
  vGrad.addColorStop(0.65, "rgba(2,2,4,0)");
  vGrad.addColorStop(0.85, "rgba(2,2,4,0.75)");
  vGrad.addColorStop(1, "rgba(2,2,4,0.96)");
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Intro showcase di atas vignette agar tetap terang selama intro
  if (settings.showIntroAnimation && activeIndex < 0 && songTime < showcaseEnd) {
    drawIntroShowcase(ctx, songTime, showcaseEnd, settings);
  }

  // Hitamkan total secara halus di akhir outro
  if (songTime > clipEndSeconds) {
    const darkAlpha = easeInOutCubic(
      clamp((songTime - clipEndSeconds) / Math.max(0.2, totalEnd - clipEndSeconds), 0, 1)
    );
    ctx.fillStyle = `rgba(0, 0, 0, ${darkAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  ctx.restore();
}
