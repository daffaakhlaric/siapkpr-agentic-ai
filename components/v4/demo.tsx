"use client";
import { useState } from "react";
import Link from "next/link";
import { Journey } from "./journey";
import { demoScenario } from "@/lib/v4/demo";
import { BrandLogo } from "@/components/brand-logo";
const scenarios = [
  ["A", "SLIK bersih · tabungan 12 bulan"],
  ["B", "Pasangan · KOL 1 · tabungan 6 bulan"],
  ["C", "KOL 5 · quote · recovery bertahap"],
  ["D", "Pembayaran sebagian · verifikasi Finance"],
  ["E", "Terlambat · pengingat · pembayaran susulan"],
  ["F", "Profil belum lengkap · RAC missing data"],
];
export function DemoV4() {
  const [choice, setChoice] = useState("A"),
    [generation, setGeneration] = useState(0),
    [stage, setStage] = useState(0),
    [consent, setConsent] = useState(false),
    [ktp, setKtp] = useState(false),
    [name, setName] = useState("Nasabah Fiktif A");
  return (
    <main className="v4-demo">
      <header className="v4-heading">
        <BrandLogo />
        <Link href="/leads">Kembali ke aplikasi</Link>
      </header>
      <h1>Demo perjalanan nasabah V4</h1>
      <a
        className="v2-link"
        href="/demo/bukti-sintetis.pdf"
        target="_blank"
        rel="noreferrer"
      >
        Unduh bukti sintetis untuk latihan upload
      </a>
      <p>
        Seluruh data sintetis, tersimpan hanya pada sesi browser. Tidak ada
        panggilan OCR/BI berbayar, email, WhatsApp, atau transaksi nyata.
      </p>
      <div className="v2-button-row">
        {scenarios.map(([id, label]) => (
          <button
            className={"btn " + (choice === id ? "btn-primary" : "btn-outline")}
            key={id}
            onClick={() => {
              setChoice(id);
              setStage(0);
              setKtp(false);
              setConsent(false);
              setName("Nasabah Fiktif " + id);
            }}
          >
            {id} · {label}
          </button>
        ))}
        <button
          className="btn btn-outline"
          onClick={() => {
            sessionStorage.removeItem("siapkpr-v4-demo:scenario-" + choice);
            setGeneration((g) => g + 1);
            setStage(0);
          }}
        >
          Reset skenario
        </button>
      </div>
      <section className="v4-card">
        <h2>Onboarding simulasi: {name}</h2>
        <ol>
          <li>Pilih proyek: Perumahan Demo</li>
          <li>Tambahkan lead sintetis</li>
          <li>Upload KTP, persetujuan, OCR, BI, lalu finalisasi</li>
        </ol>
        {stage === 0 && (
          <>
            <label>
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Persetujuan konsumen sintetis dicatat
            </label>
            <button className="btn btn-outline" onClick={() => setKtp(true)}>
              Gunakan KTP sintetis
            </button>
            <button
              className="btn btn-primary"
              disabled={!ktp || !consent}
              onClick={() => setStage(1)}
            >
              Simulasikan OCR
            </button>
          </>
        )}
        {stage === 1 && (
          <>
            <label>
              Nama hasil OCR
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <p>NIK sintetis: 0000000000000000</p>
            <button
              className="btn btn-primary"
              disabled={!name.trim()}
              onClick={() => setStage(2)}
            >
              Konfirmasi OCR
            </button>
          </>
        )}
        {stage === 2 && (
          <button className="btn btn-primary" onClick={() => setStage(3)}>
            Simulasikan BI Checking
          </button>
        )}
        {stage === 3 && (
          <>
            <p>
              BI sintetis selesai. Fasilitas dan DBR mengikuti skenario {choice}
              .
            </p>
            <button className="btn btn-primary" onClick={() => setStage(4)}>
              Finalisasi & buka detail
            </button>
          </>
        )}
        {stage === 4 && (
          <p>
            Lead demo difinalisasi. Lanjutkan program, bukti pembayaran,
            verifikasi dan milestone di bawah.
          </p>
        )}
      </section>
      {stage === 4 && (
        <Journey
          key={choice + "-" + generation}
          leadId={"scenario-" + choice}
          demo
          seed={demoScenario(choice)}
        />
      )}
    </main>
  );
}
