import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
function key(version: string) {
  const value =
    version === (process.env.INTEGRATION_KEY_VERSION || "1")
      ? process.env.INTEGRATION_ENCRYPTION_KEY
      : process.env[`INTEGRATION_ENCRYPTION_KEY_V${version}`];
  if (!value || Buffer.from(value, "base64").length !== 32)
    throw new Error("Kunci enkripsi server belum dikonfigurasi.");
  return Buffer.from(value, "base64");
}
export function encrypt(value: unknown) {
  const v = process.env.INTEGRATION_KEY_VERSION || "1",
    iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(v), iv);
  const data = Buffer.concat([
    c.update(JSON.stringify(value), "utf8"),
    c.final(),
  ]);
  return [
    v,
    iv.toString("base64"),
    c.getAuthTag().toString("base64"),
    data.toString("base64"),
  ].join(".");
}
export function decrypt<T = unknown>(value: string): T {
  const [v, iv, tag, data] = value.split(".");
  const c = createDecipheriv("aes-256-gcm", key(v), Buffer.from(iv, "base64"));
  c.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(
    Buffer.concat([c.update(Buffer.from(data, "base64")), c.final()]).toString(
      "utf8",
    ),
  );
}
