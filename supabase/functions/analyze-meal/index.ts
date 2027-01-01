import { createClient } from "npm:@supabase/supabase-js@2";
import { createHandler } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const keys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
// Chave publicável nova; cai para a anon só em projetos que ainda não têm a nova.
const publicKey: string = (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_ANON_KEY")!;

const clientFor = (token: string) =>
  createClient(url, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

Deno.serve(createHandler({
  origin: Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  model: Deno.env.get("OPENAI_MODEL") ?? "gpt-6-luna",
  getUserId: async (token) => (await clientFor(token).auth.getUser(token)).data.user?.id ?? null,
  consume: async (token) => {
    const { data, error } = await clientFor(token).rpc("consume_analysis");
    if (error) throw new Error("quota: " + error.code);
    return data;
  },
  openai: (body) =>
    fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    }),
  transcribe: (audio, filename) => {
    const form = new FormData();
    form.append("file", audio, filename);
    form.append("model", Deno.env.get("OPENAI_TRANSCRIBE_MODEL") ?? "gpt-transcribe");
    form.append("prompt", "Uma pessoa do Nordeste do Brasil conta o que comeu e as quantidades.");
    form.append("languages[]", "pt");
    for (const k of ["macaxeira", "cuscuz", "jerimum", "cará", "queijo coalho", "requeijão", "tapioca", "charque"]) {
      form.append("keywords[]", k);
    }
    return fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  },
}));
