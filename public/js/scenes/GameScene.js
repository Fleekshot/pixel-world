class GameScene extends Phaser.Scene {
  constructor() { super({ key: 'GameScene' }); }

  create() {
    this.socket = io(window.location.origin, { transports: ['websocket'] });

    this.chunks = new Map();
    this.pendingChunks = new Set();
    this.remotePlayers = new Map();
    this.lasers = new Map();
    this.localPlayer = null;
    this.myId = null;
    this.selectedTile = TILES.DIRT;
    this.radialOpen = false;
    this.breakTarget = null;
    this.breakStartTime = 0;
    this.BREAK_TIME = 800;

    // World graphics layer (scrolls with camera)
    this.worldGfx = this.add.graphics().setDepth(0);
    this.playerGfx = this.add.graphics().setDepth(10);
    this.laserGfx = this.add.graphics().setDepth(8);
    this.overlayGfx = this.add.graphics().setDepth(5); // break progress, cursor

    // Cursor highlight
    this.cursorGfx = this.add.graphics().setDepth(6);

    // Sky background (fixed to camera)
    this.skyBg = this.add.graphics().setScrollFactor(0).setDepth(-10);
    this._drawSky();

    // Radial menu (UI layer)
    this.radialMenu = new RadialMenu(this);

    // Camera
    this.cameras.main.setBackgroundColor('#1565c0');

    // Input
    this.keys = this.input.keyboard.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      jump: Phaser.Input.Keyboard.KeyCodes.SPACE,
      sprint: Phaser.Input.Keyboard.KeyCodes.SHIFT,
      interact: Phaser.Input.Keyboard.KeyCodes.E,
      radial: Phaser.Input.Keyboard.KeyCodes.G,
      combat: Phaser.Input.Keyboard.KeyCodes.F,
      leftArrow: Phaser.Input.Keyboard.KeyCodes.LEFT,
      rightArrow: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      upArrow: Phaser.Input.Keyboard.KeyCodes.UP,
      downArrow: Phaser.Input.Keyboard.KeyCodes.DOWN,
    });

    // Radial menu toggle
    this.keys.radial.on('down', () => {
      this.radialOpen = true;
      const cx = this.scale.width / 2;
      const cy = this.scale.height / 2;
      this.radialMenu.show(cx, cy);
    });
    this.keys.radial.on('up', () => {
      if (this.radialOpen) {
        this.selectedTile = this.radialMenu.getSelectedTile();
        this.radialMenu.hide();
        this.radialOpen = false;
      }
    });

    // Mouse input
    this.input.mouse.disableContextMenu();
    this.rightMouseDown = false;
    this.leftMouseDown = false;
    this.input.on('pointerdown', (ptr) => {
      if (ptr.rightButtonDown()) this.rightMouseDown = true;
      if (ptr.leftButtonDown()) this.leftMouseDown = true;
    });
    this.input.on('pointerup', (ptr) => {
      if (!ptr.rightButtonDown()) this.rightMouseDown = false;
      if (!ptr.leftButtonDown()) { this.leftMouseDown = false; this.breakTarget = null; }
    });

    // E key: interact with doors
    this.keys.interact.on('down', () => this._tryInteractDoor());

    // F key: toggle combat
    this.keys.combat.on('down', () => {
      if (this.localPlayer) {
        this.localPlayer.combatMode = !this.localPlayer.combatMode;
      }
    });

    // Socket events
    this._setupSocket();

    // Laser shooting on left click in combat
    this.lastFireTime = 0;
  }

  _drawSky() {
    const W = this.scale.width;
    const H = this.scale.height;
    this.skyBg.clear();
    this.skyBg.fillGradientStyle(0x0d47a1, 0x0d47a1, 0x42a5f5, 0x42a5f5, 1);
    this.skyBg.fillRect(0, 0, W, H);
  }

  _setupSocket() {
    this.socket.on('init', (data) => {
      this.myId = data.playerId;
      this.localPlayer = {
        id: data.playerId,
        x: data.spawnX,
        y: data.spawnY,
        vx: 0, vy: 0,
        facing: 1,
        antennaAngle: -Math.PI / 2,
        health: PLAYER_MAX_HP,
        stamina: PLAYER_MAX_STAMINA,
        combatMode: false,
        dead: false,
        upgDoubleJump: false,
        upgDualAntenna: false,
        upgSpeed: false,
        color: data.color,
        name: 'You',
      };
      this._camTarget = this.localPlayer;

      // Load initial chunks
      const startChunk = Math.floor(data.spawnX / (CHUNK_WIDTH * TILE_SIZE));
      for (let cx = startChunk - 3; cx <= startChunk + 3; cx++) {
        this._requestChunk(cx);
      }

      // Add existing players
      for (const ep of data.existingPlayers) {
        this.remotePlayers.set(ep.id, { ...ep, antennaAngle: -Math.PI / 2, combatMode: false, dead: false });
      }
    });

    this.socket.on('playerJoined', (data) => {
      if (data.id !== this.myId) {
        this.remotePlayers.set(data.id, { ...data, antennaAngle: -Math.PI / 2, combatMode: false, dead: false });
      }
    });

    this.socket.on('playerLeft', ({ id }) => {
      this.remotePlayers.delete(id);
    });

    this.socket.on('gameState', (state) => {
      for (const ps of state) {
        if (ps.id === this.myId && this.localPlayer) {
          // Server-authoritative health, stamina, upgrades, dead
          this.localPlayer.health = ps.health;
          this.localPlayer.stamina = ps.stamina;
          this.localPlayer.dead = ps.dead;
          this.localPlayer.upgDoubleJump = ps.upgDoubleJump;
          this.localPlayer.upgDualAntenna = ps.upgDualAntenna;
          this.localPlayer.upgSpeed = ps.upgSpeed;
          // Smooth position correction
          const dx = ps.x - this.localPlayer.x;
          const dy = ps.y - this.localPlayer.y;
          if (Math.abs(dx) > 80 || Math.abs(dy) > 80) {
            this.localPlayer.x = ps.x;
            this.localPlayer.y = ps.y;
          }
        } else {
          const rp = this.remotePlayers.get(ps.id);
          if (rp) {
            rp.x = ps.x; rp.y = ps.y;
            rp.facing = ps.facing;
            rp.antennaAngle = ps.antennaAngle;
            rp.health = ps.health;
            rp.stamina = ps.stamina;
            rp.combatMode = ps.combatMode;
            rp.dead = ps.dead;
          }
        }
      }
    });

    this.socket.on('chunkData', ({ chunkX, tiles }) => {
      this.chunks.set(chunkX, tiles);
      this.pendingChunks.delete(chunkX);
    });

    this.socket.on('tileUpdate', ({ wx, wy, tile }) => {
      const chunkX = Math.floor(wx / CHUNK_WIDTH);
      const localX = ((wx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
      const chunk = this.chunks.get(chunkX);
      if (chunk) chunk[wy][localX] = tile;
    });

    this.socket.on('laserFired', (data) => {
      this.lasers.set(data.id, { ...data, clientX: data.x, clientY: data.y });
    });
    this.socket.on('laserDestroyed', ({ id }) => this.lasers.delete(id));
    this.socket.on('laserHit', ({ laserId, targetId, damage, health }) => {
      this.lasers.delete(laserId);
      if (targetId === this.myId && this.localPlayer) {
        this.localPlayer.health = health;
        // Flash screen red
        this.cameras.main.flash(120, 200, 0, 0);
      }
    });

    this.socket.on('playerDied', ({ id, killerId }) => {
      const ui = this.scene.get('UIScene');
      const killerName = killerId === this.myId ? 'You' : `Player ${killerId}`;
      const victimName = id === this.myId ? 'You' : `Player ${id}`;
      if (ui && ui.showKill) ui.showKill(`${killerName} eliminated ${victimName}`);
    });

    this.socket.on('respawned', ({ x, y }) => {
      if (this.localPlayer) {
        this.localPlayer.x = x;
        this.localPlayer.y = y;
        this.localPlayer.dead = false;
      }
    });

    this.socket.on('upgradePickedUp', ({ playerId, upgradeType }) => {
      if (playerId === this.myId) {
        const ui = this.scene.get('UIScene');
        const names = {
          [TILES.UPG_JUMP]: '↑↑ Double Jump Unlocked!',
          [TILES.UPG_ANTENNA]: '〜〜 Dual Antenna Unlocked!',
          [TILES.UPG_SPEED]: '» Speed Boost Unlocked!',
        };
        if (ui && ui.showPickup) ui.showPickup(names[upgradeType] || 'Upgrade!');
      }
    });
  }

  _requestChunk(chunkX) {
    if (this.chunks.has(chunkX) || this.pendingChunks.has(chunkX)) return;
    this.pendingChunks.add(chunkX);
    this.socket.emit('requestChunk', { chunkX });
  }

  getTile(wx, wy) {
    if (wy < 0) return TILES.AIR;
    if (wy >= WORLD_HEIGHT) return TILES.BEDROCK;
    const chunkX = Math.floor(wx / CHUNK_WIDTH);
    const localX = ((wx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
    const chunk = this.chunks.get(chunkX);
    if (!chunk) return TILES.AIR;
    return chunk[wy][localX];
  }

  _getMouseWorldPos() {
    const cam = this.cameras.main;
    const ptr = this.input.activePointer;
    return {
      x: ptr.x + cam.scrollX,
      y: ptr.y + cam.scrollY,
    };
  }

  _getTargetTile() {
    const { x, y } = this._getMouseWorldPos();
    return {
      tx: Math.floor(x / TILE_SIZE),
      ty: Math.floor(y / TILE_SIZE),
    };
  }

  _tryInteractDoor() {
    if (!this.localPlayer || this.localPlayer.dead) return;
    const px = Math.floor(this.localPlayer.x / TILE_SIZE);
    const py = Math.floor(this.localPlayer.y / TILE_SIZE);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const tile = this.getTile(px + dx, py + dy);
        if (tile === TILES.DOOR_CLOSED || tile === TILES.DOOR_OPEN) {
          this.socket.emit('toggleDoor', { wx: px + dx, wy: py + dy });
          return;
        }
      }
    }
  }

  _tryPickupUpgrade() {
    if (!this.localPlayer || this.localPlayer.dead) return;
    const px = Math.floor(this.localPlayer.x / TILE_SIZE);
    const py = Math.floor((this.localPlayer.y - 16) / TILE_SIZE);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const tile = this.getTile(px + dx, py + dy);
        if ([TILES.UPG_JUMP, TILES.UPG_ANTENNA, TILES.UPG_SPEED].includes(tile)) {
          this.socket.emit('pickupUpgrade', { wx: px + dx, wy: py + dy, upgradeType: tile });
        }
      }
    }
  }

  update(time, delta) {
    if (!this.localPlayer) return;
    const dt = delta / 1000;
    const p = this.localPlayer;

    if (p.dead) {
      this._renderAll();
      return;
    }

    // Client-side movement prediction
    this._moveLocalPlayer(dt);

    // Camera follow
    this.cameras.main.scrollX = p.x - this.scale.width / 2;
    this.cameras.main.scrollY = p.y - this.scale.height / 2 - 30;

    // Chunk streaming
    const playerChunkX = Math.floor(p.x / (CHUNK_WIDTH * TILE_SIZE));
    for (let cx = playerChunkX - 4; cx <= playerChunkX + 4; cx++) {
      this._requestChunk(cx);
    }

    // Radial menu update
    if (this.radialOpen) {
      const cx = this.scale.width / 2;
      const cy = this.scale.height / 2;
      const ptr = this.input.activePointer;
      this.radialMenu.update(cx, cy, ptr.x, ptr.y);
    }

    // Block interaction
    if (!this.radialOpen) {
      this._handleBlockInteraction(time);
    }

    // Upgrade pickup check
    this._tryPickupUpgrade();

    // Send input to server
    const ptr = this.input.activePointer;
    const worldMouse = this._getMouseWorldPos();
    const antennaAngle = Math.atan2(
      worldMouse.y - (p.y - 26),
      worldMouse.x - p.x
    );

    this.socket.emit('playerInput', {
      left: this.keys.left.isDown || this.keys.leftArrow.isDown,
      right: this.keys.right.isDown || this.keys.rightArrow.isDown,
      up: this.keys.up.isDown || this.keys.upArrow.isDown,
      down: this.keys.down.isDown || this.keys.downArrow.isDown,
      jump: this.keys.jump.isDown,
      sprint: this.keys.sprint.isDown,
      antennaAngle: p.combatMode ? antennaAngle : -Math.PI / 2,
      combatMode: p.combatMode,
    });

    if (p.combatMode) {
      p.antennaAngle = antennaAngle;
    } else {
      p.antennaAngle = -Math.PI / 2;
    }

    // Shoot laser (left click in combat mode)
    if (this.leftMouseDown && p.combatMode && !this.radialOpen) {
      if (time - this.lastFireTime > 200) {
        this.lastFireTime = time;
        this.socket.emit('fireLaser', { angle: p.antennaAngle });
      }
    }

    // Advance laser positions client-side for smooth rendering
    for (const [id, laser] of this.lasers) {
      laser.clientX += laser.vx * dt;
      laser.clientY += laser.vy * dt;
      laser.life -= delta;
      if (laser.life <= 0) this.lasers.delete(id);
    }

    this._renderAll();
  }

  _moveLocalPlayer(dt) {
    const p = this.localPlayer;
    const left = this.keys.left.isDown || this.keys.leftArrow.isDown;
    const right = this.keys.right.isDown || this.keys.rightArrow.isDown;
    const up = this.keys.up.isDown || this.keys.upArrow.isDown;
    const jump = this.keys.jump.isDown;
    const sprint = this.keys.sprint.isDown;

    const speed = (sprint && p.combatMode) ? 260 : 150;
    const speedMult = p.upgSpeed ? 1.45 : 1;
    const actualSpeed = speed * speedMult;

    if (left) { p.vx = -actualSpeed; p.facing = -1; }
    else if (right) { p.vx = actualSpeed; p.facing = 1; }
    else { p.vx *= 0.78; if (Math.abs(p.vx) < 1) p.vx = 0; }

    const gravMult = p.upgSpeed ? 0.6 : 1;
    p.vy += 900 * gravMult * dt;
    if (p.vy > 650) p.vy = 650;

    // Vine/ladder
    const px = Math.floor(p.x / TILE_SIZE);
    const py = Math.floor((p.y - 14) / TILE_SIZE);
    const onVine = this.getTile(px, py) === TILES.VINE || this.getTile(px, py + 1) === TILES.VINE;
    const onLadder = this.getTile(px, py) === TILES.LADDER || this.getTile(px, py + 1) === TILES.LADDER;
    if (onVine || onLadder) {
      p.vy = 0;
      if (up) p.vy = -150;
      else if (this.keys.down.isDown) p.vy = 120;
    }

    // Jump
    const maxJumps = p.upgDoubleJump ? 2 : 1;
    if (!this._prevJump && jump) {
      if (p.onGround || onVine || onLadder) {
        p.vy = -400;
        p.onGround = false;
        p.jumpsLeft = maxJumps - 1;
      } else if (p.jumpsLeft > 0) {
        p.vy = -400;
        p.jumpsLeft--;
      }
    }
    this._prevJump = jump;

    p.x += p.vx * dt;
    this._resolveX(p);
    p.y += p.vy * dt;
    p.onGround = false;
    this._resolveY(p);
  }

  _resolveX(p) {
    const W = 14, H = 28;
    const px = p.x - W / 2;
    const py = p.y - H;
    const tx0 = Math.floor(px / TILE_SIZE);
    const tx1 = Math.floor((px + W - 1) / TILE_SIZE);
    const ty0 = Math.floor(py / TILE_SIZE);
    const ty1 = Math.floor((py + H - 1) / TILE_SIZE);
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const tile = this.getTile(tx, ty);
        if (!this._isSolid(tile)) continue;
        const tL = tx * TILE_SIZE, tR = tL + TILE_SIZE;
        const tT = ty * TILE_SIZE, tB = tT + TILE_SIZE;
        if (px < tR && px + W > tL && py < tB && py + H > tT) {
          if (p.vx > 0) p.x = tL - W / 2;
          else p.x = tR + W / 2;
          p.vx = 0;
        }
      }
    }
  }

  _resolveY(p) {
    const W = 14, H = 28;
    const px = p.x - W / 2;
    const py = p.y - H;
    const tx0 = Math.floor(px / TILE_SIZE);
    const tx1 = Math.floor((px + W - 1) / TILE_SIZE);
    const ty0 = Math.floor(py / TILE_SIZE);
    const ty1 = Math.floor((py + H - 1) / TILE_SIZE);
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const tile = this.getTile(tx, ty);
        if (!this._isSolid(tile)) continue;
        const tL = tx * TILE_SIZE, tR = tL + TILE_SIZE;
        const tT = ty * TILE_SIZE, tB = tT + TILE_SIZE;
        if (px < tR && px + W > tL && py < tB && py + H > tT) {
          if (p.vy > 0) {
            p.y = tT;
            p.onGround = true;
            p.jumpsLeft = p.upgDoubleJump ? 2 : 1;
          } else {
            p.y = tB + H;
          }
          p.vy = 0;
        }
      }
    }
  }

  _isSolid(tile) {
    return SOLID_TILES_CLIENT.has(tile) && tile !== TILES.DOOR_OPEN;
  }

  _handleBlockInteraction(time) {
    if (!this.localPlayer || this.localPlayer.dead) return;
    const { tx, ty } = this._getTargetTile();
    const p = this.localPlayer;
    const playerTx = Math.floor(p.x / TILE_SIZE);
    const playerTy = Math.floor(p.y / TILE_SIZE);
    const reach = 6;

    if (Math.abs(tx - playerTx) > reach || Math.abs(ty - playerTy) > reach) return;

    // Right click: place block
    if (this.rightMouseDown && !this._prevRightDown) {
      const existing = this.getTile(tx, ty);
      if (existing === TILES.AIR) {
        // Don't place inside player
        const W = 14, H = 28;
        const bLeft = tx * TILE_SIZE, bRight = bLeft + TILE_SIZE;
        const bTop = ty * TILE_SIZE, bBottom = bTop + TILE_SIZE;
        const pLeft = p.x - W / 2, pRight = p.x + W / 2;
        const pTop = p.y - H, pBottom = p.y;
        const overlap = pLeft < bRight && pRight > bLeft && pTop < bBottom && pBottom > bTop;
        if (!overlap) {
          // Optimistic local update
          const chunkX = Math.floor(tx / CHUNK_WIDTH);
          const localX = ((tx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
          const chunk = this.chunks.get(chunkX);
          if (chunk) chunk[ty][localX] = this.selectedTile;
          this.socket.emit('placeBlock', { wx: tx, wy: ty, tile: this.selectedTile });
        }
      }
    }
    this._prevRightDown = this.rightMouseDown;

    // Left click hold: break block
    if (this.leftMouseDown && !p.combatMode) {
      const tile = this.getTile(tx, ty);
      if (tile !== TILES.AIR && tile !== TILES.UPG_JUMP && tile !== TILES.UPG_ANTENNA && tile !== TILES.UPG_SPEED) {
        if (!this.breakTarget || this.breakTarget.tx !== tx || this.breakTarget.ty !== ty) {
          this.breakTarget = { tx, ty };
          this.breakStartTime = time;
        } else {
          const elapsed = time - this.breakStartTime;
          const indestructible = INDESTRUCTIBLE_TILES_CLIENT.has(tile);
          if (!indestructible && elapsed >= this.BREAK_TIME) {
            const chunkX = Math.floor(tx / CHUNK_WIDTH);
            const localX = ((tx % CHUNK_WIDTH) + CHUNK_WIDTH) % CHUNK_WIDTH;
            const chunk = this.chunks.get(chunkX);
            if (chunk) chunk[ty][localX] = TILES.AIR;
            this.socket.emit('breakBlock', { wx: tx, wy: ty });
            this.breakTarget = null;
          }
        }
      } else {
        this.breakTarget = null;
      }
    }
  }

  _renderAll() {
    this._renderWorld();
    this._renderBreakProgress();
    this._renderCursor();
    this._renderPlayers();
    this._renderLasers();
  }

  _renderWorld() {
    const cam = this.cameras.main;
    const gfx = this.worldGfx;
    gfx.clear();

    const startTX = Math.floor(cam.scrollX / TILE_SIZE) - 1;
    const endTX = startTX + Math.ceil(this.scale.width / TILE_SIZE) + 3;
    const startTY = Math.floor(cam.scrollY / TILE_SIZE) - 1;
    const endTY = startTY + Math.ceil(this.scale.height / TILE_SIZE) + 3;

    for (let ty = startTY; ty <= endTY; ty++) {
      for (let tx = startTX; tx <= endTX; tx++) {
        const tile = this.getTile(tx, ty);
        if (tile === TILES.AIR) continue;

        const px = tx * TILE_SIZE;
        const py = ty * TILE_SIZE;
        const color = TILE_COLORS[tile];

        if (color !== undefined) {
          gfx.fillStyle(color, 1);
          gfx.fillRect(px, py, TILE_SIZE, TILE_SIZE);

          // Grass top highlight
          if (tile === TILES.GRASS) {
            gfx.fillStyle(0x81c784, 1);
            gfx.fillRect(px, py, TILE_SIZE, 3);
          }
          // Stone depth shading (darker with y)
          if (tile === TILES.STONE) {
            const darkFactor = Math.min(0.5, (ty - 110) * 0.003);
            gfx.fillStyle(0x000000, darkFactor);
            gfx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          }
          // Glass shimmer
          if (tile === TILES.GLASS) {
            gfx.fillStyle(0xffffff, 0.25);
            gfx.fillRect(px + 2, py + 2, 4, 4);
          }
          // Door handle
          if (tile === TILES.DOOR_CLOSED) {
            gfx.fillStyle(0xffd54f, 1);
            gfx.fillRect(px + 11, py + 6, 3, 3);
          }
          // Upgrade glow border
          if (tile === TILES.UPG_JUMP || tile === TILES.UPG_ANTENNA || tile === TILES.UPG_SPEED) {
            gfx.lineStyle(2, 0xffffff, 0.8);
            gfx.strokeRect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2);
            // Pulsing inner
            const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.004);
            gfx.fillStyle(0xffffff, pulse * 0.3);
            gfx.fillRect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4);
          }
          // Vine line detail
          if (tile === TILES.VINE) {
            gfx.lineStyle(2, 0x1b5e20, 1);
            gfx.lineBetween(px + 8, py, px + 8, py + TILE_SIZE);
          }
          // Ladder rungs
          if (tile === TILES.LADDER) {
            gfx.fillStyle(0xa1887f, 1);
            gfx.fillRect(px, py, 3, TILE_SIZE);
            gfx.fillRect(px + TILE_SIZE - 3, py, 3, TILE_SIZE);
            gfx.fillStyle(0x8d6e63, 1);
            for (let r = 2; r < TILE_SIZE; r += 6) {
              gfx.fillRect(px + 3, py + r, TILE_SIZE - 6, 2);
            }
          }

          // Thin border for all solid tiles
          if (tile !== TILES.AIR && tile !== TILES.VINE && tile !== TILES.LADDER) {
            gfx.lineStyle(0.5, 0x000000, 0.15);
            gfx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
          }
        }
      }
    }
  }

  _renderBreakProgress() {
    const gfx = this.overlayGfx;
    gfx.clear();
    if (!this.breakTarget) return;
    const { tx, ty } = this.breakTarget;
    const elapsed = this.time.now - this.breakStartTime;
    const progress = Math.min(1, elapsed / this.BREAK_TIME);
    const px = tx * TILE_SIZE;
    const py = ty * TILE_SIZE;
    // Crack overlay
    gfx.fillStyle(0x000000, progress * 0.6);
    gfx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
    // Progress bar below tile
    gfx.fillStyle(0xff5722, 1);
    gfx.fillRect(px, py + TILE_SIZE + 2, TILE_SIZE * progress, 3);
  }

  _renderCursor() {
    const gfx = this.cursorGfx;
    gfx.clear();
    if (this.radialOpen) return;
    const { tx, ty } = this._getTargetTile();
    const px = tx * TILE_SIZE;
    const py = ty * TILE_SIZE;
    const tile = this.getTile(tx, ty);

    if (tile === TILES.AIR) {
      // Place indicator (ghost block)
      gfx.lineStyle(1, TILE_COLORS[this.selectedTile] || 0xffffff, 0.7);
      gfx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
      gfx.fillStyle(TILE_COLORS[this.selectedTile] || 0xffffff, 0.2);
      gfx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
    } else {
      // Break indicator
      gfx.lineStyle(1.5, 0xff5722, 0.9);
      gfx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
    }
  }

  _renderPlayers() {
    const gfx = this.playerGfx;
    gfx.clear();

    // Draw all remote players
    for (const rp of this.remotePlayers.values()) {
      if (rp.dead) continue;
      this._drawPlayer(gfx, rp, false);
    }

    // Draw local player
    if (this.localPlayer && !this.localPlayer.dead) {
      this._drawPlayer(gfx, this.localPlayer, true);
    }
  }

  _drawPlayer(gfx, p, isLocal) {
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    const facing = p.facing || 1;
    const color = p.color || 0x4488ff;
    const bodyColor = color;
    const headColor = 0xffcc99;
    const r = (color >> 16) & 0xff, g = (color >> 8) & 0xff, b = color & 0xff;
    const legColor = (Math.floor(r * 0.55) << 16) | (Math.floor(g * 0.55) << 8) | Math.floor(b * 0.55);

    // Shadow
    gfx.fillStyle(0x000000, 0.2);
    gfx.fillEllipse(x, y + 2, 16, 5);

    // Legs
    gfx.fillStyle(legColor, 1);
    gfx.fillRect(x - 7, y - 10, 6, 10);
    gfx.fillRect(x + 1, y - 10, 6, 10);

    // Body
    gfx.fillStyle(bodyColor, 1);
    gfx.fillRect(x - 7, y - 24, 14, 14);

    // Head
    gfx.fillStyle(headColor, 1);
    gfx.fillRect(x - 6, y - 34, 12, 12);

    // Eyes
    gfx.fillStyle(0x000000, 1);
    const eyeOffX = facing > 0 ? 2 : -2;
    gfx.fillRect(x + eyeOffX - 1, y - 31, 3, 3);
    gfx.fillRect(x + eyeOffX + 4, y - 31, 3, 3);

    // Antenna
    const antennaBase = { x, y: y - 34 };
    const antennaLen = 10;
    let angle1 = p.antennaAngle || -Math.PI / 2;
    const tipX1 = antennaBase.x + Math.cos(angle1) * antennaLen;
    const tipY1 = antennaBase.y + Math.sin(angle1) * antennaLen;

    gfx.lineStyle(2, p.combatMode ? 0xff4444 : 0x888888, 1);
    gfx.lineBetween(antennaBase.x, antennaBase.y, tipX1, tipY1);
    gfx.fillStyle(p.combatMode ? 0xff6666 : 0xaaaaaa, 1);
    gfx.fillCircle(tipX1, tipY1, 2.5);

    // Dual antenna (upgrade)
    if (p.upgDualAntenna) {
      const mirrorAngle = Math.PI - angle1;
      const tipX2 = antennaBase.x + Math.cos(mirrorAngle) * antennaLen;
      const tipY2 = antennaBase.y + Math.sin(mirrorAngle) * antennaLen;
      gfx.lineStyle(2, p.combatMode ? 0xff4444 : 0x888888, 1);
      gfx.lineBetween(antennaBase.x, antennaBase.y, tipX2, tipY2);
      gfx.fillStyle(p.combatMode ? 0xff6666 : 0xaaaaaa, 1);
      gfx.fillCircle(tipX2, tipY2, 2.5);
    }

    // Combat mode glow ring
    if (p.combatMode) {
      gfx.lineStyle(1.5, 0xff4444, 0.4);
      gfx.strokeCircle(x, y - 17, 20);
    }

    // Health bar above player (only for remote or when damaged)
    if (!isLocal || p.health < PLAYER_MAX_HP) {
      const barW = 20, barH = 3;
      const barX = x - barW / 2;
      const barY = y - 42;
      gfx.fillStyle(0x000000, 0.6);
      gfx.fillRect(barX, barY, barW, barH);
      const hpFrac = Math.max(0, p.health / PLAYER_MAX_HP);
      const hpColor = hpFrac > 0.5 ? 0x66bb6a : hpFrac > 0.25 ? 0xffa726 : 0xef5350;
      gfx.fillStyle(hpColor, 1);
      gfx.fillRect(barX, barY, barW * hpFrac, barH);
    }

    // Local player indicator (small arrow above)
    if (isLocal) {
      gfx.fillStyle(0xffffff, 0.8);
      gfx.fillTriangle(x, y - 46, x - 4, y - 42, x + 4, y - 42);
    }
  }

  _renderLasers() {
    const gfx = this.laserGfx;
    gfx.clear();
    for (const laser of this.lasers.values()) {
      const isOwn = laser.ownerId === this.myId;
      const laserColor = isOwn ? 0x00e5ff : 0xff1744;
      const tailLen = 18;
      const nx = laser.vx / 750;
      const ny = laser.vy / 750;
      gfx.lineStyle(3, laserColor, 1);
      gfx.lineBetween(
        laser.clientX - nx * tailLen, laser.clientY - ny * tailLen,
        laser.clientX, laser.clientY
      );
      gfx.fillStyle(0xffffff, 1);
      gfx.fillCircle(laser.clientX, laser.clientY, 2.5);
      // Glow
      gfx.lineStyle(6, laserColor, 0.2);
      gfx.lineBetween(
        laser.clientX - nx * tailLen, laser.clientY - ny * tailLen,
        laser.clientX, laser.clientY
      );
    }
  }
}
