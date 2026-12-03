import { z } from "zod";
import { GLOBAL_ROLES, THEMES, DENSITIES } from "./enums.js";
import { PASSWORD_MIN_LENGTH, CORRECTION_REASON_MIN } from "./rules.js";

export const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string(),
});

export const personInputSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  jobTitle: z.string().trim().nullish(),
  department: z.string().trim().nullish(),
  hoursPerWeek: z.number().positive().max(168).optional(),
  active: z.boolean().optional(),
});
export type PersonInput = z.infer<typeof personInputSchema>;

export const createUserSchema = z.object({
  personId: z.string().uuid(),
  username: z.string().trim().min(1),
  globalRole: z.enum(GLOBAL_ROLES),
  temporaryPassword: z.string(),
});

export const updateRoleSchema = z.object({ globalRole: z.enum(GLOBAL_ROLES) });
export const resetPasswordSchema = z.object({ temporaryPassword: z.string() });

export const preferencesSchema = z.object({
  theme: z.enum(THEMES).optional(),
  density: z.enum(DENSITIES).optional(),
});

export const correctionSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  changes: z.record(z.string(), z.unknown()),
  reason: z.string(),
});
export type CorrectionInput = z.infer<typeof correctionSchema>;
export { CORRECTION_REASON_MIN };

/** Usuário como a API devolve: nunca contém password_hash (NUC-02). */
export interface PublicUser {
  id: string;
  personId: string;
  personName: string;
  username: string;
  globalRole: (typeof GLOBAL_ROLES)[number];
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  active: boolean;
  theme: (typeof THEMES)[number];
  density: (typeof DENSITIES)[number];
}
