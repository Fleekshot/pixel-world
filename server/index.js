const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { WorldGenerator } = require('./worldGen');
const cfg = require('./config');
const {
  TILES, INDESTRUCTIBLE_TILES, PICKUP_TILES, SOLID_TILES,
  TILE_SIZE, CHUNK_WIDTH, WORLD_HEIGHT, TICK_RATE,
  PLAYER_SPEED, PLAYER_SPRINT_SPEED, PLAYER_JUMP, PLAYER_GRAVITY, PLAYER_MAX_FALL,
  PLAYER_MAX_HP, PLAYER_MAX_STAMINA, LASER_SPEED, LASER_DAMAGE, LASER_LIFETIME,
} = cfg;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 5000,
  pingTimeout: 10000,
});

app.use(express.static(path.join(__dirname, '../public')));

const PORT = process.env.PORT || 3001;
const WORLD_SEED = Math.floor(Math.random() * 0xFFFFFF);
const world = new WorldGenerator(WORLD_SEED);

const players = new Map();
let nextPlayerId = 1;
let nextLaserId = 1;
const lasers = new Map();

const PLAYER_COLORS = [
  0x4488ff, 0xff4444, 0x44ff44, 0xffaa00,
  0xaa44ff, 0xff44aa, 0x44ffff, 0xffff44,
];

function createPlayer(id, socketId) {
  return {
    id,
    socketId,
    name: `Player ${id}`,
    x: 0,
    y: (world.getSpawnY(0)) * TILE_SIZE,
    vx: 0,
    vy: 0,
    onGround: false,
    health: PLAYER_MAX_HP,
    stamina: PLAYER_MAX_STAMINA,
    combatMode: false,
    antennaAngle: -Math.PI / 2,
    facing: 1,
    upgDoubleJump: false,
    upgDualAntenna: false,
    upgSpeed: false,
    jumpsLeft: 1,
    color: PLAYER_COLORS[(id - 1) % PLAYER_COLORS.length],
    lastInput: null,
    respawnTimer: 0,
    dead: false,
    breakTarget: null,
    breakStart: 0,
    onVine: false,
    onLadder: false,
  };
}

function isSolid(tile) {
  return SOLID_TILES.has(tile);
}

function getTileAt(wx, wy) {
  return world.getTile(wx, wy);
}

function playerTileCollide(p) {
  const tileX = Math.floor(p.x / TILE_SIZE);
  const tileY = Math.floor(p.y / TILE_SIZE);
  const W = 14;
  const H = 28;
  const px = p.x - W / 2;
  const py = p.y - H;

  const tx0 = Math.floor(px / TILE_SIZE);
  const tx1 = Math.floor((px + W - 1) / TILE_SIZE);
  const ty0 = Math.floor(py / TILE_SIZE);
  const ty1 = Math.floor((py + H - 1) / TILE_SIZE);

  return { tx0, tx1, ty0, ty1, px, py, W, H };
}

function updatePlayer(p, dt) {
  if (p.dead) {
    p.respawnTimer -= dt * 1000;
    if (p.respawnTimer <= 0) respawnPlayer(p);
    return;
  }

  const inp = p.lastInput || {};
  const speed = (inp.sprint && p.combatMode) ? PLAYER_SPRINT_SPEED : PLAYER_SPEED;
  const speedMult = p.upgSpeed ? 1.45 : 1;
  const actualSpeed = speed * speedMult;

  // Horizontal movement
  if (inp.left) {
    p.vx = -actualSpeed;
    p.facing = -1;
  } else if (inp.right) {
    p.vx = actualSpeed;
    p.facing = 1;
  } else {
    p.vx *= 0.8;
    if (Math.abs(p.vx) < 1) p.vx = 0;
  }

  // Gravity
  const gravMult = p.upgSpeed ? 0.6 : 1;
  p.vy += PLAYER_GRAVITY * gravMult * dt;
  if (p.vy > PLAYER_MAX_FALL) p.vy = PLAYER_MAX_FALL;

  // Vine/ladder climbing
  const playerTileX = Math.floor(p.x / TILE_SIZE);
  const playerTileY = Math.floor((p.y - 14) / TILE_SIZE);
  const standingTile = getTileAt(playerTileX, playerTileY);
  const belowTile = getTileAt(playerTileX, playerTileY + 1);
  p.onVine = standingTile === TILES.VINE || belowTile === TILES.VINE;
  p.onLadder = standingTile === TILES.LADDER || belowTile === TILES.LADDER;

  if (p.onVine || p.onLadder) {
    p.vy = 0;
    if (inp.up) p.vy = -150;
    else if (inp.down) p.vy = 120;
  }

  // Jump
  const maxJumps = p.upgDoubleJump ? 2 : 1;
  if (inp.jump && inp._jumpPressed) {
    if (p.onGround || p.onVine || p.onLadder) {
      p.vy = PLAYER_JUMP;
      p.onGround = false;
      p.jumpsLeft = maxJumps - 1;
    } else if (p.jumpsLeft > 0) {
      p.vy = PLAYER_JUMP;
      p.jumpsLeft--;
    }
    inp._jumpPressed = false;
  }

  // Move X
  p.x += p.vx * dt;
  resolveAxisCollision(p, 'x');

  // Move Y
  p.y += p.vy * dt;
  p.onGround = false;
  resolveAxisCollision(p, 'y');

  // Stamina
  if (inp.sprint && p.combatMode && (inp.left || inp.right)) {
    p.stamina = Math.max(0, p.stamina - 30 * dt);
  } else {
    p.stamina = Math.min(PLAYER_MAX_STAMINA, p.stamina + 20 * dt);
  }

  // Antenna angle from client
  if (typeof inp.antennaAngle === 'number') {
    p.antennaAngle = inp.antennaAngle;
  }
  if (typeof inp.combatMode === 'boolean') {
    p.combatMode = inp.combatMode;
  }
}

function resolveAxisCollision(p, axis) {
  const W = 14;
  const H = 28;
  const px = p.x - W / 2;
  const py = p.y - H;

  const tx0 = Math.floor(px / TILE_SIZE);
  const tx1 = Math.floor((px + W - 1) / TILE_SIZE);
  const ty0 = Math.floor(py / TILE_SIZE);
  const ty1 = Math.floor((py + H - 1) / TILE_SIZE);

  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      const tile = getTileAt(tx, ty);
      if (!isSolid(tile) || tile === TILES.DOOR_OPEN) continue;

      const tileLeft = tx * TILE_SIZE;
      const tileRight = tileLeft + TILE_SIZE;
      const tileTop = ty * TILE_SIZE;
      const tileBottom = tileTop + TILE_SIZE;

      if (px < tileRight && px + W > tileLeft && py < tileBottom && py + H > tileTop) {
        if (axis === 'x') {
          if (p.vx > 0) {
            p.x = tileLeft - W / 2;
          } else if (p.vx < 0) {
            p.x = tileRight + W / 2;
          }
          p.vx = 0;
        } else {
          if (p.vy > 0) {
            p.y = tileTop;
            p.onGround = true;
            p.jumpsLeft = p.upgDoubleJump ? 2 : 1;
          } else if (p.vy < 0) {
            p.y = tileBottom + H;
          }
          p.vy = 0;
        }
      }
    }
  }
}

function respawnPlayer(p) {
  p.dead = false;
  p.health = PLAYER_MAX_HP;
  p.stamina = PLAYER_MAX_STAMINA;
  p.x = (Math.random() * 10 - 5) * TILE_SIZE;
  p.y = world.getSpawnY(0) * TILE_SIZE;
  p.vx = 0;
  p.vy = 0;
  p.upgDoubleJump = false;
  p.upgDualAntenna = false;
  p.upgSpeed = false;
  p.combatMode = false;
  io.to(p.socketId).emit('respawned', { x: p.x, y: p.y });
}

function updateLasers(dt) {
  const toRemove = [];
  for (const [id, laser] of lasers) {
    laser.x += laser.vx * dt;
    laser.y += laser.vy * dt;
    laser.life -= dt * 1000;

    if (laser.life <= 0) { toRemove.push(id); continue; }

    // Tile collision
    const tx = Math.floor(laser.x / TILE_SIZE);
    const ty = Math.floor(laser.y / TILE_SIZE);
    const tile = getTileAt(tx, ty);
    if (isSolid(tile) && tile !== TILES.DOOR_OPEN) {
      toRemove.push(id);
      io.emit('laserDestroyed', { id });
      continue;
    }

    // Player collision
    for (const [pid, p] of players) {
      if (pid === laser.ownerId || p.dead || !p.combatMode) continue;
      const dx = p.x - laser.x;
      const dy = (p.y - 14) - laser.y;
      if (Math.abs(dx) < 12 && Math.abs(dy) < 16) {
        p.health -= LASER_DAMAGE;
        toRemove.push(id);
        io.emit('laserHit', { laserId: id, targetId: pid, damage: LASER_DAMAGE, health: p.health });
        if (p.health <= 0) {
          p.dead = true;
          p.respawnTimer = 3000;
          io.emit('playerDied', { id: pid, killerId: laser.ownerId });
        }
        break;
      }
    }
  }
  toRemove.forEach(id => lasers.delete(id));
}

// Game tick
let lastTime = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  for (const p of players.values()) {
    updatePlayer(p, dt);
  }
  updateLasers(dt);

  const state = [];
  for (const p of players.values()) {
    state.push({
      id: p.id,
      x: p.x, y: p.y,
      vx: p.vx, vy: p.vy,
      facing: p.facing,
      antennaAngle: p.antennaAngle,
      health: p.health,
      stamina: p.stamina,
      combatMode: p.combatMode,
      dead: p.dead,
      upgDoubleJump: p.upgDoubleJump,
      upgDualAntenna: p.upgDualAntenna,
      upgSpeed: p.upgSpeed,
    });
  }
  if (state.length > 0) io.emit('gameState', state);
}, 1000 / TICK_RATE);

io.on('connection', (socket) => {
  const id = nextPlayerId++;
  const player = createPlayer(id, socket.id);
  players.set(id, player);

  // Send init data
  socket.emit('init', {
    playerId: id,
    seed: WORLD_SEED,
    spawnX: player.x,
    spawnY: player.y,
    color: player.color,
    existingPlayers: [...players.values()].filter(p => p.id !== id).map(p => ({
      id: p.id, x: p.x, y: p.y, color: p.color, name: p.name, facing: p.facing,
    })),
  });

  // Announce new player to others
  socket.broadcast.emit('playerJoined', {
    id, x: player.x, y: player.y, color: player.color, name: player.name, facing: player.facing,
  });

  socket.on('requestChunk', ({ chunkX }) => {
    const chunk = world.getChunk(chunkX);
    socket.emit('chunkData', { chunkX, tiles: chunk });
  });

  socket.on('playerInput', (inp) => {
    const p = players.get(id);
    if (!p) return;
    if (inp.jump && !(p.lastInput && p.lastInput.jump)) {
      inp._jumpPressed = true;
    } else {
      inp._jumpPressed = false;
    }
    p.lastInput = inp;
  });

  socket.on('placeBlock', ({ wx, wy, tile }) => {
    const p = players.get(id);
    if (!p || p.dead) return;
    if (![TILES.DIRT, TILES.STONE, TILES.WOOD, TILES.GLASS].includes(tile)) return;
    const existing = world.getTile(wx, wy);
    if (existing !== TILES.AIR) return;
    world.setTile(wx, wy, tile);
    io.emit('tileUpdate', { wx, wy, tile });
  });

  socket.on('breakBlock', ({ wx, wy }) => {
    const p = players.get(id);
    if (!p || p.dead) return;
    const existing = world.getTile(wx, wy);
    if (INDESTRUCTIBLE_TILES.has(existing)) return;
    if (existing === TILES.AIR) return;
    world.setTile(wx, wy, TILES.AIR);
    io.emit('tileUpdate', { wx, wy, tile: TILES.AIR });
  });

  socket.on('toggleDoor', ({ wx, wy }) => {
    const existing = world.getTile(wx, wy);
    if (existing === TILES.DOOR_CLOSED) {
      world.setTile(wx, wy, TILES.DOOR_OPEN);
      io.emit('tileUpdate', { wx, wy, tile: TILES.DOOR_OPEN });
    } else if (existing === TILES.DOOR_OPEN) {
      world.setTile(wx, wy, TILES.DOOR_CLOSED);
      io.emit('tileUpdate', { wx, wy, tile: TILES.DOOR_CLOSED });
    }
  });

  socket.on('fireLaser', ({ angle }) => {
    const p = players.get(id);
    if (!p || p.dead || !p.combatMode) return;

    const antennaLen = 12;
    const headY = p.y - 26;
    const laserX = p.x + Math.cos(p.antennaAngle) * antennaLen;
    const laserY = headY + Math.sin(p.antennaAngle) * antennaLen;

    const lid = nextLaserId++;
    const laserData = {
      id: lid, ownerId: id,
      x: laserX, y: laserY,
      vx: Math.cos(angle) * LASER_SPEED,
      vy: Math.sin(angle) * LASER_SPEED,
      life: LASER_LIFETIME,
    };
    lasers.set(lid, laserData);
    io.emit('laserFired', { ...laserData, ownerId: id });

    if (p.upgDualAntenna) {
      const mirrorAngle = Math.PI - angle + 2 * Math.atan2(0, 1);
      const lid2 = nextLaserId++;
      const laserData2 = {
        id: lid2, ownerId: id,
        x: laserX, y: laserY,
        vx: Math.cos(mirrorAngle) * LASER_SPEED,
        vy: Math.sin(mirrorAngle) * LASER_SPEED,
        life: LASER_LIFETIME,
      };
      lasers.set(lid2, laserData2);
      io.emit('laserFired', { ...laserData2, ownerId: id });
    }
  });

  socket.on('pickupUpgrade', ({ wx, wy, upgradeType }) => {
    const p = players.get(id);
    if (!p || p.dead) return;
    const tile = world.getTile(wx, wy);
    if (!PICKUP_TILES.has(tile)) return;
    world.setTile(wx, wy, TILES.AIR);
    io.emit('tileUpdate', { wx, wy, tile: TILES.AIR });
    if (tile === TILES.UPG_JUMP) p.upgDoubleJump = true;
    else if (tile === TILES.UPG_ANTENNA) p.upgDualAntenna = true;
    else if (tile === TILES.UPG_SPEED) p.upgSpeed = true;
    io.emit('upgradePickedUp', { playerId: id, upgradeType: tile });
  });

  socket.on('disconnect', () => {
    players.delete(id);
    io.emit('playerLeft', { id });
  });
});

server.listen(PORT, () => {
  console.log(`Game server running on port ${PORT} | World seed: ${WORLD_SEED}`);
});
