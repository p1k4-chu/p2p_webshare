const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { joinRoom, getRoom, roomExists, rejoinRoom, removeFromRooms } = require('./roomManager');

const app = express();
app.use(cors({
  origin: [
    'http://localhost:5173',
    'https://p2p-webshare-lemon.vercel.app/',
  ]
}))

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: [
      'http://localhost:5173',                      // local dev
      'https://p2p-webshare-lemon.vercel.app/',            // your actual Vercel URL
    ],
    methods: ['GET', 'POST'],
  },
});

app.get('/', (req, res) => {
  res.send('P2P WebShare Signaling Server is running.');
});

io.on('connection', (socket) => {
  console.log(`[+] Socket connected: ${socket.id}`);

  // Sender creates a fresh room
  socket.on('create-room', ({ roomId }) => {
    console.log(`[Room] Sender ${socket.id} created room: ${roomId}`);
    joinRoom(roomId, 'sender', socket.id, socket);
    socket.join(roomId);
    socket.emit('room-created', { roomId });
  });

  // Sender re-registers after a disconnect (same roomId, new socket)
  socket.on('rejoin-room', ({ roomId }) => {
    console.log(`[Room] Sender ${socket.id} rejoined room: ${roomId}`);
    rejoinRoom(roomId, socket.id, socket);
    socket.join(roomId);
    socket.emit('room-rejoined', { roomId });
  });

  // Receiver joins a room
  socket.on('join-room', ({ roomId }) => {
    if (!roomExists(roomId)) {
      // Room never existed or sender already left — tell the receiver clearly
      socket.emit('room-not-found', { roomId });
      console.log(`[Room] join-room failed — room not found: ${roomId}`);
      return;
    }

    const room = getRoom(roomId);
    console.log(`[Room] Receiver ${socket.id} joined room: ${roomId}`);
    joinRoom(roomId, 'receiver', socket.id, socket);
    socket.join(roomId);

    // Tell the sender a peer has joined
    room.sender.socket.emit('peer-joined', { roomId });
    socket.emit('room-joined', { roomId });
  });

  // Relay WebRTC signaling messages (offer / answer / ice-candidate)
  socket.on('signal', ({ roomId, type, data }) => {
    console.log(`[Signal] type="${type}" in room: ${roomId}`);
    const room = getRoom(roomId);
    if (!room) return;

    const isSender = room.sender?.socketId === socket.id;
    const target = isSender ? room.receiver : room.sender;

    if (target) {
      target.socket.emit('signal', { type, data });
    }
  });

  // Clean up on disconnect and notify the surviving peer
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