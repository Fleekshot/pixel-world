const { createNoise2D } = require('simplex-noise');
const cfg = require('./config');
const {
  TILES, INDESTRUCTIBLE_TILES, CHUNK_WIDTH, WORLD_HEIGHT,
  SURFACE_Y, DIRT_END_Y, BEDROCK_Y, STRUCTURE_INTERVAL,
  TOWER_ZONE_OFFSET, BUNKER_ZONE_OFFSET, SKY_ISLAND_ZONE_OFFSET,
} = cfg;

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashInt(n, seed) {
  let x = ((n ^ seed) + 0x9e3779b9) >>> 0;
  x = ((x ^ (x >>> 16)) * 0x45d9f3b) >>> 0;
  x = ((x ^ (x >>> 16)) * 0x45d9f3b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

class WorldGenerator {
  constructor(seed) {
    this.seed = seed;
    this.noise2D = createNoise2D(mulberry32(seed));
    this.noiseCave = createNoise2D(mulberry32(seed + 9137));
    this.noiseWorm = createNoise2D(mulberry32(seed + 31337));
    this.chunks = new Map();
    this.modifiedTiles = new Map();
  }

  getChunk(chunkX) {
    if (this.chunks.has(chunkX)) return this.chunks.get(chunkX);
    const chunk = this._generateChunk(chunkX);
    this.chunks.set(chunkX, chunk);
    return chunk;
  }

  _generateChunk(chunkX) {
    const tiles = Array.from({ length: WORLD_HEIGHT }, () => new Array(CHUNK_WIDTH).fill(TILES.AIR));

    for (let lx = 0; lx < CHUNK_WIDTH; lx++) {
      const wx = chunkX * CHUNK_WIDTH + lx;
      const surfaceY = this._surfaceY(wx);

      for (let y = 0; y < WORLD_HEIGHT; y++) {
        if (y < surfaceY) {
          tiles[y][lx] = TILES.AIR;
        } else if (y === surfaceY) {
          tiles[y][lx] = TILES.GRASS;
        } else if (y <= surfaceY + 3) {
          tiles[y][lx] = TILES.DIRT; // solid buffer under grass
        } else if (y < DIRT_END_Y) {
          const cave = this.noiseCave(wx * 0.07, y * 0.07);
          tiles[y][lx] = cave > 0.38 ? TILES.AIR : TILES.DIRT;
        } else if (y < BEDROCK_Y) {
          const cave = this.noiseCave(wx * 0.055, y * 0.055);
          const worm = this.noiseWorm(wx * 0.028, y * 0.028);
          tiles[y][lx] = (cave > 0.32 || worm > 0.52) ? TILES.AIR : TILES.STONE;
        } else {
          tiles[y][lx] = TILES.BEDROCK;
        }
      }
    }

    this._applyStructures(tiles, chunkX);
    return tiles;
  }

  _surfaceY(wx) {
    const n = this.noise2D(wx * 0.013, 0);
    return Math.round(SURFACE_Y + n * 14);
  }

  _applyStructures(tiles, chunkX) {
    const chunkStartX = chunkX * CHUNK_WIDTH;
    const chunkEndX = chunkStartX + CHUNK_WIDTH;

    const types = [
      { type: 'tower', offset: TOWER_ZONE_OFFSET, width: 9 },
      { type: 'bunker', offset: BUNKER_ZONE_OFFSET, width: 66 },
      { type: 'skyIsland', offset: SKY_ISLAND_ZONE_OFFSET, width: 52 },
    ];

    for (const stype of types) {
      // Check two extra zones on each side to catch overlapping structures
      const wingChunks = Math.ceil(stype.width / CHUNK_WIDTH) + 2;
      const minZone = Math.floor((chunkX - stype.offset - wingChunks) / STRUCTURE_INTERVAL);
      const maxZone = Math.floor((chunkX - stype.offset + wingChunks) / STRUCTURE_INTERVAL) + 1;

      for (let zone = minZone; zone <= maxZone; zone++) {
        const h = hashInt(zone * 0x9e + (stype.type === 'tower' ? 1 : stype.type === 'bunker' ? 2 : 3), this.seed);
        const zoneBaseChunk = zone * STRUCTURE_INTERVAL + stype.offset;
        const structChunkX = zoneBaseChunk + ((h % 7) - 3); // ±3 chunks variation
        const structTileX = structChunkX * CHUNK_WIDTH + (h % (CHUNK_WIDTH - stype.width));

        if (structTileX + stype.width > chunkStartX && structTileX < chunkEndX) {
          if (stype.type === 'tower') this._paintTower(tiles, chunkX, structTileX);
          else if (stype.type === 'bunker') this._paintBunker(tiles, chunkX, structTileX);
          else this._paintSkyIsland(tiles, chunkX, structTileX);
        }
      }
    }
  }

  _paintTower(tiles, chunkX, startX) {
    const W = 9;
    const H = 44;
    const chunkStartX = chunkX * CHUNK_WIDTH;

    const centerX = startX + Math.floor(W / 2);
    const baseY = this._surfaceY(centerX);
    const topY = baseY - H;

    for (let lx = 0; lx < W; lx++) {
      const wx = startX + lx;
      const localX = wx - chunkStartX;
      if (localX < 0 || localX >= CHUNK_WIDTH) continue;

      for (let y = topY; y <= baseY + 1; y++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;

        const isLeft = lx === 0;
        const isRight = lx === W - 1;
        const isTop = y === topY;
        const isBase = y >= baseY;
        const depth = baseY - y;
        const isPlatform = depth > 0 && depth % 9 === 0;

        if (isLeft || isRight || isTop || isBase) {
          tiles[y][localX] = TILES.STRUCT_WALL;
        } else if (isPlatform) {
          // Platform with gap for parkour (gap in center 3 tiles)
          tiles[y][localX] = (lx >= 3 && lx <= 5) ? TILES.AIR : TILES.STRUCT_FLOOR;
        } else {
          tiles[y][localX] = TILES.AIR;
        }
      }
    }

    // Door at base center
    for (let lx = 3; lx <= 5; lx++) {
      const wx = startX + lx;
      const localX = wx - chunkStartX;
      if (localX < 0 || localX >= CHUNK_WIDTH) continue;
      if (baseY >= 0 && baseY < WORLD_HEIGHT) tiles[baseY][localX] = TILES.DOOR_CLOSED;
      if (baseY - 1 >= 0) tiles[baseY - 1][localX] = TILES.AIR;
    }

    // Upgrade at top center
    const upgX = startX + Math.floor(W / 2);
    const localUX = upgX - chunkStartX;
    if (localUX >= 0 && localUX < CHUNK_WIDTH && topY + 1 < WORLD_HEIGHT && topY + 1 >= 0) {
      tiles[topY + 1][localUX] = TILES.UPG_JUMP;
    }
  }

  _paintBunker(tiles, chunkX, startX) {
    const W = 66;
    const H = 32;
    const chunkStartX = chunkX * CHUNK_WIDTH;
    const topY = 128;
    const bottomY = topY + H;

    // Outer shell
    for (let lx = 0; lx < W; lx++) {
      const wx = startX + lx;
      const localX = wx - chunkStartX;
      if (localX < 0 || localX >= CHUNK_WIDTH) continue;

      for (let y = topY; y <= bottomY; y++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;
        const isEdge = lx === 0 || lx === W - 1 || y === topY || y === bottomY;
        tiles[y][localX] = isEdge ? TILES.STRUCT_WALL : TILES.AIR;
      }
    }

    // Internal maze walls (hardcoded maze layout)
    const walls = [
      // Vertical dividers
      [12, 0, 12, 20], [12, 24, 12, 32], // room divider 1
      [24, 8, 24, 32],                    // room divider 2
      [36, 0, 36, 14], [36, 18, 36, 32], // room divider 3
      [48, 0, 48, 10], [48, 14, 48, 32], // room divider 4
      // Horizontal sections
      [0, 16, 10, 16],  [14, 16, 24, 16],
      [24, 10, 34, 10], [38, 10, 48, 10],
      [0, 26, 12, 26],  [24, 22, 36, 22], [48, 20, 66, 20],
    ];

    for (const [x1, y1, x2, y2] of walls) {
      for (let lx = x1; lx <= x2; lx++) {
        for (let ry = y1; ry <= y2; ry++) {
          const wx = startX + lx;
          const localX = wx - chunkStartX;
          if (localX < 0 || localX >= CHUNK_WIDTH) continue;
          const wy = topY + ry;
          if (wy < 0 || wy >= WORLD_HEIGHT) continue;
          tiles[wy][localX] = TILES.STRUCT_WALL;
        }
      }
    }

    // Doors in maze walls (passageways)
    const doors = [
      [12, 22], [24, 4], [36, 16], [48, 12],
      [6, 16], [18, 16], [30, 10], [42, 10],
      [6, 26], [30, 22], [56, 20],
    ];
    for (const [lx, ry] of doors) {
      for (let d = 0; d < 2; d++) {
        const wx = startX + lx + d;
        const localX = wx - chunkStartX;
        if (localX < 0 || localX >= CHUNK_WIDTH) continue;
        const wy = topY + ry;
        if (wy < 0 || wy >= WORLD_HEIGHT) continue;
        tiles[wy][localX] = TILES.DOOR_CLOSED;
      }
    }

    // Entrance shaft + ladder from surface
    const entranceX = startX + 4;
    const localEX = entranceX - chunkStartX;
    if (localEX >= 0 && localEX < CHUNK_WIDTH) {
      const surfaceY = this._surfaceY(entranceX);
      for (let y = surfaceY + 1; y < topY; y++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;
        tiles[y][localEX] = TILES.LADDER;
        if (localEX + 1 < CHUNK_WIDTH) tiles[y][localEX + 1] = TILES.AIR;
      }
      if (surfaceY >= 0 && surfaceY < WORLD_HEIGHT) tiles[surfaceY][localEX] = TILES.DOOR_CLOSED;
    }

    // Upgrade in center
    const upgX = startX + Math.floor(W / 2);
    const localUX = upgX - chunkStartX;
    const centerY = topY + Math.floor(H / 2);
    if (localUX >= 0 && localUX < CHUNK_WIDTH && centerY >= 0 && centerY < WORLD_HEIGHT) {
      tiles[centerY][localUX] = TILES.UPG_ANTENNA;
    }
  }

  _paintSkyIsland(tiles, chunkX, startX) {
    const W = 52;
    const H = 14;
    const chunkStartX = chunkX * CHUNK_WIDTH;
    const topY = 16;
    const bottomY = topY + H;

    for (let lx = 0; lx < W; lx++) {
      const wx = startX + lx;
      const localX = wx - chunkStartX;
      if (localX < 0 || localX >= CHUNK_WIDTH) continue;

      // Tapered island shape
      const edge = Math.min(lx, W - 1 - lx);
      const taper = Math.max(0, Math.min(1, edge / 6));
      const islandTopY = topY + Math.round((1 - taper) * 5);
      const islandBottomY = bottomY - Math.round((1 - taper) * 7);

      for (let y = islandTopY; y <= islandBottomY; y++) {
        if (y < 0 || y >= WORLD_HEIGHT) continue;
        tiles[y][localX] = (y === islandTopY) ? TILES.STRUCT_FLOOR : TILES.STRUCT_WALL;
      }

      // Small pillar decorations
      const pillarPos = Math.floor(W * 0.3);
      const pillarPos2 = Math.floor(W * 0.7);
      if (lx === pillarPos || lx === pillarPos2) {
        const islandTopY2 = topY + Math.round((1 - Math.min(1, Math.min(lx, W - 1 - lx) / 6)) * 5);
        for (let y = islandTopY2 - 5; y < islandTopY2; y++) {
          if (y >= 0 && y < WORLD_HEIGHT) tiles[y][localX] = TILES.STRUCT_WALL;
        }
      }
    }

    // Vine from island bottom to near surface
    const vineX = startX + Math.floor(W / 3);
    const localVX = vineX - chunkStartX;
    if (localVX >= 0 && localVX < CHUNK_WIDTH) {
      const surfaceY = this._surfaceY(vineX);
      const vineTopY = bottomY + 1;
      const vineBottomY = surfaceY - 4;
      for (let y = vineTopY; y <= vineBottomY; y++) {
        if (y >= 0 && y < WORLD_HEIGHT) tiles[y][localVX] = TILES.VINE;
      }
    }

    // Upgrade on island
    const upgX = startX + Math.floor(W * 0.65);
    const localUX = upgX - chunkStartX;
    if (localUX >= 0 && localUX < CHUNK_WIDTH) {
      // Find top surface of island at this X
      for (let y = topY; y < bottomY + 2; y++) {
        if (y >= 0 && y < WORLD_HEIGHT && tiles[y][localUX] !== TILES.AIR) {
          if (y - 1 >= 0) tiles[y - 1][localUX] = TILES.UPG_SPEED;
          break;
        }
      }
    }
  }

  getTile(wx, wy) {
    if (wy < 0) return TILES.AIR;
    if (wy >= WORLD_HEIGHT) return TILES.BEDROCK;
    const key = `${wx},${wy}`;
    if (this.modifiedTiles.has(key)) return this.modifiedTiles.get(key);
    const chunkX = Math.floor(wx / CHUNK_WIDTH);
    const localX = ((wx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
    return this.getChunk(chunkX)[wy][localX];
  }

  setTile(wx, wy, type) {
    if (wy < 0 || wy >= WORLD_HEIGHT) return false;
    const chunkX = Math.floor(wx / CHUNK_WIDTH);
    const localX = ((wx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
    const chunk = this.getChunk(chunkX);
    if (INDESTRUCTIBLE_TILES.has(chunk[wy][localX]) && type === TILES.AIR) return false;
    chunk[wy][localX] = type;
    this.modifiedTiles.set(`${wx},${wy}`, type);
    return true;
  }

  getSpawnY(wx) {
    return this._surfaceY(wx) - 3;
  }
}

module.exports = { WorldGenerator };
