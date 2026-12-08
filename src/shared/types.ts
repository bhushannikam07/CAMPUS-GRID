export type EquipmentType =
  | 'Projector'
  | 'SmartBoard'
  | 'WetLab'
  | 'ComputeCluster'
  | 'LectureCapture';

export type TimeSlot =
  | '08:00-10:00'
  | '10:00-12:00'
  | '13:00-15:00'
  | '15:00-17:00';

export type BuildingName =
  | 'North Engineering'
  | 'Science Complex'
  | 'Liberal Arts Hall'
  | 'Innovation Hub';

export interface Room {
  id: string;
  name: string;
  building: BuildingName;
  hvacZone: string;
  capacity: number;
  basePowerKw: number;
  equipment: EquipmentType[];
}

export interface CourseSession {
  id: string;
  courseCode: string;
  title: string;
  department: string;
  enrolledStudents: number;
  timeSlot: TimeSlot;
  requiredEquipment: EquipmentType[];
  assignedRoomId: string;
}

export interface OptimizationConfig {
  tariffPerKwh: number;
  ecoStandbyReductionFactor: number;
  targetMinUtilizationPct: number;
  co2KgPerKwh: number;
}

export interface SessionAssignment {
  sessionId: string;
  courseCode: string;
  title: string;
  department: string;
  timeSlot: TimeSlot;
  enrolledStudents: number;
  previousRoomId: string;
  previousRoomName: string;
  previousRoomCapacity: number;
  recommendedRoomId: string;
  recommendedRoomName: string;
  recommendedRoomCapacity: number;
  previousUtilizationPct: number;
  newUtilizationPct: number;
  changed: boolean;
  reason: string;
}

export interface OptimizationResult {
  assignments: SessionAssignment[];
  baselineSeatUtilizationPct: number;
  optimizedSeatUtilizationPct: number;
  baselineActiveZoneSlots: number;
  optimizedActiveZoneSlots: number;
  consolidatedZoneSlots: number;
  estimatedDailyKwhSaved: number;
  estimatedDailyCostSaved: number;
  estimatedDailyCo2KgSaved: number;
  unassignedCount: number;
  notes: string[];
}

export type MaintenanceCategory = 'HVAC' | 'Electrical' | 'LabSafety' | 'AVSystems';
export type MaintenanceSeverity = 'Nominal' | 'Warning' | 'Critical';
export type MaintenanceStatus = 'Open' | 'Acknowledged' | 'Resolved';

export interface MaintenanceAsset {
  id: string;
  assetCode: string;
  assetName: string;
  building: BuildingName;
  hvacZone: string;
  category: MaintenanceCategory;
  thermalDriftC: number;
  powerAnomalyPct: number;
  impactedClassHours24h: number;
  criticalityWeight: number;
  status: MaintenanceStatus;
  lastReadingAt: string;
  priorityScore: number;
  severity: MaintenanceSeverity;
  recommendedAction: string;
}

export interface HourlyLoadPoint {
  hour: string;
  baselineKw: number;
  optimizedKw: number;
  occupancyPct: number;
}

export interface CampusStateSnapshot {
  rooms: Room[];
  sessions: CourseSession[];
  maintenance: MaintenanceAsset[];
  config: OptimizationConfig;
  lastOptimization: OptimizationResult;
  hourlyLoad: HourlyLoadPoint[];
}

export interface AiDiagnosisResponse {
  assetId: string;
  rootCauseSummary: string;
  riskAssessment: string;
  immediateSteps: string[];
  preventiveMeasure: string;
  estimatedDowntimeMinutes: number;
}

export interface AiBriefResponse {
  executiveSummary: string;
  topPriorities: Array<{
    area: string;
    finding: string;
    action: string;
    expectedImpact: string;
  }>;
  sustainabilityNote: string;
}
