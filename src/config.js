const rawMode = String(import.meta.env.VITE_API_MODE || 'mock').toLowerCase().trim();
const rawDemoTools = String(import.meta.env.VITE_DEMO_TOOLS ?? '').toLowerCase().trim();

export const API_MODE = rawMode === 'http' ? 'http' : 'mock';
export const IS_MOCK = API_MODE === 'mock';
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// Demo tools and one-click sample sign-in buttons:
// - Explicitly disabled by default per product requirements.
// - Only enabled when VITE_DEMO_TOOLS=true is explicitly set.
export const DEMO_TOOLS_ENABLED = rawDemoTools === 'true';

export const SAMPLE_DATA_LABEL =
  String(import.meta.env.VITE_SAMPLE_DATA_LABEL ?? '').toLowerCase().trim() === 'true';

export default { API_MODE, IS_MOCK, API_URL, DEMO_TOOLS_ENABLED, SAMPLE_DATA_LABEL };
