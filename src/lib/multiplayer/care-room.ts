/** Private room identifiers are derived from a server-created queue request UUID. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function careRoomId(requestId: string): string {
  if (!UUID_PATTERN.test(requestId)) throw new Error("Invalid Customer Care request ID");
  return `care-${requestId}`;
}

/** Returns null for non-Care rooms; malformed care-prefixed rooms are rejected. */
export function careRequestIdFromRoom(roomId: string): string | null {
  if (!roomId.startsWith("care-")) return null;
  const requestId = roomId.slice(5);
  if (!UUID_PATTERN.test(requestId)) throw new Error("Invalid private Customer Care room");
  return requestId;
}
