import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isAdminRequest } from "@/lib/auth/adminSession";

// Lista plików z bucketa "photos" dla MediaPickera w panelu admina.
// Dostęp wyłącznie z ważną, podpisaną sesją administratora — klient
// Supabase z kluczem service_role nigdy nie trafia do przeglądarki.

const IMAGE_EXTS = ["jpg", "jpeg", "png", "webp", "avif", "gif"];
const VIDEO_EXTS = ["mp4", "webm", "mov", "avi"];

function getType(name: string): "image" | "video" | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTS.includes(ext)) return "image";
  if (VIDEO_EXTS.includes(ext)) return "video";
  return null;
}

interface MediaFile {
  name: string;
  url: string;
  type: "image" | "video";
  folder: string;
  size?: number;
  createdAt?: string;
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: rootItems, error: rootErr } = await supabaseAdmin.storage
    .from("photos")
    .list("", { limit: 100 });

  if (rootErr) {
    return NextResponse.json({ error: rootErr.message }, { status: 500 });
  }

  const folders = (rootItems ?? [])
    .filter((item) => !item.id)
    .map((item) => item.name);

  const files: MediaFile[] = [];

  const pushFile = (
    name: string,
    path: string,
    folder: string,
    metadata: Record<string, unknown> | null
  ) => {
    const type = getType(name);
    if (!type) return;
    const {
      data: { publicUrl },
    } = supabaseAdmin.storage.from("photos").getPublicUrl(path);
    files.push({
      name,
      url: publicUrl,
      type,
      folder,
      size: metadata?.size as number | undefined,
      createdAt: metadata?.lastModified as string | undefined,
    });
  };

  // Pliki w root
  for (const file of (rootItems ?? []).filter((item) => item.id)) {
    pushFile(file.name, file.name, "root", file.metadata);
  }

  // Pliki w podfolderach
  for (const folder of folders) {
    const { data: items, error } = await supabaseAdmin.storage
      .from("photos")
      .list(folder, { limit: 200, sortBy: { column: "name", order: "desc" } });

    if (error) continue;

    for (const file of items ?? []) {
      if (!file.id) continue;
      pushFile(file.name, `${folder}/${file.name}`, folder, file.metadata);
    }
  }

  return NextResponse.json({ folders, files });
}
