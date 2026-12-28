import { supabase } from "../lib/supabase";

/**
 * Builds one JSON file with the signed-in person's own data and hands it to the browser as a download.
 * The file is built by the database function export_my_data, which only ever reads rows for the signed-in person.
 */
export async function exportMyData(): Promise<{ ok: true } | { ok: false }> {
  try {
    const { data, error } = await supabase.rpc("export_my_data");
    if (error || !data) return { ok: false };
    const text = JSON.stringify(data, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = "synthia-my-data-" + day + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
