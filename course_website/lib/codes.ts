import crypto from "node:crypto";
import { getServiceClient } from "@/lib/supabase";

// Access-code format (matches the quiz app's practice_quiz_demo codes.ts): 8
// chars from an unambiguous alphabet (no 0/O/1/I, also dropping L/U). Uniqueness
// is enforced by the access_codes DB unique constraint; callers retry on the
// (rare) collision. The setup app mints codes DIRECTLY (all three apps share one
// Supabase project) rather than round-tripping to the quiz app.

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // 30 symbols
const LENGTH = 8;

export function generateCode(): string {
  let out = "";
  for (let i = 0; i < LENGTH; i++) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return out;
}

/**
 * Return the student's existing access code, or mint one if they have none.
 * Idempotent: one code per student (access_codes.student_id is unique). Ported
 * from practice_quiz_demo `ensurePersonalCode`.
 */
export async function ensureCode(studentId: string): Promise<string> {
  const db = getServiceClient();
  const { data: existing } = await db
    .from("access_codes")
    .select("code")
    .eq("student_id", studentId)
    .maybeSingle();
  if (existing) return existing.code as string;

  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateCode();
    const { error } = await db.from("access_codes").insert({ student_id: studentId, code });
    if (!error) return code;
    if (!`${error.message}`.toLowerCase().includes("duplicate")) {
      // A concurrent insert may have created this student's code; re-read.
      const { data: now } = await db
        .from("access_codes")
        .select("code")
        .eq("student_id", studentId)
        .maybeSingle();
      if (now) return now.code as string;
      throw error;
    }
  }
  throw new Error("could not mint a unique code after retries");
}
