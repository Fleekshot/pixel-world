class RadialMenu {
  constructor(scene) {
    this.scene = scene;
    this.visible = false;
    this.selectedIndex = -1;
    this.graphics = scene.add.graphics().setDepth(200).setScrollFactor(0);
    this.labelTexts = [];

    this.items = [
      { tile: TILES.DIRT,  label: 'Dirt',  color: TILE_COLORS[TILES.DIRT] },
      { tile: TILES.STONE, label: 'Stone', color: TILE_COLORS[TILES.STONE] },
      { tile: TILES.WOOD,  label: 'Wood',  color: TILE_COLORS[TILES.WOOD] },
      { tile: TILES.GLASS, label: 'Glass', color: TILE_COLORS[TILES.GLASS] },
    ];

    for (let i = 0; i < this.items.length; i++) {
      const t = scene.add.text(0, 0, this.items[i].label, {
        fontSize: '13px', fontFamily: 'monospace',
        color: '#ffffff', stroke: '#000000', strokeThickness: 3,
      }).setDepth(201).setScrollFactor(0).setVisible(false).setOrigin(0.5, 0.5);
      this.labelTexts.push(t);
    }

    this.selectedTile = TILES.DIRT;
  }

  show(cx, cy) {
    this.visible = true;
    this.cx = cx;
    this.cy = cy;
    this.labelTexts.forEach(t => t.setVisible(true));
    this.update(cx, cy, cx, cy);
  }

  hide() {
    this.visible = false;
    this.graphics.clear();
    this.labelTexts.forEach(t => t.setVisible(false));
  }

  update(cx, cy, mx, my) {
    if (!this.visible) return;
    this.graphics.clear();

    const R = 72;
    const itemR = 24;
    const n = this.items.length;

    // Determine selected by mouse angle
    const dx = mx - cx;
    const dy = my - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > 20) {
      const angle = Math.atan2(dy, dx);
      const seg = (Math.PI * 2) / n;
      const raw = Math.round(angle / seg);
      this.selectedIndex = ((raw % n) + n) % n;
      this.selectedTile = this.items[this.selectedIndex].tile;
    } else {
      this.selectedIndex = -1;
    }

    // Draw dim overlay
    this.graphics.fillStyle(0x000000, 0.45);
    this.graphics.fillCircle(cx, cy, R + itemR + 4);

    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const ix = cx + Math.cos(angle) * R;
      const iy = cy + Math.sin(angle) * R;
      const item = this.items[i];
      const selected = i === this.selectedIndex;

      // Outer circle
      this.graphics.fillStyle(selected ? 0xffffff : 0x333333, selected ? 1 : 0.9);
      this.graphics.fillCircle(ix, iy, itemR + (selected ? 4 : 0));

      // Colored inner tile swatch
      this.graphics.fillStyle(item.color, 1);
      this.graphics.fillCircle(ix, iy, itemR - 3 + (selected ? 3 : 0));

      // Label
      this.labelTexts[i].setPosition(ix, iy + itemR + 14);
      this.labelTexts[i].setColor(selected ? '#ffff44' : '#cccccc');
    }

    // Center dot
    this.graphics.fillStyle(0xffffff, 0.7);
    this.graphics.fillCircle(cx, cy, 6);
  }

  getSelectedTile() {
    return this.selectedIndex >= 0 ? this.items[this.selectedIndex].tile : this.selectedTile;
  }

  destroy() {
    this.graphics.destroy();
    this.labelTexts.forEach(t => t.destroy());
  }
}
