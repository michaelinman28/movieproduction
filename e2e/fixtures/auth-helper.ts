import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const AUTH_FILE = path.join(__dirname, '..', '.auth', 'user.json');

export function hasAuth(): boolean {
  try {
    const data = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'));
    return data.cookies?.length > 0 || data.origins?.some((o: { localStorage?: unknown[] }) => o.localStorage?.length > 0);
  } catch {
    return false;
  }
}
