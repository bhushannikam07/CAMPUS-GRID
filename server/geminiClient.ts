import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AiBriefResponse,
  AiDiagnosisResponse,
  CampusStateSnapshot,
  MaintenanceAsset,
} from '../src/shared/types.ts';

let cachedAiClient: GoogleGenAI | null = null;

export interface BriefContextSummary {
  totalRooms: number;
  totalSessions: number;
  baselineSeatUtilizationPct: number;
  optimizedSeatUtilizationPct: number;
  consolidatedZoneSlots: number;
  estimatedDailyKwhSaved: number;
  estimatedDailyCostSaved: number;
  estimatedDailyCo2KgSaved: number;
  openCriticalAssets: Array<{
    assetCode: string;
    assetName: string;
    priorityScore: number;
    thermalDriftC: number;
    powerAnomalyPct: number;
  }>;
  warningAssetCount: number;
  reassignmentsCount: number;
}

export type BriefContextInput = CampusStateSnapshot | BriefContextSummary;

function isCampusSnapshot(input: BriefContextInput): input is CampusStateSnapshot {
  return 'rooms' in input && 'lastOptimization' in input;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in your hosting Environment Variables (or Settings > Secrets) to enable AI diagnostics.',
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('DEADLINE_EXCEEDED');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

export async function diagnoseMaintenanceAsset(
  asset: MaintenanceAsset,
): Promise<AiDiagnosisResponse> {
  const ai = getAiClient();

  const prompt = [
    'Analyze this campus facility telemetry asset and provide a practical engineering diagnosis.',
    `Asset Code: ${asset.assetCode}`,
    `Asset Name: ${asset.assetName}`,
    `Building: ${asset.building} (HVAC Zone: ${asset.hvacZone})`,
    `Category: ${asset.category}`,
    `Thermal Drift (C): ${asset.thermalDriftC}`,
    `Power Anomaly (%): ${asset.powerAnomalyPct}`,
    `Impacted Class Hours (next 24h): ${asset.impactedClassHours24h}`,
    `Priority Score: ${asset.priorityScore}/100 (${asset.severity})`,
    `Current Status: ${asset.status}`,
  ].join('\n');

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are a senior university facilities and reliability engineer. Return concise, practical, safety-first technical guidance based strictly on the provided sensor telemetry.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rootCauseSummary: {
              type: Type.STRING,
              description: 'Likely engineering root cause in 1-2 clear sentences.',
            },
            riskAssessment: {
              type: Type.STRING,
              description: 'Operational and safety impact on classes and building systems.',
            },
            immediateSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 concrete field technician steps to inspect and stabilize the asset.',
            },
            preventiveMeasure: {
              type: Type.STRING,
              description: 'One long-term preventive maintenance or automation control update.',
            },
            estimatedDowntimeMinutes: {
              type: Type.INTEGER,
              description: 'Realistic repair/inspection window in minutes.',
            },
          },
          required: [
            'rootCauseSummary',
            'riskAssessment',
            'immediateSteps',
            'preventiveMeasure',
            'estimatedDowntimeMinutes',
          ],
        },
      },
    }),
  );

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as Omit<AiDiagnosisResponse, 'assetId'>;

  return {
    assetId: asset.id,
    rootCauseSummary: parsed.rootCauseSummary,
    riskAssessment: parsed.riskAssessment,
    immediateSteps: Array.isArray(parsed.immediateSteps) ? parsed.immediateSteps.slice(0, 5) : [],
    preventiveMeasure: parsed.preventiveMeasure,
    estimatedDowntimeMinutes: Number(parsed.estimatedDowntimeMinutes) || 45,
  };
}

export async function generateCampusBrief(
  contextInput: BriefContextInput,
  focusArea: 'overall' | 'energy' | 'utilization' | 'maintenance',
): Promise<AiBriefResponse> {
  const ai = getAiClient();

  let summaryPayload: Record<string, unknown>;
  if (isCampusSnapshot(contextInput)) {
    const openCritical = contextInput.maintenance.filter(
      (m) => m.status !== 'Resolved' && m.severity === 'Critical',
    );
    const openWarnings = contextInput.maintenance.filter(
      (m) => m.status !== 'Resolved' && m.severity === 'Warning',
    );
    summaryPayload = {
      focusArea,
      totalRooms: contextInput.rooms.length,
      totalSessions: contextInput.sessions.length,
      baselineSeatUtilizationPct: contextInput.lastOptimization.baselineSeatUtilizationPct,
      optimizedSeatUtilizationPct: contextInput.lastOptimization.optimizedSeatUtilizationPct,
      consolidatedZoneSlots: contextInput.lastOptimization.consolidatedZoneSlots,
      estimatedDailyKwhSaved: contextInput.lastOptimization.estimatedDailyKwhSaved,
      estimatedDailyCostSaved: contextInput.lastOptimization.estimatedDailyCostSaved,
      estimatedDailyCo2KgSaved: contextInput.lastOptimization.estimatedDailyCo2KgSaved,
      criticalAssets: openCritical.map((m) => ({
        code: m.assetCode,
        name: m.assetName,
        score: m.priorityScore,
        thermalDriftC: m.thermalDriftC,
        powerAnomalyPct: m.powerAnomalyPct,
      })),
      warningAssetCount: openWarnings.length,
      reassignmentsCount: contextInput.lastOptimization.assignments.filter((a) => a.changed).length,
    };
  } else {
    summaryPayload = {
      focusArea,
      totalRooms: contextInput.totalRooms,
      totalSessions: contextInput.totalSessions,
      baselineSeatUtilizationPct: contextInput.baselineSeatUtilizationPct,
      optimizedSeatUtilizationPct: contextInput.optimizedSeatUtilizationPct,
      consolidatedZoneSlots: contextInput.consolidatedZoneSlots,
      estimatedDailyKwhSaved: contextInput.estimatedDailyKwhSaved,
      estimatedDailyCostSaved: contextInput.estimatedDailyCostSaved,
      estimatedDailyCo2KgSaved: contextInput.estimatedDailyCo2KgSaved,
      criticalAssets: contextInput.openCriticalAssets.map((m) => ({
        code: m.assetCode,
        name: m.assetName,
        score: m.priorityScore,
        thermalDriftC: m.thermalDriftC,
        powerAnomalyPct: m.powerAnomalyPct,
      })),
      warningAssetCount: contextInput.warningAssetCount,
      reassignmentsCount: contextInput.reassignmentsCount,
    };
  }

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate an executive campus operations decision brief focusing on "${focusArea}" using this live dataset:\n${JSON.stringify(summaryPayload)}`,
      config: {
        systemInstruction:
          'You are a campus operations strategist advising a university VP of Facilities and Academic Scheduling. Ground every number strictly in the supplied JSON metrics.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: {
              type: Type.STRING,
              description:
                '2-3 sentence executive summary citing concrete metrics from the snapshot.',
            },
            topPriorities: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  area: { type: Type.STRING },
                  finding: { type: Type.STRING },
                  action: { type: Type.STRING },
                  expectedImpact: { type: Type.STRING },
                },
                required: ['area', 'finding', 'action', 'expectedImpact'],
              },
              description: '3 prioritized operational actions.',
            },
            sustainabilityNote: {
              type: Type.STRING,
              description: '1 concise sentence quantifying energy and CO2 impact.',
            },
          },
          required: ['executiveSummary', 'topPriorities', 'sustainabilityNote'],
        },
      },
    }),
  );

  const rawText = (response.text ?? '{}').trim();
  return JSON.parse(rawText) as AiBriefResponse;
}
