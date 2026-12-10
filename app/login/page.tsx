"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { z } from "zod";
import { House, ArrowRight, ShieldCheck } from "lucide-react";
import { configured, supabase } from "@/lib/supabase";
const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Email tidak valid")),
  password: z.string().min(1, "Masukkan kata sandi"),
});
export default function Login() {
  const router = useRouter(),
    [error, setError] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [isSubmitting, setSubmitting] = useState(false);
  return (
    <main className="v2-login">
      <section>
        <div className="v2-login-brand">
          <BrandLogo />
        </div>
        <div>
          <span className="v2-kicker">SAVING TO MORTGAGE</span>
          <h1>
            Perjalanan menuju rumah.
            <br />
            Dikelola dalam satu ruang.
          </h1>
          <p>
            Dari pemeriksaan kredit hingga kesiapan pengajuan KPR, bantu setiap
            nasabah mengambil langkah yang tepat.
          </p>
        </div>
        <small>
          <ShieldCheck size={15} />
          Akses terpisah dan terlindungi untuk setiap organisasi.
        </small>
      </section>
      <div className="v2-login-form">
        <div className="v2-mobile-logo"><BrandLogo /></div>
        <h2>Selamat datang kembali</h2>
        <p>Masuk dengan akun SiapKPR Anda.</p>
        {!configured && (
          <div className="v2-notice">
            Supabase belum dikonfigurasi. Isi .env.local dan restart aplikasi
            untuk mengaktifkan login.
          </div>
        )}
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (isSubmitting || !supabase) return;
            setError("");
            // Read the submitted controls directly, including browser autofill.
            const parsed = schema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
            if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
            const v = parsed.data;
            if (v.password !== v.password.trim()) {
              setError("Ada spasi atau baris kosong di awal/akhir kata sandi. Periksa hasil tempel melalui Tampilkan kata sandi.");
              return;
            }
            setSubmitting(true);
            try {
            const { error } = await supabase.auth.signInWithPassword(v);
            if (error) setError(error.code === "invalid_credentials"
              ? "Email atau kata sandi tidak cocok. Gunakan akun internal SiapKPR, bukan password database Supabase atau akun SkorPintar."
              : error.message);
            else router.replace("/leads");
            } catch {
              setError("Tidak dapat menghubungi layanan login. Periksa koneksi lalu coba kembali.");
            } finally { setSubmitting(false); }
          }}
        >
          <label>
            Email
            <input type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          </label>
          <label>
            Kata sandi
            <input
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              name="password"
              required
            />
          </label>
          <button type="button" className="v2-link" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
          </button>
          {error && <div className="v2-error" role="alert">{error}</div>}
          <button
            className="btn btn-primary"
            disabled={!configured || isSubmitting}
          >
            {isSubmitting ? "Memeriksa…" : "Masuk ke ruang kerja"}
            <ArrowRight size={16} />
          </button>
        </form>
        <p className="v2-small">
          Akun dan hak akses disediakan administrator organisasi.
        </p>
        <Link href="/demo">Lihat demo V1 terpisah</Link>
      </div>
    </main>
  );
}
