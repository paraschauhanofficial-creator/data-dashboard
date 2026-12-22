import { adminSupabase, readJson, writeJson } from "@/lib/synchub-store";

// The newest Android app (APK), sent here by the GitHub build and kept in the
// private "synchub" bucket. Only signed-in users get a short-lived link to it.

export type AppRelease = { versionCode: number; versionName: string; at: string; size: number };

const BUCKET = "synchub";
const APK = "app/BIMstream.apk";
const INFO = "app-release.json";

export async function getRelease(): Promise<AppRelease | null> {
  const r = await readJson<AppRelease | null>(INFO, null);
  return r && typeof r.versionCode === "number" ? r : null;
}

export async function saveRelease(apk: ArrayBuffer, versionCode: number, versionName: string): Promise<AppRelease> {
  const { error } = await adminSupabase.storage
    .from(BUCKET)
    .upload(APK, Buffer.from(apk), { upsert: true, contentType: "application/vnd.android.package-archive" });
  if (error) throw new Error(error.message);
  const r: AppRelease = { versionCode, versionName, at: new Date().toISOString(), size: apk.byteLength };
  await writeJson(INFO, r);
  return r;
}

// A download link that works for 10 minutes.
export async function releaseLink(r: AppRelease): Promise<string | null> {
  const { data, error } = await adminSupabase.storage
    .from(BUCKET)
    .createSignedUrl(APK, 600, { download: `BIMstream-${r.versionName}.apk` });
  return error || !data ? null : data.signedUrl;
}
