import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * The contract: artifacts live at <repoRoot>/measurement/artifacts/<artifactDate>/<filename>.
 * `repoRoot` is normally the client's repo root (e.g. ~/projects/speedyloanadvance-react).
 */
export function artifactDir(repoRoot, artifactDate) {
  return path.join(repoRoot, 'measurement', 'artifacts', artifactDate);
}

export async function ensureArtifactDir(repoRoot, artifactDate) {
  const dir = artifactDir(repoRoot, artifactDate);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function writeArtifact(repoRoot, artifactDate, filename, payload) {
  const dir = await ensureArtifactDir(repoRoot, artifactDate);
  const file = path.join(dir, filename);
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  await fs.writeFile(file, body);
  return file;
}
