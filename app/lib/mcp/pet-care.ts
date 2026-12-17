import "server-only";
import { createServiceClient } from "@/utils/supabase/service";
import { listPetCareFor, logPetCareFor } from "@/app/lib/pets/care";

// MCP entry points for Taiga's care log. The logic and the reasoning for the
// single-call write live in app/lib/pets/care.ts; the route hands in the
// authenticated caller's id, and every statement there filters by it.

export const logPetCare = (userId: string, raw: { kind?: unknown; at?: unknown }) =>
  logPetCareFor(createServiceClient(), userId, raw);

export const listPetCare = (userId: string, raw: { days?: unknown }) =>
  listPetCareFor(createServiceClient(), userId, raw);
