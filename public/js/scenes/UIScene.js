class UIScene extends Phaser.Scene {
  constructor() { super({ key: 'UIScene' }); }

  create() {
    this.gameScene = this.scene.get('GameScene');

    const pad = 14;
    const barW = 160;
    const barH = 14;

    // Health bar background
    this.hpBg = this.add.graphics();
    this.hpBar = this.add.graphics();
    this.hpLabel = this.add.text(pad, pad, 'HP', {
      fontSize: '11px', fontFamily: 'monospace', color: '#ff8a80',
    });

    // Stamina bar
    this.stBg = this.add.graphics();
    this.stBar = this.add.graphics();
    this.stLabel = this.add.text(pad, pad + 22, 'SP', {
      fontSize: '11px', fontFamily: 'monospace', color: '#80cbc4',
    });

    // Combat mode indicator
    this.combatText = this.add.text(pad, pad + 46, '', {
      fontSize: '12px', fontFamily: 'monospace',
      color: '#ff5252', stroke: '#000', strokeThickness: 2,
    });

    // Upgrade icons
    this.upgText = this.add.text(pad, pad + 66, '', {
      fontSize: '11px', fontFamily: 'monospace', color: '#fff9c4',
    });

    // Selected block indicator (bottom left)
    this.blockLabel = this.add.text(pad, 0, '', {
      fontSize: '12px', fontFamily: 'monospace',
      color: '#ffffff', stroke: '#000000', strokeThickness: 3,
    });
    this.blockSwatch = this.add.graphics();

    // Kill feed (top right)
    this.killFeed = [];
    this.killFeedTexts = [];
    for (let i = 0; i < 4; i++) {
      this.killFeedTexts.push(this.add.text(
        this.scale.width - 10, 14 + i * 18, '', {
          fontSize: '12px', fontFamily: 'monospace',
          color: '#ffcdd2', stroke: '#000', strokeThickness: 2,
          align: 'right',
        }).setOrigin(1, 0));
    }

    // Respawn overlay
    this.respawnOverlay = this.add.graphics().setDepth(100);
    this.respawnText = this.add.text(
      this.scale.width / 2, this.scale.height / 2, '', {
        fontSize: '28px', fontFamily: 'monospace',
        color: '#ff5252', stroke: '#000', strokeThickness: 4, align: 'center',
      }).setOrigin(0.5).setDepth(101);

    // Pickup announcement
    this.pickupText = this.add.text(
      this.scale.width / 2, this.scale.height * 0.3, '', {
        fontSize: '20px', fontFamily: 'monospace',
        color: '#fff176', stroke: '#000', strokeThickness: 3, align: 'center',
      }).setOrigin(0.5).setDepth(101).setAlpha(0);

    this.killFeedTimer = [];

    this.scale.on('resize', this._onResize, this);
  }

  _onResize() {
    for (let i = 0; i < this.killFeedTexts.length; i++) {
      this.killFeedTexts[i].setX(this.scale.width - 10);
    }
    this.respawnText.setPosition(this.scale.width / 2, this.scale.height / 2);
    this.pickupText.setPosition(this.scale.width / 2, this.scale.height * 0.3);
  }

  showKill(msg) {
    this.killFeed.unshift(msg);
    if (this.killFeed.length > 4) this.killFeed.pop();
    this.killFeedTexts.forEach((t, i) => {
      t.setText(this.killFeed[i] || '');
    });
  }

  showPickup(msg) {
    this.pickupText.setText(msg).setAlpha(1);
    this.tweens.add({
      targets: this.pickupText,
      alpha: 0,
      y: this.scale.height * 0.22,
      duration: 2500,
      ease: 'Power2',
      onComplete: () => this.pickupText.setY(this.scale.height * 0.3),
    });
  }

  update() {
    const gs = this.gameScene;
    if (!gs || !gs.localPlayer) return;
    const p = gs.localPlayer;

    const pad = 14;
    const barW = 160;
    const barH = 14;
    const labelW = 22;

    // HP bar
    this.hpBg.clear();
    this.hpBg.fillStyle(0x000000, 0.5);
    this.hpBg.fillRoundedRect(pad + labelW, pad, barW, barH, 3);
    this.hpBar.clear();
    const hpFrac = Math.max(0, p.health / PLAYER_MAX_HP);
    const hpColor = hpFrac > 0.5 ? 0x66bb6a : hpFrac > 0.25 ? 0xffa726 : 0xef5350;
    this.hpBar.fillStyle(hpColor, 1);
    this.hpBar.fillRoundedRect(pad + labelW, pad, barW * hpFrac, barH, 3);

    // Stamina bar
    this.stBg.clear();
    this.stBg.fillStyle(0x000000, 0.5);
    this.stBg.fillRoundedRect(pad + labelW, pad + 22, barW, barH, 3);
    this.stBar.clear();
    const stFrac = Math.max(0, p.stamina / PLAYER_MAX_STAMINA);
    this.stBar.fillStyle(0x26c6da, 1);
    this.stBar.fillRoundedRect(pad + labelW, pad + 22, barW * stFrac, barH, 3);

    // Combat mode
    if (p.combatMode) {
      this.combatText.setText('⚔ COMBAT MODE');
    } else {
      this.combatText.setText('● PASSIVE');
      this.combatText.setColor('#a5d6a7');
    }

    // Upgrades
    const upgs = [];
    if (p.upgDoubleJump) upgs.push('↑↑ Double Jump');
    if (p.upgDualAntenna) upgs.push('〜〜 Dual Antenna');
    if (p.upgSpeed) upgs.push('» Speed Boost');
    this.upgText.setText(upgs.join('  '));

    // Selected block swatch (bottom left)
    const sel = gs.selectedTile;
    const swatchY = this.scale.height - 36;
    this.blockSwatch.clear();
    this.blockSwatch.fillStyle(0x000000, 0.5);
    this.blockSwatch.fillRoundedRect(pad - 2, swatchY - 2, 20, 20, 3);
    this.blockSwatch.fillStyle(TILE_COLORS[sel] || 0x888888, 1);
    this.blockSwatch.fillRect(pad, swatchY, 16, 16);
    this.blockLabel.setY(swatchY + 1);
    this.blockLabel.setText('  ' + (TILE_LABELS[sel] || ''));
    this.blockLabel.setX(pad + 2);

    // Respawn overlay
    if (p.dead) {
      this.respawnOverlay.clear();
      this.respawnOverlay.fillStyle(0x000000, 0.55);
      this.respawnOverlay.fillRect(0, 0, this.scale.width, this.scale.height);
      this.respawnText.setText('YOU DIED\nRespawning...');
    } else {
      this.respawnOverlay.clear();
      this.respawnText.setText('');
    }
  }
}
