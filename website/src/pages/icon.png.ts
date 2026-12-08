import type { APIRoute } from 'astro';
// the image as a data URL, which Vite reads from the app when the site is built
import icon from '../../../build/icon.png?inline';

// The app's icon (build/icon.png, 1024×1024), read from the app rather than copied. Linear's OAuth
// app shows it when someone signs in (display.iconUrl in
// src/main/core/integrations/providers/linear/oauth-app.json), so its address must not change.
export const GET: APIRoute = () =>
  new Response(Buffer.from(icon.slice(icon.indexOf(',') + 1), 'base64'), {
    headers: { 'Content-Type': 'image/png' },
  });
