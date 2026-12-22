// Makes the app's signing key, once, on your own computer.
//
//   cd android-app
//   npm install
//   npm run keystore
//
// Writes android-app/keystore/ (ignored by git, never pushed):
//   bimstream-release.p12    the key: back it up somewhere safe (not in Git).
//                            Every update of the app must be signed with it;
//                            without it, phones must uninstall and reinstall.
//   github-secrets.txt       the three values to paste into GitHub secrets.
// Nothing is printed: the password only goes into that file.
import forge from "node-forge";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "keystore");
const p12 = join(dir, "bimstream-release.p12");
if (existsSync(p12)) {
  console.log("A key already exists in android-app/keystore. Keep using it (making a new one breaks app updates).");
  process.exit(0);
}
mkdirSync(dir, { recursive: true });

console.log("Making a 3072-bit signing key (takes a few seconds)...");
const keys = forge.pki.rsa.generateKeyPair({ bits: 3072, e: 0x10001 });
const cert = forge.pki.createCertificate();
cert.publicKey = keys.publicKey;
cert.serialNumber = "01" + randomBytes(8).toString("hex");
cert.validity.notBefore = new Date();
cert.validity.notAfter = new Date();
cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 30);
const subject = [
  { name: "commonName", value: "BIMstream Dashboard" },
  { name: "organizationName", value: "BIMstream Inc" },
];
cert.setSubject(subject);
cert.setIssuer(subject);
cert.sign(keys.privateKey, forge.md.sha256.create());

const password = randomBytes(24).toString("base64url");
const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
  algorithm: "3des",
  friendlyName: "bimstream",
  generateLocalKeyId: true,
});
const der = Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
writeFileSync(p12, der);

writeFileSync(
  join(dir, "github-secrets.txt"),
  [
    "GitHub -> your repository -> Settings -> Secrets and variables -> Actions -> New repository secret.",
    "Add these three (name, then value). Then delete this file; keep bimstream-release.p12 backed up.",
    "",
    "Name:  ANDROID_KEYSTORE_B64",
    "Value:",
    der.toString("base64"),
    "",
    "Name:  ANDROID_KEYSTORE_PASSWORD",
    "Value:",
    password,
    "",
    "Name:  ANDROID_KEY_ALIAS",
    "Value:",
    "bimstream",
    "",
  ].join("\n"),
  { mode: 0o600 }
);
console.log("Done. Open android-app/keystore/github-secrets.txt and add the three GitHub secrets it lists.");
