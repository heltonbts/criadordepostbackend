import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
const PROFILE_PATH = path.join(DATA_DIR, 'profile.json');
const AVATAR_PATH = path.join(DATA_DIR, 'avatar.bin');

export type Theme = 'dark' | 'light';

export type Profile = {
  name: string;
  handle: string;
  verified: boolean;
  defaultTheme: Theme;
  avatarMime?: string;
};

const DEFAULT: Profile = {
  name: 'Criador',
  handle: 'criador',
  verified: false,
  defaultTheme: 'dark',
};

async function ensureDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function getProfile(): Promise<Profile> {
  try {
    const raw = await fs.readFile(PROFILE_PATH, 'utf8');
    return { ...DEFAULT, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT };
  }
}

export async function setProfile(patch: Partial<Profile>): Promise<Profile> {
  await ensureDir();
  const current = await getProfile();
  const next: Profile = { ...current, ...patch };
  await fs.writeFile(PROFILE_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export async function setAvatarFromUrl(url: string): Promise<void> {
  await ensureDir();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar avatar (${res.status}): ${url}`);
  const mime = res.headers.get('content-type') ?? 'image/png';
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(AVATAR_PATH, buf);
  await setProfile({ avatarMime: mime });
}

export async function setAvatarFromBase64(base64: string, mime = 'image/png'): Promise<void> {
  await ensureDir();
  const buf = Buffer.from(base64, 'base64');
  await fs.writeFile(AVATAR_PATH, buf);
  await setProfile({ avatarMime: mime });
}

export async function readAvatar(): Promise<Buffer | null> {
  try {
    return await fs.readFile(AVATAR_PATH);
  } catch {
    return null;
  }
}
