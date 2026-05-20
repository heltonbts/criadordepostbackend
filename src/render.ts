import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getProfile, readAvatar, type Profile, type Theme } from './profile.js';

const W = 1080;
const H = 1350;

// "Liberation Sans" é a fonte instalada no container (clone do Arial/Helvetica).
// Helvetica/Arial ficam no stack pra dev local no macOS.
const FONT_STACK = '"Liberation Sans", "DejaVu Sans", Helvetica, Arial, sans-serif';

const THEMES = {
  dark:  { bg: '#000000', text: '#e7e9ea', muted: '#71767b', accent: '#1d9bf0', avatarBg: '#2f3336' },
  light: { bg: '#ffffff', text: '#0f1419', muted: '#536471', accent: '#1d9bf0', avatarBg: '#cfd9de' },
} as const;

type Token = { text: string; bold: boolean; isBreak?: boolean };

export type RenderOptions = {
  text: string;
  theme?: Theme;
  profileOverride?: Partial<Profile>;
};

export async function renderPostPng(opts: RenderOptions): Promise<Buffer> {
  const profile: Profile = { ...(await getProfile()), ...(opts.profileOverride ?? {}) };
  const themeKey: Theme = opts.theme ?? profile.defaultTheme;
  const theme = THEMES[themeKey];

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // ------- helpers ---------------------------------------------------------
  const setFont = (size: number, weight: 'normal' | 'bold' = 'normal'): void => {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
  };

  const plainText = (t: string): string => t.replace(/\*\*([^*]+)\*\*/g, '$1');

  const pickFontSize = (text: string): number => {
    const len = text.length;
    if (len <= 70) return 64;
    if (len <= 140) return 56;
    if (len <= 220) return 48;
    if (len <= 340) return 42;
    if (len <= 460) return 36;
    return 32;
  };

  const parseBold = (text: string): { text: string; bold: boolean }[] => {
    const segments: { text: string; bold: boolean }[] = [];
    const re = /\*\*([^*\n]+)\*\*/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) segments.push({ text: text.slice(last, m.index), bold: false });
      segments.push({ text: m[1], bold: true });
      last = re.lastIndex;
    }
    if (last < text.length) segments.push({ text: text.slice(last), bold: false });
    return segments;
  };

  const tokenize = (segments: { text: string; bold: boolean }[]): Token[] => {
    const tokens: Token[] = [];
    for (const seg of segments) {
      const parts = seg.text.split(/(\n|\s+)/).filter((p) => p !== '');
      for (const p of parts) {
        if (p === '\n') tokens.push({ text: '\n', bold: false, isBreak: true });
        else tokens.push({ text: p, bold: seg.bold });
      }
    }
    return tokens;
  };

  const wrapTokens = (tokens: Token[], maxWidth: number, size: number): Token[][] => {
    const lines: Token[][] = [];
    let line: Token[] = [];
    let lineW = 0;
    const trim = (arr: Token[]): void => {
      while (arr.length && /^\s+$/.test(arr[arr.length - 1].text)) arr.pop();
    };
    for (const tok of tokens) {
      if (tok.isBreak) {
        trim(line);
        lines.push(line);
        line = [];
        lineW = 0;
        continue;
      }
      setFont(size, tok.bold ? 'bold' : 'normal');
      const w = ctx.measureText(tok.text).width;
      const isSpace = /^\s+$/.test(tok.text);
      if (isSpace && line.length === 0) continue;
      if (lineW + w > maxWidth && line.length > 0) {
        trim(line);
        lines.push(line);
        line = [];
        lineW = 0;
        if (isSpace) continue;
      }
      line.push(tok);
      lineW += w;
    }
    trim(line);
    lines.push(line);
    return lines;
  };

  const drawTokenLine = (tokens: Token[], x: number, y: number, size: number): void => {
    let cx = x;
    for (const tok of tokens) {
      setFont(size, tok.bold ? 'bold' : 'normal');
      const isAccent =
        /^@\w/.test(tok.text) ||
        /^#\w/.test(tok.text) ||
        /^https?:\/\/\S+/i.test(tok.text);
      ctx.fillStyle = isAccent ? theme.accent : theme.text;
      ctx.fillText(tok.text, cx, y);
      cx += ctx.measureText(tok.text).width;
    }
  };

  const drawVerifiedBadge = (cx: number, cy: number, size: number, color: string): void => {
    const lobes = 8;
    const points = lobes * 2;
    const outerR = size / 2;
    const innerR = outerR * 0.84;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = size * 0.14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.22, cy + size * 0.02);
    ctx.lineTo(cx - size * 0.04, cy + size * 0.20);
    ctx.lineTo(cx + size * 0.26, cy - size * 0.18);
    ctx.stroke();
    ctx.restore();
  };

  const drawAvatar = async (cx: number, cy: number, size: number): Promise<void> => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const avatarBuf = await readAvatar();
    let drew = false;
    if (avatarBuf) {
      try {
        const img = await loadImage(avatarBuf);
        const ratio = Math.max(size / img.width, size / img.height);
        const dw = img.width * ratio;
        const dh = img.height * ratio;
        ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
        drew = true;
      } catch {
        drew = false;
      }
    }
    if (!drew) {
      ctx.fillStyle = theme.avatarBg;
      ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
      const initials = (profile.name || '?')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase() ?? '')
        .join('');
      ctx.fillStyle = theme.bg === '#000000' ? '#71767b' : '#ffffff';
      setFont(size * 0.42, 'bold');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials || '?', cx, cy + 2);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  };

  // ------- render ----------------------------------------------------------
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  const padX = 72;
  const avatarSize = 120;
  const headerToText = 60;
  const bodyMaxW = W - padX * 2;
  const fontSize = pickFontSize(plainText(opts.text));
  const lineHeight = Math.round(fontSize * 1.32);
  const tokens = tokenize(parseBold(opts.text));
  const lines = wrapTokens(tokens, bodyMaxW, fontSize);

  const headerH = avatarSize;
  const bodyH = lines.length * lineHeight;
  const totalH = headerH + headerToText + bodyH;
  const blockTop = Math.max(80, (H - totalH) / 2);

  const avatarX = padX;
  const avatarY = blockTop;
  const avatarCX = avatarX + avatarSize / 2;
  const avatarCY = avatarY + avatarSize / 2;
  await drawAvatar(avatarCX, avatarCY, avatarSize);

  const headX = avatarX + avatarSize + 26;
  const nameY = avatarCY - 6;

  setFont(40, 'bold');
  ctx.fillStyle = theme.text;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(profile.name || ' ', headX, nameY);
  const nameWidth = ctx.measureText(profile.name || ' ').width;

  if (profile.verified) {
    const badgeSize = 38;
    drawVerifiedBadge(headX + nameWidth + 18 + badgeSize / 2, nameY - 14, badgeSize, theme.accent);
  }

  setFont(32);
  ctx.fillStyle = theme.muted;
  ctx.fillText('@' + (profile.handle || ''), headX, nameY + 44);

  let y = blockTop + headerH + headerToText + fontSize;
  for (const line of lines) {
    drawTokenLine(line, padX, y, fontSize);
    y += lineHeight;
  }

  return canvas.toBuffer('image/png');
}
