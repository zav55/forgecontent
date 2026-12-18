// AES-GCM for user secrets at rest (Gemini keys, Instagram tokens).
// Key: FC_ENCRYPTION_KEY secret, else the fc_encryption_key Vault secret (any long random string).
import { encryptionKey } from "./fc_secrets.ts";
const enc = new TextEncoder(), dec = new TextDecoder();
let keyP: Promise<CryptoKey> | null = null;
function key(): Promise<CryptoKey> {
  keyP ??= encryptionKey().then((secret) => {
    if (secret.length < 32) { keyP = null; throw new Error("encryption key missing or too short"); }
    return crypto.subtle.digest("SHA-256", enc.encode(secret));
  }).then((raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]));
  return keyP;
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encrypt(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), enc.encode(plain)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function decrypt(box: string | null | undefined): Promise<string> {
  if (!box) return "";
  const [, iv, ct] = box.split(".");
  return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(), unb64(ct)));
}
