// Recibe los mensajes del grupo de Telegram (webhook del bot) y guarda solo los datos del contrato:
// área, ámbito, tipo, categoría y puntos. Nunca guarda quién escribe.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SELF = `${Deno.env.get("SUPABASE_URL")}/functions/v1/bolsa-sms-telegram`;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const ROM: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9 };
// Pueblos y hospitales que identifican un área de salud
const LUGARES: [RegExp, number][] = [
  [/arrixaca|murcia oeste|alcantarilla|mula\b|alhama|librilla/, 1],
  [/cartagena|santa lucia|santa maria del rosell|rosell|mazarron|la union|fuente alamo/, 2],
  [/lorca|rafael mendez|aguilas|puerto lumbreras|totana|aledo/, 3],
  [/noroeste|caravaca|cehegin|calasparra|moratalla|bullas/, 4],
  [/altiplano|yecla|jumilla/, 5],
  [/vega media|morales meseguer|molina|las torres de cotillas|archena|alguazas/, 6],
  [/murcia este|reina sofia|beniel|santomera|alquerias/, 7],
  [/mar menor|los arcos|san javier|san pedro del pinatar|torre pacheco|los alcazares/, 8],
  [/vega alta|cieza|abaran|blanca/, 9],
];

// Plantilla del grupo:
//   Categoría: Enfermería. / Puntos: 49 y pico / Área: 1 / Ámbito (AP, AE, SUAP, RA): AP
//   Duración contrato: 9 al 10 / Hora de la llamada: 12:47 / Aceptado o rechazado: aceptado
function campo(t: string, etiqueta: string) {
  const m = t.match(new RegExp(`(?:^|\\n)\\s*[-•*]?\\s*${etiqueta}[a-z]*\\.?\\s*(?:\\([^)\\n]*\\))?(?:[^:\\n\\d]{0,25}:|\\s)\\s*([^\\n]*)`));
  return m ? m[1].trim().replace(/[.\s]+$/, "") : null;
}
const AMB_TXT = (v: string) => {
  if (/\bsuap\b|urgencias? (de )?(atencion )?primaria|\bpac\b/.test(v)) return "SUAP";
  if (/salud mental|\bsm\b/.test(v)) return "SM";
  if (/\bap\b|primaria|centro de salud|consultorio|\bcs\b/.test(v)) return "AP";
  if (/\bae\b|hospital|especializada|\buci\b|urgencias|planta|pediatr|quirofano|neonat|reanim|paritorio|\bevo\b|consultas/.test(v)) return "AE";
  if (/\bra\b|resto|carm/.test(v)) return "RA";
  return null;
};
function categoriaDe(t: string) {
  if (/matrona/.test(t)) return "Matronas";
  if (/familiar y comunitaria|efyc|eir familiar|comunitaria/.test(t)) return "Enfermeros especialistas en enfermería familiar y comunitaria";
  if (/pediatri/.test(t)) return "Enfermeros especialistas en pediatría";
  if (/salud mental/.test(t)) return "Enfermeros especialistas en salud mental";
  if (/del trabajo/.test(t)) return "Enfermería del trabajo";
  if (/\btcae\b|auxiliar|celador|administrativ|\btes\b|fisio|tecnico/.test(t)) return "otra";
  if (/enfermer/.test(t)) return "Enfermería";
  return null;
}
// Saca el centro o lugar del contrato de los campos Área, Duración o Ámbito del mensaje.
// Normaliza letra a letra (misma longitud) para poder recortar el texto original con sus mayúsculas y tildes.
const n1 = (s: string) => [...s].map((c) => { const d = c.normalize("NFD"); return d.length > 1 && /^[\u0300-\u036f]+$/.test(d.slice(1)) ? d[0].toLowerCase() : c.length === 1 && c.toLowerCase().length === 1 ? c.toLowerCase() : c; }).join("");
const NOMBRES = /^(murcia oeste|cartagena|lorca|noroeste|altiplano|vega media( del segura)?|murcia este|mar menor|vega alta( del segura)?|murcia)$/;
// Centros con nombre propio (se aceptan solos) y palabras genéricas (necesitan algo detrás)
const PROPIOS = /\b(virgen de la arrixaca|arrixaca|reina sofia|el reina|morales meseguer|el morales|santa lucia|santa maria del rosell|rosell|rafael mendez|los arcos|virgen del castillo|hospital de la vega|lorenzo guirao|comarcal del noroeste|huva|hcn|hgu\w*|(?:uci|rea|reanimacion|quirofanos?|qx|urgencias|urg|evo|planta|trauma\w*|oncologia|farmacia|radiologia\w*( \w+)?|maternoinfantil|materno infantil|neonatos|uci neo|paritorio|hemodialisis|dialisis)\b)\b/;
const GENERICOS = /(?:^|[\s(,;-])((?:centro de salud mental|centro de salud|c\.\s?s\.?|cs|csm|consultorio local|consultorio|hospital|h\.|pac|suap|sue|uci|residencia|punto de atencion continuada|centro|planta)\b)/;
const CORTE = /\s*(?:\b(?:desde|hasta|a partir|del?\s+\d|al?\s+\d|dia\s+\d|los dias|de \d|el \d|turno|horario|manana|tarde|noche|guardia|baja|sustituc\w*|refuerzo|media jornada|jornada|\d+\s*h\b|(?:para |a |que )?empez\w*|empieza\w*|sin fecha|fecha fin|este\s|esta\s|solo\s|ma[ñn]ana|(?:de|por|hasta)\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))|\d|[()\/|:]).*$/;
const SIGLAS = new Set(["hcn", "evo", "qx", "uci", "cs", "csm", "pac", "suap", "sue", "uci", "huva", "hgu", "ap", "ae", "sm", "ra", "c.s.", "c.s", "h."]);
const TILDES: Record<string, string> = { pediatria: "pediatría", mendez: "Méndez", jesus: "Jesús", marin: "Marín", quirofano: "quirófano", quirofanos: "quirófanos", oncologia: "oncología", radiologia: "radiología", sofia: "Sofía", lucia: "Lucía", anton: "Antón", alcazares: "Alcázares", union: "Unión", mazarron: "Mazarrón", aguilas: "Águilas", cehegin: "Cehegín", abaran: "Abarán", rincon: "Rincón", reanimacion: "reanimación", traumatologia: "traumatología", hemodialisis: "hemodiálisis", dialisis: "diálisis", jose: "José", maria: "María", garcia: "García", martinez: "Martínez", fernandez: "Fernández", sanchez: "Sánchez", lopez: "López", perez: "Pérez", gonzalez: "González", angel: "Ángel", alcayna: "Alcayna", vicente: "Vicente", ramon: "Ramón", nuñez: "Núñez", garre: "Garre" };
const MENORES = new Set(["de", "del", "la", "las", "el", "los", "y", "en", "a"]);

function bonito(s: string) {
  s = s.replace(/\s+/g, " ").replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, "");
  let prev: string; do { prev = s; s = s.replace(/\s+(?:de|del|la|las|el|los|en|o|y|a|e)$/i, "").replace(/[\s,.;:\-–—]+$/, ""); } while (s !== prev);
  if (s !== s.toLowerCase()) return s.split(" ").map((w) => SIGLAS.has(w) ? w.toUpperCase() : w).join(" "); // ya viene con mayúsculas: se respeta
  return s.split(" ").map((w, i) => { if (SIGLAS.has(w)) return w.toUpperCase(); if (i && MENORES.has(w)) return w; const t = TILDES[w] || w; return t.charAt(0).toUpperCase() + t.slice(1); }).join(" ");
}
function recorta(orig: string, desde: number) {
  const resto = orig.slice(desde), rn = n1(resto);
  const m = rn.match(CORTE); const fin = m ? m.index! : resto.length;
  return resto.slice(0, fin);
}
function deValor(orig: string | null, esArea: boolean): string | null {
  if (!orig) return null;
  const t = n1(orig);
  const mp = t.match(PROPIOS), mg = t.match(GENERICOS);
  const ig = mg ? mg.index! + mg[0].indexOf(mg[1]) : Infinity;
  if (mp && mp.index! <= ig) { const s = bonito(recorta(orig, mp.index!)); if (s.length >= 2) return s; }
  if (mg) {
    const s = recorta(orig, ig), base = n1(s).replace(/\s+/g, " ").trim();
    // "hospital" o "centro de salud" a secas no dicen dónde: hace falta un nombre detrás
    if (base.replace(mg[1], "").replace(/^[\s.]*(de|del|la|el)?\s*/, "").length >= 3) return bonito(s);
  }
  if (esArea) {
    // "Área 7 - Puente Tocinos": lo que queda tras quitar el número del área
    const s = orig.replace(/^\s*(?:[áa]rea|a\.)?\s*(?:\d{1,2}|ix|viii|vii|vi|iv|v|iii|ii|i)\b/i, "");
    const r = bonito(recorta(s, 0));
    if (r.length >= 3 && /[a-z]{3}/i.test(r) && !NOMBRES.test(n1(r).replace(/^(de |del )/, ""))) return r;
  } else {
    // "10 y 11 en puente tocinos"
    const e = t.match(/\ben\s+(?:el\s+|la\s+)?(?!(?:turno|horario|principio|cuanto|espera|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b)[a-z]/);
    if (e) { const r = bonito(recorta(orig, e.index! + e[0].length - 1)); if (r.length >= 4 || SIGLAS.has(n1(r))) return r; }
  }
  return null;
}
// valores: textos originales de Área, Duración y Ámbito
function lugarDe(area: string | null, duracion: string | null, ambito: string | null) {
  for (const [v, a] of [[duracion, false], [area, true], [ambito, false]] as [string | null, boolean][]) {
    const r = deValor(v, a); if (r) return r.slice(0, 60);
  }
  return null;
}

// Igual que campo(), pero devuelve el texto original (con mayúsculas y tildes)
function campoOrig(orig: string, etiqueta: string) {
  const t = n1(orig);
  const m = new RegExp(`(?:^|\\n)\\s*[-•*]?\\s*${etiqueta}[a-z]*\\.?\\s*(?:\\([^)\\n]*\\))?(?:[^:\\n\\d]{0,25}:|\\s)\\s*([^\\n]*)`, "d").exec(t);
  return m && (m as any).indices?.[1] ? orig.slice((m as any).indices[1][0], (m as any).indices[1][1]).trim() : null;
}

function parsePlantilla(t: string, orig = "") {
  const vP = campo(t, "puntos?"), vA = campo(t, "area"), vAm = campo(t, "ambito");
  if (vP == null || (vA == null && vAm == null)) return null;
  const mP = vP.match(/(\d{1,3}(?:\s*[.,'’´`]\s*\d{1,3})?)/);
  if (!mP) return null;
  let puntos = parseFloat(mP[1].replace(/\s/g, "").replace(/[.,'’´`]/, "."));
  if (/^\D*\d{1,3}\s*y medio/.test(vP) && Number.isInteger(puntos)) puntos += 0.5;
  if (!(puntos > 0 && puntos < 400)) return null;
  const aproximado = /pico|con algo|y algo|aprox|mas o menos|\bsobre\b|casi|alrededor|y poco|\?|~/.test(vP);
  const areas = new Set<number>();
  if (vA) {
    for (const m of vA.matchAll(/\b(\d{1,2}|ix|viii|vii|vi|iv|v|iii|ii|i)\b/g)) { const n = /^\d/.test(m[1]) ? +m[1] : ROM[m[1]]; if (n >= 1 && n <= 9) areas.add(n); }
    if (!areas.size) for (const [re, n] of LUGARES) if (re.test(vA)) areas.add(n);
  }
  if (!areas.size && vAm) for (const [re, n] of LUGARES) if (re.test(vAm)) areas.add(n);
  const ambito = vAm ? AMB_TXT(vAm) : null;
  const vC = campo(t, "categoria"), vD = campo(t, "duracion"), vH = campo(t, "hora"), vR = campo(t, "aceptad");
  const tipoTxt = (vD ?? "") + " " + (campo(t, "tipo") ?? "");
  const mT = tipoTxt.match(/\b(stm|stc|evm|evc|rfc|rfm|ctp|vac|cld|onm)\b/);
  // Tiempo parcial: puede venir en cualquier línea («contrato a tiempo parcial», «jornada parcial», «media jornada», «1/3»…)
  const parcial = /tiempo parcial|jornada parcial|contrato parcial|\bparcial\b|media jornada|jornada reducida|reduccion de jornada|\bctp\b/.test(t) || /\b1\/[2-5]\b/.test(vD ?? "");
  const tipo = mT ? mT[1].toUpperCase() : /vacante|interin/.test(tipoTxt) ? "VAC" : /larga/.test(tipoTxt) ? "CLD" : parcial ? "CTP" : null;
  return {
    puntos, aproximado, areas: areas.size ? [...areas] : null, ambito, tipo,
    categoria: vC ? categoriaDe(vC) : null,
    duracion: vD || null, hora_llamada: vH?.match(/\d{1,2}[:.h]\d{2}/)?.[0]?.replace(/[.h]/, ":") ?? null,
    aceptado: vR ? (/rechaz|no acept|renunc|\bno\b/.test(vR) ? false : /acept|\bsi\b/.test(vR) ? true : null) : null,
    discapacidad: /discapacid|minusval|turno (de )?disc/.test(t) ? true : null,
    lugar: orig ? lugarDe(campoOrig(orig, "area"), campoOrig(orig, "duracion"), campoOrig(orig, "ambito")) : null,
    observaciones: orig ? (campoOrig(orig, "obs")?.replace(/@\w+/g, "@…").slice(0, 200) || null) : null,
  };
}

function parse(texto: string) {
  const t = norm(texto);
  if (/(?:^|\n)\s*puntos?\b/.test(t)) { const pl = parsePlantilla(t, texto); if (pl) return pl; }
  // Puntos: número con decimales (98,512 / 98.5) o seguido de "puntos/pts"
  const mP = t.match(/(\d{1,3}[.,]\d{1,3})\s*(?:puntos|pts|ptos|p\b)?/) ?? t.match(/(\d{1,3})\s*(?:puntos|pts|ptos)\b/);
  const puntos = mP ? parseFloat(mP[1].replace(",", ".")) : null;
  if (puntos == null || puntos <= 0 || puntos > 400) return null;

  const areas = new Set<number>();
  for (const m of t.matchAll(/\barea\s*(\d{1,2}|ix|viii|vii|vi|iv|v|iii|ii|i)\b/g)) {
    const n = /^\d/.test(m[1]) ? +m[1] : ROM[m[1]]; if (n >= 1 && n <= 9) areas.add(n);
  }
  if (!areas.size) for (const [re, n] of LUGARES) if (re.test(t)) areas.add(n);

  let ambito: string | null = null;
  if (/\bsuap\b|urgencias? (de )?primaria|\bsue\b|061/.test(t)) ambito = "SUAP";
  else if (/salud mental|\bcsm\b/.test(t)) ambito = "SM";
  else if (/\bap\b|primaria|centro de salud|consultorio|\bcs\b/.test(t)) ambito = "AP";
  else if (/\bae\b|hospital|especializada|planta|quirofano|uci\b|urgencias/.test(t)) ambito = "AE";
  else if (/resto administracion|\bcarm\b|imas|residencia/.test(t)) ambito = "RA";

  let tipo: string | null = null;
  const mT = t.match(/\b(stm|stc|evm|evc|rfc|rfm|ctp|vac|cld|onm)\b/);
  if (mT) tipo = mT[1].toUpperCase();
  else if (/vacante|interin/.test(t)) tipo = "VAC";
  else if (/larga duracion/.test(t)) tipo = "CLD";
  else if (/tiempo parcial|parcial/.test(t)) tipo = "CTP";
  else if (/eventual/.test(t)) tipo = /corta/.test(t) ? "EVC" : "EVM";
  else if (/sustituc|sustit|suplencia/.test(t)) tipo = /corta|dia\b|dias\b/.test(t) ? "STC" : "STM";

  let categoria: string | null = null;
  if (/matrona/.test(t)) categoria = "Matronas";
  else if (/familiar y comunitaria|efyc|eir familiar/.test(t)) categoria = "Enfermeros especialistas en enfermería familiar y comunitaria";
  else if (/enfermer[ao]s? (especialista )?(de |en )?pediatri|eir pediatri/.test(t)) categoria = "Enfermeros especialistas en pediatría";
  else if (/enfermer[ao]s? (especialista )?(de |en )?salud mental/.test(t)) categoria = "Enfermeros especialistas en salud mental";
  else if (/enfermeria del trabajo/.test(t)) categoria = "Enfermería del trabajo";
  else if (/\btcae\b|auxiliar de enfermeria|celador|administrativ|tes\b|fisio/.test(t)) categoria = "otra";

  if (!areas.size && !ambito) return null;
  return { puntos, areas: areas.size ? [...areas] : null, ambito, tipo, categoria, discapacidad: /discapacid|minusval|turno (de )?disc/.test(t) ? true : null };
}

Deno.serve(async (req) => {
  const u = new URL(req.url);

  // Configuración del webhook (solo con el token interno de la app)
  if (u.searchParams.get("setup")) {
    const { data: ok } = await sb.rpc("bolsa_sms_token_ok", { p_token: req.headers.get("x-cron-token") ?? "" });
    if (!ok) return new Response("no autorizado", { status: 401 });
    if (!TOKEN) return Response.json({ ok: false, error: "Falta el secreto TELEGRAM_BOT_TOKEN" });
    const { data: secret } = await sb.rpc("bolsa_sms_telegram_secret");
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/setWebhook`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: SELF, secret_token: secret, allowed_updates: ["message", "edited_message", "channel_post"], drop_pending_updates: false }),
    });
    const me = await (await fetch(`https://api.telegram.org/bot${TOKEN}/getMe`)).json();
    const info = await (await fetch(`https://api.telegram.org/bot${TOKEN}/getWebhookInfo`)).json();
    return Response.json({ setWebhook: await r.json(), bot: me?.result?.username, webhook: { url: info?.result?.url, pendientes: info?.result?.pending_update_count, error: info?.result?.last_error_message } });
  }
  if (u.searchParams.get("test")) return Response.json(parse(u.searchParams.get("test")!));

  // Mensajes de Telegram
  const { data: ok } = await sb.rpc("bolsa_sms_telegram_secret_ok", { p: req.headers.get("x-telegram-bot-api-secret-token") ?? "" });
  if (!ok) return new Response("no autorizado", { status: 401 });
  const upd = await req.json().catch(() => null);
  const msg = upd?.message ?? upd?.edited_message ?? upd?.channel_post;
  // PDF de nombramientos (grupo o canal de SATSE): se carga en cuanto se publica
  const doc = msg?.document;
  if (doc && msg.chat?.type !== "private" && (doc.mime_type === "application/pdf" || /\.pdf$/i.test(doc.file_name ?? "")) && TOKEN) {
    try {
      const gf = await (await fetch(`https://api.telegram.org/bot${TOKEN}/getFile?file_id=${encodeURIComponent(doc.file_id)}`)).json();
      const ruta = gf?.result?.file_path;
      if (ruta && (doc.file_size ?? 0) < 15e6) {
        const bytes = await (await fetch(`https://api.telegram.org/file/bot${TOKEN}/${ruta}`)).arrayBuffer();
        const { data: tok } = await sb.rpc("bolsa_sms_cron_token");
        // La clave no lleva el token del bot: solo chat, mensaje y nombre del archivo
        const clave = `telegram:${msg.chat?.id}:${msg.message_id}:${(doc.file_name ?? "documento.pdf").slice(0, 120)}`;
        await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/bolsa-sms-satse`, {
          method: "POST", body: bytes,
          headers: { "x-cron-token": String(tok ?? ""), "x-clave": encodeURIComponent(clave), "x-nombre": encodeURIComponent(doc.file_name ?? ""), "Content-Type": "application/pdf" },
        });
      }
    } catch (_) { /* si falla, el PDF entra igualmente por la web de SATSE */ }
    return new Response("ok");
  }
  const CAT_CHAT: Record<string, string> = { "-1001741392157": "Enfermeros especialistas en enfermería familiar y comunitaria" };
  const { data: soloPdf } = await sb.rpc("bolsa_sms_chats_solo_pdf");
  if (msg?.chat?.id && String(soloPdf ?? "").split(",").includes(String(msg.chat.id))) return new Response("ok");
  const texto: string = msg?.text ?? msg?.caption ?? "";
  if (!msg || !texto || msg.chat?.type === "private") return new Response("ok");
  const p = parse(texto);
  // Bolsa por defecto según el grupo, si el mensaje no la dice
  if (p && !p.categoria) p.categoria = CAT_CHAT[String(msg.chat.id)] ?? "Enfermería";
  // Los no reconocidos con números se guardan solo como texto (sin autor, 14 días, no públicos) para afinar el lector
  if (p || (/\d/.test(texto) && texto.length < 600)) {
    await sb.rpc("bolsa_sms_guardar_aviso", { p: {
      chat_id: msg.chat.id, message_id: msg.message_id, enviado_at: new Date(msg.date * 1000).toISOString(),
      ...(p ?? {}), texto: texto.replace(/@\w+/g, "@…"),
    } });
  }
  return new Response("ok");
});
