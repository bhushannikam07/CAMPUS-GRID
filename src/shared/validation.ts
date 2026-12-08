import { z } from 'zod';

export function sanitizeText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const EquipmentEnum = z.enum([
  'Projector',
  'SmartBoard',
  'WetLab',
  'ComputeCluster',
  'LectureCapture',
]);

const TimeSlotEnum = z.enum([
  '08:00-10:00',
  '10:00-12:00',
  '13:00-15:00',
  '15:00-17:00',
]);

const BuildingEnum = z.enum([
  'North Engineering',
  'Science Complex',
  'Liberal Arts Hall',
  'Innovation Hub',
]);

const CategoryEnum = z.enum(['HVAC', 'Electrical', 'LabSafety', 'AVSystems']);

const StatusEnum = z.enum(['Open', 'Acknowledged', 'Resolved']);

const SeverityEnum = z.enum(['Nominal', 'Warning', 'Critical']);

export const CreateSessionSchema = z.object({
  courseCode: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(2).max(20)),
  title: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(3).max(80)),
  department: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(2).max(50)),
  enrolledStudents: z.number().int().min(5).max(300),
  timeSlot: TimeSlotEnum,
  requiredEquipment: z.array(EquipmentEnum).max(5).default([]),
  assignedRoomId: z.string().min(2).max(32),
});

export const OptimizationConfigSchema = z.object({
  tariffPerKwh: z.number().min(0.02).max(1.5).optional(),
  ecoStandbyReductionFactor: z.number().min(0.1).max(0.95).optional(),
  targetMinUtilizationPct: z.number().min(20).max(95).optional(),
  co2KgPerKwh: z.number().min(0.05).max(1.5).optional(),
});

export const OptimizeRequestSchema = z.object({
  applyAssignments: z.boolean().optional().default(false),
  config: OptimizationConfigSchema.optional(),
});

export const CreateMaintenanceSchema = z.object({
  assetCode: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(2).max(24)),
  assetName: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(3).max(80)),
  building: BuildingEnum,
  hvacZone: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(2).max(24)),
  category: CategoryEnum,
  thermalDriftC: z.number().min(-25).max(25),
  powerAnomalyPct: z.number().min(-50).max(150),
  impactedClassHours24h: z.number().min(0).max(24),
  criticalityWeight: z.number().int().min(1).max(5),
});

export const UpdateMaintenanceStatusSchema = z.object({
  status: StatusEnum,
});

const InlineAssetSchema = z.object({
  id: z.string().min(2).max(40),
  assetCode: z.string().transform(sanitizeText).pipe(z.string().min(2).max(24)),
  assetName: z.string().transform(sanitizeText).pipe(z.string().min(3).max(80)),
  building: BuildingEnum,
  hvacZone: z.string().transform(sanitizeText).pipe(z.string().min(2).max(24)),
  category: CategoryEnum,
  thermalDriftC: z.number().min(-25).max(25),
  powerAnomalyPct: z.number().min(-50).max(150),
  impactedClassHours24h: z.number().min(0).max(24),
  criticalityWeight: z.number().int().min(1).max(5),
  status: StatusEnum,
  lastReadingAt: z.string().max(40),
  priorityScore: z.number().min(0).max(100),
  severity: SeverityEnum,
  recommendedAction: z.string().transform(sanitizeText).pipe(z.string().max(300)),
});

export const AiDiagnoseRequestSchema = z.object({
  assetId: z.string().min(2).max(40),
  asset: InlineAssetSchema.optional(),
});

const BriefContextSummarySchema = z.object({
  totalRooms: z.number().int().min(0).max(500),
  totalSessions: z.number().int().min(0).max(1000),
  baselineSeatUtilizationPct: z.number().min(0).max(100),
  optimizedSeatUtilizationPct: z.number().min(0).max(100),
  consolidatedZoneSlots: z.number().int().min(0).max(500),
  estimatedDailyKwhSaved: z.number().min(0).max(100000),
  estimatedDailyCostSaved: z.number().min(0).max(100000),
  estimatedDailyCo2KgSaved: z.number().min(0).max(100000),
  openCriticalAssets: z
    .array(
      z.object({
        assetCode: z.string().transform(sanitizeText).pipe(z.string().max(24)),
        assetName: z.string().transform(sanitizeText).pipe(z.string().max(80)),
        priorityScore: z.number().min(0).max(100),
        thermalDriftC: z.number().min(-25).max(25),
        powerAnomalyPct: z.number().min(-50).max(150),
      }),
    )
    .max(20),
  warningAssetCount: z.number().int().min(0).max(200),
  reassignmentsCount: z.number().int().min(0).max(1000),
});

export const AiBriefRequestSchema = z.object({
  focusArea: z
    .enum(['overall', 'energy', 'utilization', 'maintenance'])
    .optional()
    .default('overall'),
  contextSummary: BriefContextSummarySchema.optional(),
});
