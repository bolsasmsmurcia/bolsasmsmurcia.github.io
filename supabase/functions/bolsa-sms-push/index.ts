// Manda los avisos al móvil: «la lista ya ha llegado a tu nota».
// La lanza pg_cron después de cada lectura de los últimos llamamientos. Protegida con el token interno.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const PUBLICA = "BBxFnCrDxTwPNDwc6JW7n10qZbSjdXtdpNO5BUAtRTqrzaCsxCOm87sPnJiP0l-VW3gEYW6K-kQwN1tL5OKQUzM";

Deno.serve(async (req) => {
  const token = req.headers.get("x-cron-token") ?? "";
  const { data: priv, error: e1 } = await sb.rpc("bolsa_sms_vapid_privada", { p_token: token });
  if (e1 || !priv) return new Response("no autorizado", { status: 401 });
  webpush.setVapidDetails("https://bolsasmsmurcia.github.io", PUBLICA, priv);
  const prueba = new URL(req.url).searchParams.get("prueba");
  const { data: lista, error } = await sb.rpc("bolsa_sms_push_pendientes", { p_token: token });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  let enviados = 0, fallidos = 0;
  for (const s of lista ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: s.titulo, body: s.cuerpo, url: "./" }), { TTL: 60 * 60 * 12, urgency: "high" });
      enviados++;
    } catch (e) {
      fallidos++;
      const code = (e as { statusCode?: number }).statusCode ?? 0;
      await sb.rpc("bolsa_sms_push_fallo", { p_token: token, p_endpoint: s.endpoint, p_borrar: code === 404 || code === 410 });
    }
  }
  return Response.json({ ok: true, pendientes: (lista ?? []).length, enviados, fallidos, prueba: !!prueba });
});
