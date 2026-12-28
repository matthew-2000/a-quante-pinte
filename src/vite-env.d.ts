/// <reference types="vite/client" />
declare module '@fontsource-variable/bricolage-grotesque';
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_KEY: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}
