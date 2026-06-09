const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { joinRoom, getRoom, removeFromRooms } = require('./roomManager');

const app = express();
app.use(cors());

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

app.get('/', (req, res) => {
  res.send('P2P WebShare Signaling Server is running.');
});

io.on('connection', (socket) => {
  console.log(`[+] Socket connected: ${socket.id}`);

  // Sender creates a room
  socket.on('create-room', ({ roomId }) => {
    console.log(`[Room] Sender ${socket.id} created room: ${roomId}`);
    joinRoom(roomId, 'sender', socket.id, socket);
    socket.join(roomId);
    socket.emit('room-created', { roomId });
  });

  // Receiver joins a room
  socket.on('join-room', ({ roomId }) => {
    const room = getRoom(roomId);
    if (!room || !room.sender) {
      socket.emit('room-error', { message: 'Room not found or sender not ready.' });
      return;
    }
    console.log(`[Room] Receiver ${socket.id} joined room: ${roomId}`);
    joinRoom(roomId, 'receiver', socket.id, socket);
    socket.join(roomId);

    // Tell the sender someone joined
    room.sender.socket.emit('peer-joined', { roomId });
    socket.emit('room-joined', { roomId });
  });

  // Relay WebRTC signaling messages between peers
  // These are: offer, answer, ice-candidate
  socket.on('signal', ({ roomId, type, data }) => {
    console.log(`[Signal] type="${type}" in room: ${roomId}`);
    const room = getRoom(roomId);
    if (!room) return;

    // Forward to the other peer
    const isSender = room.sender?.socketId === socket.id;
    const target = isSender ? room.receiver : room.sender;

    if (target) {
      target.socket.emit('signal', { type, data });
    }
  });

  // Handle disconnects
  socket.on('disconnect', () => {
    console.log(`[-] Socket disconnected: ${socket.id}`);
    const result = removeFromRooms(socket.id);
    if (result?.otherPeer) {
      result.otherPeer.socket.emit('peer-disconnected');
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Signaling server running on http://localhost:${PORT}`);
});