const rawMode = String(import.meta.env.VITE_API_MODE || 'mock').toLowerCase().trim();

export const API_MODE = rawMode === 'http' ? 'http' : 'mock';
export const IS_MOCK = API_MODE === 'mock';
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export default { API_MODE, IS_MOCK, API_URL };
