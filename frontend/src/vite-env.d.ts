/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_USE_MOCK?: string;
  readonly VITE_TEAM_TAB_LABEL?: string;
  readonly VITE_TEAM_FEATURE_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
