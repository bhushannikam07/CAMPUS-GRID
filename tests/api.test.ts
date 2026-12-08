import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../server/app.ts';
import type { BriefContextSummary } from '../server/geminiClient.ts';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
) {
  const app = createApp({
    aiHandlers: {
      diagnose: async (asset) => ({
        assetId: asset.id,
        rootCauseSummary: `Test root cause for ${asset.assetCode}`,
        riskAssessment: 'Moderate operational impact.',
        immediateSteps: ['Inspect sensor', 'Verify load', 'Log calibration'],
        preventiveMeasure: 'Enable weekly automated check.',
        estimatedDowntimeMinutes: 30,
      }),
      brief: async (contextInput, focusArea) => {
        const kwh =
          'lastOptimization' in contextInput
            ? contextInput.lastOptimization.estimatedDailyKwhSaved
            : contextInput.estimatedDailyKwhSaved;
        const roomsCount =
          'rooms' in contextInput ? contextInput.rooms.length : contextInput.totalRooms;
        return {
          executiveSummary: `Brief for ${focusArea} across ${roomsCount} rooms.`,
          topPriorities: [
            {
              area: 'Energy',
              finding: 'Idle zones detected.',
              action: 'Consolidate morning classes.',
              expectedImpact: `${kwh} kWh/day`,
            },
          ],
          sustainabilityNote: 'Reduces daily HVAC consumption.',
        };
      },
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test('GET /api/health returns ok and security headers', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-powered-by'), null);
    const body = (await res.json()) as { status: string };
    assert.equal(body.status, 'ok');
  });
});

test('POST /api/campus/sessions validates capacity and prevents double-booking', async () => {
  await withServer(async (baseUrl) => {
    const okRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-499',
        title: 'Capstone Design Review',
        department: 'Computer Science',
        enrolledStudents: 20,
        timeSlot: '08:00-10:00',
        requiredEquipment: ['SmartBoard'],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(okRes.status, 201);

    const conflictRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-500',
        title: 'Conflict Seminar',
        department: 'Computer Science',
        enrolledStudents: 15,
        timeSlot: '08:00-10:00',
        requiredEquipment: ['SmartBoard'],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(conflictRes.status, 409);

    const capRes = await fetch(`${baseUrl}/api/campus/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseCode: 'CS-501',
        title: 'Oversized Class',
        department: 'Computer Science',
        enrolledStudents: 100,
        timeSlot: '15:00-17:00',
        requiredEquipment: [],
        assignedRoomId: 'rm-hub-405',
      }),
    });
    assert.equal(capRes.status, 400);
  });
});

test('POST /api/campus/optimize applies reassignments and /reset restores baseline', async () => {
  await withServer(async (baseUrl) => {
    const optRes = await fetch(`${baseUrl}/api/campus/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applyAssignments: true }),
    });
    assert.equal(optRes.status, 200);
    const optBody = (await optRes.json()) as {
      snapshot: { lastOptimization: { assignments: Array<{ changed: boolean }> } };
    };
    const remainingChanges = optBody.snapshot.lastOptimization.assignments.filter(
      (a) => a.changed,
    ).length;
    assert.equal(remainingChanges, 0);

    const resetRes = await fetch(`${baseUrl}/api/campus/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as {
      snapshot: { lastOptimization: { assignments: Array<{ changed: boolean }> } };
    };
    assert.ok(
      resetBody.snapshot.lastOptimization.assignments.some((a) => a.changed),
      'Reset should restore unoptimized baseline with pending recommendations',
    );
  });
});

test('Maintenance creation, status update, stateless AI context, and rate limiting', async () => {
  await withServer(async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/campus/maintenance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetCode: 'CHLR-09',
        assetName: 'West Chiller Pump',
        building: 'Science Complex',
        hvacZone: 'SCI-Z1',
        category: 'HVAC',
        thermalDriftC: 6.2,
        powerAnomalyPct: 30,
        impactedClassHours24h: 8,
        criticalityWeight: 5,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { asset: { id: string; severity: string } };
    assert.equal(created.asset.severity, 'Critical');

    const patchRes = await fetch(`${baseUrl}/api/campus/maintenance/${created.asset.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Acknowledged' }),
    });
    assert.equal(patchRes.status, 200);

    // Stateless inline asset diagnosis (simulating client-only created ticket on serverless cold start)
    const inlineDiagRes = await fetch(`${baseUrl}/api/ai/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetId: 'mnt-client-only',
        asset: {
          id: 'mnt-client-only',
          assetCode: 'PUMP-77',
          assetName: 'Client Synced Glycol Pump',
          building: 'Innovation Hub',
          hvacZone: 'HUB-Z1',
          category: 'HVAC',
          thermalDriftC: 4.5,
          powerAnomalyPct: 22,
          impactedClassHours24h: 6,
          criticalityWeight: 4,
          status: 'Open',
          lastReadingAt: new Date().toISOString(),
          priorityScore: 72,
          severity: 'Critical',
          recommendedAction: 'Inspect valve.',
        },
      }),
    });
    assert.equal(inlineDiagRes.status, 200);
    const inlineDiagBody = (await inlineDiagRes.json()) as {
      diagnosis: { rootCauseSummary: string };
    };
    assert.ok(inlineDiagBody.diagnosis.rootCauseSummary.includes('PUMP-77'));

    const missingDiag = await fetch(`${baseUrl}/api/ai/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: 'nonexistent-id' }),
    });
    assert.equal(missingDiag.status, 404);

    // Stateless brief contextSummary test + rate-limiter verification
    const contextSummary: BriefContextSummary = {
      totalRooms: 10,
      totalSessions: 12,
      baselineSeatUtilizationPct: 54.2,
      optimizedSeatUtilizationPct: 78.9,
      consolidatedZoneSlots: 3,
      estimatedDailyKwhSaved: 88.4,
      estimatedDailyCostSaved: 14.14,
      estimatedDailyCo2KgSaved: 36.2,
      openCriticalAssets: [],
      warningAssetCount: 2,
      reassignmentsCount: 4,
    };

    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const briefRes = await fetch(`${baseUrl}/api/ai/brief`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusArea: 'energy', contextSummary }),
      });
      if (briefRes.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Expected AI rate limiter to enforce 429 after 12 requests');
  });
});
