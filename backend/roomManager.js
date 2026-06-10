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

// Returns true if a room exists and has a sender registered
function roomExists(roomId) {
  const room = rooms.get(roomId);
  return !!(room && room.sender);
}

// Sender re-registers after a disconnect without changing the room ID.
// Replaces the sender entry; receiver slot is left untouched so a new
// receiver can rejoin using the same share link.
function rejoinRoom(roomId, socketId, socket) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {});
  }
  const room = rooms.get(roomId);
  // Clear any stale receiver from the previous session
  room.sender = { socketId, socket };
  delete room.receiver;
  return room;
}

function removeFromRooms(socketId) {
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

module.exports = { joinRoom, getRoom, roomExists, rejoinRoom, removeFromRooms };