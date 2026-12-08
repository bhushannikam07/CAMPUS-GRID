import { useMemo, useState } from 'react';
import type { BuildingName, CampusStateSnapshot, EquipmentType } from '../shared/types.ts';

interface RoomsViewProps {
  snapshot: CampusStateSnapshot;
}

const BUILDINGS: Array<'All' | BuildingName> = [
  'All',
  'North Engineering',
  'Science Complex',
  'Liberal Arts Hall',
  'Innovation Hub',
];

const EQUIPMENT_FILTERS: Array<'All' | EquipmentType> = [
  'All',
  'Projector',
  'SmartBoard',
  'WetLab',
  'ComputeCluster',
  'LectureCapture',
];

export function RoomsView({ snapshot }: RoomsViewProps) {
  const [buildingFilter, setBuildingFilter] = useState<'All' | BuildingName>('All');
  const [equipmentFilter, setEquipmentFilter] = useState<'All' | EquipmentType>('All');

  const filteredRooms = useMemo(() => {
    return snapshot.rooms.filter((room) => {
      if (buildingFilter !== 'All' && room.building !== buildingFilter) return false;
      if (equipmentFilter !== 'All' && !room.equipment.includes(equipmentFilter)) return false;
      return true;
    });
  }, [snapshot.rooms, buildingFilter, equipmentFilter]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Campus Room &amp; HVAC Zone Directory
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Capacity, baseline electrical draw, equipment readiness, and active daily bookings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by building"
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value as 'All' | BuildingName)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none"
          >
            {BUILDINGS.map((b) => (
              <option key={b} value={b}>
                {b === 'All' ? 'All Buildings' : b}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by equipment"
            value={equipmentFilter}
            onChange={(e) => setEquipmentFilter(e.target.value as 'All' | EquipmentType)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none"
          >
            {EQUIPMENT_FILTERS.map((eq) => (
              <option key={eq} value={eq}>
                {eq === 'All' ? 'All Equipment' : eq}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-3 pr-3">Room</th>
              <th className="py-3 px-3">Building</th>
              <th className="py-3 px-3">HVAC Zone</th>
              <th className="py-3 px-3 text-right">Capacity</th>
              <th className="py-3 px-3 text-right">Base Load</th>
              <th className="py-3 px-3 text-right">Active Slots</th>
              <th className="py-3 pl-3">Installed Equipment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRooms.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                  No rooms match the selected building and equipment filters.
                </td>
              </tr>
            ) : (
              filteredRooms.map((room) => {
                const booked = snapshot.sessions.filter((s) => s.assignedRoomId === room.id);
                return (
                  <tr key={room.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 font-medium text-slate-900">{room.name}</td>
                    <td className="py-3 px-3 text-xs text-slate-600">{room.building}</td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700">{room.hvacZone}</td>
                    <td className="py-3 px-3 text-right font-mono text-xs text-slate-900 tabular-nums">
                      {room.capacity} seats
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {room.basePowerKw.toFixed(1)} kW
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs text-slate-900 tabular-nums">
                      {booked.length} / 4
                    </td>
                    <td className="py-3 pl-3 text-xs text-slate-600">
                      {room.equipment.join(' · ')}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
