// Manages active rooms and the peers inside them
const rooms = new Map();

function joinRoom(roomId, role, socketId, socket) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {});
  }
  const room = rooms.get(roomId);
  room[role] = { socketId, socket };
  return room;
}

function getRoom(roomId) {
  return rooms.get(roomId) || null;
}

function removeFromRooms(socketId) {
  // Find and clean up any room this socket was part of
  for (const [roomId, room] of rooms.entries()) {
    const isInRoom =
      room.sender?.socketId === socketId ||
      room.receiver?.socketId === socketId;

    if (isInRoom) {
      const disconnectedRole =
        room.sender?.socketId === socketId ? 'sender' : 'receiver';
      const otherRole = disconnectedRole === 'sender' ? 'receiver' : 'sender';
      const otherPeer = room[otherRole];

      rooms.delete(roomId);
      return { roomId, otherPeer };
    }
  }
  return null;
}

module.exports = { joinRoom, getRoom, removeFromRooms };