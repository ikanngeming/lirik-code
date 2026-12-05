import { NextResponse } from "next/server";
import { wordsToLrc } from "@/lib/lrcParser";

export const runtime = "nodejs";
export const maxDuration = 60;

interface WhisperWord {
  word: string;
  start: number;
  end: number;
}

interface WhisperVerboseResponse {
  text?: string;
  words?: WhisperWord[];
  segments?: Array<{ start: number; end: number; text: string }>;
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const artist = String(formData.get("artist") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const language = String(formData.get("language") ?? "id").trim();

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "File audio tidak ditemukan. Pilih file MP3 atau WAV terlebih dahulu." },
        { status: 400 }
      );
    }

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const openaiKey = process.env.OPENAI_API_KEY?.trim();

    if (!groqKey && !openaiKey) {
      return NextResponse.json(
        {
          error:
            "GROQ_API_KEY atau OPENAI_API_KEY belum diatur di Environment Variables Vercel. Anda tetap bisa langsung menempel atau mengunggah file .lrc secara manual.",
        },
        { status: 503 }
      );
    }

    const useGroq = Boolean(groqKey);
    const endpoint = useGroq
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";
    const apiKey = useGroq ? groqKey! : openaiKey!;
    const model = useGroq ? "whisper-large-v3-turbo" : "whisper-1";

    const upstream = new FormData();
    upstream.append("file", file, file.name || "audio.mp3");
    upstream.append("model", model);
    upstream.append("response_format", "verbose_json");
    upstream.append("timestamp_granularities[]", "word");
    if (language && language !== "auto") {
      upstream.append("language", language);
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: upstream,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return NextResponse.json(
        {
          error: `Transkripsi gagal (${res.status}). ${detail.slice(0, 220)}`,
        },
        { status: res.status }
      );
    }

    const data = (await res.json()) as WhisperVerboseResponse;
    let words = data.words ?? [];

    // Fallback jika provider hanya mengembalikan segments tanpa words
    if (words.length === 0 && Array.isArray(data.segments)) {
      const fallback: WhisperWord[] = [];
      for (const seg of data.segments) {
        const parts = seg.text.trim().split(/\s+/).filter(Boolean);
        const step = parts.length > 0 ? (seg.end - seg.start) / parts.length : 0.4;
        parts.forEach((p, idx) => {
          fallback.push({
            word: p,
            start: seg.start + idx * step,
            end: seg.start + (idx + 1) * step,
          });
        });
      }
      words = fallback;
    }

    const lrc = wordsToLrc(words, artist || undefined, title || undefined);

    return NextResponse.json({
      provider: useGroq ? "groq" : "openai",
      wordCount: words.length,
      lrc,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan saat memproses audio.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
