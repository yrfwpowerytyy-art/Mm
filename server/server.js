import { createServer } from 'node:http';
import { Server } from 'socket.io';

const httpServer = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('Underground Trials multiplayer server is online.');
});
const io = new Server(httpServer, {
  cors: { origin: process.env.CLIENT_ORIGIN?.split(',') || '*', methods: ['GET','POST'] },
  pingInterval: 10000,
  pingTimeout: 20000
});
const rooms = new Map();
const MAX_PLAYERS = 3;

io.on('connection', socket => {
  socket.on('join-room', ({ room, host } = {}) => {
    const code = String(room || '').trim().toUpperCase().slice(0, 12);
    if (!code) return;
    let state = rooms.get(code);
    if (!state) {
      state = { players: new Map(), hostId: null };
      rooms.set(code, state);
    }
    if (state.players.size >= MAX_PLAYERS) {
      socket.emit('room-full');
      return;
    }
    if (host || !state.hostId) state.hostId = socket.id;
    const player = { id: socket.id, color: [0x21c8b4,0xe5b72d,0xe66a4d][state.players.size], position: {x:0,y:1.2,z:8}, rotation: {x:0,y:0,z:0,w:1} };
    state.players.set(socket.id, player);
    socket.data.room = code;
    socket.join(code);
    socket.emit('room-state', { room: code, hostId: state.hostId, players: [...state.players.values()] });
    socket.to(code).emit('player-update', player);
    io.to(code).emit('player-count', { count: state.players.size, max: MAX_PLAYERS });
  });

  socket.on('player-update', ({ room, position, rotation } = {}) => {
    const code = socket.data.room;
    if (!code || code !== String(room || '').toUpperCase()) return;
    const state = rooms.get(code);
    const player = state?.players.get(socket.id);
    if (!player || !position || !rotation) return;
    // Keep network payloads bounded and accept only finite numeric transforms.
    const valid = [...Object.values(position), ...Object.values(rotation)].every(v => Number.isFinite(Number(v)));
    if (!valid) return;
    player.position = {x:Number(position.x),y:Number(position.y),z:Number(position.z)};
    player.rotation = {x:Number(rotation.x),y:Number(rotation.y),z:Number(rotation.z),w:Number(rotation.w)};
    socket.to(code).volatile.emit('player-update', player);
  });

  socket.on('disconnect', () => {
    const code = socket.data.room;
    if (!code) return;
    const state = rooms.get(code);
    if (!state) return;
    state.players.delete(socket.id);
    socket.to(code).emit('player-left', socket.id);
    if (state.hostId === socket.id) state.hostId = state.players.keys().next().value || null;
    if (!state.players.size) rooms.delete(code);
    else io.to(code).emit('player-count', { count: state.players.size, max: MAX_PLAYERS });
  });
});

const port = Number(process.env.PORT || 3001);
httpServer.listen(port, '0.0.0.0', () => console.log(`Underground Trials server listening on ${port}`));
