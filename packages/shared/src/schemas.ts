import { z } from "zod";
import { ABSENCE_REASONS, GLOBAL_ROLES, PROJECT_ROLES, THEMES, DENSITIES } from "./enums.js";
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

const isoDate = z.iso.date();

/** Rate card (§2.1): exatamente um entre pessoa e cargo; vigência de/até. */
export const rateCardInputSchema = z
  .object({
    personId: z.string().uuid().nullish(),
    jobTitle: z.string().trim().min(1).nullish(),
    hourlyRate: z.number().positive(),
    validFrom: isoDate,
    validTo: isoDate.nullish(),
  })
  .refine((v) => Boolean(v.personId) !== Boolean(v.jobTitle), {
    message: "Informe a pessoa ou o cargo, não os dois",
    path: ["personId"],
  })
  .refine((v) => !v.validTo || v.validTo >= v.validFrom, {
    message: "A vigência termina antes de começar",
    path: ["validTo"],
  });
export type RateCardInput = z.infer<typeof rateCardInputSchema>;
/** Edição: pessoa e cargo não mudam; muda valor e vigência. */
export const rateCardUpdateSchema = z.object({
  hourlyRate: z.number().positive().optional(),
  validFrom: isoDate.optional(),
  validTo: isoDate.nullish(),
});
export type RateCardUpdate = z.infer<typeof rateCardUpdateSchema>;

export const absenceInputSchema = z
  .object({
    personId: z.string().uuid(),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.enum(ABSENCE_REASONS),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "O fim é anterior ao início", path: ["endDate"] });
export type AbsenceInput = z.infer<typeof absenceInputSchema>;

/** Membro do projeto: papel + % de alocação + período (§2.1). */
export const memberInputSchema = z.object({
  personId: z.string().uuid(),
  role: z.enum(PROJECT_ROLES),
  allocationPct: z.number().min(0).nullish(),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
});
export type MemberInput = z.infer<typeof memberInputSchema>;
export const memberUpdateSchema = memberInputSchema.omit({ personId: true, role: true }).partial();
export type MemberUpdate = z.infer<typeof memberUpdateSchema>;

/** Apontamento de horas. personId é opcional e, se vier, tem de ser o próprio. */
export const timeEntryInputSchema = z.object({
  projectId: z.string().uuid(),
  personId: z.string().uuid().optional(),
  workDate: isoDate,
  hours: z.number().positive(),
  description: z.string().trim().nullish(),
});
export type TimeEntryInput = z.infer<typeof timeEntryInputSchema>;
export const timeEntryUpdateSchema = z.object({
  workDate: isoDate.optional(),
  hours: z.number().positive().optional(),
  description: z.string().trim().nullish(),
});
export type TimeEntryUpdate = z.infer<typeof timeEntryUpdateSchema>;

/** Aviso que não bloqueia (regras de nível Alerta, ex.: NUC-06). */
export interface RuleWarning {
  code: string;
  message: string;
}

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
