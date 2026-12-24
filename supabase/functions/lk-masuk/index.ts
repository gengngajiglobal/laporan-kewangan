// Log masuk staf: no. telefon + PIN 6 digit. Had cubaan dan hash PIN diurus oleh lk_pin_semak() dalam database.
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://gengngajiglobal.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const balas = (isi: unknown, status = 200) =>
  new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const SIBUK = { ralat: "Tidak dapat log masuk sekarang. Cuba lagi sebentar." };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return balas({ ralat: "kaedah" }, 405);
  const isi = await req.json().catch(() => null);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: r, error: e1 } = await admin.rpc("lk_pin_semak", {
    p_tel: String(isi?.tel ?? "").slice(0, 30),
    p_pin: String(isi?.pin ?? "").slice(0, 10),
    p_ulang: isi?.ulang == null ? null : String(isi.ulang).slice(0, 10),
  });
  if (e1 || !r) return balas(SIBUK);
  if (!r.email) return balas(r);

  const { data: jumpa, error: e2 } = await admin.rpc("lk_cari_pengguna", { p_email: r.email });
  if (e2) return balas(SIBUK);
  // Akaun pengurus GNG-Hub tidak boleh dibuka dengan PIN
  if (jumpa?.[0]?.pengurus) return balas({ ralat: "Akaun ini perlu log masuk dengan e-mel." });
  if (!jumpa?.length) {
    const { error } = await admin.auth.admin.createUser({ email: r.email, email_confirm: true });
    if (error) return balas(SIBUK);
  }
  // Token sekali guna; tiada e-mel dihantar. Browser menukarnya kepada sesi biasa.
  const { data: pautan, error: e3 } = await admin.auth.admin.generateLink({ type: "magiclink", email: r.email });
  if (e3 || !pautan?.properties?.hashed_token) return balas(SIBUK);
  return balas({ token: pautan.properties.hashed_token });
});
