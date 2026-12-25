// Cached server data shared by views.
import { api } from './api.js';
let projects = null, at = 0;
export async function getProjects(force) {
  if (!force && projects && Date.now() - at < 30000) return projects;
  const r = await api('/projects' + (force ? '?fresh' : ''));
  projects = r; at = Date.now();
  return r;
}
export const invalidateProjects = () => { at = 0; };
