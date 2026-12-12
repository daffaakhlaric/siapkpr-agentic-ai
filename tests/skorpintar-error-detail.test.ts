import assert from "node:assert/strict";
import test from "node:test";
import { ProviderError, SkorPintar } from "../lib/v2/skorpintar";

test("penolakan 400 membawa kode dan rincian penyedia, angka panjang disamarkan", async () => {
  const api = new SkorPintar(
    "https://api.beta.skorpintar.com",
    "token-uji",
    (async () =>
      new Response(JSON.stringify({ success: false, message: "Konfirmasi OCR gagal", code: "NIK_USED", data: { nik: "3174012345670002" } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch,
  );
  const origin = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      () => api.confirm("lead-a", "run-a"),
      (e: unknown) => {
        assert.ok(e instanceof ProviderError);
        assert.equal(e.status, 400);
        assert.match(e.detail, /Konfirmasi OCR gagal/);
        assert.match(e.detail, /NIK_USED/);
        assert.doesNotMatch(e.detail, /3174012345670002/);
        return true;
      },
    );
  } finally {
    console.error = origin;
  }
});
