// Recibe una sugerencia de la app, la guarda y la envía por correo a quien hace la app.
// El correo de destino está en la configuración de la base de datos, nunca en la app.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };

// Correo con Resend (gratis): la clave RESEND_API_KEY se guarda como secreto de la función.
// Sin dominio propio, Resend solo deja enviar al correo con el que se creó la cuenta.
async function enviar(correo: string, asunto: string, texto: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return "sin RESEND_API_KEY";
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "Bolsa SMS Murcia <onboarding@resend.dev>", to: [correo], subject: asunto, text: texto }),
      signal: AbortSignal.timeout(15000),
    });
    return `${r.status} ${(await r.text()).slice(0, 200)}`;
  } catch (e) { return String(e).slice(0, 200); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const j = await req.json().catch(() => ({}));
  const texto = String(j.texto ?? "").trim().slice(0, 2000), contacto = String(j.contacto ?? "").trim().slice(0, 120) || null;
  const version = Number.isInteger(j.version) ? j.version : null;
  if (texto.length < 5) return Response.json({ error: "Escribe un poco más" }, { status: 400, headers: CORS });
  const { data: id, error } = await sb.rpc("bolsa_sms_guardar_sugerencia", { p_texto: texto, p_contacto: contacto, p_version: version });
  if (error) return Response.json({ error: error.message }, { status: 400, headers: CORS });
  const { data: correo } = await sb.rpc("bolsa_sms_correo_sugerencias");
  if (correo) {
    const res = await enviar(correo as string, `Bolsa SMS Murcia · Sugerencia nº ${id}`,
      `${texto}\n\n— Contacto: ${contacto ?? "no ha dejado"}\n— Versión de la app: ${version ?? "?"}\n\nTodas las sugerencias están también en tu panel: https://bolsasmsmurcia.github.io/panel/`);
    await sb.rpc("bolsa_sms_sugerencia_enviada", { p_id: id, p_res: res });
  }
  return Response.json({ ok: true }, { headers: CORS });
});
