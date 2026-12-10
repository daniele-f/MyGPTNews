import { assetPath } from './paths';
export async function loadJson(path, options?: RequestInit) { const response = await fetch(assetPath(path), options); if (!response.ok) throw new Error(`Could not load ${path}.`); return response.json(); }
