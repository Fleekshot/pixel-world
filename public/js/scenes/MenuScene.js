class MenuScene extends Phaser.Scene {
  constructor() { super({ key: 'MenuScene' }); }

  create() {
    const W = this.scale.width;
    const H = this.scale.height;

    // Sky gradient background
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x1565c0, 0x1565c0, 0x42a5f5, 0x42a5f5, 1);
    bg.fillRect(0, 0, W, H);

    // Stars
    for (let i = 0; i < 80; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H * 0.6;
      const r = Math.random() * 1.5 + 0.5;
      bg.fillStyle(0xffffff, Math.random() * 0.7 + 0.3);
      bg.fillCircle(x, y, r);
    }

    // Ground strip
    bg.fillStyle(0x4caf50, 1);
    bg.fillRect(0, H - 80, W, 20);
    bg.fillStyle(0x8d6e63, 1);
    bg.fillRect(0, H - 60, W, 60);

    // Title
    this.add.text(W / 2, H * 0.22, 'PIXEL WORLD', {
      fontSize: '54px',
      fontFamily: 'monospace',
      color: '#ffffff',
      stroke: '#0a2f6e',
      strokeThickness: 6,
    }).setOrigin(0.5);

    this.add.text(W / 2, H * 0.32, 'Build. Explore. Fight.', {
      fontSize: '18px',
      fontFamily: 'monospace',
      color: '#cce8ff',
    }).setOrigin(0.5);

    // Play button
    const btnW = 200, btnH = 54;
    const btnX = W / 2 - btnW / 2;
    const btnY = H * 0.48;

    const btnBg = this.add.graphics();
    const drawBtn = (hover) => {
      btnBg.clear();
      btnBg.fillStyle(hover ? 0x1e88e5 : 0x1565c0, 1);
      btnBg.fillRoundedRect(btnX, btnY, btnW, btnH, 10);
      btnBg.lineStyle(2, 0x90caf9, 1);
      btnBg.strokeRoundedRect(btnX, btnY, btnW, btnH, 10);
    };
    drawBtn(false);

    const btnText = this.add.text(W / 2, btnY + btnH / 2, 'PLAY', {
      fontSize: '26px', fontFamily: 'monospace', color: '#ffffff',
    }).setOrigin(0.5);

    const hitArea = this.add.zone(W / 2, btnY + btnH / 2, btnW, btnH)
      .setInteractive({ cursor: 'pointer' });

    hitArea.on('pointerover', () => drawBtn(true));
    hitArea.on('pointerout', () => drawBtn(false));
    hitArea.on('pointerdown', () => {
      this.cameras.main.fadeOut(300, 0, 0, 0);
      this.time.delayedCall(300, () => {
        this.scene.start('GameScene');
        this.scene.start('UIScene');
        this.scene.stop('MenuScene');
      });
    });

    // Controls reference
    const controls = [
      'WASD / Arrow Keys — Move',
      'Space — Jump',
      'Right Click — Place block',
      'Hold Left Click — Break block',
      'G — Block picker',
      'E — Interact (doors)',
      'F — Toggle combat mode',
      'Shift — Sprint (combat mode)',
    ];

    this.add.text(W / 2, H * 0.66, controls.join('   |   '), {
      fontSize: '11px', fontFamily: 'monospace',
      color: '#90caf9', align: 'center', wordWrap: { width: W - 40 },
    }).setOrigin(0.5);

    this.cameras.main.fadeIn(400, 0, 0, 0);
  }
}
