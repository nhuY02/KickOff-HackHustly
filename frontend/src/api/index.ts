import { mockAgentApi } from './mockAgentApi';
import { realApi } from './realApi';

export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
export const TEAM_TAB_LABEL = import.meta.env.VITE_TEAM_TAB_LABEL || 'Teammate';
export const TEAM_FEATURE_ENABLED = import.meta.env.VITE_TEAM_FEATURE_ENABLED !== 'false';

export const api = USE_MOCK ? mockAgentApi : realApi;
export { mockAgentApi, realApi };
