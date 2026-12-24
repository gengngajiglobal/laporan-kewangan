// Cipta akaun staf atau beri kata laluan sementara. Pengurus sahaja.
import { createClient } from "jsr:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://gengngajiglobal.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const balas = (isi: unknown, status = 200) =>
  new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

function kataLaluan(n = 14): string {
  const huruf = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  while (out.length < n) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b < 256 - (256 % huruf.length)) out += huruf[b % huruf.length];
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return balas({ ralat: "kaedah" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const pemanggil = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data: pengurus, error: e1 } = await pemanggil.rpc("is_manager");
  if (e1 || pengurus !== true) return balas({ ralat: "hanya pengurus" }, 403);

  const isi = await req.json().catch(() => null);
  const email = String(isi?.email ?? "").trim().toLowerCase();
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: akses } = await admin.from("lk_akses").select("email, aktif").eq("email", email).maybeSingle();
  if (!akses?.aktif) return balas({ ralat: "e-mel tiada dalam senarai akses" }, 400);

  const { data: jumpa, error: e2 } = await admin.rpc("lk_cari_pengguna", { p_email: email });
  if (e2) return balas({ ralat: "carian gagal" }, 500);
  const sedia = jumpa?.[0];
  // Akaun yang ada profil GNG-Hub diurus di sana, bukan melalui Laporan Kewangan
  if (sedia?.pengurus) return balas({ ralat: "akaun GNG-Hub" }, 400);

  const kata_laluan = kataLaluan();
  const butiran = { password: kata_laluan, email_confirm: true, user_metadata: { tukar: true } };
  const { error: e3 } = sedia
    ? await admin.auth.admin.updateUserById(sedia.id, butiran)
    : await admin.auth.admin.createUser({ email, ...butiran });
  if (e3) return balas({ ralat: "akaun gagal disimpan" }, 500);
  return balas({ kata_laluan });
});
