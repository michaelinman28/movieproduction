import { roomClass, roomLong, roomShort, type BudgetRoom, type Room } from '../../lib/spending';

/**
 * Under a picked account or budget line (people who can read the budget): its budget, what's
 * spent or committed and what's left, amber or red at the budget alerts' levels, and what's left
 * after this expense or purchase order (`add`) once it's approved.
 */
export function RoomLine({ room, r, add }: { room?: BudgetRoom | null; r?: Room; add: number }) {
  if (!room || !r) return null;
  const after = { ...r, left: Math.round((r.left - add) * 100) / 100 };
  return (
    <span className="hint font-normal">
      <span className={roomClass(r)}>{roomLong(r, room.fmt)}</span>
      {!!add && <>. After this one: <span className={after.left < 0 ? 'budget-over' : ''}>{roomShort(after, room.fmt)}</span></>}
    </span>
  );
}
